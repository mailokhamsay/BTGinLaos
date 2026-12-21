import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronUp,
  Loader2,
  Lock,
  MessageSquare,
  Pin,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  COMMUNITY_CHAT_MAX_LENGTH,
  COMMUNITY_CHAT_PAGE_SIZE,
  type CommunityChatMessage,
  type PeerProfileTarget,
  type UILanguage,
  type VolunteerUser,
} from '../types/volunteer.ts';
import { apiService, isStaticHostMode } from '../services/apiService.ts';
import { isFirebaseReady } from '../firebase.ts';
import {
  fetchOlderCloudCommunityChat,
  type CloudChatCursor,
} from '../services/firestoreSyncService.ts';
import { subscribeRealtimeSync } from '../utils/realtimeSync.ts';
import { computePhoneAccountKey } from '../utils/phoneAuth.ts';
import { ProfileAvatar } from './ProfileAvatar.tsx';

interface CommunityChatDrawerProps {
  lang: UILanguage;
  currentUser: VolunteerUser | null;
  effectiveUser: VolunteerUser | null;
  onPromptLogin: () => void;
  onOpenPeerProfile?: (target: PeerProfileTarget) => void;
}

interface FailedChatSend {
  localId: string;
  text: string;
  createdAt: string;
  error: string;
  retrying?: boolean;
}

const POLL_BASE_MS = 12_000;
const POLL_MAX_MS = 60_000;

function mergeAndSortMessages(
  older: CommunityChatMessage[],
  latest: CommunityChatMessage[],
): CommunityChatMessage[] {
  const byId = new Map<string, CommunityChatMessage>();
  for (const m of older) {
    byId.set(m.id, m);
  }
  for (const m of latest) {
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const tDiff = a.createdAt.localeCompare(b.createdAt);
    return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id);
  });
}

function formatChatTimestamp(iso: string, lang: UILanguage, nowMs: number): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((nowMs - date.getTime()) / 1000);
  if (diffSec < 45) {
    return lang === 'lo' ? 'ຫາກໍສົ່ງ' : 'Just now';
  }
  if (diffSec < 3600) {
    const mins = Math.max(1, Math.floor(diffSec / 60));
    return lang === 'lo' ? `${mins} ນາທີກ່ອນ` : `${mins}m ago`;
  }
  const nowDate = new Date(nowMs);
  const isSameDay =
    date.getFullYear() === nowDate.getFullYear() &&
    date.getMonth() === nowDate.getMonth() &&
    date.getDate() === nowDate.getDate();
  const timeStr = date.toLocaleTimeString(lang === 'lo' ? 'lo-LA' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (isSameDay) {
    return timeStr;
  }
  const dayStr = date.toLocaleDateString(lang === 'lo' ? 'lo-LA' : 'en-GB', {
    day: '2-digit',
    month: 'short',
  });
  return `${dayStr} · ${timeStr}`;
}

function getOwnChatNickname(user: VolunteerUser): string {
  const nick = (user.nickname || '').trim();
  if (nick) return nick.slice(0, 80);
  const firstWord = (user.fullName || '').trim().split(/\s+/)[0] || '';
  return (firstWord || 'Volunteer').slice(0, 80);
}

function formatFriendlySendError(err: unknown, isLo: boolean): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('quota') ||
    lower.includes('resource-exhausted') ||
    lower.includes('429')
  ) {
    return isLo
      ? 'ລະບົບມີການໃຊ້ງານຫຼາຍຊົ່ວຄາວ. ກະລຸນາກົດລອງສົ່ງໃໝ່.'
      : 'Sync is temporarily rate-limited. Tap Retry to send again.';
  }
  if (
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('unavailable')
  ) {
    return isLo
      ? 'ບໍ່ມີການເຊື່ອມຕໍ່ອິນເຕີເນັດ. ກົດລອງສົ່ງໃໝ່ເມື່ອອອນໄລນ໌.'
      : 'Connection offline. Tap Retry when back online.';
  }
  return isLo
    ? 'ສົ່ງຂໍ້ຄວາມບໍ່ສຳເລັດ. ກົດລອງສົ່ງໃໝ່.'
    : 'Could not send message. Tap Retry to try again.';
}

export const CommunityChatDrawer: React.FC<CommunityChatDrawerProps> = ({
  lang,
  currentUser,
  effectiveUser,
  onPromptLogin,
  onOpenPeerProfile,
}) => {
  const isLo = lang === 'lo';
  const [isOpen, setIsOpen] = useState(false);

  const [latestMessages, setLatestMessages] = useState<CommunityChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<CommunityChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [isOfflineFallback, setIsOfflineFallback] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [failedSends, setFailedSends] = useState<FailedChatSend[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [viewerAccountKey, setViewerAccountKey] = useState<string>('');

  const cloudCursorRef = useRef<CloudChatCursor | null>(null);
  const hasLoadedOlderRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldStickToBottomRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const consecutiveErrorsRef = useRef(0);
  const inFlightRef = useRef(false);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const messages = useMemo(
    () => mergeAndSortMessages(olderMessages, latestMessages),
    [olderMessages, latestMessages],
  );

  // Compute current user's non-PII hashed account key for self-delete ownership matching
  useEffect(() => {
    let active = true;
    if (!currentUser?.phone) {
      setViewerAccountKey('');
      return;
    }
    void computePhoneAccountKey(currentUser.phone)
      .then((key) => {
        if (active) setViewerAccountKey(key || '');
      })
      .catch(() => {
        if (active) setViewerAccountKey('');
      });
    return () => {
      active = false;
    };
  }, [currentUser?.phone]);

  // Refresh relative timestamps every 30s while drawer is open
  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, [isOpen]);

  // Close on Escape and lock body scroll while drawer is open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, []);

  const clearScheduledPoll = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  // Resilient HTTPS sync (latest 50 messages) with local cache fallback & exponential backoff
  const syncLatestMessages = useCallback(
    async (options?: { showSpinner?: boolean; manual?: boolean }) => {
      if (!isOpenRef.current) return false;
      if (inFlightRef.current && !options?.manual) return false;

      inFlightRef.current = true;
      if (options?.showSpinner) setLoadingInitial(true);
      if (options?.manual) setRefreshing(true);

      try {
        const res = await apiService.getCommunityChatMessages({
          limit: COMMUNITY_CHAT_PAGE_SIZE,
        });
        if (!isOpenRef.current) return false;

        setLatestMessages(res.messages);
        if (!hasLoadedOlderRef.current) {
          cloudCursorRef.current = res.oldestCursor ?? null;
          setHasMore(res.hasMore);
        }
        consecutiveErrorsRef.current = 0;
        setIsOfflineFallback(false);
        setErrorMsg(null);
        return true;
      } catch (err) {
        if (!isOpenRef.current) return false;
        console.warn('[VolunteerChat] Sync fell back to cached messages:', err);
        consecutiveErrorsRef.current = Math.min(
          consecutiveErrorsRef.current + 1,
          5,
        );
        setIsOfflineFallback(true);
        // Never block the chat box — populate from local cache if state is still empty
        setLatestMessages((prev) => {
          if (prev.length > 0) return prev;
          const cached = apiService.getCachedCommunityChatMessages({
            limit: COMMUNITY_CHAT_PAGE_SIZE,
          });
          if (!hasLoadedOlderRef.current) {
            setHasMore(cached.hasMore);
          }
          return cached.messages;
        });
        return false;
      } finally {
        inFlightRef.current = false;
        if (options?.showSpinner) setLoadingInitial(false);
        if (options?.manual) setRefreshing(false);
      }
    },
    [],
  );

  // Resilient 12s visible-tab polling with exponential backoff on errors (no WebSocket required)
  const scheduleNextPoll = useCallback(() => {
    clearScheduledPoll();
    if (!isOpenRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const errCount = consecutiveErrorsRef.current;
    const delayMs =
      errCount <= 0
        ? POLL_BASE_MS
        : Math.min(POLL_MAX_MS, POLL_BASE_MS * Math.pow(2, Math.min(errCount, 3)));

    pollTimerRef.current = window.setTimeout(async () => {
      if (!isOpenRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      await syncLatestMessages({ showSpinner: false, manual: false });
      scheduleNextPoll();
    }, delayMs);
  }, [clearScheduledPoll, syncLatestMessages]);

  const handleManualRefresh = useCallback(async () => {
    clearScheduledPoll();
    consecutiveErrorsRef.current = 0;
    await syncLatestMessages({ showSpinner: false, manual: true });
    scheduleNextPoll();
  }, [clearScheduledPoll, scheduleNextPoll, syncLatestMessages]);

  useEffect(() => {
    if (!isOpen) {
      clearScheduledPoll();
      return;
    }

    hasLoadedOlderRef.current = false;
    setOlderMessages([]);
    cloudCursorRef.current = null;
    shouldStickToBottomRef.current = true;
    consecutiveErrorsRef.current = 0;
    setErrorMsg(null);

    // Immediately show cached messages so the chat box is never blocked while fetching
    const cached = apiService.getCachedCommunityChatMessages({
      limit: COMMUNITY_CHAT_PAGE_SIZE,
    });
    const hasCached = cached.messages.length > 0;
    if (hasCached) {
      setLatestMessages(cached.messages);
      setHasMore(cached.hasMore);
    }

    let cancelled = false;
    void syncLatestMessages({ showSpinner: !hasCached, manual: hasCached }).then(
      () => {
        if (!cancelled) {
          scheduleNextPoll();
        }
      },
    );

    const handleVisibilityChange = () => {
      if (!isOpenRef.current) return;
      if (document.visibilityState === 'visible') {
        clearScheduledPoll();
        void syncLatestMessages({ showSpinner: false, manual: false }).then(
          () => {
            if (!cancelled) scheduleNextPoll();
          },
        );
      } else {
        clearScheduledPoll();
      }
    };

    const handleOnline = () => {
      if (!isOpenRef.current) return;
      consecutiveErrorsRef.current = 0;
      clearScheduledPoll();
      void syncLatestMessages({ showSpinner: false, manual: false }).then(() => {
        if (!cancelled) scheduleNextPoll();
      });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    // Cross-tab BroadcastChannel (and SSE only when live Express backend is present)
    const unsubRealtime = subscribeRealtimeSync(
      (evt) => {
        if (evt.reason === 'chat' || evt.reason === 'all') {
          void syncLatestMessages({ showSpinner: false, manual: false });
        }
      },
      { enableSse: !isStaticHostMode(), debounceMs: 250 },
    );

    return () => {
      cancelled = true;
      clearScheduledPoll();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      unsubRealtime();
    };
  }, [isOpen, clearScheduledPoll, scheduleNextPoll, syncLatestMessages]);

  // Auto-scroll to bottom when new messages arrive if user is already near bottom
  useEffect(() => {
    if (!isOpen || loadingInitial) return;
    if (shouldStickToBottomRef.current) {
      scrollToBottom(false);
    }
  }, [isOpen, loadingInitial, messages.length, failedSends.length, scrollToBottom]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldStickToBottomRef.current = distanceFromBottom < 80;
  };

  const handleLoadOlder = async () => {
    if (loadingOlder || !hasMore) return;
    const el = scrollContainerRef.current;
    const prevScrollHeight = el ? el.scrollHeight : 0;
    const prevScrollTop = el ? el.scrollTop : 0;

    setLoadingOlder(true);
    setErrorMsg(null);
    shouldStickToBottomRef.current = false;

    try {
      const useCloudPrimary = isStaticHostMode() && isFirebaseReady();
      if (useCloudPrimary && cloudCursorRef.current) {
        const res = await fetchOlderCloudCommunityChat(
          cloudCursorRef.current,
          COMMUNITY_CHAT_PAGE_SIZE,
        );
        hasLoadedOlderRef.current = true;
        cloudCursorRef.current = res.nextCursor;
        setHasMore(res.hasMore);
        if (res.messages.length > 0) {
          setOlderMessages((prev) => mergeAndSortMessages(res.messages, prev));
        }
      } else {
        const oldest = messages[0];
        if (!oldest) {
          setHasMore(false);
          return;
        }
        const res = await apiService.getCommunityChatMessages({
          limit: COMMUNITY_CHAT_PAGE_SIZE,
          before: oldest.id,
        });
        hasLoadedOlderRef.current = true;
        setHasMore(res.hasMore);
        if (res.messages.length > 0) {
          setOlderMessages((prev) => mergeAndSortMessages(res.messages, prev));
        }
      }

      // Preserve viewport position when older messages are prepended
      requestAnimationFrame(() => {
        if (!el) return;
        const delta = el.scrollHeight - prevScrollHeight;
        el.scrollTop = prevScrollTop + delta;
      });
    } catch {
      setIsOfflineFallback(true);
      setErrorMsg(
        isLo
          ? 'ບໍ່ສາມາດໂຫຼດຂໍ້ຄວາມເກົ່າໄດ້ໃນຂະນະນີ້.'
          : 'Could not load older messages right now.',
      );
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = async () => {
    if (!currentUser || sending) return;
    const clean = draft.trim();
    if (!clean || clean.length > COMMUNITY_CHAT_MAX_LENGTH) return;

    setSending(true);
    setErrorMsg(null);
    shouldStickToBottomRef.current = true;
    try {
      const saved = await apiService.sendCommunityChatMessage({
        text: clean,
        viewer: currentUser,
      });
      setDraft('');
      setIsOfflineFallback(false);
      consecutiveErrorsRef.current = 0;
      setLatestMessages((prev) => mergeAndSortMessages(prev, [saved]));
      requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      setDraft('');
      setIsOfflineFallback(true);
      setFailedSends((prev) => [
        ...prev,
        {
          localId: `failed_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          text: clean,
          createdAt: new Date().toISOString(),
          error: formatFriendlySendError(err, isLo),
          retrying: false,
        },
      ]);
      requestAnimationFrame(() => scrollToBottom(true));
    } finally {
      setSending(false);
    }
  };

  const handleRetryFailedSend = async (item: FailedChatSend) => {
    if (!currentUser || item.retrying) return;
    setFailedSends((prev) =>
      prev.map((f) =>
        f.localId === item.localId ? { ...f, retrying: true } : f,
      ),
    );
    setErrorMsg(null);
    try {
      const saved = await apiService.sendCommunityChatMessage({
        text: item.text,
        viewer: currentUser,
      });
      setFailedSends((prev) => prev.filter((f) => f.localId !== item.localId));
      setIsOfflineFallback(false);
      consecutiveErrorsRef.current = 0;
      setLatestMessages((prev) => mergeAndSortMessages(prev, [saved]));
      scheduleNextPoll();
      requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      setIsOfflineFallback(true);
      setFailedSends((prev) =>
        prev.map((f) =>
          f.localId === item.localId
            ? {
                ...f,
                retrying: false,
                error: formatFriendlySendError(err, isLo),
              }
            : f,
        ),
      );
    }
  };

  const handleDismissFailedSend = (localId: string) => {
    setFailedSends((prev) => prev.filter((f) => f.localId !== localId));
  };

  const handleDelete = async (msg: CommunityChatMessage) => {
    if (!currentUser || deletingId) return;
    setDeletingId(msg.id);
    setErrorMsg(null);
    try {
      await apiService.deleteCommunityChatMessage({
        messageId: msg.id,
        viewer: currentUser,
      });
      setLatestMessages((prev) => prev.filter((m) => m.id !== msg.id));
      setOlderMessages((prev) => prev.filter((m) => m.id !== msg.id));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ລຶບຂໍ້ຄວາມບໍ່ສຳເລັດ.'
            : 'Could not delete message.',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const isAdminViewer = effectiveUser?.preferredRole === 'Admin';
  const remainingChars = COMMUNITY_CHAT_MAX_LENGTH - draft.length;

  const canDeleteMessage = (msg: CommunityChatMessage): boolean => {
    if (!currentUser) return false;
    if (isAdminViewer) return true;
    if (msg.authorId === currentUser.id) return true;
    if (
      viewerAccountKey &&
      msg.authorAccountKey &&
      msg.authorAccountKey === viewerAccountKey
    ) {
      return true;
    }
    return false;
  };

  const openProfileForMessage = (msg: CommunityChatMessage) => {
    if (!currentUser || !onOpenPeerProfile) return;
    onOpenPeerProfile({
      userId: msg.authorId,
      accountKey: msg.authorAccountKey,
      fullName: msg.authorNickname,
      nickname: msg.authorNickname,
      avatarId: msg.authorAvatarId,
      role: msg.authorRole,
    });
  };

  return (
    <>
      {/* Floating Volunteer Chat Launcher Pill (bottom-left so it never overlaps Help Chat on bottom-right) */}
      {!isOpen && (
        <div className="fixed bottom-20 md:bottom-5 left-4 z-40">
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            aria-label={isLo ? 'ເປີດແຊັດອາສາສະໝັກ' : 'Open Volunteer Chat'}
            className="inline-flex items-center gap-2 rounded-full border border-[#FB5A0A]/40 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] shadow-lg hover:border-[#FB5A0A] hover:bg-[#FCFCFA] transition-all cursor-pointer"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FB5A0A] text-white shrink-0">
              <MessageSquare className="h-3.5 w-3.5" />
            </span>
            <span>{isLo ? 'ແຊັດອາສາ' : 'Volunteer Chat'}</span>
          </button>
        </div>
      )}

      {/* Slide-Over Volunteer Chat Drawer */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
          onClick={() => setIsOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={isLo ? 'ແຊັດອາສາສະໝັກ' : 'Volunteer Community Chat'}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[420px] flex-col bg-white shadow-2xl border-l border-neutral-200"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-[#FCFCFA] px-4 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FB5A0A]/12 text-[#FB5A0A] shrink-0">
                  <MessageSquare className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[#111111] truncate">
                    {isLo ? 'ແຊັດອາສາສະໝັກ' : 'Volunteer Chat'}
                  </h2>
                  <p className="text-[11px] text-neutral-500 truncate">
                    {isLo
                      ? 'ສະແດງສະເພາະຮູບໂປຣໄຟລ໌ ແລະ ຊື່ຫຼິ້ນ'
                      : 'Avatar & nickname only · Privacy protected'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={refreshing || loadingInitial}
                  onClick={() => void handleManualRefresh()}
                  title={isLo ? 'ໂຫຼດຂໍ້ຄວາມໃໝ່' : 'Refresh messages'}
                  aria-label={isLo ? 'ໂຫຼດຂໍ້ຄວາມໃໝ່' : 'Refresh messages'}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2 text-[11px] font-semibold text-neutral-600 hover:border-[#FB5A0A]/50 hover:text-[#FB5A0A] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-[#FB5A0A]' : ''}`}
                  />
                  <span className="hidden sm:inline">
                    {isLo ? 'ໂຫຼດໃໝ່' : 'Refresh'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label={isLo ? 'ປິດ' : 'Close'}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-200/70 hover:text-[#111111] transition-colors shrink-0 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Pinned Welcome & Rules Banner */}
            <div className="flex items-start gap-2.5 border-b border-orange-200/70 bg-orange-50/75 px-4 py-2.5">
              <Pin className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed text-neutral-700">
                {isLo
                  ? 'ແບ່ງປັນແນວຄວາມຄິດ, ຖາມຄຳຖາມກ່ຽວກັບຮອບອາສາ ແລະ ໃຫ້ກຽດກັນ. ກະລຸນາຫຼີກເວັ້ນການໂພສເບີໂທສ່ວນຕົວ.'
                  : 'Share ideas, ask shift questions, and be kind. Please avoid posting personal phone numbers.'}
              </p>
            </div>

            {/* Non-Blocking Amber Offline / Syncing Banner */}
            {isOfflineFallback && (
              <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2">
                <div className="inline-flex items-center gap-1.5 min-w-0 rounded-full bg-amber-100/90 border border-amber-300/80 px-2.5 py-0.5 text-[11px] font-medium text-amber-900">
                  <WifiOff className="h-3 w-3 text-amber-700 shrink-0" />
                  <span className="truncate">
                    {isLo
                      ? 'ອອບໄລນ໌ / ກຳລັງຊິ້ງໃໝ່ — ສະແດງຂໍ້ຄວາມທີ່ບັນທຶກໄວ້'
                      : 'Offline / Syncing soon — showing cached messages'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleManualRefresh()}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`}
                  />
                  {isLo ? 'ລອງໃໝ່' : 'Retry'}
                </button>
              </div>
            )}

            {/* Scrollable Message Feed */}
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3 bg-white"
            >
              {/* Load Older Button */}
              {hasMore && !loadingInitial && (
                <div className="flex justify-center pb-1">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadOlder()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-[#FCFCFA] px-3 py-1 text-[11px] font-semibold text-neutral-600 hover:border-[#FB5A0A]/50 hover:text-[#FB5A0A] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {loadingOlder ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ChevronUp className="h-3 w-3" />
                    )}
                    {loadingOlder
                      ? isLo
                        ? 'ກຳລັງໂຫຼດ...'
                        : 'Loading older...'
                      : isLo
                        ? 'ໂຫຼດຂໍ້ຄວາມເກົ່າ'
                        : 'Load older'}
                  </button>
                </div>
              )}

              {loadingInitial ? (
                <div className="flex flex-col items-center justify-center py-14 text-neutral-500 gap-2">
                  <Loader2 className="h-5 w-5 animate-spin text-[#FB5A0A]" />
                  <p className="text-xs">
                    {isLo ? 'ກຳລັງໂຫຼດການສົນທະນາ...' : 'Loading conversation...'}
                  </p>
                </div>
              ) : messages.length === 0 && failedSends.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-14 text-center px-4">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FCFCFA] border border-neutral-200 text-neutral-400">
                    <MessageSquare className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-[#111111]">
                    {isLo ? 'ຍັງບໍ່ມີຂໍ້ຄວາມເທື່ອ' : 'No messages yet'}
                  </p>
                  <p className="mt-1 text-xs text-neutral-500 max-w-[260px] leading-relaxed">
                    {currentUser
                      ? isLo
                        ? 'ເລີ່ມຕົ້ນທັກທາຍ, ແບ່ງປັນໄອເດຍກິດຈະກຳ ຫຼື ຖາມກ່ຽວກັບຮອບອາສາໄດ້ເລີຍ.'
                        : 'Say hello, share an activity idea, or ask a question about upcoming shifts.'
                      : isLo
                        ? 'ເຂົ້າລະບົບເພື່ອເລີ່ມສົນທະນາກັບທີມອາສາສະໝັກ.'
                        : 'Log in to start chatting with fellow volunteers.'}
                  </p>
                </div>
              ) : (
                <>
                  {messages.map((msg) => {
                    const isOwn =
                      Boolean(currentUser) &&
                      (msg.authorId === currentUser?.id ||
                        Boolean(
                          viewerAccountKey &&
                            msg.authorAccountKey &&
                            msg.authorAccountKey === viewerAccountKey,
                        ));
                    const canDelete = canDeleteMessage(msg);
                    const isDeleting = deletingId === msg.id;
                    const canOpenProfile = Boolean(currentUser && onOpenPeerProfile);
                    const showRoleBadge =
                      msg.authorRole === 'Admin' ||
                      msg.authorRole === 'Volunteer Lead';

                    return (
                      <div
                        key={msg.id}
                        className={`group flex items-start gap-2.5 ${
                          isOwn ? 'flex-row-reverse' : ''
                        }`}
                      >
                        {/* Avatar (clickable for signed-in users) */}
                        {canOpenProfile ? (
                          <button
                            type="button"
                            onClick={() => openProfileForMessage(msg)}
                            title={
                              isLo
                                ? `ເບິ່ງໂປຣໄຟລ໌ຂອງ ${msg.authorNickname}`
                                : `View ${msg.authorNickname}'s profile`
                            }
                            className="shrink-0 mt-0.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB5A0A] hover:opacity-90 transition-opacity cursor-pointer"
                          >
                            <ProfileAvatar
                              avatarId={msg.authorAvatarId}
                              fullName={msg.authorNickname}
                              nickname={msg.authorNickname}
                              size="sm"
                            />
                          </button>
                        ) : (
                          <div className="shrink-0 mt-0.5">
                            <ProfileAvatar
                              avatarId={msg.authorAvatarId}
                              fullName={msg.authorNickname}
                              nickname={msg.authorNickname}
                              size="sm"
                            />
                          </div>
                        )}

                        {/* Message Content */}
                        <div
                          className={`min-w-0 max-w-[80%] flex flex-col ${
                            isOwn ? 'items-end' : 'items-start'
                          }`}
                        >
                          {/* Meta Header: Nickname + Subtle Role Tag (Admin / Volunteer Leader only) + Timestamp */}
                          <div
                            className={`flex flex-wrap items-center gap-1.5 mb-1 ${
                              isOwn ? 'justify-end' : 'justify-start'
                            }`}
                          >
                            {canOpenProfile ? (
                              <button
                                type="button"
                                onClick={() => openProfileForMessage(msg)}
                                className="text-xs font-bold text-[#111111] hover:text-[#FB5A0A] hover:underline focus-visible:outline-none focus-visible:underline truncate max-w-[140px] cursor-pointer"
                              >
                                {msg.authorNickname}
                              </button>
                            ) : (
                              <span className="text-xs font-bold text-[#111111] truncate max-w-[140px]">
                                {msg.authorNickname}
                              </span>
                            )}

                            {showRoleBadge && (
                              <span
                                className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                                  msg.authorRole === 'Admin'
                                    ? 'bg-[#111111] text-white'
                                    : 'bg-orange-100 text-[#C84303]'
                                }`}
                              >
                                {msg.authorRole === 'Admin'
                                  ? isLo
                                    ? 'ຜູ້ດູແລ'
                                    : 'Admin'
                                  : isLo
                                    ? 'ຜູ້ນຳອາສາ'
                                    : 'Volunteer Leader'}
                              </span>
                            )}

                            <span className="font-mono-tabular text-[10px] text-neutral-400">
                              {formatChatTimestamp(msg.createdAt, lang, nowMs)}
                            </span>

                            {canDelete && (
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => void handleDelete(msg)}
                                title={isLo ? 'ລຶບຂໍ້ຄວາມ' : 'Delete message'}
                                aria-label={isLo ? 'ລຶບຂໍ້ຄວາມ' : 'Delete message'}
                                className="inline-flex h-5 w-5 items-center justify-center rounded text-neutral-400 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:bg-rose-50 hover:text-rose-600 transition-all disabled:opacity-50 cursor-pointer"
                              >
                                {isDeleting ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>

                          {/* Text Bubble */}
                          <div
                            className={`rounded-2xl border px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
                              isOwn
                                ? 'rounded-tr-sm border-[#FB5A0A]/25 bg-[#FB5A0A]/10 text-[#111111]'
                                : 'rounded-tl-sm border-neutral-200 bg-[#FCFCFA] text-[#111111]'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Queued / Failed Outgoing Messages with One-Click Retry */}
                  {currentUser &&
                    failedSends.map((item) => {
                      const ownNick = getOwnChatNickname(currentUser);
                      const showRoleBadge =
                        currentUser.preferredRole === 'Admin' ||
                        currentUser.preferredRole === 'Volunteer Lead';
                      return (
                        <div
                          key={item.localId}
                          className="flex items-start gap-2.5 flex-row-reverse"
                        >
                          <div className="shrink-0 mt-0.5 opacity-80">
                            <ProfileAvatar
                              avatarId={currentUser.avatarId}
                              fullName={ownNick}
                              nickname={ownNick}
                              size="sm"
                            />
                          </div>
                          <div className="min-w-0 max-w-[82%] flex flex-col items-end">
                            <div className="flex flex-wrap items-center justify-end gap-1.5 mb-1">
                              <span className="text-xs font-bold text-[#111111] truncate max-w-[140px]">
                                {ownNick}
                              </span>
                              {showRoleBadge && (
                                <span
                                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                                    currentUser.preferredRole === 'Admin'
                                      ? 'bg-[#111111] text-white'
                                      : 'bg-orange-100 text-[#C84303]'
                                  }`}
                                >
                                  {currentUser.preferredRole === 'Admin'
                                    ? isLo
                                      ? 'ຜູ້ດູແລ'
                                      : 'Admin'
                                    : isLo
                                      ? 'ຜູ້ນຳອາສາ'
                                      : 'Volunteer Leader'}
                                </span>
                              )}
                            </div>
                            <div className="rounded-2xl rounded-tr-sm border border-amber-300 bg-amber-50/80 px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words text-[#111111]">
                              {item.text}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center justify-end gap-2 text-[11px]">
                              <span className="inline-flex items-center gap-1 text-amber-800">
                                <AlertCircle className="h-3 w-3 shrink-0" />
                                {item.error}
                              </span>
                              <button
                                type="button"
                                disabled={Boolean(item.retrying)}
                                onClick={() => void handleRetryFailedSend(item)}
                                className="inline-flex items-center gap-1 rounded-md bg-[#FB5A0A] hover:bg-[#E04D05] px-2 py-0.5 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                              >
                                {item.retrying ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3 w-3" />
                                )}
                                {item.retrying
                                  ? isLo
                                    ? 'ກຳລັງສົ່ງ...'
                                    : 'Retrying...'
                                  : isLo
                                    ? 'ລອງສົ່ງໃໝ່'
                                    : 'Retry'}
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(item.retrying)}
                                onClick={() =>
                                  handleDismissFailedSend(item.localId)
                                }
                                className="text-neutral-500 hover:text-neutral-800 cursor-pointer"
                                aria-label={isLo ? 'ຍົກເລີກ' : 'Discard'}
                              >
                                {isLo ? 'ຍົກເລີກ' : 'Discard'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </>
              )}
            </div>

            {/* Inline Action Error Banner (e.g., delete/load-older failure) */}
            {errorMsg && (
              <div className="flex items-center gap-2 border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span className="flex-1 truncate">{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="text-amber-700 hover:text-amber-950 cursor-pointer"
                  aria-label={isLo ? 'ປິດແຈ້ງເຕືອນ' : 'Dismiss error'}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Footer: Read-only Login Prompt OR Message Composer */}
            {!currentUser ? (
              <div className="border-t border-neutral-200 bg-[#FCFCFA] px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="h-4 w-4 text-neutral-500 shrink-0" />
                    <p className="text-xs text-neutral-600 leading-snug">
                      {isLo
                        ? 'ເຂົ້າລະບົບເພື່ອເຂົ້າຮ່ວມການສົນທະນາ ແລະ ສົ່ງຂໍ້ຄວາມ.'
                        : 'Log in to join the conversation and post messages.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onPromptLogin();
                    }}
                    className="min-h-[36px] rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    {isLo ? 'ເຂົ້າລະບົບ' : 'Log In'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="border-t border-neutral-200 bg-[#FCFCFA] px-3.5 py-3">
                <div className="flex items-end gap-2">
                  <textarea
                    ref={inputRef}
                    rows={2}
                    value={draft}
                    maxLength={COMMUNITY_CHAT_MAX_LENGTH}
                    disabled={sending}
                    onChange={(e) =>
                      setDraft(e.target.value.slice(0, COMMUNITY_CHAT_MAX_LENGTH))
                    }
                    onKeyDown={handleTextareaKeyDown}
                    placeholder={
                      isLo
                        ? 'ພິມຂໍ້ຄວາມ... (ກົດ Enter ເພື່ອສົ່ງ)'
                        : 'Write a message... (Enter to send)'
                    }
                    className="flex-1 resize-none rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-[#111111] placeholder:text-neutral-400 focus:border-[#FB5A0A] focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    disabled={sending || !draft.trim() || draft.length > COMMUNITY_CHAT_MAX_LENGTH}
                    onClick={() => void handleSend()}
                    aria-label={isLo ? 'ສົ່ງຂໍ້ຄວາມ' : 'Send message'}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FB5A0A] hover:bg-[#E04D05] text-white transition-colors disabled:opacity-45 disabled:cursor-not-allowed shrink-0 cursor-pointer"
                  >
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-neutral-500">
                  <span>
                    {isLo
                      ? 'Shift+Enter ເພື່ອຂຶ້ນແຖວໃໝ່'
                      : 'Shift+Enter for new line'}
                  </span>
                  <span
                    className={`font-mono-tabular ${
                      remainingChars <= 40
                        ? 'font-semibold text-[#FB5A0A]'
                        : 'text-neutral-400'
                    }`}
                  >
                    {draft.length}/{COMMUNITY_CHAT_MAX_LENGTH}
                  </span>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
};

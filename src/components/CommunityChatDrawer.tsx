import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronUp,
  Loader2,
  Lock,
  MessageSquare,
  Pin,
  Send,
  Trash2,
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
  subscribeCloudCommunityChat,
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
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [viewerAccountKey, setViewerAccountKey] = useState<string>('');

  const cloudCursorRef = useRef<CloudChatCursor | null>(null);
  const hasLoadedOlderRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldStickToBottomRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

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

  // Load initial 50 messages and subscribe to live updates ONLY while the drawer is open
  const fetchLatestFromApi = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingInitial(true);
    try {
      const res = await apiService.getCommunityChatMessages({
        limit: COMMUNITY_CHAT_PAGE_SIZE,
      });
      setLatestMessages(res.messages);
      if (!hasLoadedOlderRef.current) {
        setHasMore(res.hasMore);
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດໂຫຼດຂໍ້ຄວາມແຊັດໄດ້.'
            : 'Could not load chat messages.',
      );
    } finally {
      if (showSpinner) setLoadingInitial(false);
    }
  }, [isLo]);

  useEffect(() => {
    if (!isOpen) return;
    hasLoadedOlderRef.current = false;
    setOlderMessages([]);
    cloudCursorRef.current = null;
    shouldStickToBottomRef.current = true;
    setErrorMsg(null);

    const useCloudPrimary = isStaticHostMode() && isFirebaseReady();
    if (useCloudPrimary) {
      setLoadingInitial(true);
      const unsubCloud = subscribeCloudCommunityChat(
        {
          onMessages: ({ messages: cloudMsgs, oldestCursor, hasMore: more }) => {
            setLatestMessages(cloudMsgs);
            if (!hasLoadedOlderRef.current) {
              cloudCursorRef.current = oldestCursor;
              setHasMore(more);
            }
            setLoadingInitial(false);
            setErrorMsg(null);
          },
          onError: () => {
            setLoadingInitial(false);
            setErrorMsg(
              isLo
                ? 'ບໍ່ສາມາດເຊື່ອມຕໍ່ແຊັດສົດໄດ້ໃນຂະນະນີ້.'
                : 'Unable to connect to live chat right now.',
            );
          },
        },
        COMMUNITY_CHAT_PAGE_SIZE,
      );
      return () => {
        unsubCloud();
      };
    }

    // Live Express backend mode (with SSE + BroadcastChannel real-time sync)
    void fetchLatestFromApi(true);
    const unsubRealtime = subscribeRealtimeSync(
      (evt) => {
        if (evt.reason === 'chat' || evt.reason === 'all') {
          void fetchLatestFromApi(false);
        }
      },
      { enableSse: !isStaticHostMode(), debounceMs: 150 },
    );

    return () => {
      unsubRealtime();
    };
  }, [isOpen, fetchLatestFromApi, isLo]);

  // Auto-scroll to bottom when new messages arrive if user is already near bottom
  useEffect(() => {
    if (!isOpen || loadingInitial) return;
    if (shouldStickToBottomRef.current) {
      scrollToBottom(false);
    }
  }, [isOpen, loadingInitial, messages.length, scrollToBottom]);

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
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດໂຫຼດຂໍ້ຄວາມເກົ່າໄດ້.'
            : 'Could not load older messages.',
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
      setLatestMessages((prev) => mergeAndSortMessages(prev, [saved]));
      requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ສົ່ງຂໍ້ຄວາມບໍ່ສຳເລັດ. ກະລຸນາລອງໃໝ່.'
            : 'Failed to send message. Please try again.',
      );
    } finally {
      setSending(false);
    }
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
            <div className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-[#FCFCFA] px-4 py-3.5">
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
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label={isLo ? 'ປິດ' : 'Close'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-200/70 hover:text-[#111111] transition-colors shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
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
              ) : messages.length === 0 ? (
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
                messages.map((msg) => {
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
                })
              )}
            </div>

            {/* Inline Error Banner */}
            {errorMsg && (
              <div className="flex items-center gap-2 border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1 truncate">{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="text-rose-600 hover:text-rose-900"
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

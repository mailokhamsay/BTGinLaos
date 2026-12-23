/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  Eye,
  HelpCircle,
  LayoutDashboard,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  User as UserIcon,
  UserCheck,
  UserCircle2,
  X,
} from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AccountFocusSection,
  AccountFocusTarget,
  AppsScriptConfig,
  CertificateType,
  CertificateVerificationRecord,
  PeerProfileTarget,
  PublicPeerProfile,
  ShiftCategory,
  ShiftNotification,
  ShiftParticipant,
  ShiftSlot,
  ShiftStatus,
  UILanguage,
  VolunteerUser,
} from './types/volunteer.ts';
import {
  formatDateWithYear,
  getDisplayName,
  getParticipantApprovalStatus,
  getShiftCapacityState,
  isExemptFromShiftLimit,
  isShiftWithinOneWeek,
  isViewerInSameShift,
  maskPhoneNumber,
  normalizePhoneKey,
  resolveLeaderDisplayName,
} from './utils/shiftHelpers.ts';
import {
  apiService,
  isStaticHostMode,
  loadAppsScriptConfig,
  saveAppsScriptConfig,
  type SupportDirectoryState,
} from './services/apiService.ts';
import { staticBackend } from './services/staticBackend.ts';
import {
  auth,
  firebaseGoogleSignIn,
  formatFirebaseAuthError,
  isFirebaseReady,
  isMainAdminEmail,
} from './firebase.ts';
import {
  enrichShiftsWithAuthorizedContacts,
  migrateCloudOnlineTasksIfNeeded,
  subscribeLiveCloudState,
  subscribeMyCloudAccount,
} from './services/firestoreSyncService.ts';
import { subscribeRealtimeSync } from './utils/realtimeSync.ts';
import { getLatestProjectScheduleWindow } from './utils/autoNotifications.ts';
import { initWorkspaceAuth } from './services/workspaceService.ts';
import { normalizeLeaderName } from './data/initialSchedule.ts';
import { NotificationCenterDrawer } from './components/NotificationCenterDrawer.tsx';
import { GUIDELINE_SECTIONS, type GuidelineSection } from './data/guidelinesData.ts';
import { UI_COPY } from './data/translations.ts';
import { OverviewTab } from './components/OverviewTab.tsx';
import { ScheduleTab } from './components/ScheduleTab.tsx';
import { GuidelinesTab } from './components/GuidelinesTab.tsx';
import { SupportTab } from './components/SupportTab.tsx';
import { AccountTab } from './components/AccountTab.tsx';
import { SupportChatbot } from './components/SupportChatbot.tsx';
import { CommunityChatDrawer } from './components/CommunityChatDrawer.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { PeerProfileModal } from './components/PeerProfileModal.tsx';
import { AdminShiftModal } from './components/AdminShiftModal.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';

type ActiveTab = 'overview' | 'schedule' | 'guidelines' | 'support' | 'account';
type AdminPreviewRole = 'admin' | 'leader' | 'user';

interface UndoToastState {
  id: string;
  label: string;
  undo: () => Promise<void>;
}

export default function App() {
  const [lang, setLang] = useState<UILanguage>('en');
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (typeof window === 'undefined') return 'overview';
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const sectionParam = params.get('section');
    if (
      tabParam === 'account' ||
      sectionParam === 'my-certificate' ||
      window.location.hash === '#certificate'
    ) {
      return 'account';
    }
    if (
      tabParam === 'schedule' ||
      tabParam === 'guidelines' ||
      tabParam === 'support' ||
      tabParam === 'overview'
    ) {
      return tabParam;
    }
    return 'overview';
  });
  const pendingUrlCertificateDeepLinkRef = useRef<boolean>(
    typeof window !== 'undefined' &&
      (new URLSearchParams(window.location.search).get('section') ===
        'my-certificate' ||
        window.location.hash === '#certificate'),
  );
  const inFlightJoinShiftsRef = useRef<Set<string>>(new Set());
  const [shifts, setShifts] = useState<ShiftSlot[]>([]);
  const [directory, setDirectory] = useState<SupportDirectoryState | undefined>(
    undefined,
  );
  const [guidelines, setGuidelines] = useState<GuidelineSection[]>(GUIDELINE_SECTIONS);
  const [certificateRecords, setCertificateRecords] = useState<
    CertificateVerificationRecord[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [realtimeSyncTick, setRealtimeSyncTick] = useState(0);

  const [currentUser, setCurrentUser] = useState<VolunteerUser | null>(null);
  const currentUserRef = useRef<VolunteerUser | null>(null);
  currentUserRef.current = currentUser;
  const [adminViewRole, setAdminViewRole] = useState<AdminPreviewRole>('admin');
  const [previewLeaderName, setPreviewLeaderName] = useState<string>('');
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const roleMenuRef = useRef<HTMLDivElement | null>(null);
  const [config, setConfig] = useState<AppsScriptConfig>(() =>
    loadAppsScriptConfig(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsEditProfile, setSettingsEditProfile] = useState(false);
  const [peerProfileOpen, setPeerProfileOpen] = useState(false);
  const [peerProfileLoading, setPeerProfileLoading] = useState(false);
  const [peerProfileData, setPeerProfileData] = useState<PublicPeerProfile | null>(null);
  const [peerProfileError, setPeerProfileError] = useState<string | null>(null);
  const peerProfileReqIdRef = useRef(0);
  const [reloadConfirmOpen, setReloadConfirmOpen] = useState(false);
  const [focusedScheduleShift, setFocusedScheduleShift] = useState<{
    id: string;
    date: string;
    category: ShiftSlot['category'];
  } | null>(null);
  const [accountFocusTarget, setAccountFocusTarget] =
    useState<AccountFocusTarget | null>(null);

  const handleOpenShiftInSchedule = useCallback((shift: ShiftSlot) => {
    setFocusedScheduleShift({
      id: shift.id,
      date: shift.date,
      category: shift.category,
    });
    setActiveTab('schedule');
  }, []);

  const handleOpenAccountSection = useCallback(
    (
      section: AccountFocusSection,
      options?: {
        shiftId?: string;
        volunteerName?: string;
        openCertificateModal?: boolean;
      },
    ) => {
      setAccountFocusTarget({
        section,
        shiftId: options?.shiftId,
        volunteerName: options?.volunteerName,
        openCertificateModal: options?.openCertificateModal,
        ts: Date.now(),
      });
      setActiveTab('account');
    },
    [],
  );

  // When a volunteer opens the direct Certificate link from WhatsApp, jump straight to their certificate once signed in
  useEffect(() => {
    if (!pendingUrlCertificateDeepLinkRef.current || !currentUser) return;
    pendingUrlCertificateDeepLinkRef.current = false;
    handleOpenAccountSection('my-certificate');
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('tab');
      cleanUrl.searchParams.delete('section');
      if (cleanUrl.hash === '#certificate') {
        cleanUrl.hash = '';
      }
      window.history.replaceState({}, '', cleanUrl.toString());
    } catch {
      // Ignore history API restrictions
    }
  }, [currentUser, handleOpenAccountSection]);

  // Unsaved-changes guard across forms & modals
  const [dirtySources, setDirtySources] = useState<Record<string, boolean>>({});
  const hasUnsavedChanges = useMemo(
    () => Object.values(dirtySources).some(Boolean),
    [dirtySources],
  );

  const handleDirtyChange = useCallback((sourceKey: string, isDirty: boolean) => {
    setDirtySources((prev) => {
      if (Boolean(prev[sourceKey]) === isDirty) return prev;
      if (!isDirty) {
        const next = { ...prev };
        delete next[sourceKey];
        return next;
      }
      return { ...prev, [sourceKey]: true };
    });
  }, []);

  // Floating Undo Toast state
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoFeedback, setUndoFeedback] = useState<string | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const clearUndoToast = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoToast(null);
  }, []);

  const showBriefFeedback = useCallback((msg: string) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setUndoFeedback(msg);
    feedbackTimerRef.current = window.setTimeout(() => {
      setUndoFeedback(null);
      feedbackTimerRef.current = null;
    }, 3500);
  }, []);

  const pushUndoAction = useCallback(
    (label: string, undo: () => Promise<void>) => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      setUndoFeedback(null);
      setUndoToast({
        id: `undo-${Date.now()}`,
        label,
        undo,
      });
      undoTimerRef.current = window.setTimeout(() => {
        setUndoToast(null);
        undoTimerRef.current = null;
      }, 9500);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Browser reload / leave page guard when unsaved changes exist
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = UI_COPY[lang].common.unsavedLeaveWarning;
      return UI_COPY[lang].common.unsavedLeaveWarning;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges, lang]);

  // Admin shift modal state
  const [adminShiftModalOpen, setAdminShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftSlot | null>(null);
  const [defaultShiftDate, setDefaultShiftDate] = useState<string | undefined>(
    undefined,
  );
  const [defaultShiftPrep, setDefaultShiftPrep] = useState(false);
  const [defaultShiftCategory, setDefaultShiftCategory] =
    useState<ShiftCategory>('activity');

  const [workspaceUser, setWorkspaceUser] = useState<User | null>(null);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(
    () => auth?.currentUser ?? null,
  );
  const [cloudHasLiveShifts, setCloudHasLiveShifts] = useState(false);
  const [publishingCloud, setPublishingCloud] = useState(false);

  const [notifications, setNotifications] = useState<ShiftNotification[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [followedShiftIds, setFollowedShiftIds] = useState<string[]>([]);

  const copy = UI_COPY[lang];

  const fetchSchedule = useCallback(
    async (
      options: boolean | { isManualReload?: boolean; silent?: boolean } = false,
    ) => {
      const isManualReload =
        typeof options === 'boolean' ? options : Boolean(options.isManualReload);
      const silent =
        typeof options === 'object' ? Boolean(options.silent) : false;

      if (!silent) {
        if (isManualReload) {
          setReloading(true);
        } else {
          setLoading(true);
        }
        setLoadError(null);
      }

      try {
        const res = await apiService.getSchedule(config.webAppUrl || undefined);
        setShifts(res.shifts);
        if (res.directory) setDirectory(res.directory);
        if (res.guidelines) setGuidelines(res.guidelines);
        if (res.certificateRecords) setCertificateRecords(res.certificateRecords);
        setLoadError(null);
      } catch (err) {
        if (!silent) {
          setLoadError(
            err instanceof Error
              ? err.message
              : lang === 'lo'
                ? 'ບໍ່ສາມາດໂຫຼດຕາຕະລາງອາສາສະໝັກໄດ້.'
                : 'Could not load volunteer schedule.',
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
          setReloading(false);
        }
      }
    },
    [config.webAppUrl, lang],
  );

  useEffect(() => {
    fetchSchedule();
  }, [fetchSchedule]);

  // Real-time live Firestore subscription — only overwrites local UI state in static-host mode
  // so stale Firestore snapshots never overwrite the live Express backend server.
  useEffect(() => {
    if (!isFirebaseReady()) return;
    const unsubscribe = subscribeLiveCloudState({
      onShiftsChange: (cloudShifts, hasData) => {
        setCloudHasLiveShifts(hasData);
        if (hasData) {
          void migrateCloudOnlineTasksIfNeeded(cloudShifts);
        }
        if (hasData && isStaticHostMode()) {
          staticBackend.hydrateFromCloud({ shifts: cloudShifts });
          const activeViewer = currentUserRef.current;
          if (activeViewer) {
            void enrichShiftsWithAuthorizedContacts(
              cloudShifts,
              activeViewer,
            )
              .then((enriched) => {
                setShifts(enriched);
                setLoading(false);
                setRealtimeSyncTick((t) => t + 1);
              })
              .catch(() => {
                setShifts(cloudShifts);
                setLoading(false);
                setRealtimeSyncTick((t) => t + 1);
              });
          } else {
            setShifts(cloudShifts);
            setLoading(false);
            setRealtimeSyncTick((t) => t + 1);
          }
        }
      },
      onGuidelinesChange: (cloudGuidelines) => {
        if (isStaticHostMode()) {
          staticBackend.hydrateFromCloud({ guidelines: cloudGuidelines });
          setGuidelines(cloudGuidelines);
        }
      },
      onDirectoryChange: (cloudDirectory) => {
        if (isStaticHostMode()) {
          staticBackend.hydrateFromCloud({ directory: cloudDirectory });
          setDirectory(cloudDirectory);
          setRealtimeSyncTick((t) => t + 1);
        }
      },
      onCertificatesChange: (cloudRecords) => {
        if (cloudRecords.length > 0 && isStaticHostMode()) {
          staticBackend.hydrateFromCloud({ certificateRecords: cloudRecords });
          setCertificateRecords(cloudRecords);
          setRealtimeSyncTick((t) => t + 1);
        }
      },
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!auth) return;
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser && (!fbUser.emailVerified || !isMainAdminEmail(fbUser.email))) {
        auth?.signOut().catch(() => undefined);
        setFirebaseUser(null);
        return;
      }
      setFirebaseUser(fbUser);
    });
    return unsubscribe;
  }, []);

  // When a verified Cloud Admin signs in after shifts are loaded, migrate any legacy/duplicate online rows in Firestore.
  useEffect(() => {
    if (!firebaseUser || shifts.length === 0 || !isFirebaseReady()) return;
    void migrateCloudOnlineTasksIfNeeded(shifts);
  }, [firebaseUser, shifts]);

  useEffect(() => {
    let active = true;
    apiService.getCurrentSession().then((user) => {
      if (active && user) {
        setCurrentUser(user);
        setRealtimeSyncTick((t) => t + 1);
        void fetchSchedule({ silent: true });
      }
    });
    return () => {
      active = false;
    };
  }, [fetchSchedule]);

  // Whenever Admin or Volunteer Leader signs in (or Firebase auth finishes initializing),
  // unmask authorized contact details on already-loaded cloud shifts immediately.
  useEffect(() => {
    if (!currentUser || !isFirebaseReady()) return;
    if (
      currentUser.preferredRole !== 'Admin' &&
      currentUser.preferredRole !== 'Volunteer Lead'
    ) {
      return;
    }
    let cancelled = false;
    setShifts((prev) => {
      if (!prev.length) return prev;
      void enrichShiftsWithAuthorizedContacts(prev, currentUser)
        .then((enriched) => {
          if (!cancelled) {
            setShifts(enriched);
          }
        })
        .catch(() => undefined);
      return prev;
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.preferredRole, firebaseUser?.uid]);

  const refreshNotifications = useCallback(async () => {
    if (!currentUser) {
      setNotifications([]);
      setUnreadNotificationCount(0);
      return;
    }
    try {
      const res = await apiService.getNotifications();
      setNotifications(res.notifications);
      setUnreadNotificationCount(res.unreadCount);
    } catch {
      // Ignore transient poll errors
    }
  }, [currentUser]);

  useEffect(() => {
    refreshNotifications();
    if (!currentUser) return;
    const timer = window.setInterval(() => {
      refreshNotifications();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [currentUser, refreshNotifications]);

  const refreshLiveSession = useCallback(async () => {
    const active = currentUserRef.current;
    if (!active) return;
    const fresh = await apiService.getCurrentSession();
    if (!fresh) {
      // Account was deleted by an Admin or session expired — immediately clear local session
      setCurrentUser(null);
      setNotifications([]);
      setUnreadNotificationCount(0);
      setFollowedShiftIds([]);
      setRealtimeSyncTick((t) => t + 1);
      void fetchSchedule({ silent: true });
      return;
    }
    const changed =
      fresh.preferredRole !== active.preferredRole ||
      fresh.fullName !== active.fullName ||
      fresh.nickname !== active.nickname ||
      fresh.phone !== active.phone ||
      fresh.email !== active.email ||
      fresh.languages !== active.languages ||
      fresh.participationMode !== active.participationMode;
    if (changed) {
      setCurrentUser(fresh);
      setRealtimeSyncTick((t) => t + 1);
      void fetchSchedule({ silent: true });
    }
  }, [fetchSchedule]);

  // Real-time cloud account watcher: applies Admin role upgrades immediately and logs out immediately if Admin deletes this account
  useEffect(() => {
    if (!currentUser?.phone || !isFirebaseReady()) return;
    const unsubscribe = subscribeMyCloudAccount(currentUser.phone, {
      onUpdate: (cloudUser) => {
        const active = currentUserRef.current;
        if (!active) return;
        const merged: VolunteerUser = {
          ...active,
          ...cloudUser,
          googleAuthVerified: active.googleAuthVerified,
        };
        const changed =
          merged.preferredRole !== active.preferredRole ||
          merged.fullName !== active.fullName ||
          merged.nickname !== active.nickname ||
          merged.languages !== active.languages ||
          merged.email !== active.email;
        if (changed) {
          staticBackend.syncUserRoleInLocalCache(merged);
          setCurrentUser(merged);
          setRealtimeSyncTick((t) => t + 1);
          void fetchSchedule({ silent: true });
        }
      },
      onDeleted: () => {
        const active = currentUserRef.current;
        if (!active || active.googleAuthVerified) return;
        void apiService.logoutSession().catch(() => undefined);
        staticBackend.purgeDeletedUsersFromLocalCache([active]);
        setCurrentUser(null);
        setNotifications([]);
        setUnreadNotificationCount(0);
        setFollowedShiftIds([]);
        setRealtimeSyncTick((t) => t + 1);
        void fetchSchedule({ silent: true });
      },
    });
    return unsubscribe;
  }, [currentUser?.phone, fetchSchedule]);

  // Unified real-time sync: SSE server events + cross-tab BroadcastChannel/storage + focus/online
  useEffect(() => {
    const unsubscribe = subscribeRealtimeSync(
      () => {
        setRealtimeSyncTick((t) => t + 1);
        void refreshLiveSession();
        void fetchSchedule({ silent: true });
        void refreshNotifications();
      },
      { enableSse: !isStaticHostMode() },
    );
    return unsubscribe;
  }, [fetchSchedule, refreshLiveSession, refreshNotifications]);

  useEffect(() => {
    const storageKey = `btg_followed_shifts_${currentUser?.id || 'guest'}`;
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setFollowedShiftIds(
        Array.isArray(parsed)
          ? parsed.filter((id): id is string => typeof id === 'string')
          : [],
      );
    } catch {
      setFollowedShiftIds([]);
    }
  }, [currentUser?.id]);

  const handleToggleFollowShift = (shiftId: string) => {
    const storageKey = `btg_followed_shifts_${currentUser?.id || 'guest'}`;
    setFollowedShiftIds((prev) => {
      const next = prev.includes(shiftId)
        ? prev.filter((id) => id !== shiftId)
        : [...prev, shiftId];
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!currentUser || currentUser.preferredRole !== 'Admin') {
      setAdminViewRole('admin');
      setPreviewLeaderName('');
      setRoleMenuOpen(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!roleMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (!roleMenuRef.current?.contains(event.target as Node)) {
        setRoleMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRoleMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [roleMenuOpen]);

  const isActualAdmin = currentUser?.preferredRole === 'Admin';
  const isRolePreview = Boolean(isActualAdmin && adminViewRole !== 'admin');

  const previewLeaderOptions = useMemo(() => {
    const seen = new Map<string, { name: string; label: string; phone?: string; nickname?: string }>();
    for (const dir of directory?.leaders || []) {
      const cleanName = dir.name.trim();
      if (!cleanName) continue;
      const key = normalizeLeaderName(cleanName).toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, {
          name: cleanName,
          label: dir.nickname?.trim() ? `${dir.nickname.trim()} (${cleanName})` : cleanName,
          phone: dir.phone,
          nickname: dir.nickname,
        });
      }
    }
    for (const shift of shifts) {
      for (const rawLead of shift.leaders) {
        const clean = normalizeLeaderName(rawLead);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, {
            name: clean,
            label: resolveLeaderDisplayName(clean, directory?.leaders),
          });
        }
      }
    }
    return Array.from(seen.values());
  }, [directory?.leaders, shifts]);

  useEffect(() => {
    if (
      previewLeaderName &&
      !previewLeaderOptions.some((opt) => opt.name === previewLeaderName)
    ) {
      setPreviewLeaderName('');
    }
  }, [previewLeaderName, previewLeaderOptions]);

  const effectiveUser = useMemo<VolunteerUser | null>(() => {
    if (!currentUser || !isActualAdmin || adminViewRole === 'admin') {
      return currentUser;
    }
    if (adminViewRole === 'user') {
      return {
        ...currentUser,
        preferredRole: 'Volunteer',
      };
    }
    if (previewLeaderName) {
      const selectedLead = previewLeaderOptions.find(
        (opt) => opt.name === previewLeaderName,
      );
      return {
        ...currentUser,
        fullName: selectedLead?.name || previewLeaderName,
        nickname: selectedLead?.nickname,
        phone: selectedLead?.phone || currentUser.phone,
        preferredRole: 'Volunteer Lead',
      };
    }
    return {
      ...currentUser,
      preferredRole: 'Volunteer Lead',
    };
  }, [
    currentUser,
    isActualAdmin,
    adminViewRole,
    previewLeaderName,
    previewLeaderOptions,
  ]);

  const handleOpenPeerProfile = useCallback(
    async (
      target: PeerProfileTarget,
      options?: { maskLeaderContacts?: boolean },
    ) => {
      if (!currentUser) return;
      const reqId = ++peerProfileReqIdRef.current;
      setPeerProfileOpen(true);
      setPeerProfileLoading(true);
      setPeerProfileError(null);
      setPeerProfileData(null);
      try {
        const profile = await apiService.getPeerProfile(target, {
          viewer: currentUser,
          effectiveViewerRole: effectiveUser?.preferredRole,
          maskLeaderContacts: options?.maskLeaderContacts,
          shifts,
          notifications,
          directoryLeaders: directory?.leaders,
        });
        if (peerProfileReqIdRef.current !== reqId) return;
        if (!profile) {
          setPeerProfileError(
            lang === 'lo'
              ? 'ບໍ່ພົບຂໍ້ມູນໂປຣໄຟລ໌ຂອງຜູ້ໃຊ້ນີ້.'
              : 'Could not find a profile for this user.',
          );
        } else {
          setPeerProfileData(profile);
        }
      } catch (err) {
        if (peerProfileReqIdRef.current !== reqId) return;
        setPeerProfileError(
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດໂຫຼດໂປຣໄຟລ໌ໄດ້.'
              : 'Could not load user profile.',
        );
      } finally {
        if (peerProfileReqIdRef.current === reqId) {
          setPeerProfileLoading(false);
        }
      }
    },
    [currentUser, effectiveUser?.preferredRole, shifts, notifications, directory?.leaders, lang],
  );

  // Apply role-preview contact visibility rules cleanly without mutating Admin's authoritative shift state
  const scheduleDisplayShifts = useMemo<ShiftSlot[]>(() => {
    if (!isRolePreview || !effectiveUser) return shifts;
    const isPreviewLead = effectiveUser.preferredRole === 'Volunteer Lead';
    const viewerPhoneKey = normalizePhoneKey(effectiveUser.phone);
    return shifts.map((shift) => {
      const sameShift =
        isPreviewLead && isViewerInSameShift(shift, effectiveUser);
      return {
        ...shift,
        participants: shift.participants.map((p) => {
          const isSelf =
            (p.volunteerId && p.volunteerId === effectiveUser.id) ||
            (viewerPhoneKey.length >= 7 &&
              normalizePhoneKey(p.phone) === viewerPhoneKey);
          const revealFull = Boolean(sameShift || isSelf);
          return {
            ...p,
            phone: maskPhoneNumber(p.phone, revealFull),
            email: revealFull ? p.email : undefined,
          };
        }),
      };
    });
  }, [shifts, isRolePreview, effectiveUser]);

  const { visibleNotifications, visibleUnreadCount } = useMemo(() => {
    if (!isRolePreview || !effectiveUser) {
      return {
        visibleNotifications: notifications,
        visibleUnreadCount: unreadNotificationCount,
      };
    }
    const phoneDigits = (raw?: string) => (raw || '').replace(/\D/g, '');
    const viewerDigits = phoneDigits(effectiveUser.phone);
    const viewerNameLower = effectiveUser.fullName.trim().toLowerCase();
    const viewerNorm = normalizeLeaderName(effectiveUser.fullName).toLowerCase();
    const viewerFirst = viewerNameLower.split(/\s+/)[0] || '';

    const filtered = notifications.filter((n) => {
      if (
        n.action === 'admin_security_alert' ||
        n.action === 'admin_post_project_approve_reminder'
      ) {
        return false;
      }
      const isDirect =
        Boolean(n.targetUserIds?.includes(effectiveUser.id)) ||
        (viewerDigits.length >= 7 &&
          Boolean(n.targetUserPhones?.some((p) => phoneDigits(p) === viewerDigits))) ||
        (Boolean(viewerNameLower) &&
          Boolean(
            n.targetUserNames?.some(
              (name) => name.trim().toLowerCase() === viewerNameLower,
            ),
          )) ||
        (viewerDigits.length >= 7 &&
          phoneDigits(n.volunteerPhone) === viewerDigits) ||
        (Boolean(viewerNameLower) &&
          n.volunteerName.trim().toLowerCase() === viewerNameLower);

      if (n.action === 'daily_completion_reminder') {
        return isDirect;
      }
      if (effectiveUser.preferredRole === 'Volunteer Lead') {
        const isAssigned = n.shiftLeaders.some((leaderName) => {
          const leadLower = normalizeLeaderName(leaderName).toLowerCase();
          if (leadLower === viewerNorm || (viewerFirst && leadLower === viewerFirst)) {
            return true;
          }
          const dir = (directory?.leaders || []).find(
            (l) => l.name.trim().toLowerCase() === leadLower,
          );
          return Boolean(
            dir &&
              viewerDigits.length >= 7 &&
              phoneDigits(dir.phone) === viewerDigits,
          );
        });
        if (
          n.action === 'lead_post_project_verify_reminder' ||
          n.action === 'lead_daily_confirm_reminder'
        ) {
          return isAssigned;
        }
        return isAssigned || isDirect;
      }
      if (
        n.action === 'lead_post_project_verify_reminder' ||
        n.action === 'lead_daily_confirm_reminder'
      ) {
        return false;
      }
      return isDirect;
    });

    const unread = filtered.filter(
      (n) => !n.readByUserIds.includes(effectiveUser.id),
    ).length;
    return {
      visibleNotifications: filtered,
      visibleUnreadCount: unread,
    };
  }, [
    isRolePreview,
    effectiveUser,
    notifications,
    unreadNotificationCount,
    directory?.leaders,
  ]);

  const handleMarkNotificationsRead = async (notificationId?: string) => {
    if (!currentUser) return;
    try {
      const res = await apiService.markNotificationsRead(notificationId);
      setNotifications(res.notifications);
      setUnreadNotificationCount(res.unreadCount);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    const unsubscribe = initWorkspaceAuth(
      (user, token) => {
        setWorkspaceUser(user);
        setWorkspaceToken(token);
      },
      () => {
        setWorkspaceUser(null);
        setWorkspaceToken(null);
      },
    );
    return () => unsubscribe();
  }, []);

  const handleSaveConfig = (next: AppsScriptConfig) => {
    setConfig(next);
    saveAppsScriptConfig(next);
  };

  const replaceShiftInState = (updated: ShiftSlot) => {
    setShifts((prev) => {
      const exists = prev.some((s) => s.id === updated.id);
      if (exists) {
        return prev.map((s) => (s.id === updated.id ? updated : s));
      }
      return [...prev, updated].sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
      );
    });
  };

  const handleShiftDeleted = (deletedId: string) => {
    setShifts((prev) => prev.filter((s) => s.id !== deletedId));
  };

  const handleDeleteCalendarShift = async (shift: ShiftSlot) => {
    const snapshot = structuredClone(shift);
    await apiService.adminDeleteShift(shift.id);
    handleShiftDeleted(shift.id);
    refreshNotifications();
    pushUndoAction(
      lang === 'lo'
        ? `ລຶບຮອບອາສາ ${formatDateWithYear(shift.date, lang)} (${shift.timeRange}) ແລ້ວ`
        : `Deleted shift ${formatDateWithYear(shift.date, lang)} (${shift.timeRange})`,
      async () => {
        const restored = await apiService.adminRestoreShifts([snapshot]);
        setShifts(restored);
        refreshNotifications();
      },
    );
  };

  const handleRemoveCalendarDate = async (
    date: string,
    scope: 'project' | 'prep',
  ) => {
    const removedSnapshots = shifts
      .filter((s) => {
        if (s.category !== 'activity' || s.date !== date) return false;
        if (scope === 'prep') return Boolean(s.isPrepWindow);
        return !s.isPrepWindow;
      })
      .map((s) => structuredClone(s));

    const res = await apiService.adminRemoveCalendarDate(date, scope);
    setShifts(res.shifts);
    refreshNotifications();
    if (removedSnapshots.length > 0) {
      const formattedDate = formatDateWithYear(date, lang);
      pushUndoAction(
        lang === 'lo'
          ? `ລຶບວັນທີ ${formattedDate} (${removedSnapshots.length} ຮອບ) ແລ້ວ`
          : `Removed ${formattedDate} (${removedSnapshots.length} shift${removedSnapshots.length > 1 ? 's' : ''})`,
        async () => {
          const restored = await apiService.adminRestoreShifts(removedSnapshots);
          setShifts(restored);
          refreshNotifications();
        },
      );
    }
  };

  const handleJoinShift = async (shift: ShiftSlot): Promise<boolean> => {
    if (!currentUser) {
      setActiveTab('account');
      return false;
    }

    if (inFlightJoinShiftsRef.current.has(shift.id)) {
      return false;
    }
    inFlightJoinShiftsRef.current.add(shift.id);

    const previousShift = structuredClone(shift);
    const userPhoneKey = normalizePhoneKey(currentUser.phone);
    const alreadyJoined = shift.participants.some(
      (p) =>
        (p.volunteerId && p.volunteerId === currentUser.id) ||
        (userPhoneKey.length >= 7 && normalizePhoneKey(p.phone) === userPhoneKey),
    );

    // Optimistic UI update so spots, capacity, My Shifts & attendance update instantaneously
    if (!alreadyJoined) {
      const capState = getShiftCapacityState(shift);
      const isExempt = isExemptFromShiftLimit({
        preferredRole: currentUser.preferredRole,
        participationMode: currentUser.participationMode || 'onsite',
      });
      const optimisticPending = !isExempt && capState.needsAdminApproval;

      const optimisticParticipant: ShiftParticipant = {
        id: `optimistic-${currentUser.id}-${Date.now()}`,
        volunteerId: currentUser.id,
        name: currentUser.fullName,
        nickname: currentUser.nickname,
        phone: currentUser.phone,
        email: currentUser.email,
        languages: currentUser.languages,
        role: currentUser.preferredRole,
        participationMode: currentUser.participationMode || 'onsite',
        status: 'Pending',
        approvalStatus: optimisticPending ? 'pending_admin' : 'approved',
        joinedAt: new Date().toISOString(),
      };

      replaceShiftInState({
        ...shift,
        participants: [...shift.participants, optimisticParticipant],
      });
    }

    try {
      const res = await apiService.bookShift(
        shift,
        currentUser,
        undefined,
        config.webAppUrl || undefined,
      );
      // Reconcile optimistic state with authoritative saved shift
      replaceShiftInState(res.shift);
      setRealtimeSyncTick((t) => t + 1);
      refreshNotifications();
      // On live Express backend, re-fetch to pull any concurrent edits;
      // on static host, Firestore onSnapshot already streams authoritative shifts.
      if (!isStaticHostMode()) {
        void fetchSchedule({ silent: true });
      }

      const joinedShift = res.shift;
      pushUndoAction(
        lang === 'lo'
          ? `ເຂົ້າຮ່ວມຮອບ ${formatDateWithYear(shift.date, lang)} (${shift.timeRange}) ແລ້ວ`
          : `Joined shift ${formatDateWithYear(shift.date, lang)} (${shift.timeRange})`,
        async () => {
          const left = await apiService.cancelShift(joinedShift);
          replaceShiftInState(left.shift);
          setRealtimeSyncTick((t) => t + 1);
          refreshNotifications();
          if (!isStaticHostMode()) {
            void fetchSchedule({ silent: true });
          }
        },
      );
      return res.pendingAdminApproval;
    } catch (err) {
      // Automatic state rollback + silent re-fetch so stale capacity is immediately corrected
      replaceShiftInState(previousShift);
      void fetchSchedule({ silent: true });
      throw err;
    } finally {
      inFlightJoinShiftsRef.current.delete(shift.id);
    }
  };

  const handleDecideShiftApproval = async (
    shift: ShiftSlot,
    participantId: string,
    decision: 'approve' | 'decline',
  ) => {
    const prevSnapshot = structuredClone(shift);
    const updated = await apiService.adminDecideShiftApproval(
      shift.id,
      participantId,
      decision,
    );
    replaceShiftInState(updated);
    setRealtimeSyncTick((t) => t + 1);
    refreshNotifications();
    pushUndoAction(
      lang === 'lo'
        ? decision === 'approve'
          ? `ອະນຸມັດອາສາໃນຮອບ ${formatDateWithYear(shift.date, lang)} ແລ້ວ`
          : `ປະຕິເສດຄຳຂໍໃນຮອບ ${formatDateWithYear(shift.date, lang)} ແລ້ວ`
        : decision === 'approve'
          ? `Approved volunteer on ${formatDateWithYear(shift.date, lang)}`
          : `Declined volunteer request on ${formatDateWithYear(shift.date, lang)}`,
      async () => {
        const restored = await apiService.adminRestoreShifts([prevSnapshot]);
        setShifts(restored);
        setRealtimeSyncTick((t) => t + 1);
        refreshNotifications();
      },
    );
  };

  const handleLeaveShift = async (
    shift: ShiftSlot,
    options?: {
      reason?: string;
      coverVolunteer?: string;
      withdrawCancelRequest?: boolean;
    },
  ): Promise<{
    pendingCancelApproval?: boolean;
    withdrewCancelRequest?: boolean;
  }> => {
    const previousShift = structuredClone(shift);

    // Optimistically update participant list / cancel request state before server response
    if (currentUser) {
      const userPhoneKey = normalizePhoneKey(currentUser.phone);
      const matchesUser = (p: ShiftParticipant) =>
        (p.volunteerId && p.volunteerId === currentUser.id) ||
        (userPhoneKey.length >= 7 && normalizePhoneKey(p.phone) === userPhoneKey);
      const target = shift.participants.find(matchesUser);

      if (target) {
        if (options?.withdrawCancelRequest) {
          replaceShiftInState({
            ...shift,
            participants: shift.participants.map((p) =>
              p.id === target.id ? { ...p, cancelRequest: undefined } : p,
            ),
          });
        } else if (
          isShiftWithinOneWeek(shift) &&
          target.approvalStatus !== 'pending_admin' &&
          options?.reason &&
          options?.coverVolunteer
        ) {
          replaceShiftInState({
            ...shift,
            participants: shift.participants.map((p) =>
              p.id === target.id
                ? {
                    ...p,
                    cancelRequest: {
                      status: 'pending_approval',
                      reason: options.reason || '',
                      coverVolunteer: options.coverVolunteer || '',
                      requestedAt: new Date().toISOString(),
                    },
                  }
                : p,
            ),
          });
        } else {
          replaceShiftInState({
            ...shift,
            participants: shift.participants.filter((p) => p.id !== target.id),
          });
        }
      }
    }

    try {
      const res = await apiService.cancelShift(shift, options);
      replaceShiftInState(res.shift);
      setRealtimeSyncTick((t) => t + 1);
      refreshNotifications();
      void fetchSchedule({ silent: true });

      const formattedShiftDate = formatDateWithYear(shift.date, lang);
      if (res.pendingCancelApproval) {
        const updatedShift = res.shift;
        pushUndoAction(
          lang === 'lo'
            ? `ສົ່ງຄຳຂໍຍົກເລີກຮອບ ${formattedShiftDate} ແລ້ວ`
            : `Submitted cancel request for ${formattedShiftDate}`,
          async () => {
            const withdrawn = await apiService.cancelShift(updatedShift, {
              withdrawCancelRequest: true,
            });
            replaceShiftInState(withdrawn.shift);
            setRealtimeSyncTick((t) => t + 1);
            refreshNotifications();
            void fetchSchedule({ silent: true });
          },
        );
      } else if (!res.withdrewCancelRequest && currentUser) {
        const userSnap = currentUser;
        const updatedShift = res.shift;
        pushUndoAction(
          lang === 'lo'
            ? `ຍົກເລີກການເຂົ້າຮ່ວມຮອບ ${formattedShiftDate} ແລ້ວ`
            : `Canceled shift ${formattedShiftDate} (${shift.timeRange})`,
          async () => {
            const rejoined = await apiService.bookShift(
              updatedShift,
              userSnap,
              undefined,
              config.webAppUrl || undefined,
            );
            replaceShiftInState(rejoined.shift);
            setRealtimeSyncTick((t) => t + 1);
            refreshNotifications();
            void fetchSchedule({ silent: true });
          },
        );
      }

      return {
        pendingCancelApproval: res.pendingCancelApproval,
        withdrewCancelRequest: res.withdrewCancelRequest,
      };
    } catch (err) {
      // Automatic rollback + silent re-fetch on failure
      replaceShiftInState(previousShift);
      void fetchSchedule({ silent: true });
      throw err;
    }
  };

  const handleDecideCancelRequest = async (
    shift: ShiftSlot,
    participantId: string,
    decision: 'approve' | 'decline',
    note?: string,
  ) => {
    const prevSnapshot = structuredClone(shift);
    const updated = await apiService.decideCancelRequest(
      shift.id,
      participantId,
      decision,
      note,
    );
    replaceShiftInState(updated);
    refreshNotifications();
    const formattedShiftDate = formatDateWithYear(shift.date, lang);
    pushUndoAction(
      lang === 'lo'
        ? decision === 'approve'
          ? `ອະນຸມັດການຍົກເລີກຮອບ ${formattedShiftDate} ແລ້ວ`
          : `ປະຕິເສດການຍົກເລີກຮອບ ${formattedShiftDate} ແລ້ວ`
        : decision === 'approve'
          ? `Approved cancellation for ${formattedShiftDate}`
          : `Declined cancellation for ${formattedShiftDate}`,
      async () => {
        const restored = await apiService.adminRestoreShifts([prevSnapshot]);
        setShifts(restored);
        refreshNotifications();
      },
    );
  };

  const handleConfirmShiftCompletion = async (
    shift: ShiftSlot,
    completed: boolean,
    note?: string,
  ) => {
    const updated = await apiService.confirmMyShiftCompletion(
      shift.id,
      completed,
      note,
    );
    replaceShiftInState(updated);
    refreshNotifications();
  };

  const handleVerifyParticipantCompletion = async (
    shift: ShiftSlot,
    participantId: string,
    decision: 'verify' | 'decline' | 'mark_no_show',
    note?: string,
  ) => {
    const prevSnapshot = structuredClone(shift);
    const updated = await apiService.verifyParticipantCompletion(
      shift.id,
      participantId,
      decision,
      note,
    );
    replaceShiftInState(updated);
    refreshNotifications();
    const formattedShiftDate = formatDateWithYear(shift.date, lang);
    pushUndoAction(
      lang === 'lo'
        ? decision === 'verify'
          ? `ຢືນຢັນການສຳເລັດຮອບ ${formattedShiftDate} ແລ້ວ`
          : `ອັບເດດສະຖານະການສຳເລັດຮອບ ${formattedShiftDate} ແລ້ວ`
        : decision === 'verify'
          ? `Verified Completed shift on ${formattedShiftDate}`
          : `Updated shift completion on ${formattedShiftDate}`,
      async () => {
        const restored = await apiService.adminRestoreShifts([prevSnapshot]);
        setShifts(restored);
        refreshNotifications();
      },
    );
  };

  const handleConfirmAllShift = async (shift: ShiftSlot) => {
    const prevSnapshot = structuredClone(shift);
    const pendingParticipants = shift.participants.filter(
      (p) =>
        p.status === 'Pending' &&
        getParticipantApprovalStatus(p) !== 'pending_admin' &&
        p.cancelRequest?.status !== 'pending_approval',
    );
    if (pendingParticipants.length === 0) return;

    let latestShift = shift;
    for (const p of pendingParticipants) {
      latestShift = await apiService.verifyParticipantCompletion(
        shift.id,
        p.id,
        'verify',
      );
    }
    if (latestShift.status !== 'Complete') {
      latestShift = await apiService.updateShiftStatus(
        latestShift,
        'Complete',
        undefined,
        config.webAppUrl || undefined,
      );
    }
    replaceShiftInState(latestShift);
    refreshNotifications();
    const formattedShiftDate = formatDateWithYear(shift.date, lang);
    pushUndoAction(
      lang === 'lo'
        ? `ຢືນຢັນສຳເລັດທັງໝົດ (${pendingParticipants.length} ຄົນ) ໃນຮອບ ${formattedShiftDate} ແລ້ວ`
        : `Confirmed all (${pendingParticipants.length}) completed for ${formattedShiftDate}`,
      async () => {
        const restored = await apiService.adminRestoreShifts([prevSnapshot]);
        setShifts(restored);
        refreshNotifications();
      },
    );
  };

  const handleUpdateStatus = async (shift: ShiftSlot, status: ShiftStatus) => {
    const prevStatus = shift.status;
    const updated = await apiService.updateShiftStatus(
      shift,
      status,
      undefined,
      config.webAppUrl || undefined,
    );
    replaceShiftInState(updated);
    refreshNotifications();
    if (prevStatus !== status) {
      const formattedShiftDate = formatDateWithYear(shift.date, lang);
      pushUndoAction(
        lang === 'lo'
          ? `ປ່ຽນສະຖານະຮອບ ${formattedShiftDate} ແລ້ວ`
          : `Updated status for ${formattedShiftDate} (${shift.timeRange})`,
        async () => {
          const reverted = await apiService.updateShiftStatus(
            updated,
            prevStatus,
            undefined,
            config.webAppUrl || undefined,
          );
          replaceShiftInState(reverted);
          refreshNotifications();
        },
      );
    }
  };

  const handleAddIdea = async (shift: ShiftSlot, ideaText: string) => {
    const updated = await apiService.addActivityIdea(
      shift,
      ideaText,
      getDisplayName(currentUser, currentUser?.fullName),
      config.webAppUrl || undefined,
    );
    replaceShiftInState(updated);
    refreshNotifications();
  };

  const handleSaveDirectory = async (next: Partial<SupportDirectoryState>) => {
    const updated = await apiService.adminUpdateDirectory(next);
    setDirectory(updated);
  };

  const handleSaveGuidelines = async (next: GuidelineSection[]) => {
    const updated = await apiService.adminUpdateGuidelines(next);
    setGuidelines(updated);
  };

  const handleSaveCertificateDetails = async (payload: {
    fullName: string;
    certificateType?: CertificateType;
    periodLabel?: string;
    note?: string;
    leaderVerificationNote?: string;
    source?: 'shift' | 'manual';
  }) => {
    const res = await apiService.saveCertificateDetails(payload);
    setCertificateRecords(res.certificateRecords);
  };

  const handleVerifyCertificate = async (payload: {
    fullName: string;
    certificateType: CertificateType;
    periodLabel?: string;
    verified: boolean;
    note?: string;
    source?: 'shift' | 'manual';
  }) => {
    const res = await apiService.adminVerifyCertificate(payload);
    setCertificateRecords(res.certificateRecords);
    refreshNotifications();
  };

  const handleLeaderVerifyCertificate = async (payload: {
    fullName: string;
    leaderVerified: boolean;
    note?: string;
    periodLabel?: string;
    certificateType?: CertificateType;
  }) => {
    const res = await apiService.leadVerifyCertificateRecord(payload);
    setCertificateRecords(res.certificateRecords);
    refreshNotifications();
  };

  const handleRequestEarlyCertificate = async (payload?: {
    note?: string;
    periodLabel?: string;
  }) => {
    const res = await apiService.requestEarlyCertificate(payload);
    setCertificateRecords(res.certificateRecords);
    refreshNotifications();
  };

  const handleAuthSuccess = (
    user: VolunteerUser,
    updatedDirectory?: SupportDirectoryState,
  ) => {
    const wasSignedOut = !currentUser;
    setCurrentUser(user);
    if (updatedDirectory) {
      setDirectory(updatedDirectory);
    }
    setDirtySources((prev) => {
      if (!prev['account-register']) return prev;
      const next = { ...prev };
      delete next['account-register'];
      return next;
    });
    setRealtimeSyncTick((t) => t + 1);
    void fetchSchedule({ silent: true });
    void apiService
      .getNotifications()
      .then((res) => {
        setNotifications(res.notifications);
        setUnreadNotificationCount(res.unreadCount);
      })
      .catch(() => undefined);
    if (wasSignedOut) {
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      const displayName = getDisplayName(user, user.fullName);
      showBriefFeedback(
        lang === 'lo'
          ? `ຍິນດີຕ້ອນຮັບ, ${displayName}! ບັນຊີຂອງທ່ານຖືກບັນທຶກ ແລະ ພ້ອມໃຊ້ງານແລ້ວ.`
          : `Welcome, ${displayName}! Your account is saved and active.`,
      );
    } else {
      showBriefFeedback(
        lang === 'lo' ? 'ອັບເດດຂໍ້ມູນສ່ວນຕົວແລ້ວ.' : 'Profile updated.',
      );
    }
  };

  const handleSignOut = async () => {
    await apiService.logoutSession();
    if (auth) {
      await auth.signOut().catch(() => undefined);
    }
    setCurrentUser(null);
    setNotifMenuOpen(false);
    setNotifications([]);
    setUnreadNotificationCount(0);
    setDirtySources({});
    setRealtimeSyncTick((t) => t + 1);
    void fetchSchedule({ silent: true });
  };

  const handleConnectLiveCloud = async () => {
    setPublishingCloud(true);
    try {
      if (!auth?.currentUser) {
        await firebaseGoogleSignIn();
        const session = await apiService.exchangeGoogleSession();
        setCurrentUser(session.user);
        if (session.directory) {
          setDirectory(session.directory);
        }
      }
      if (!cloudHasLiveShifts && shifts.length > 0) {
        await apiService.publishLiveCloudData({
          shifts,
          guidelines,
          directory,
          certificateRecords,
        });
        setCloudHasLiveShifts(true);
      }
      showBriefFeedback(
        lang === 'lo'
          ? 'ເຊື່ອມຕໍ່ ແລະ ອັບເດດຕາຕະລາງສົດສຳເລັດແລ້ວ.'
          : 'Live schedule published — all devices now update in real time.',
      );
    } catch (err) {
      showBriefFeedback(formatFirebaseAuthError(err, lang).message);
    } finally {
      setPublishingCloud(false);
    }
  };

  const handleExecuteUndo = async () => {
    if (!undoToast || undoBusy) return;
    setUndoBusy(true);
    try {
      await undoToast.undo();
      clearUndoToast();
      showBriefFeedback(copy.common.undoneToast);
    } catch {
      clearUndoToast();
      showBriefFeedback(copy.common.undoFailedToast);
    } finally {
      setUndoBusy(false);
    }
  };

  const handleConfirmReload = async () => {
    setReloadConfirmOpen(false);
    setDirtySources({});
    await fetchSchedule(true);
    refreshNotifications();
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'overview',
      label: copy.tabs.overview,
      shortLabel: lang === 'lo' ? 'ພາບລວມ' : 'Overview',
      icon: LayoutDashboard,
    },
    {
      id: 'schedule',
      label: copy.tabs.schedule,
      shortLabel: lang === 'lo' ? 'ຕາຕະລາງ' : 'Schedule',
      icon: CalendarDays,
    },
    {
      id: 'guidelines',
      label: copy.tabs.guidelines,
      shortLabel: lang === 'lo' ? 'ຄູ່ມື' : 'Guide',
      icon: BookOpen,
    },
    {
      id: 'support',
      label: copy.tabs.support,
      shortLabel: lang === 'lo' ? 'ຊ່ວຍເຫຼືອ' : 'Support',
      icon: HelpCircle,
    },
    {
      id: 'account',
      label: effectiveUser
        ? effectiveUser.nickname?.trim() || effectiveUser.fullName.split(' ')[0]
        : copy.tabs.account,
      shortLabel: lang === 'lo' ? 'ບັນຊີ' : effectiveUser ? 'Profile' : 'Apply',
      icon: UserCircle2,
    },
  ];

  const projectNotifWindow = useMemo(
    () => getLatestProjectScheduleWindow(shifts),
    [shifts],
  );

  const isNotificationAboutSelf = useCallback(
    (n: ShiftNotification): boolean => {
      if (!effectiveUser) return false;
      const myName = effectiveUser.fullName.trim().toLowerCase();
      const notifName = (n.volunteerName || '').trim().toLowerCase();
      if (myName && notifName && myName === notifName) return true;
      const myDigits = effectiveUser.phone.replace(/\D/g, '');
      const notifDigits = (n.volunteerPhone || '').replace(/\D/g, '');
      return myDigits.length >= 7 && notifDigits === myDigits;
    },
    [effectiveUser],
  );

  const handleNotificationClick = useCallback(
    (n: ShiftNotification) => {
      handleMarkNotificationsRead(n.id);
      setNotifMenuOpen(false);

      const isLeadViewer =
        effectiveUser?.preferredRole === 'Admin' ||
        effectiveUser?.preferredRole === 'Volunteer Lead';
      const aboutSelf = isNotificationAboutSelf(n);
      const matchedShift =
        n.shiftId && n.shiftId !== 'certificate' && n.shiftId !== 'system'
          ? shifts.find((s) => s.id === n.shiftId)
          : undefined;

      switch (n.action) {
        case 'certificate_verified':
        case 'certificate_revoked':
        case 'certificate_leader_verified':
        case 'certificate_early_requested':
          if (isLeadViewer && !aboutSelf) {
            handleOpenAccountSection('certificates', {
              volunteerName: n.volunteerName,
              openCertificateModal: true,
            });
          } else {
            handleOpenAccountSection('my-certificate', {
              openCertificateModal: true,
            });
          }
          return;

        case 'admin_post_project_approve_reminder':
          handleOpenAccountSection(
            isLeadViewer ? 'certificates' : 'my-certificate',
          );
          return;

        case 'completion_confirmed':
        case 'lead_daily_confirm_reminder':
        case 'lead_post_project_verify_reminder':
          if (isLeadViewer) {
            handleOpenAccountSection('completion-verify', {
              shiftId: matchedShift?.id,
              volunteerName: n.volunteerName,
            });
          } else {
            handleOpenAccountSection('my-shifts', {
              shiftId: matchedShift?.id,
            });
          }
          return;

        case 'completion_verified':
        case 'completion_declined':
          if (isLeadViewer && !aboutSelf) {
            handleOpenAccountSection('certificates', {
              volunteerName: n.volunteerName,
            });
          } else {
            handleOpenAccountSection('my-shifts', {
              shiftId: matchedShift?.id,
            });
          }
          return;

        case 'daily_completion_reminder':
          handleOpenAccountSection('my-shifts', {
            shiftId: matchedShift?.id,
          });
          return;

        case 'cancel_requested':
          if (isLeadViewer) {
            handleOpenAccountSection('cancel-requests', {
              shiftId: matchedShift?.id,
              volunteerName: n.volunteerName,
            });
          } else {
            handleOpenAccountSection('my-shifts', {
              shiftId: matchedShift?.id,
            });
          }
          return;

        case 'cancel_approved':
        case 'cancel_declined':
        case 'admin_approved':
        case 'admin_declined':
          if (aboutSelf) {
            handleOpenAccountSection('my-shifts', {
              shiftId: matchedShift?.id,
            });
          } else if (matchedShift) {
            handleOpenShiftInSchedule(matchedShift);
          } else {
            setActiveTab(n.targetTab || 'account');
          }
          return;

        case 'admin_security_alert':
          handleOpenAccountSection('profile');
          return;

        case 'joined':
          if (n.pendingAdminApproval && effectiveUser?.preferredRole === 'Admin') {
            handleOpenAccountSection('pending-approvals', {
              shiftId: matchedShift?.id,
              volunteerName: n.volunteerName,
            });
            return;
          }
          if (matchedShift) {
            handleOpenShiftInSchedule(matchedShift);
            return;
          }
          setActiveTab('schedule');
          return;

        default:
          if (matchedShift) {
            handleOpenShiftInSchedule(matchedShift);
            return;
          }
          if (n.targetTab === 'account') {
            handleOpenAccountSection('my-shifts');
            return;
          }
          setActiveTab(n.targetTab || 'schedule');
      }
    },
    [
      effectiveUser,
      handleMarkNotificationsRead,
      handleOpenAccountSection,
      handleOpenShiftInSchedule,
      isNotificationAboutSelf,
      shifts,
    ],
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#FCFCFA] text-[#111111] pb-20 md:pb-0">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex min-h-24 sm:min-h-28 py-2 max-w-7xl items-center justify-between gap-4 md:gap-8 px-4 sm:px-6">
          {/* Zone 1: Official Bridge the Gap in Laos Volunteer Logo */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left focus-visible:outline-2 focus-visible:outline-[#FB5A0A] rounded-lg"
            aria-label={
              lang === 'lo'
                ? 'ໜ້າຫຼັກ ອາສາສະໝັກ Bridge the Gap ໃນລາວ'
                : 'Bridge the Gap in Laos Volunteer'
            }
            title="Bridge the Gap in Laos Volunteer"
          >
            <img
              src="./assets/aistudio/WhatsApp_Image_2026-11-27_at_17.37.42_a76e6123.jpeg"
              alt="Bridge the Gap in Laos Volunteer"
              className="h-20 sm:h-24 w-auto object-contain"
            />
          </button>

          {/* Zone 2: 5 concise single-line nav links on desktop */}
          <nav
            aria-label={lang === 'lo' ? 'ເມນູຫຼັກ' : 'Primary navigation'}
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              if (item.id === 'account' && currentUser) {
                return (
                  <div
                    key={item.id}
                    className="relative flex items-center gap-2 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                        isActive
                          ? 'border-[#FB5A0A] text-[#111111] font-semibold'
                          : 'border-transparent text-neutral-600 hover:text-[#111111]'
                      }`}
                    >
                      {item.label}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setNotifMenuOpen((v) => !v);
                        refreshNotifications();
                      }}
                      className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                        notifMenuOpen
                          ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                          : 'border-neutral-200 bg-white text-[#111111] hover:bg-[#FCFCFA] hover:border-[#FB5A0A]/50'
                      }`}
                      aria-label={copy.common.notificationsTitle}
                      aria-expanded={notifMenuOpen}
                      title={copy.common.notificationsTitle}
                    >
                      <Bell className="h-4 w-4" />
                      {visibleUnreadCount > 0 && (
                        <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#FB5A0A] px-1 text-[10px] font-bold text-white font-mono-tabular shadow-xs">
                          {visibleUnreadCount > 99
                            ? '99+'
                            : visibleUnreadCount}
                        </span>
                      )}
                    </button>
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'border-[#FB5A0A] text-[#111111] font-semibold'
                      : 'border-transparent text-neutral-600 hover:text-[#111111]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Language Switcher (EN | ລາວ) + Reload Data + Mobile Bell + Settings */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              className="inline-flex items-center rounded-lg bg-neutral-100 p-0.5 border border-neutral-200"
              role="group"
              aria-label={lang === 'lo' ? 'ປ່ຽນພາສາ' : 'Language toggle'}
            >
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  lang === 'en'
                    ? 'bg-white text-[#111111] shadow-xs ring-1 ring-neutral-200'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('lo')}
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  lang === 'lo'
                    ? 'bg-white text-[#111111] shadow-xs ring-1 ring-neutral-200'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                ລາວ
              </button>
            </div>

            {/* Admin Role View Switcher (Admin Only) */}
            {isActualAdmin && (
              <div ref={roleMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setRoleMenuOpen((v) => !v)}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                    isRolePreview
                      ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A] hover:bg-[#FB5A0A]/15'
                      : 'border-neutral-200 bg-white text-[#111111] hover:bg-[#FCFCFA] hover:border-[#FB5A0A]/50'
                  }`}
                  aria-haspopup="menu"
                  aria-expanded={roleMenuOpen}
                  title={
                    lang === 'lo'
                      ? 'ປ່ຽນມຸມມອງບົດບາດ (Admin / ຜູ້ນຳ / ຜູ້ໃຊ້)'
                      : 'Switch role view (Admin / Leader / User)'
                  }
                >
                  <Eye className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                  <span className="hidden sm:inline whitespace-nowrap">
                    {adminViewRole === 'admin'
                      ? lang === 'lo'
                        ? 'ມຸມມອງ: Admin'
                        : 'View: Admin'
                      : adminViewRole === 'leader'
                        ? lang === 'lo'
                          ? 'ມຸມມອງ: ຜູ້ນຳ'
                          : 'View: Leader'
                        : lang === 'lo'
                          ? 'ມຸມມອງ: ຜູ້ໃຊ້'
                          : 'View: User'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-70 shrink-0" />
                </button>

                {roleMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-2 w-72 rounded-2xl border border-neutral-200 bg-white shadow-xl z-50 overflow-hidden"
                  >
                    <div className="border-b border-neutral-200 bg-[#FCFCFA] px-3.5 py-2.5">
                      <p className="text-xs font-bold text-[#111111]">
                        {lang === 'lo' ? 'ສະຫຼັບມຸມມອງແອັບ' : 'Switch Role View'}
                      </p>
                      <p className="text-[11px] text-neutral-600">
                        {lang === 'lo'
                          ? 'ເບິ່ງໜ້າຈໍແອັບຄືກັບທີ່ແຕ່ລະບົດບາດເຫັນ'
                          : 'Preview the app exactly as each role sees it'}
                      </p>
                    </div>
                    <div className="p-1.5 space-y-1">
                      {(
                        [
                          {
                            id: 'admin' as AdminPreviewRole,
                            icon: ShieldCheck,
                            title: lang === 'lo' ? 'ມຸມມອງ Admin' : 'Admin View',
                            desc:
                              lang === 'lo'
                                ? 'ສິດເຕັມ: ອະນຸມັດ, ໃບຢັ້ງຢືນທັງໝົດ ແລະ ການຕັ້ງຄ່າ'
                                : 'Full controls, all approvals, certificates & settings',
                          },
                          {
                            id: 'leader' as AdminPreviewRole,
                            icon: UserCheck,
                            title: lang === 'lo' ? 'ມຸມມອງຜູ້ນຳ (Leader)' : 'Leader View',
                            desc:
                              lang === 'lo'
                                ? 'ເຫັນສະເພາະຮອບທີ່ເປັນຜູ້ນຳ, ກວດສອບອາສາ ແລະ ແກ້ໄຂຄູ່ມື'
                                : 'Led shifts only, verify completion & edit guidelines',
                          },
                          {
                            id: 'user' as AdminPreviewRole,
                            icon: UserIcon,
                            title: lang === 'lo' ? 'ມຸມມອງຜູ້ໃຊ້ (User)' : 'User View',
                            desc:
                              lang === 'lo'
                                ? 'ມຸມມອງອາສາສະໝັກທົ່ວໄປ: ຈອງຮອບ, ຮອບຂອງຂ້ອຍ & ໃບຢັ້ງຢືນ'
                                : 'Standard volunteer view: join shifts, my shifts & certificate',
                          },
                        ] as const
                      ).map((opt) => {
                        const Icon = opt.icon;
                        const active = adminViewRole === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            onClick={() => {
                              setAdminViewRole(opt.id);
                              if (opt.id !== 'leader') {
                                setPreviewLeaderName('');
                              }
                              setRoleMenuOpen(false);
                            }}
                            className={`w-full flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                              active
                                ? 'bg-[#FB5A0A]/10 text-[#111111]'
                                : 'hover:bg-[#FCFCFA] text-neutral-700'
                            }`}
                          >
                            <Icon
                              className={`mt-0.5 h-4 w-4 shrink-0 ${
                                active ? 'text-[#FB5A0A]' : 'text-neutral-500'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-xs font-bold ${
                                    active ? 'text-[#FB5A0A]' : 'text-[#111111]'
                                  }`}
                                >
                                  {opt.title}
                                </span>
                                {active && (
                                  <Check className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] leading-snug text-neutral-600">
                                {opt.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Explicit Reload Data button with confirmation popup (Admin Only) */}
            {effectiveUser?.preferredRole === 'Admin' && (
              <button
                type="button"
                onClick={() => setReloadConfirmOpen(true)}
                disabled={reloading}
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                  hasUnsavedChanges
                    ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#111111] hover:bg-[#FB5A0A]/20'
                    : 'border-neutral-200 bg-white text-[#111111] hover:bg-[#FCFCFA] hover:border-neutral-300'
                }`}
                title={copy.common.reloadBtn}
                aria-label={copy.common.reloadBtn}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[#FB5A0A] ${reloading ? 'animate-spin' : ''}`}
                />
                <span className="hidden lg:inline">
                  {reloading ? copy.common.reloading : copy.common.reloadBtn}
                </span>
              </button>
            )}

            {currentUser && (
              <div className="relative md:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setNotifMenuOpen((v) => !v);
                    refreshNotifications();
                  }}
                  className={`relative min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border transition-colors ${
                    notifMenuOpen
                      ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                      : 'border-neutral-200 bg-white text-[#111111] hover:bg-[#FCFCFA]'
                  }`}
                  aria-label={copy.common.notificationsTitle}
                  aria-expanded={notifMenuOpen}
                  title={copy.common.notificationsTitle}
                >
                  <Bell className="h-4 w-4" />
                  {visibleUnreadCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#FB5A0A] px-1 text-[10px] font-bold text-white font-mono-tabular shadow-xs">
                      {visibleUnreadCount > 99
                        ? '99+'
                        : visibleUnreadCount}
                    </span>
                  )}
                </button>
              </div>
            )}

            {currentUser && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-neutral-200 bg-white text-[#111111] hover:bg-[#FCFCFA] hover:border-[#FB5A0A]/50"
                aria-label={
                  lang === 'lo'
                    ? 'ຕັ້ງຄ່າບັນຊີ ແລະ ອອກຈາກລະບົບ'
                    : 'Account Settings & Log Out'
                }
                title={
                  lang === 'lo'
                    ? 'ຕັ້ງຄ່າບັນຊີ ແລະ ອອກຈາກລະບົບ'
                    : 'Account Settings & Log Out'
                }
              >
                <Settings className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Admin Role Preview Banner */}
      {isRolePreview && effectiveUser && (
        <div
          role="status"
          className="border-b border-[#FB5A0A]/40 bg-[#111111] text-white"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#FB5A0A]/20 px-2 py-0.5 font-bold text-[#FB5A0A]">
                <Eye className="h-3.5 w-3.5" />
                {lang === 'lo' ? 'ໂໝດຈຳລອງມຸມມອງ' : 'Preview Mode'}
              </span>
              <span className="font-medium text-neutral-100">
                {adminViewRole === 'leader'
                  ? lang === 'lo'
                    ? `ກຳລັງເບິ່ງໃນມຸມມອງ ຜູ້ນຳອາສາ (${effectiveUser.nickname?.trim() || effectiveUser.fullName})`
                    : `Viewing as Volunteer Lead (${effectiveUser.nickname?.trim() || effectiveUser.fullName})`
                  : lang === 'lo'
                    ? 'ກຳລັງເບິ່ງໃນມຸມມອງ ຜູ້ໃຊ້ / ອາສາສະໝັກທົ່ວໄປ'
                    : 'Viewing as Volunteer (User View)'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {adminViewRole === 'leader' && previewLeaderOptions.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-300">
                  <span className="hidden sm:inline">
                    {lang === 'lo' ? 'ຜູ້ນຳຮອບ:' : 'Shift Lead:'}
                  </span>
                  <select
                    value={previewLeaderName}
                    onChange={(e) => setPreviewLeaderName(e.target.value)}
                    aria-label={
                      lang === 'lo' ? 'ເລືອກຜູ້ນຳຮອບທີ່ຈະຈຳລອງ' : 'Choose shift lead to preview'
                    }
                    className="rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white focus:border-[#FB5A0A] focus:outline-none"
                  >
                    <option value="">
                      {lang === 'lo'
                        ? `ບັນຊີຂອງຂ້ອຍ (${currentUser?.nickname?.trim() || currentUser?.fullName.split(' ')[0] || 'Admin'})`
                        : `My Account (${currentUser?.nickname?.trim() || currentUser?.fullName.split(' ')[0] || 'Admin'})`}
                    </option>
                    {previewLeaderOptions.map((opt) => (
                      <option key={opt.name} value={opt.name}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div
                className="inline-flex items-center rounded-lg border border-neutral-700 bg-neutral-900 p-0.5 text-[11px]"
                role="group"
                aria-label={lang === 'lo' ? 'ສະຫຼັບມຸມມອງ' : 'Quick role switch'}
              >
                <button
                  type="button"
                  onClick={() => setAdminViewRole('leader')}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    adminViewRole === 'leader'
                      ? 'bg-white text-[#111111]'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  {lang === 'lo' ? 'ຜູ້ນຳ' : 'Leader'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminViewRole('user');
                    setPreviewLeaderName('');
                  }}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    adminViewRole === 'user'
                      ? 'bg-white text-[#111111]'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  {lang === 'lo' ? 'ຜູ້ໃຊ້' : 'User'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setAdminViewRole('admin');
                  setPreviewLeaderName('');
                }}
                className="rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3 py-1.5 text-xs font-bold text-white transition-colors whitespace-nowrap"
              >
                {lang === 'lo' ? 'ກັບໄປມຸມມອງ Admin' : 'Back to Admin'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 sm:py-8">
        {loading && shifts.length === 0 ? (
          <div className="space-y-4">
            <div className="h-48 rounded-2xl bg-white border border-neutral-200 animate-pulse" />
            <div className="h-64 rounded-2xl bg-white border border-neutral-200 animate-pulse" />
          </div>
        ) : loadError ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <h1 className="text-lg font-bold text-[#111111]">
              Bridge the Gap in Laos Volunteer
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              This page is on vacation — check our{' '}
              <a
                href="https://www.facebook.com/bridgethegapinlaos"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#FB5A0A] underline hover:text-[#E04D05]"
              >
                Facebook
              </a>{' '}
              to catch up.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href="https://www.facebook.com/bridgethegapinlaos"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
              >
                Visit Facebook
              </a>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Reload Page
              </button>
            </div>
          </div>
        ) : (
          <>
            {isFirebaseReady() &&
              effectiveUser?.preferredRole === 'Admin' &&
              (!firebaseUser || !cloudHasLiveShifts) && (
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50/80 px-4 py-3 text-xs">
                  <p className="text-slate-700 font-medium">
                    {!firebaseUser
                      ? lang === 'lo'
                        ? 'ເຂົ້າລະບົບດ້ວຍ Google (mailokhamsay@gmail.com) ເພື່ອໃຫ້ຮອບອາສາໃໝ່ທີ່ທ່ານເພີ່ມ ອັບເດດສົດໃຫ້ທຸກຄົນໃນເວັບສາທາລະນະທັນທີ.'
                        : 'Sign in with Google (mailokhamsay@gmail.com) so newly added schedules and edits publish live to everyone on the public web app.'
                      : lang === 'lo'
                        ? 'ກົດປຸ່ມເພື່ອເຜີຍແຜ່ຕາຕະລາງປັດຈຸບັນຂຶ້ນລະບົບສົດ ໃຫ້ທຸກອຸປະກອນເຫັນຮອບອາສາໃໝ່ທັນທີ.'
                        : 'Publish the current schedule to live cloud sync so all visitors and mobile devices see updates immediately.'}
                  </p>
                  <button
                    type="button"
                    onClick={handleConnectLiveCloud}
                    disabled={publishingCloud}
                    className="min-h-[36px] rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-60"
                  >
                    {publishingCloud
                      ? lang === 'lo'
                        ? 'ກຳລັງເຊື່ອມຕໍ່...'
                        : 'Syncing...'
                      : !firebaseUser
                        ? lang === 'lo'
                          ? 'ເຊື່ອມຕໍ່ Google ເພື່ອອັບເດດສົດ'
                          : 'Connect Google for Live Updates'
                        : lang === 'lo'
                          ? 'ເຜີຍແຜ່ຕາຕະລາງສົດ'
                          : 'Publish Live Schedule'}
                  </button>
                </div>
              )}

            {activeTab === 'overview' && (
              <OverviewTab
                lang={lang}
                shifts={shifts}
                certificateRecords={certificateRecords}
                currentUser={effectiveUser}
                directoryLeaders={directory?.leaders}
                followedShiftIds={followedShiftIds}
                onToggleFollowShift={handleToggleFollowShift}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onOpenShiftInSchedule={handleOpenShiftInSchedule}
                onUpdateShiftStatus={handleUpdateStatus}
                onEditShift={(shift) => {
                  setEditingShift(shift);
                  setDefaultShiftDate(undefined);
                  setDefaultShiftPrep(false);
                  setDefaultShiftCategory(shift.category);
                  setAdminShiftModalOpen(true);
                }}
                onOpenCreateCalendarShift={(defaultDate, isPrepWindow) => {
                  setEditingShift(null);
                  setDefaultShiftDate(defaultDate);
                  setDefaultShiftPrep(Boolean(isPrepWindow));
                  setDefaultShiftCategory('activity');
                  setAdminShiftModalOpen(true);
                }}
                onDeleteCalendarShift={handleDeleteCalendarShift}
                onRemoveCalendarDate={handleRemoveCalendarDate}
              />
            )}

            {activeTab === 'schedule' && (
              <ScheduleTab
                lang={lang}
                shifts={scheduleDisplayShifts}
                currentUser={effectiveUser}
                directoryLeaders={directory?.leaders}
                followedShiftIds={followedShiftIds}
                onToggleFollowShift={handleToggleFollowShift}
                focusedShift={focusedScheduleShift}
                onClearFocusedShift={() => setFocusedScheduleShift(null)}
                onJoinShift={handleJoinShift}
                onLeaveShift={handleLeaveShift}
                onUpdateStatus={handleUpdateStatus}
                onAddIdea={handleAddIdea}
                onDecideApproval={handleDecideShiftApproval}
                onDecideCancelRequest={handleDecideCancelRequest}
                onConfirmMyCompletion={handleConfirmShiftCompletion}
                onVerifyCompletion={handleVerifyParticipantCompletion}
                onConfirmAllShift={handleConfirmAllShift}
                onOpenCreateShift={(defaultCat?: ShiftCategory) => {
                  setEditingShift(null);
                  setDefaultShiftDate(undefined);
                  setDefaultShiftPrep(false);
                  setDefaultShiftCategory(defaultCat || 'activity');
                  setAdminShiftModalOpen(true);
                }}
                onOpenEditShift={(shift) => {
                  setEditingShift(shift);
                  setDefaultShiftDate(undefined);
                  setDefaultShiftPrep(false);
                  setDefaultShiftCategory(shift.category);
                  setAdminShiftModalOpen(true);
                }}
                onPromptLogin={() => setActiveTab('account')}
                onOpenPeerProfile={currentUser ? handleOpenPeerProfile : undefined}
              />
            )}

            {activeTab === 'guidelines' && (
              <GuidelinesTab
                lang={lang}
                currentUser={effectiveUser}
                guidelines={guidelines}
                directory={directory}
                workspaceToken={workspaceToken}
                onSaveGuidelines={handleSaveGuidelines}
                onSaveDirectory={handleSaveDirectory}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}

            {activeTab === 'support' && (
              <SupportTab
                lang={lang}
                shifts={shifts}
                currentUser={effectiveUser}
                directory={directory}
                onSaveDirectory={handleSaveDirectory}
                onOpenShiftInSchedule={handleOpenShiftInSchedule}
                onOpenPeerProfile={currentUser ? handleOpenPeerProfile : undefined}
              />
            )}

            {activeTab === 'account' && (
              <AccountTab
                lang={lang}
                currentUser={effectiveUser}
                shifts={shifts}
                directoryLeaders={directory?.leaders}
                certificateRecords={certificateRecords}
                notifications={notifications}
                realtimeSyncTick={realtimeSyncTick}
                appsScriptUrl={config.webAppUrl || undefined}
                onAuthSuccess={handleAuthSuccess}
                onSignOut={handleSignOut}
                onCancelShift={handleLeaveShift}
                onDecideApproval={handleDecideShiftApproval}
                onDecideCancelRequest={handleDecideCancelRequest}
                onConfirmMyCompletion={handleConfirmShiftCompletion}
                onVerifyCompletion={handleVerifyParticipantCompletion}
                onEditShift={(shift) => {
                  setEditingShift(shift);
                  setDefaultShiftDate(undefined);
                  setDefaultShiftPrep(false);
                  setDefaultShiftCategory(shift.category);
                  setAdminShiftModalOpen(true);
                }}
                onShiftSaved={(updated) => {
                  replaceShiftInState(updated);
                  setRealtimeSyncTick((t) => t + 1);
                  refreshNotifications();
                  void fetchSchedule({ silent: true });
                }}
                onSaveCertificateDetails={handleSaveCertificateDetails}
                onVerifyCertificate={handleVerifyCertificate}
                onLeaderVerifyCertificate={handleLeaderVerifyCertificate}
                onRequestEarlyCertificate={handleRequestEarlyCertificate}
                onDirectoryUpdated={setDirectory}
                onUsersCascadeDeleted={({
                  shifts: nextShifts,
                  directory: nextDirectory,
                  certificateRecords: nextCerts,
                }) => {
                  if (nextShifts) setShifts(nextShifts);
                  if (nextDirectory) setDirectory(nextDirectory);
                  if (nextCerts) setCertificateRecords(nextCerts);
                  setRealtimeSyncTick((t) => t + 1);
                  refreshNotifications();
                  void fetchSchedule({ silent: true });
                }}
                onNavigateSchedule={() => setActiveTab('schedule')}
                onOpenShiftInSchedule={handleOpenShiftInSchedule}
                onOpenSettings={(editProfile?: boolean) => {
                  setSettingsEditProfile(Boolean(editProfile));
                  setSettingsOpen(true);
                }}
                onOpenPeerProfile={currentUser ? handleOpenPeerProfile : undefined}
                focusTarget={accountFocusTarget}
                onDirtyChange={handleDirtyChange}
                onPushUndo={pushUndoAction}
                onRestoreShiftsState={(restored) => {
                  setShifts(restored);
                  refreshNotifications();
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="hidden md:block border-t border-neutral-200 bg-white mt-12">
        <div className="mx-auto max-w-7xl px-6 py-5 flex items-center justify-between text-xs text-neutral-600">
          <span>{copy.common.footerText}</span>
          {currentUser && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="font-semibold text-[#FB5A0A] hover:text-[#E04D05]"
            >
              {copy.common.settingsLink}
            </button>
          )}
        </div>
      </footer>

      {/* Compact Floating Popup Chatbot (Hidden by default) */}
      <SupportChatbot lang={lang} />

      {/* Lightweight Volunteer Community Chat Drawer (Avatar + Nickname Only) */}
      <CommunityChatDrawer
        lang={lang}
        currentUser={currentUser}
        effectiveUser={effectiveUser}
        onPromptLogin={() => setActiveTab('account')}
        onOpenPeerProfile={currentUser ? handleOpenPeerProfile : undefined}
      />

      {/* Floating Undo Toast */}
      {(undoToast || undoFeedback) && (
        <div
          className="fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto z-50 flex justify-end pointer-events-none"
          role="status"
          aria-live="polite"
        >
          {undoToast ? (
            <div className="pointer-events-auto flex items-center gap-3 rounded-xl bg-[#111111] text-white shadow-2xl border border-neutral-800 px-4 py-3 max-w-md w-full md:w-auto">
              <span className="text-xs sm:text-sm font-medium leading-snug flex-1">
                {undoToast.label}
              </span>
              <button
                type="button"
                disabled={undoBusy}
                onClick={handleExecuteUndo}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3 py-1.5 text-xs font-bold text-white transition-colors shrink-0 disabled:opacity-60"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${undoBusy ? 'animate-spin' : ''}`} />
                {copy.common.undoBtn}
              </button>
              <button
                type="button"
                onClick={clearUndoToast}
                className="p-1 text-neutral-400 hover:text-white rounded-md shrink-0"
                aria-label={copy.common.dismiss}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-[#111111] text-white shadow-xl border border-neutral-800 px-4 py-2.5 text-xs font-medium">
              <span>{undoFeedback}</span>
            </div>
          )}
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label={lang === 'lo' ? 'ເມນູດ້ານລຸ່ມ' : 'Mobile bottom navigation'}
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-neutral-200 bg-white/95 backdrop-blur-md md:hidden h-16"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center min-h-[44px] px-1 transition-colors ${
                isActive ? 'text-[#FB5A0A]' : 'text-neutral-600'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="mt-1 text-[10px] font-medium truncate max-w-full">
                {item.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>

      <SettingsModal
        open={Boolean(currentUser) && settingsOpen}
        initialEditProfile={settingsEditProfile}
        lang={lang}
        currentUser={effectiveUser}
        config={config}
        shifts={shifts}
        workspaceUser={workspaceUser}
        workspaceToken={workspaceToken}
        isRolePreview={isRolePreview}
        onExitRolePreview={() => {
          setAdminViewRole('admin');
          setPreviewLeaderName('');
        }}
        onAdminSessionLinked={handleAuthSuccess}
        onSaveConfig={handleSaveConfig}
        onFetchAppsScript={() => fetchSchedule(true)}
        onSignOut={async () => {
          setSettingsOpen(false);
          setSettingsEditProfile(false);
          await handleSignOut();
        }}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsEditProfile(false);
        }}
      />

      <PeerProfileModal
        open={Boolean(currentUser) && peerProfileOpen}
        loading={peerProfileLoading}
        profile={peerProfileData}
        error={peerProfileError}
        lang={lang}
        effectiveUser={effectiveUser}
        onClose={() => {
          peerProfileReqIdRef.current += 1;
          setPeerProfileOpen(false);
          setPeerProfileLoading(false);
          setPeerProfileError(null);
        }}
        onEditOwnProfile={() => {
          setSettingsEditProfile(true);
          setSettingsOpen(true);
        }}
        onManageInAccount={() => {
          setActiveTab('account');
        }}
      />

      <AdminShiftModal
        open={adminShiftModalOpen}
        lang={lang}
        shift={
          editingShift
            ? shifts.find((s) => s.id === editingShift.id) || editingShift
            : null
        }
        shifts={shifts}
        defaultDate={defaultShiftDate}
        defaultIsPrepWindow={defaultShiftPrep}
        defaultCategory={defaultShiftCategory}
        isAdmin={effectiveUser?.preferredRole === 'Admin'}
        onDirtyChange={handleDirtyChange}
        onSaved={(updated, prevSnapshot) => {
          replaceShiftInState(updated);
          if (!prevSnapshot) {
            setFocusedScheduleShift({
              id: updated.id,
              date: updated.date,
              category: updated.category,
            });
          }
          refreshNotifications();
          const itemLabel =
            updated.category === 'online'
              ? updated.activities[0] || updated.timeRange
              : `${updated.date} (${updated.timeRange})`;
          if (prevSnapshot) {
            pushUndoAction(
              lang === 'lo'
                ? updated.category === 'online'
                  ? `ແກ້ໄຂໜ້າວຽກອອນລາຍ "${itemLabel}" ແລ້ວ`
                  : `ແກ້ໄຂຮອບອາສາ ${itemLabel} ແລ້ວ`
                : updated.category === 'online'
                  ? `Updated online task "${itemLabel}"`
                  : `Updated shift ${itemLabel}`,
              async () => {
                const restored = await apiService.adminRestoreShifts([prevSnapshot]);
                setShifts(restored);
                refreshNotifications();
              },
            );
          } else {
            pushUndoAction(
              lang === 'lo'
                ? updated.category === 'online'
                  ? `ສ້າງໜ້າວຽກອອນລາຍ "${itemLabel}" ແລ້ວ`
                  : `ສ້າງຮອບອາສາ ${itemLabel} ແລ້ວ`
                : updated.category === 'online'
                  ? `Created online task "${itemLabel}"`
                  : `Created shift ${itemLabel}`,
              async () => {
                await apiService.adminDeleteShift(updated.id);
                handleShiftDeleted(updated.id);
                refreshNotifications();
              },
            );
          }
        }}
        onDeleted={(deletedId, deletedSnapshot) => {
          handleShiftDeleted(deletedId);
          refreshNotifications();
          if (deletedSnapshot) {
            const deletedLabel =
              deletedSnapshot.category === 'online'
                ? deletedSnapshot.activities[0] || deletedSnapshot.timeRange
                : `${deletedSnapshot.date} (${deletedSnapshot.timeRange})`;
            pushUndoAction(
              lang === 'lo'
                ? deletedSnapshot.category === 'online'
                  ? `ລຶບໜ້າວຽກອອນລາຍ "${deletedLabel}" ແລ້ວ`
                  : `ລຶບຮອບອາສາ ${deletedLabel} ແລ້ວ`
                : deletedSnapshot.category === 'online'
                  ? `Deleted online task "${deletedLabel}"`
                  : `Deleted shift ${deletedLabel}`,
              async () => {
                const restored = await apiService.adminRestoreShifts([
                  deletedSnapshot,
                ]);
                setShifts(restored);
                refreshNotifications();
              },
            );
          }
        }}
        onClose={() => {
          handleDirtyChange('admin-shift-modal', false);
          setAdminShiftModalOpen(false);
        }}
      />

      {/* Slide-out Actionable Notification Center Drawer */}
      {currentUser && effectiveUser && (
        <NotificationCenterDrawer
          open={notifMenuOpen}
          onClose={() => setNotifMenuOpen(false)}
          lang={lang}
          currentUser={currentUser}
          effectiveUser={effectiveUser}
          notifications={visibleNotifications}
          unreadCount={visibleUnreadCount}
          leaders={directory?.leaders}
          projectWindow={projectNotifWindow}
          onMarkAllRead={() => handleMarkNotificationsRead()}
          onNotificationClick={handleNotificationClick}
          onQuickJump={(section) => {
            setNotifMenuOpen(false);
            handleOpenAccountSection(section);
          }}
          onOpenPeerProfile={(target) => {
            setNotifMenuOpen(false);
            void handleOpenPeerProfile(target);
          }}
        />
      )}

      {/* Explicit Reload Data Confirmation Modal */}
      <ConfirmDialog
        open={reloadConfirmOpen}
        lang={lang}
        title={copy.common.reloadConfirmTitle}
        description={
          hasUnsavedChanges
            ? copy.common.reloadUnsavedWarning
            : copy.common.reloadConfirmDesc
        }
        tone={hasUnsavedChanges ? 'danger' : 'primary'}
        confirmLabel={copy.common.reloadConfirmBtn}
        loading={reloading}
        onConfirm={handleConfirmReload}
        onCancel={() => setReloadConfirmOpen(false)}
      />
    </div>
  );
}

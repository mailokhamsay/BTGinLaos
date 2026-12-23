import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Edit3,
  Globe,
  History,
  KeyRound,
  Lock,
  MessageCircle,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  AccountFocusSection,
  AccountFocusTarget,
  CertificateType,
  CertificateVerificationRecord,
  LeaderContact,
  ParticipationMode,
  PeerProfileTarget,
  RegistrationDeskType,
  ShiftNotification,
  ShiftParticipant,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  UILanguage,
  VolunteerCertificateSummary,
  VolunteerLeadGrant,
  VolunteerRole,
  VolunteerUser,
} from '../types/volunteer.ts';
import {
  apiService,
  type SupportDirectoryState,
} from '../services/apiService.ts';
import { isMainAdminEmail, MAIN_ADMIN_EMAIL } from '../firebase.ts';
import { UI_COPY } from '../data/translations.ts';
import {
  aggregateVolunteerCertificates,
  buildEmergencyLeadWhatsAppLink,
  buildShiftLeadAndAdminWhatsAppLinks,
  buildVolunteerLeaderOnboardingWhatsAppPayload,
  formatCycleLabel,
  formatDateTimeWithYear,
  formatDateWithYear,
  getAvailableCycles,
  getAvailableYears,
  getCertificateTypeLabel,
  getDisplayName,
  getModeLabel,
  getParticipantApprovalStatus,
  getProjectCertificateReleaseStatus,
  getRegistrationDeskLabel,
  getRoleLabel,
  getShiftActivitiesText,
  getShiftCapacityState,
  getShiftCycleKey,
  getShiftPlanTimingMeta,
  getShiftYear,
  getSpokenLangLabel,
  getStatusLabel,
  isExemptFromShiftLimit,
  isLeadOrAdminRole,
  isShiftWithin72Hours,
  isShiftWithinOneWeek,
  normalizeCertificateNameKey,
  resolveLeaderDisplayName,
  screenDuplicateParticipantsClient,
  stableCertificateId,
} from '../utils/shiftHelpers.ts';
import { AccountAuthView } from './AccountAuthView.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { CancelShiftRequestModal } from './CancelShiftRequestModal.tsx';
import { CertificateModal } from './CertificateModal.tsx';
import {
  CertificateWhatsAppPromptModal,
  type CertificateWhatsAppTarget,
} from './CertificateWhatsAppPromptModal.tsx';
import { ProfileAvatar } from './ProfileAvatar.tsx';
import { useOverflowQueueCollapse } from '../hooks/useOverflowQueueCollapse.ts';

const ADMIN_SECTIONS_STORAGE_KEY = 'btg_admin_collapsible_sections_v1';

interface AdminSectionVisibility {
  authorizedLeaders: boolean;
  dailyConfirmationQueue: boolean;
  customCertificateForm: boolean;
}

const DEFAULT_ADMIN_SECTION_VISIBILITY: AdminSectionVisibility = {
  authorizedLeaders: false,
  dailyConfirmationQueue: false,
  customCertificateForm: false,
};

function readAdminSectionVisibility(): AdminSectionVisibility {
  try {
    const raw = window.localStorage.getItem(ADMIN_SECTIONS_STORAGE_KEY);
    if (!raw) return DEFAULT_ADMIN_SECTION_VISIBILITY;
    const parsed = JSON.parse(raw) as Partial<AdminSectionVisibility>;
    return {
      authorizedLeaders: Boolean(parsed.authorizedLeaders),
      dailyConfirmationQueue: Boolean(parsed.dailyConfirmationQueue),
      customCertificateForm: Boolean(parsed.customCertificateForm),
    };
  } catch {
    return DEFAULT_ADMIN_SECTION_VISIBILITY;
  }
}

interface AccountTabProps {
  lang: UILanguage;
  currentUser: VolunteerUser | null;
  shifts: ShiftSlot[];
  directoryLeaders?: LeaderContact[];
  certificateRecords: CertificateVerificationRecord[];
  notifications?: ShiftNotification[];
  realtimeSyncTick?: number;
  appsScriptUrl?: string;
  onAuthSuccess: (
    user: VolunteerUser,
    directory?: SupportDirectoryState,
  ) => void;
  onSignOut: () => void;
  onCancelShift: (
    shift: ShiftSlot,
    options?: {
      reason?: string;
      coverVolunteer?: string;
      withdrawCancelRequest?: boolean;
    },
  ) => Promise<{
    pendingCancelApproval?: boolean;
    withdrewCancelRequest?: boolean;
  } | void>;
  onDecideApproval?: (
    shift: ShiftSlot,
    participantId: string,
    decision: 'approve' | 'decline',
  ) => Promise<void>;
  onDecideCancelRequest?: (
    shift: ShiftSlot,
    participantId: string,
    decision: 'approve' | 'decline',
    note?: string,
  ) => Promise<void>;
  onConfirmMyCompletion?: (
    shift: ShiftSlot,
    completed: boolean,
    note?: string,
  ) => Promise<void>;
  onVerifyCompletion?: (
    shift: ShiftSlot,
    participantId: string,
    decision: 'verify' | 'decline' | 'mark_no_show',
    note?: string,
  ) => Promise<void>;
  onEditShift?: (shift: ShiftSlot) => void;
  onShiftSaved: (updated: ShiftSlot) => void;
  onSaveCertificateDetails?: (payload: {
    fullName: string;
    certificateType?: CertificateType;
    periodLabel?: string;
    note?: string;
    leaderVerificationNote?: string;
    source?: 'shift' | 'manual';
  }) => Promise<void>;
  onVerifyCertificate: (payload: {
    fullName: string;
    certificateType: CertificateType;
    periodLabel?: string;
    verified: boolean;
    note?: string;
    source?: 'shift' | 'manual';
  }) => Promise<void>;
  onLeaderVerifyCertificate?: (payload: {
    fullName: string;
    leaderVerified: boolean;
    note?: string;
    periodLabel?: string;
    certificateType?: CertificateType;
  }) => Promise<void>;
  onRequestEarlyCertificate?: (payload?: {
    note?: string;
    periodLabel?: string;
  }) => Promise<void>;
  onDirectoryUpdated?: (directory: SupportDirectoryState) => void;
  onUsersCascadeDeleted?: (payload: {
    shifts?: ShiftSlot[];
    directory?: SupportDirectoryState;
    certificateRecords?: CertificateVerificationRecord[];
  }) => void;
  onNavigateSchedule: () => void;
  onOpenShiftInSchedule?: (shift: ShiftSlot) => void;
  onOpenSettings?: (editProfile?: boolean) => void;
  onOpenPeerProfile?: (target: PeerProfileTarget) => void;
  focusTarget?: AccountFocusTarget | null;
  onDirtyChange?: (sourceKey: string, isDirty: boolean) => void;
  onPushUndo?: (label: string, undo: () => Promise<void>) => void;
  onRestoreShiftsState?: (restored: ShiftSlot[]) => void;
}

export const AccountTab: React.FC<AccountTabProps> = ({
  lang,
  currentUser,
  shifts,
  directoryLeaders = [],
  certificateRecords,
  notifications = [],
  realtimeSyncTick = 0,
  appsScriptUrl,
  onAuthSuccess,
  onSignOut,
  onCancelShift,
  onDecideApproval,
  onDecideCancelRequest,
  onConfirmMyCompletion,
  onVerifyCompletion,
  onEditShift,
  onShiftSaved,
  onSaveCertificateDetails,
  onVerifyCertificate,
  onLeaderVerifyCertificate,
  onRequestEarlyCertificate,
  onDirectoryUpdated,
  onUsersCascadeDeleted,
  onNavigateSchedule,
  onOpenShiftInSchedule,
  onOpenSettings,
  onOpenPeerProfile,
  focusTarget,
  onDirtyChange,
  onPushUndo,
  onRestoreShiftsState,
}) => {
  const copy = UI_COPY[lang];
  const isLo = lang === 'lo';

  const [leadCodeConfigured, setLeadCodeConfigured] = useState(false);
  const [resetCodeConfigured, setResetCodeConfigured] = useState(false);
  const [hasEnvResetCode, setHasEnvResetCode] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastShiftAlert, setLastShiftAlert] = useState<{
    action: 'joined' | 'canceled';
    shift: ShiftSlot;
    pendingAdminApproval?: boolean;
  } | null>(null);

  // Admin / Lead reset code, Volunteer Leader grants & recorded users state
  const [adminNewResetCode, setAdminNewResetCode] = useState('');
  const [recordedUsers, setRecordedUsers] = useState<VolunteerUser[]>(() =>
    currentUser ? [currentUser] : [],
  );
  const [showRecordedUsers, setShowRecordedUsers] = useState<boolean>(() =>
    Boolean(currentUser && isLeadOrAdminRole(currentUser.preferredRole)),
  );
  const [confirmDeleteAllUsersOpen, setConfirmDeleteAllUsersOpen] =
    useState(false);
  const [deletingAllUsers, setDeletingAllUsers] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] =
    useState<VolunteerUser | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(
    null,
  );
  const [leadGrants, setLeadGrants] = useState<VolunteerLeadGrant[]>([]);
  const [adminSectionsOpen, setAdminSectionsOpen] =
    useState<AdminSectionVisibility>(() => readAdminSectionVisibility());
  const toggleAdminSection = (key: keyof AdminSectionVisibility) => {
    setAdminSectionsOpen((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(
          ADMIN_SECTIONS_STORAGE_KEY,
          JSON.stringify(next),
        );
      } catch {
        // Ignore storage errors in restricted browsing modes
      }
      return next;
    });
  };
  const setAdminSectionOpen = (
    key: keyof AdminSectionVisibility,
    open: boolean,
  ) => {
    setAdminSectionsOpen((prev) => {
      if (prev[key] === open) return prev;
      const next = { ...prev, [key]: open };
      try {
        window.localStorage.setItem(
          ADMIN_SECTIONS_STORAGE_KEY,
          JSON.stringify(next),
        );
      } catch {
        // Ignore storage errors in restricted browsing modes
      }
      return next;
    });
  };
  const {
    isExpanded: showPendingApprovalsQueue,
    setExpanded: setPendingApprovalsQueueExpanded,
    toggle: togglePendingApprovalsQueue,
  } = useOverflowQueueCollapse();
  const showAuthorizedLeaders = adminSectionsOpen.authorizedLeaders;
  const showDailyConfirmationQueue = adminSectionsOpen.dailyConfirmationQueue;
  const showCustomCertificateForm = adminSectionsOpen.customCertificateForm;
  const [editingGrantId, setEditingGrantId] = useState<string | null>(null);
  const [leadGrantName, setLeadGrantName] = useState('');
  const [leadGrantPhone, setLeadGrantPhone] = useState('');
  const [leadGrantLang, setLeadGrantLang] = useState<SpokenLanguages>('LA+EN');
  const [leadGrantCode, setLeadGrantCode] = useState('');
  const [recentlyAuthorizedGrant, setRecentlyAuthorizedGrant] =
    useState<VolunteerLeadGrant | null>(null);
  const [revokeGrantTarget, setRevokeGrantTarget] =
    useState<VolunteerLeadGrant | null>(null);

  // Cancel & Update/Edit shift state
  const [cancelTarget, setCancelTarget] = useState<ShiftSlot | null>(null);
  const [cancelRequestTarget, setCancelRequestTarget] =
    useState<ShiftSlot | null>(null);
  const [editShiftTarget, setEditShiftTarget] = useState<ShiftSlot | null>(
    null,
  );
  const [editSlotRole, setEditSlotRole] = useState<VolunteerRole>('Volunteer');
  const [editSlotMode, setEditSlotMode] = useState<ParticipationMode>('onsite');
  const [editSlotLang, setEditSlotLang] = useState<SpokenLanguages>('LA+EN');
  const [editSlotDesk, setEditSlotDesk] =
    useState<RegistrationDeskType>('Registration Desk');
  const [editTargetShiftId, setEditTargetShiftId] = useState<string>('');

  // Multi-Year & Cycle filters for My Shifts and Certificates
  const [myYearFilter, setMyYearFilter] = useState<number | 'all'>('all');
  const [myCycleFilter, setMyCycleFilter] = useState<string | 'all'>('all');
  const [certYearFilter, setCertYearFilter] = useState<number | 'all'>('all');

  // Dynamic default date & certificate period inferred from schedule
  const defaultScheduleDate = useMemo(() => {
    const missionDates = shifts
      .filter((s) => !s.isPrepWindow && /^\d{4}-\d{2}-\d{2}$/.test(s.date))
      .map((s) => s.date)
      .sort();
    return missionDates[0] || new Date().toISOString().slice(0, 10);
  }, [shifts]);

  // Default certificate period matches artwork default ("January 2027")
  const defaultProjectPeriod = 'January 2027';

  // Certificates & Online Volunteer Quick-Add state
  const profileSectionRef = useRef<HTMLElement | null>(null);
  const [highlightedSection, setHighlightedSection] =
    useState<AccountFocusSection | null>(null);
  const [highlightedShiftId, setHighlightedShiftId] = useState<string | null>(
    null,
  );
  const [highlightedVolunteerKey, setHighlightedVolunteerKey] = useState<
    string | null
  >(null);
  const lastOpenedCertFocusTsRef = useRef<number | null>(null);
  const [certSearch, setCertSearch] = useState('');
  const [selectedCertificate, setSelectedCertificate] =
    useState<VolunteerCertificateSummary | null>(null);
  const [whatsappCertTarget, setWhatsappCertTarget] =
    useState<CertificateWhatsAppTarget | null>(null);
  const [inspectedProfile, setInspectedProfile] = useState<{
    summary: VolunteerCertificateSummary;
    profile: VolunteerUser | null;
  } | null>(null);
  const [onlineName, setOnlineName] = useState('');
  const [onlineTask, setOnlineTask] = useState(
    'Online: Bilingual Poster & Material Support',
  );
  const [onlineDate, setOnlineDate] = useState(() => defaultScheduleDate);
  const [onlinePhone, setOnlinePhone] = useState('');
  const [onlineLang, setOnlineLang] = useState<SpokenLanguages>('LA+EN');
  const [onlineStatus, setOnlineStatus] = useState<ShiftStatus>('Complete');

  // Admin / Lead custom Donor / Fundraiser / Past Leader certificate state
  const [customCertName, setCustomCertName] = useState('');
  const [customCertType, setCustomCertType] =
    useState<CertificateType>('donation');
  const [customCertPeriod, setCustomCertPeriod] = useState('');
  const [customCertNote, setCustomCertNote] = useState('');

  useEffect(() => {
    let active = true;
    apiService
      .getLeadStatus()
      .then((res) => {
        if (active) setLeadCodeConfigured(res.leadCodeConfigured);
      })
      .catch(() => undefined);
    apiService
      .getResetCodeStatus()
      .then((res) => {
        if (!active) return;
        setResetCodeConfigured(res.resetCodeConfigured);
        setHasEnvResetCode(res.hasEnvResetCode);
      })
      .catch(() => undefined);
    if (currentUser) {
      if (isLeadOrAdminRole(currentUser.preferredRole)) {
        setShowRecordedUsers(true);
      }
      setRecordedUsers((prev) =>
        prev.some((u) => u.id === currentUser.id)
          ? prev.map((u) => (u.id === currentUser.id ? currentUser : u))
          : [currentUser, ...prev],
      );
      apiService
        .adminGetRegisteredUsers()
        .then((users) => {
          if (!active) return;
          const hasSelf = users.some((u) => u.id === currentUser.id);
          setRecordedUsers(hasSelf ? users : [currentUser, ...users]);
        })
        .catch((err) => {
          console.warn('[AccountTab] Registered users fallback active:', err);
          if (active) {
            setRecordedUsers((prev) =>
              prev.some((u) => u.id === currentUser.id)
                ? prev
                : [currentUser, ...prev],
            );
          }
        });
    } else {
      setRecordedUsers([]);
      setShowRecordedUsers(false);
    }
    if (currentUser?.preferredRole === 'Admin') {
      apiService
        .adminGetLeadGrants()
        .then((grants) => {
          if (active) setLeadGrants(grants);
        })
        .catch(() => {
          if (active) setLeadGrants([]);
        });
    } else {
      setLeadGrants([]);
    }
    return () => {
      active = false;
    };
  }, [currentUser, realtimeSyncTick, shifts.length]);

  // Track unsaved form edits for Reload / Leave guard

  useEffect(() => {
    onDirtyChange?.(
      'account-lead-grant',
      Boolean(
        editingGrantId ||
          leadGrantName.trim() ||
          leadGrantPhone.trim() ||
          leadGrantCode.trim(),
      ),
    );
  }, [
    editingGrantId,
    leadGrantName,
    leadGrantPhone,
    leadGrantCode,
    onDirtyChange,
  ]);

  useEffect(() => {
    onDirtyChange?.('account-edit-shift', Boolean(editShiftTarget));
  }, [editShiftTarget, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.('account-edit-profile', false);
      onDirtyChange?.('account-change-pw', false);
      onDirtyChange?.('account-lead-grant', false);
      onDirtyChange?.('account-edit-shift', false);
    };
  }, [onDirtyChange]);

  // Deep-link from notifications directly to target Account section / certificate / shift / row
  useEffect(() => {
    if (!focusTarget || !currentUser) return;

    const cleanName = (focusTarget.volunteerName || '').trim();
    const isSpecificVolunteerName =
      cleanName.length >= 2 &&
      !['all volunteers', 'admin', 'volunteer lead', 'volunteer leads', 'system'].includes(
        cleanName.toLowerCase(),
      );
    const normVolKey = isSpecificVolunteerName
      ? normalizeCertificateNameKey(cleanName)
      : null;

    if (focusTarget.section === 'certificates') {
      setCertYearFilter('all');
      setAdminSectionOpen('customCertificateForm', true);
      if (isSpecificVolunteerName) {
        setCertSearch(cleanName);
      } else {
        setCertSearch('');
      }
    } else if (focusTarget.section === 'my-shifts') {
      setMyYearFilter('all');
      setMyCycleFilter('all');
    } else if (focusTarget.section === 'completion-verify') {
      setAdminSectionOpen('dailyConfirmationQueue', true);
    } else if (focusTarget.section === 'pending-approvals') {
      setPendingApprovalsQueueExpanded(true);
    }

    const sectionIdMap: Record<AccountFocusSection, string> = {
      'my-certificate': 'account-my-certificate-section',
      'my-shifts': 'account-my-shifts-section',
      'completion-verify': 'account-completion-verify-section',
      'cancel-requests': 'account-cancel-requests-section',
      'pending-approvals': 'account-pending-approvals-section',
      certificates: 'account-certificates-section',
      profile: 'volunteer-profile-section',
    };

    const scrollTimer = window.setTimeout(() => {
      let resolvedSection: AccountFocusSection = focusTarget.section;
      let targetEl: HTMLElement | null = null;

      if (focusTarget.section === 'my-shifts' && focusTarget.shiftId) {
        targetEl = document.querySelector<HTMLElement>(
          `[data-my-shift-id="${CSS.escape(focusTarget.shiftId)}"]`,
        );
      } else if (focusTarget.section === 'completion-verify') {
        if (focusTarget.shiftId && normVolKey) {
          targetEl = document.querySelector<HTMLElement>(
            `[data-completion-row="${CSS.escape(`${focusTarget.shiftId}::${normVolKey}`)}"]`,
          );
        }
        if (!targetEl && focusTarget.shiftId) {
          targetEl = document.querySelector<HTMLElement>(
            `[data-completion-shift="${CSS.escape(focusTarget.shiftId)}"]`,
          );
        }
      } else if (focusTarget.section === 'cancel-requests') {
        if (focusTarget.shiftId && normVolKey) {
          targetEl = document.querySelector<HTMLElement>(
            `[data-cancel-row="${CSS.escape(`${focusTarget.shiftId}::${normVolKey}`)}"]`,
          );
        }
        if (!targetEl && focusTarget.shiftId) {
          targetEl = document.querySelector<HTMLElement>(
            `[data-cancel-shift="${CSS.escape(focusTarget.shiftId)}"]`,
          );
        }
      } else if (focusTarget.section === 'pending-approvals') {
        if (focusTarget.shiftId && normVolKey) {
          targetEl = document.querySelector<HTMLElement>(
            `[data-approval-row="${CSS.escape(`${focusTarget.shiftId}::${normVolKey}`)}"]`,
          );
        }
        if (!targetEl && focusTarget.shiftId) {
          targetEl = document.querySelector<HTMLElement>(
            `[data-approval-shift="${CSS.escape(focusTarget.shiftId)}"]`,
          );
        }
      } else if (focusTarget.section === 'certificates' && normVolKey) {
        targetEl = document.querySelector<HTMLElement>(
          `[data-cert-row="${CSS.escape(normVolKey)}"]`,
        );
      }

      if (!targetEl) {
        targetEl = document.getElementById(sectionIdMap[focusTarget.section]);
      }

      // If a pending queue section is empty/hidden, fall back smoothly to the Certificate & Completion Roster
      if (
        !targetEl &&
        (focusTarget.section === 'completion-verify' ||
          focusTarget.section === 'cancel-requests' ||
          focusTarget.section === 'pending-approvals')
      ) {
        const certFallback = document.getElementById(
          'account-certificates-section',
        );
        if (certFallback) {
          resolvedSection = 'certificates';
          setAdminSectionOpen('customCertificateForm', true);
          if (isSpecificVolunteerName) {
            setCertYearFilter('all');
            setCertSearch(cleanName);
          }
          targetEl = certFallback;
        }
      }

      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedSection(resolvedSection);
        setHighlightedShiftId(focusTarget.shiftId || null);
        setHighlightedVolunteerKey(normVolKey);
      }
    }, 90);

    const clearTimer = window.setTimeout(() => {
      setHighlightedSection(null);
      setHighlightedShiftId(null);
      setHighlightedVolunteerKey(null);
    }, 4200);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusTarget, currentUser]);

  const myShifts = useMemo(() => {
    if (!currentUser) return [];
    const userDigits = currentUser.phone.replace(/\D/g, '');
    return shifts
      .filter((s) =>
        s.participants.some(
          (p) =>
            p.volunteerId === currentUser.id ||
            (userDigits.length >= 7 &&
              p.phone.replace(/\D/g, '') === userDigits),
        ),
      )
      .sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
      );
  }, [shifts, currentUser]);

  const profileShiftStats = useMemo(() => {
    if (!currentUser) {
      return { total: 0, completed: 0, cancelOrNoShow: 0 };
    }
    const userDigits = currentUser.phone.replace(/\D/g, '');
    let completed = 0;
    let cancelOrNoShow = 0;
    for (const s of myShifts) {
      const mySlot = s.participants.find(
        (p) =>
          p.volunteerId === currentUser.id ||
          (userDigits.length >= 7 &&
            p.phone.replace(/\D/g, '') === userDigits),
      );
      const isNoShowOrCancel =
        mySlot?.status === 'Not show up' ||
        s.status === 'Not show up' ||
        mySlot?.cancelRequest?.status === 'pending_approval' ||
        mySlot?.approvalStatus === 'rejected';
      const isDone =
        !isNoShowOrCancel &&
        (mySlot?.status === 'Complete' || s.status === 'Complete');
      if (isDone) completed += 1;
      if (isNoShowOrCancel) cancelOrNoShow += 1;
    }
    return {
      total: myShifts.length,
      completed,
      cancelOrNoShow,
    };
  }, [currentUser, myShifts]);

  const allScheduleYears = useMemo(() => getAvailableYears(shifts), [shifts]);
  const myShiftYears = useMemo(() => getAvailableYears(myShifts), [myShifts]);
  const myShiftCycles = useMemo(
    () => getAvailableCycles(myShifts, myYearFilter),
    [myShifts, myYearFilter],
  );

  useEffect(() => {
    if (myCycleFilter !== 'all' && !myShiftCycles.includes(myCycleFilter)) {
      setMyCycleFilter('all');
    }
  }, [myCycleFilter, myShiftCycles]);

  const filteredMyShifts = useMemo(() => {
    return myShifts.filter((s) => {
      if (myYearFilter !== 'all' && getShiftYear(s) !== myYearFilter) {
        return false;
      }
      if (myCycleFilter !== 'all' && getShiftCycleKey(s) !== myCycleFilter) {
        return false;
      }
      return true;
    });
  }, [myShifts, myYearFilter, myCycleFilter]);

  // Multi-Year Participation History Summary
  const yearlyHistory = useMemo(() => {
    if (!currentUser) return [];
    const userDigits = currentUser.phone.replace(/\D/g, '');
    return myShiftYears.map((yr) => {
      const yrShifts = myShifts.filter((s) => getShiftYear(s) === yr);
      let completed = 0;
      let onsite = 0;
      let online = 0;
      const cyclesSet = new Set<string>();
      for (const s of yrShifts) {
        cyclesSet.add(getShiftCycleKey(s));
        const mySlot = s.participants.find(
          (p) =>
            p.volunteerId === currentUser.id ||
            (userDigits.length >= 7 &&
              p.phone.replace(/\D/g, '') === userDigits),
        );
        const mode = mySlot?.participationMode || (s.category === 'online' ? 'online' : 'onsite');
        if (mode === 'online') online += 1;
        else onsite += 1;
        const done =
          mySlot?.status === 'Complete' ||
          (s.status === 'Complete' && mySlot?.status !== 'Not show up');
        if (done) completed += 1;
      }
      return {
        year: yr,
        total: yrShifts.length,
        completed,
        onsite,
        online,
        cycles: Array.from(cyclesSet).sort(),
      };
    });
  }, [currentUser, myShiftYears, myShifts]);

  const availableRescheduleShifts = useMemo(() => {
    if (!currentUser || !editShiftTarget) return [];
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const userIsLead = isLeadOrAdminRole(currentUser.preferredRole);
    return shifts.filter((s) => {
      if (s.id === editShiftTarget.id) return false;
      if (isShiftWithin72Hours(s) && !userIsLead) return false;
      const alreadyJoined = s.participants.some(
        (p) =>
          p.volunteerId === currentUser.id ||
          (userDigits.length >= 7 && p.phone.replace(/\D/g, '') === userDigits),
      );
      return !alreadyJoined;
    });
  }, [shifts, currentUser, editShiftTarget]);

  const pendingShiftApprovals = useMemo(() => {
    const list: Array<{ shift: ShiftSlot; participant: ShiftParticipant }> = [];
    for (const s of shifts) {
      for (const p of s.participants) {
        if (getParticipantApprovalStatus(p) === 'pending_admin') {
          list.push({ shift: s, participant: p });
        }
      }
    }
    return list;
  }, [shifts]);

  const pendingCancelRequests = useMemo(() => {
    const list: Array<{ shift: ShiftSlot; participant: ShiftParticipant }> = [];
    for (const s of shifts) {
      for (const p of s.participants) {
        if (p.cancelRequest?.status === 'pending_approval') {
          list.push({ shift: s, participant: p });
        }
      }
    }
    return list;
  }, [shifts]);

  // Shifts led by the currently signed-in Volunteer Lead (for Lead-scoped verification & roster)
  const myLedShifts = useMemo<ShiftSlot[]>(() => {
    if (!currentUser || currentUser.preferredRole !== 'Volunteer Lead') return [];
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const userEmailLower = (currentUser.email || '').trim().toLowerCase();
    const userNameLower = currentUser.fullName.trim().toLowerCase();
    const userFirstLower = userNameLower.split(/\s+/)[0] || '';
    const userNickLower = (currentUser.nickname || '').trim().toLowerCase();

    const matchedDirAliases = new Set<string>();
    for (const dir of directoryLeaders) {
      const dirDigits = (dir.phone || '').replace(/\D/g, '');
      const dirName = (dir.name || '').trim().toLowerCase();
      const dirNick = (dir.nickname || '').trim().toLowerCase();
      const isDirMatch =
        (userDigits.length >= 7 && dirDigits === userDigits) ||
        (userNameLower.length >= 2 && dirName === userNameLower) ||
        (userNickLower.length >= 2 &&
          (dirNick === userNickLower || dirName === userNickLower));
      if (isDirMatch) {
        if (dirName) matchedDirAliases.add(dirName);
        if (dirNick) matchedDirAliases.add(dirNick);
        const firstWord = dirName.split(/\s+/)[0];
        if (firstWord && firstWord.length >= 2) matchedDirAliases.add(firstWord);
      }
    }

    const matchesLeadLabel = (rawLabel: string): boolean => {
      const cleaned = rawLabel.trim().toLowerCase();
      const resolved = resolveLeaderDisplayName(rawLabel, directoryLeaders)
        .trim()
        .toLowerCase();
      const candidates = [cleaned, resolved].filter(Boolean);
      for (const c of candidates) {
        if (
          c === userNameLower ||
          (userNickLower.length >= 2 && c === userNickLower) ||
          (userFirstLower.length >= 2 && c === userFirstLower) ||
          matchedDirAliases.has(c)
        ) {
          return true;
        }
      }
      return false;
    };

    return shifts.filter((shift) => {
      const inLeadersList = shift.leaders.some((l) => matchesLeadLabel(l));
      if (inLeadersList) return true;
      return shift.participants.some(
        (p) =>
          p.role === 'Volunteer Lead' &&
          (p.volunteerId === currentUser.id ||
            (userDigits.length >= 7 &&
              p.phone.replace(/\D/g, '') === userDigits) ||
            (userEmailLower.length > 0 &&
              (p.email || '').trim().toLowerCase() === userEmailLower)),
      );
    });
  }, [currentUser, shifts, directoryLeaders]);

  const [nowMs, setNowMs] = useState(() => Date.now());

  const pendingCompletionVerifications = useMemo(() => {
    const sourceShifts =
      currentUser?.preferredRole === 'Admin'
        ? shifts
        : currentUser?.preferredRole === 'Volunteer Lead'
          ? myLedShifts
          : [];
    const laosDate = new Date(nowMs + 7 * 60 * 60 * 1000);
    const todayLaos = laosDate.toISOString().slice(0, 10);
    const laosHour = laosDate.getUTCHours();

    const list: Array<{
      shift: ShiftSlot;
      participant: ShiftParticipant;
      reason: 'volunteer_confirmed' | 'daily_followup';
      noAssignedLeader: boolean;
    }> = [];

    for (const s of sourceShifts) {
      const isValidDate = /^\d{4}-\d{2}-\d{2}$/.test(s.date);
      const isPastOrDailyConfirmDue =
        !s.isPrepWindow &&
        isValidDate &&
        (s.date < todayLaos || (s.date === todayLaos && laosHour >= 22));
      const noAssignedLeader = s.leaders.length === 0;

      for (const p of s.participants) {
        if (getParticipantApprovalStatus(p) !== 'approved') continue;
        if (p.status === 'Complete' || p.status === 'Not show up') continue;
        if (p.cancelRequest?.status === 'pending_approval') continue;

        if (p.completionConfirm?.status === 'volunteer_confirmed') {
          list.push({
            shift: s,
            participant: p,
            reason: 'volunteer_confirmed',
            noAssignedLeader,
          });
        } else if (isPastOrDailyConfirmDue) {
          list.push({
            shift: s,
            participant: p,
            reason: 'daily_followup',
            noAssignedLeader,
          });
        }
      }
    }
    return list.sort((a, b) => {
      // Show volunteer_confirmed first, then daily_followup ordered by most recent date
      if (a.reason !== b.reason) {
        return a.reason === 'volunteer_confirmed' ? -1 : 1;
      }
      const timeA =
        a.participant.completionConfirm?.confirmedAt || a.shift.date || '';
      const timeB =
        b.participant.completionConfirm?.confirmedAt || b.shift.date || '';
      return timeB.localeCompare(timeA);
    });
  }, [shifts, myLedShifts, currentUser, nowMs]);

  const allCertificates = useMemo(
    () =>
      aggregateVolunteerCertificates(
        shifts,
        certificateRecords,
        certYearFilter,
        notifications,
      ),
    [shifts, certificateRecords, certYearFilter, notifications],
  );

  const certSummaryByNameKey = useMemo(() => {
    const map = new Map<string, VolunteerCertificateSummary>();
    for (const c of allCertificates) {
      map.set(c.key, c);
    }
    return map;
  }, [allCertificates]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60 * 1000);
    return () => window.clearInterval(tick);
  }, []);

  const projectReleaseStatus = useMemo(
    () =>
      getProjectCertificateReleaseStatus(shifts, nowMs, lang, certYearFilter),
    [shifts, nowMs, lang, certYearFilter],
  );

  const onlineDuplicateMatches = useMemo(
    () =>
      screenDuplicateParticipantsClient(
        { fullName: onlineName, phone: onlinePhone },
        shifts,
        recordedUsers,
      ),
    [onlineName, onlinePhone, shifts, recordedUsers],
  );

  const existingCustomCertMatch = useMemo(() => {
    const normalized = normalizeCertificateNameKey(customCertName);
    if (normalized.length < 2) return null;
    return (
      allCertificates.find(
        (c) =>
          c.key === normalized ||
          normalizeCertificateNameKey(c.fullName) === normalized,
      ) || null
    );
  }, [allCertificates, customCertName]);

  const activeSelectedCertificate = useMemo(() => {
    if (!selectedCertificate) return null;
    return (
      allCertificates.find((c) => c.key === selectedCertificate.key) ||
      selectedCertificate
    );
  }, [allCertificates, selectedCertificate]);

  // For Volunteer Leads: map each volunteer on their led shifts to the exact shift/participant records to check & verify
  const ledShiftParticipantsByCertKey = useMemo(() => {
    const result = new Map<
      string,
      Array<{ shift: ShiftSlot; participant: ShiftParticipant }>
    >();
    if (!currentUser || currentUser.preferredRole !== 'Volunteer Lead') {
      return result;
    }

    const scopedLedShifts =
      certYearFilter !== 'all'
        ? myLedShifts.filter((s) => getShiftYear(s) === certYearFilter)
        : myLedShifts;

    const findMatchingCertKey = (p: ShiftParticipant): string | null => {
      const pNameKey = normalizeCertificateNameKey(p.name);
      const pDigits = p.phone.replace(/\D/g, '');
      const pEmail = (p.email || '').trim().toLowerCase();
      const matched = allCertificates.find(
        (c) =>
          c.source !== 'manual' &&
          (c.key === pNameKey ||
            normalizeCertificateNameKey(c.fullName) === pNameKey ||
            (pDigits.length >= 7 &&
              (c.phones || []).some((ph) => ph.replace(/\D/g, '') === pDigits)) ||
            (pEmail.length > 0 &&
              (c.emails || []).some((em) => em.trim().toLowerCase() === pEmail))),
      );
      return matched ? matched.key : null;
    };

    for (const shift of scopedLedShifts) {
      for (const participant of shift.participants) {
        if (getParticipantApprovalStatus(participant) !== 'approved') continue;
        const certKey = findMatchingCertKey(participant);
        if (!certKey) continue;
        const arr = result.get(certKey) || [];
        arr.push({ shift, participant });
        result.set(certKey, arr);
      }
    }
    return result;
  }, [currentUser, myLedShifts, certYearFilter, allCertificates]);

  const roleScopedCertificates = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.preferredRole === 'Admin') {
      return allCertificates;
    }
    if (currentUser.preferredRole === 'Volunteer Lead') {
      return allCertificates.filter(
        (c) =>
          c.source !== 'manual' && ledShiftParticipantsByCertKey.has(c.key),
      );
    }
    return [];
  }, [currentUser, allCertificates, ledShiftParticipantsByCertKey]);

  const filteredCertificates = useMemo(() => {
    const q = certSearch.trim().toLowerCase();
    if (!q) return roleScopedCertificates;
    return roleScopedCertificates.filter((c) =>
      c.fullName.toLowerCase().includes(q),
    );
  }, [roleScopedCertificates, certSearch]);

  const pendingCertificateCount = useMemo(
    () => roleScopedCertificates.filter((c) => !c.verified).length,
    [roleScopedCertificates],
  );

  const myCertificateSummary = useMemo<VolunteerCertificateSummary | null>(() => {
    if (!currentUser) return null;
    const normName = normalizeCertificateNameKey(currentUser.fullName);
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const userEmail = currentUser.email?.trim().toLowerCase() || '';
    const match = allCertificates.find(
      (c) =>
        c.key === normName ||
        normalizeCertificateNameKey(c.fullName) === normName ||
        (userDigits.length >= 7 &&
          (c.phones || []).some((ph) => ph.replace(/\D/g, '') === userDigits)) ||
        (userEmail.length > 0 &&
          (c.emails || []).some((em) => em.trim().toLowerCase() === userEmail)),
    );
    if (match) return match;
    const defaultType: CertificateType = isLeadOrAdminRole(
      currentUser.preferredRole,
    )
      ? 'volunteer_leader'
      : currentUser.preferredRole === 'Fundraising'
        ? 'fundraising'
        : currentUser.preferredRole === 'Donation'
          ? 'donation'
          : 'volunteer';
    const fallbackPeriod =
      certYearFilter !== 'all'
        ? `January ${certYearFilter}`
        : defaultProjectPeriod;
    return {
      key: normName,
      fullName: currentUser.fullName,
      completedCount: 0,
      onsiteCompletedCount: 0,
      onlineCompletedCount: 0,
      totalJoinedCount: myShifts.length,
      cancelOrNoShowCount: 0,
      remainingScheduledCount: 0,
      participationTypes: [currentUser.participationMode || 'onsite'],
      roles: [currentUser.preferredRole],
      languages: currentUser.languages,
      eligible: false,
      certificateId: stableCertificateId(currentUser.fullName, fallbackPeriod),
      completedDates: [],
      completedActivities: [],
      certificateType: defaultType,
      periodLabel: fallbackPeriod,
      leaderVerified: false,
      verified: false,
      source: 'shift',
    };
  }, [
    allCertificates,
    currentUser,
    myShifts.length,
    certYearFilter,
    defaultProjectPeriod,
  ]);

  // Auto-open the exact CertificateModal when deep-linked from a certificate notification
  useEffect(() => {
    if (!focusTarget?.openCertificateModal || !currentUser) return;
    if (lastOpenedCertFocusTsRef.current === focusTarget.ts) return;

    if (focusTarget.section === 'my-certificate') {
      if (myCertificateSummary) {
        lastOpenedCertFocusTsRef.current = focusTarget.ts;
        setSelectedCertificate(myCertificateSummary);
      }
      return;
    }

    if (focusTarget.section === 'certificates') {
      const cleanName = (focusTarget.volunteerName || '').trim();
      if (cleanName.length >= 2) {
        const targetKey = normalizeCertificateNameKey(cleanName);
        const exactMatch =
          allCertificates.find((c) => c.key === targetKey) ||
          allCertificates.find((c) =>
            normalizeCertificateNameKey(c.fullName).includes(targetKey),
          );
        if (exactMatch) {
          lastOpenedCertFocusTsRef.current = focusTarget.ts;
          setSelectedCertificate(exactMatch);
        }
      }
    }
  }, [focusTarget, currentUser, myCertificateSummary, allCertificates]);

  const handleAdminUpdateResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminNewResetCode.trim().length < 4) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiService.setupVolunteerResetCode(adminNewResetCode.trim());
      setResetCodeConfigured(true);
      setAdminNewResetCode('');
      setSuccessMsg(
        isLo
          ? 'ອັບເດດລະຫັດທີມສຳລັບຕັ້ງລະຫັດຜ່ານໃໝ່ແລ້ວ.'
          : 'Volunteer password reset code updated. Volunteers who forget their password can now use this code.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ອັບເດດລະຫັດທີມບໍ່ສຳເລັດ.'
            : 'Failed to update reset code.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLeadGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedCode = leadGrantCode.trim();
    const codeInvalid = editingGrantId
      ? trimmedCode.length > 0 && trimmedCode.length < 4
      : trimmedCode.length < 4;
    if (
      leadGrantName.trim().length < 2 ||
      leadGrantPhone.trim().length < 7 ||
      codeInvalid
    ) {
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const savedName = leadGrantName.trim();
      const res = await apiService.adminSaveLeadGrant({
        grantId: editingGrantId || undefined,
        fullName: savedName,
        phone: leadGrantPhone.trim(),
        languages: leadGrantLang,
        accessCode: trimmedCode || undefined,
      });
      setLeadGrants(res.grants);
      if (res.directory) {
        onDirectoryUpdated?.(res.directory);
      }
      setRecentlyAuthorizedGrant({
        ...res.grant,
        accessCode: res.grant.accessCode || trimmedCode || undefined,
      });
      setEditingGrantId(null);
      setLeadGrantName('');
      setLeadGrantPhone('');
      setLeadGrantLang('LA+EN');
      setLeadGrantCode('');
      setSuccessMsg(
        isLo
          ? `ບັນທຶກການອະນຸມັດຜູ້ນຳອາສາ ${savedName} ແລ້ວ. ເມື່ອລົງທະບຽນດ້ວຍບົດບາດ ຜູ້ນຳອາສາສະໝັກ ລາຍຊື່ຈະປາກົດໃນ ຕິດຕໍ່ຜູ້ນຳອາສາ ໂດຍອັດຕະໂນມັດ.`
          : `Authorized Volunteer Leader saved for ${savedName}. Once they register with Preferred Role = Volunteer Leader, they will appear automatically in Direct Contact to Volunteer Leaders.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບັນທຶກສິດຜູ້ນຳອາສາບໍ່ສຳເລັດ.'
            : 'Failed to save Volunteer Leader authorization.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevokeLeadGrant = async () => {
    if (!revokeGrantTarget) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.adminDeleteLeadGrant(revokeGrantTarget.id);
      setLeadGrants(res.grants);
      if (res.directory) {
        onDirectoryUpdated?.(res.directory);
      }
      if (recentlyAuthorizedGrant?.id === revokeGrantTarget.id) {
        setRecentlyAuthorizedGrant(null);
      }
      if (editingGrantId === revokeGrantTarget.id) {
        setEditingGrantId(null);
        setLeadGrantName('');
        setLeadGrantPhone('');
        setLeadGrantLang('LA+EN');
        setLeadGrantCode('');
      }
      setSuccessMsg(
        isLo
          ? `ຖອນລະຫັດອະນຸມັດຜູ້ນຳອາສາຂອງ ${revokeGrantTarget.fullName} ແລ້ວ.`
          : `Removed Volunteer Leader access code authorization for ${revokeGrantTarget.fullName}.`,
      );
      setRevokeGrantTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ຖອນສິດຜູ້ນຳອາສາບໍ່ສຳເລັດ.'
            : 'Failed to remove Volunteer Leader authorization.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRecordOnlineVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onlineName.trim().length < 2) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    const prevSnapshot = shifts.find(
      (s) =>
        s.category === 'online' &&
        s.date === onlineDate &&
        s.activities.some(
          (a) => a.trim().toLowerCase() === onlineTask.trim().toLowerCase(),
        ),
    );
    const clonedPrev = prevSnapshot
      ? (JSON.parse(JSON.stringify(prevSnapshot)) as ShiftSlot)
      : null;

    try {
      const updatedShift = await apiService.adminRecordOnlineVolunteer({
        name: onlineName.trim(),
        taskTitle: onlineTask.trim(),
        date: onlineDate,
        phone: onlinePhone.trim() || undefined,
        languages: onlineLang,
        status: onlineStatus,
      });
      const addedName = onlineName.trim();
      onShiftSaved(updatedShift);
      onPushUndo?.(
        isLo
          ? `ບັນທຶກອາສາອອນລາຍ "${addedName}"`
          : `Recorded online volunteer "${addedName}"`,
        async () => {
          if (clonedPrev) {
            const restored = await apiService.adminRestoreShifts([clonedPrev]);
            onRestoreShiftsState?.(restored);
          } else {
            await apiService.adminDeleteShift(updatedShift.id);
            const refreshed = await apiService.getSchedule(appsScriptUrl);
            onRestoreShiftsState?.(refreshed.shifts);
          }
        },
      );
      setSuccessMsg(
        isLo
          ? `ບັນທຶກອາສາອອນລາຍ "${addedName}" (${getStatusLabel(onlineStatus, lang)}) — ເພີ່ມໃສ່ລາຍຊື່ໜ້າວຽກອອນລາຍ ແລະ ໃບຢັ້ງຢືນແລ້ວ.`
          : `Recorded Online Volunteer "${addedName}" (${getStatusLabel(onlineStatus, lang)}) — added to Online Tasks & Certificate Roster.`,
      );
      setOnlineName('');
      setOnlinePhone('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບັນທຶກອາສາອອນລາຍບໍ່ສຳເລັດ.'
            : 'Failed to record online volunteer.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddAndVerifyCustomCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customCertName.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) return;
    if (existingCustomCertMatch) {
      setErrorMsg(
        isLo
          ? `ອະນຸຍາດພຽງ 1 ໃບຢັ້ງຢືນຕໍ່ຄົນເທົ່ານັ້ນ. "${existingCustomCertMatch.fullName}" ມີບັນທຶກຢູ່ແລ້ວ — ກະລຸນາເປີດບັນທຶກເດີມດ້ານລຸ່ມ.`
          : `Only one certificate per person is allowed. "${existingCustomCertMatch.fullName}" already has a certificate record (${getCertificateTypeLabel(existingCustomCertMatch.certificateType, lang)}) — open their existing record in the roster below to update or verify it.`,
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onVerifyCertificate({
        fullName: cleanName,
        certificateType: customCertType,
        periodLabel: customCertPeriod.trim() || defaultProjectPeriod,
        verified: true,
        note: customCertNote.trim() || undefined,
        source: 'manual',
      });
      setSuccessMsg(
        isLo
          ? `ອະນຸມັດ "${cleanName}" (${getCertificateTypeLabel(customCertType, lang)}) ແລ້ວ — ພ້ອມບັນທຶກ PDF ແລະ ພິມ.`
          : `Approved "${cleanName}" (${getCertificateTypeLabel(customCertType, lang)}) — Save PDF & Print unlocked.`,
      );
      setCustomCertName('');
      setCustomCertNote('');
      setWhatsappCertTarget({
        volunteerName: cleanName,
        volunteerPhone: resolveVolunteerPhoneForCertificate(cleanName),
        adminName: currentUser?.fullName,
        adminPhone: currentUser?.phone,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ຢືນຢັນໃບຢັ້ງຢືນບໍ່ສຳເລັດ.'
            : 'Failed to verify custom certificate.',
      );
    } finally {
      setBusy(false);
    }
  };

  const resolveVolunteerPhoneForCertificate = (
    fullName: string,
    fallbackPhones?: string[],
  ): string | undefined => {
    const targetKey = normalizeCertificateNameKey(fullName);
    const matchedUser = recordedUsers.find(
      (u) => normalizeCertificateNameKey(u.fullName) === targetKey && u.phone?.trim(),
    );
    if (matchedUser?.phone?.trim()) return matchedUser.phone.trim();
    const firstSummaryPhone = (fallbackPhones || []).find((p) => p?.trim());
    if (firstSummaryPhone) return firstSummaryPhone.trim();
    for (const s of shifts) {
      for (const p of s.participants) {
        if (
          normalizeCertificateNameKey(p.name) === targetKey &&
          p.phone?.trim()
        ) {
          return p.phone.trim();
        }
      }
    }
    return undefined;
  };

  const handleQuickToggleVerify = async (
    c: VolunteerCertificateSummary,
    nextVerified: boolean,
  ) => {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onVerifyCertificate({
        fullName: c.fullName,
        certificateType: c.certificateType,
        periodLabel: c.periodLabel,
        verified: nextVerified,
        note: c.verificationNote,
        source: c.source,
      });
      setSuccessMsg(
        nextVerified
          ? isLo
            ? `ອະນຸມັດ "${c.fullName}" ແລ້ວ — ພ້ອມບັນທຶກ PDF ແລະ ພິມ.`
            : `Approved "${c.fullName}" — Save PDF & Print is now unlocked.`
          : isLo
            ? `ຍົກເລີກການອະນຸມັດສຳລັບ "${c.fullName}" ແລ້ວ.`
            : `Approval revoked for "${c.fullName}".`,
      );
      if (nextVerified) {
        setWhatsappCertTarget({
          volunteerName: c.fullName,
          volunteerPhone: resolveVolunteerPhoneForCertificate(
            c.fullName,
            c.phones,
          ),
          adminName: currentUser?.fullName,
          adminPhone: currentUser?.phone,
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ອັບເດດການຢືນຢັນໃບຢັ້ງຢືນບໍ່ສຳເລັດ.'
            : 'Failed to update certificate verification.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleQuickLeaderVerify = async (
    c: VolunteerCertificateSummary,
    nextLeaderVerified: boolean,
  ) => {
    if (!onLeaderVerifyCertificate) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onLeaderVerifyCertificate({
        fullName: c.fullName,
        leaderVerified: nextLeaderVerified,
        periodLabel: c.periodLabel,
        certificateType: c.certificateType,
      });
      setSuccessMsg(
        nextLeaderVerified
          ? isLo
            ? `ຢືນຢັນຂໍ້ມູນຂັ້ນຕອນທີ 1 ສຳລັບ "${c.fullName}" ແລ້ວ — ພ້ອມໃຫ້ Admin ອະນຸມັດສຸດທ້າຍ.`
            : `Step 1 verified "${c.fullName}" — ready for Admin final certificate approval.`
          : isLo
            ? `ຍົກເລີກການຢືນຢັນຂັ້ນຕອນທີ 1 ສຳລັບ "${c.fullName}" ແລ້ວ.`
            : `Step 1 leader verification cleared for "${c.fullName}".`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດຢືນຢັນຂໍ້ມູນອາສາໄດ້.'
            : 'Failed to verify volunteer record.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleQuickRequestEarlyCertificate = async (periodLabel?: string) => {
    if (!onRequestEarlyCertificate) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onRequestEarlyCertificate({ periodLabel });
      setSuccessMsg(
        isLo
          ? 'ສົ່ງຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າແລ້ວ — ຜູ້ນຳອາສາ ແລະ Admin ໄດ້ຮັບແຈ້ງເຕືອນແລ້ວ.'
          : 'Early certificate request submitted — Volunteer Leader and Admin have been notified.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດສົ່ງຄຳຂໍໃບຢັ້ງຢືນລ່ວງໜ້າໄດ້.'
            : 'Failed to submit early certificate request.',
      );
    } finally {
      setBusy(false);
    }
  };

  const scrollToProfileSection = () => {
    window.setTimeout(() => {
      profileSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 60);
  };

  const handleGoToProfileFromCertificate = (
    summary: VolunteerCertificateSummary,
    matchedProfile: VolunteerUser | null,
  ) => {
    setSelectedCertificate(null);
    const isSelf = Boolean(
      currentUser &&
        (normalizeCertificateNameKey(currentUser.fullName) === summary.key ||
          (matchedProfile && matchedProfile.id === currentUser.id)),
    );
    if (isSelf) {
      setInspectedProfile(null);
      onOpenSettings?.(true);
    } else {
      setInspectedProfile({ summary, profile: matchedProfile });
      setCertSearch(summary.fullName);
      scrollToProfileSection();
    }
  };

  const handleConfirmCancelShift = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    setErrorMsg(null);
    setLastShiftAlert(null);
    try {
      const res = await onCancelShift(cancelTarget);
      const leadList =
        cancelTarget.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || (isLo ? 'ຜູ້ດູແລລະບົບ' : 'Admin');
      const formattedCancelDate = formatDateWithYear(cancelTarget.date, lang);
      if (res && res.pendingCancelApproval) {
        setSuccessMsg(
          isLo
            ? `ສົ່ງຄຳຂໍຍົກເລີກຮອບວັນທີ ${formattedCancelDate} (${cancelTarget.timeRange}) ແລ້ວ — ລໍຖ້າຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳຮອບ (${leadList}) ກວດສອບ.`
            : `Cancellation request submitted for ${formattedCancelDate} (${cancelTarget.timeRange}) — waiting for Admin or Shift Lead (${leadList}) verification & approval.`,
        );
      } else {
        setSuccessMsg(
          isLo
            ? `ຍົກເລີກຮອບວັນທີ ${formattedCancelDate} (${cancelTarget.timeRange}) ແລ້ວ. ສົ່ງແຈ້ງເຕືອນຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳຮອບ (${leadList}) ແລ້ວ.`
            : `Canceled shift on ${formattedCancelDate} (${cancelTarget.timeRange}). Notification sent to Admin & Shift Lead (${leadList}).`,
        );
      }
      setLastShiftAlert({ action: 'canceled', shift: cancelTarget });
      setCancelTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດຍົກເລີກຮອບອາສາໄດ້.'
            : 'Could not cancel shift.',
      );
      setCancelTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitCancelRequest = async (payload: {
    reason: string;
    coverVolunteer: string;
  }) => {
    if (!cancelRequestTarget) return;
    setBusy(true);
    setErrorMsg(null);
    setLastShiftAlert(null);
    try {
      const res = await onCancelShift(cancelRequestTarget, payload);
      const leadList =
        cancelRequestTarget.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || (isLo ? 'ຜູ້ດູແລລະບົບ' : 'Admin');
      const formattedCancelReqDate = formatDateWithYear(
        cancelRequestTarget.date,
        lang,
      );
      setSuccessMsg(
        res && res.pendingCancelApproval
          ? isLo
            ? `ສົ່ງຄຳຂໍຍົກເລີກຮອບວັນທີ ${formattedCancelReqDate} (${cancelRequestTarget.timeRange}) ແລ້ວ — ຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳຮອບ (${leadList}) ຈະກວດສອບກ່ອນອະນຸມັດ.`
            : `Cancellation request sent for ${formattedCancelReqDate} (${cancelRequestTarget.timeRange}) — Admin or Shift Lead (${leadList}) will verify coverage & reason before approving.`
          : isLo
            ? `ຍົກເລີກຮອບວັນທີ ${formattedCancelReqDate} (${cancelRequestTarget.timeRange}) ແລ້ວ. ສົ່ງແຈ້ງເຕືອນຫາ (${leadList}) ແລ້ວ.`
            : `Canceled shift on ${formattedCancelReqDate} (${cancelRequestTarget.timeRange}). Notification sent to Admin & Shift Lead (${leadList}).`,
      );
      setLastShiftAlert({ action: 'canceled', shift: cancelRequestTarget });
      setCancelRequestTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ສົ່ງຄຳຂໍຍົກເລີກບໍ່ສຳເລັດ.'
            : 'Could not submit cancellation request.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawCancelRequest = async (shift: ShiftSlot) => {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onCancelShift(shift, { withdrawCancelRequest: true });
      const formattedDate = formatDateWithYear(shift.date, lang);
      setSuccessMsg(
        isLo
          ? `ຖອນຄຳຂໍຍົກເລີກຮອບວັນທີ ${formattedDate} (${shift.timeRange}) ແລ້ວ — ທ່ານຍັງຢູ່ໃນຮອບນີ້ຄືເກົ່າ.`
          : `Withdrew cancellation request for ${formattedDate} (${shift.timeRange}) — you remain on this shift.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ຖອນຄຳຂໍຍົກເລີກບໍ່ສຳເລັດ.'
            : 'Failed to withdraw cancellation request.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmMyShiftCompletion = async (
    shift: ShiftSlot,
    completed: boolean,
  ) => {
    if (!onConfirmMyCompletion) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setLastShiftAlert(null);
    try {
      await onConfirmMyCompletion(shift, completed);
      const formattedDate = formatDateWithYear(shift.date, lang);
      setSuccessMsg(
        completed
          ? isLo
            ? `ຢືນຢັນວ່າສຳເລັດຮອບ ${formattedDate} (${shift.timeRange}) ແລ້ວ — ສົ່ງຫາຜູ້ນຳອາສາເພື່ອກວດສອບກ່ອນຜູ້ດູແລລະບົບອະນຸມັດໃບຢັ້ງຢືນ.`
            : `Confirmed "${formattedDate} (${shift.timeRange})" as Completed — sent to Volunteer Leader to verify before Admin approves your End-of-Project Certificate.`
          : isLo
            ? `ຍົກເລີກການຢືນຢັນສຳເລັດຮອບ ${formattedDate} ແລ້ວ.`
            : `Reverted completion confirmation for ${formattedDate}.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ອັບເດດສະຖານະສຳເລັດຮອບບໍ່ສຳເລັດ.'
            : 'Failed to update shift completion status.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAccountVerifyCompletion = async (
    shift: ShiftSlot,
    participant: ShiftParticipant,
    decision: 'verify' | 'decline' | 'mark_no_show',
  ) => {
    if (!onVerifyCompletion) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onVerifyCompletion(shift, participant.id, decision);
      const displayName = getDisplayName(participant);
      setSuccessMsg(
        decision === 'verify'
          ? isLo
            ? `ຢືນຢັນວ່າ ${displayName} ສຳເລັດຮອບແລ້ວ — ພ້ອມໃຫ້ຜູ້ດູແລລະບົບອະນຸມັດໃບຢັ້ງຢືນຫຼັງຈົບໂຄງການ.`
            : `Verified ${displayName}'s shift as Completed — ready for Admin End-of-Project Certificate approval.`
          : decision === 'mark_no_show'
            ? isLo
              ? `ບັນທຶກ ${displayName} ເປັນ "ບໍ່ໄດ້ມາ" ແລ້ວ.`
              : `Marked ${displayName} as Not Show Up.`
            : isLo
              ? `ສົ່ງຄຳຢືນຢັນຂອງ ${displayName} ກັບເປັນ "ລໍຖ້າ" ແລ້ວ.`
              : `Returned ${displayName}'s completion confirmation to Pending.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ກວດສອບການສຳເລັດຮອບບໍ່ສຳເລັດ.'
            : 'Failed to verify shift completion.',
      );
    } finally {
      setBusy(false);
    }
  };

  const openEditShiftModal = (shift: ShiftSlot) => {
    if (!currentUser) return;
    if (isLeadOrAdminRole(currentUser.preferredRole) && onEditShift) {
      onEditShift(shift);
      return;
    }
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const mySlot = shift.participants.find(
      (p) =>
        p.volunteerId === currentUser.id ||
        (userDigits.length >= 7 && p.phone.replace(/\D/g, '') === userDigits),
    );
    setEditSlotRole(mySlot?.role || currentUser.preferredRole);
    setEditSlotMode(
      mySlot?.participationMode ||
        (shift.category === 'online'
          ? 'online'
          : currentUser.participationMode || 'onsite'),
    );
    setEditSlotLang(mySlot?.languages || currentUser.languages);
    setEditSlotDesk(mySlot?.desk || shift.deskType || 'Registration Desk');
    setEditTargetShiftId(shift.id);
    setEditShiftTarget(shift);
  };

  const handleSaveMyShiftEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editShiftTarget || !currentUser) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const userDigits = currentUser.phone.replace(/\D/g, '');
    const prevSlot = editShiftTarget.participants.find(
      (p) =>
        p.volunteerId === currentUser.id ||
        (userDigits.length >= 7 && p.phone.replace(/\D/g, '') === userDigits),
    );
    const prevShiftId = editShiftTarget.id;
    const prevRole = prevSlot?.role || currentUser.preferredRole;
    const prevMode =
      prevSlot?.participationMode ||
      (editShiftTarget.category === 'online'
        ? 'online'
        : currentUser.participationMode || 'onsite');
    const prevLang = prevSlot?.languages || currentUser.languages;
    const prevDesk =
      prevSlot?.desk ||
      (editShiftTarget.category === 'registration'
        ? editShiftTarget.deskType
        : undefined);

    try {
      const selectedTarget =
        editTargetShiftId !== editShiftTarget.id
          ? shifts.find((s) => s.id === editTargetShiftId)
          : editShiftTarget;

      const res = await apiService.updateMyShiftSlot(editShiftTarget.id, {
        role: editSlotRole,
        participationMode: editSlotMode,
        languages: editSlotLang,
        desk:
          selectedTarget?.category === 'registration'
            ? editSlotDesk
            : undefined,
        targetShiftId:
          editTargetShiftId && editTargetShiftId !== editShiftTarget.id
            ? editTargetShiftId
            : undefined,
      });

      if (res.sourceShift) {
        onShiftSaved(res.sourceShift);
      }
      onShiftSaved(res.shift);

      const newShiftId = res.shift.id;
      const movedBack = res.moved;
      const formattedResDate = formatDateWithYear(res.shift.date, lang);
      onPushUndo?.(
        movedBack
          ? isLo
            ? `ຍ້າຍຮອບໄປວັນທີ ${formattedResDate}`
            : `Rescheduled shift to ${formattedResDate}`
          : isLo
            ? `ອັບເດດຂໍ້ມູນຮອບ ${formattedResDate}`
            : `Updated shift details for ${formattedResDate}`,
        async () => {
          const reverted = await apiService.updateMyShiftSlot(newShiftId, {
            role: prevRole,
            participationMode: prevMode,
            languages: prevLang,
            desk: prevDesk,
            targetShiftId: movedBack ? prevShiftId : undefined,
          });
          if (reverted.sourceShift) onShiftSaved(reverted.sourceShift);
          onShiftSaved(reverted.shift);
        },
      );

      const targetLeads =
        res.shift.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || (isLo ? 'ຜູ້ດູແລລະບົບ' : 'Admin');
      setSuccessMsg(
        res.moved
          ? res.pendingAdminApproval
            ? isLo
              ? `ຍ້າຍຄຳຂໍໄປວັນທີ ${formattedResDate} (${res.shift.timeRange}) ແລ້ວ — ລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດເນື່ອງຈາກຄົບ 5 ຄົນແລ້ວ.`
              : `Moved request to ${formattedResDate} (${res.shift.timeRange}) — notification sent to Admin & Shift Lead (${targetLeads}). Pending Admin approval because 5/5 regular slots are filled.`
            : isLo
              ? `ຍ້າຍຮອບອາສາໄປວັນທີ ${formattedResDate} (${res.shift.timeRange}) ແລ້ວ. ແຈ້ງເຕືອນຫາຜູ້ນຳຮອບ (${targetLeads}) ແລ້ວ.`
              : `Moved your shift to ${formattedResDate} (${res.shift.timeRange}). Notification sent to Admin & Shift Lead (${targetLeads}).`
          : isLo
            ? `ອັບເດດລາຍລະອຽດຮອບວັນທີ ${formattedResDate} (${res.shift.timeRange}) ແລ້ວ.`
            : `Updated your shift details for ${formattedResDate} (${res.shift.timeRange}).`,
      );
      if (res.moved) {
        setLastShiftAlert({
          action: 'joined',
          shift: res.shift,
          pendingAdminApproval: res.pendingAdminApproval,
        });
      }
      setEditShiftTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດອັບເດດຮອບອາສາໄດ້.'
            : 'Could not update shift.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAccountApprovalDecision = async (
    shift: ShiftSlot,
    participant: ShiftParticipant,
    decision: 'approve' | 'decline',
  ) => {
    if (!onDecideApproval) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onDecideApproval(shift, participant.id, decision);
      const formattedShiftDate = formatDateWithYear(shift.date, lang);
      setSuccessMsg(
        decision === 'approve'
          ? isLo
            ? `ອະນຸມັດ ${getDisplayName(participant)} ເປັນອາສາເພີ່ມເຕີມສຳລັບວັນທີ ${formattedShiftDate} (${shift.timeRange}) ແລ້ວ.`
            : `Approved ${getDisplayName(participant)} as an extra volunteer for ${formattedShiftDate} (${shift.timeRange}).`
          : isLo
            ? `ປະຕິເສດຄຳຂໍເຂົ້າຮ່ວມເພີ່ມເຕີມຂອງ ${getDisplayName(participant)} ວັນທີ ${formattedShiftDate}.`
            : `Declined extra spot request for ${getDisplayName(participant)} on ${formattedShiftDate}.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ດຳເນີນການອະນຸມັດບໍ່ສຳເລັດ.'
            : 'Failed to process approval.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAccountCancelDecision = async (
    shift: ShiftSlot,
    participant: ShiftParticipant,
    decision: 'approve' | 'decline',
  ) => {
    if (!onDecideCancelRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onDecideCancelRequest(shift, participant.id, decision);
      const formattedShiftDate = formatDateWithYear(shift.date, lang);
      setSuccessMsg(
        decision === 'approve'
          ? isLo
            ? `ກວດສອບ ແລະ ອະນຸມັດການຍົກເລີກຂອງ ${getDisplayName(participant)} ວັນທີ ${formattedShiftDate} (${shift.timeRange}) ແລ້ວ.`
            : `Verified & approved cancellation for ${getDisplayName(participant)} on ${formattedShiftDate} (${shift.timeRange}).`
          : isLo
            ? `ປະຕິເສດຄຳຂໍຍົກເລີກຂອງ ${getDisplayName(participant)} ວັນທີ ${formattedShiftDate}. ອາສາສະໝັກຍັງຢູ່ໃນຕາຕະລາງ.`
            : `Declined cancellation request for ${getDisplayName(participant)} on ${formattedShiftDate}. Volunteer remains scheduled.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ດຳເນີນການຄຳຂໍຍົກເລີກບໍ່ສຳເລັດ.'
            : 'Failed to process cancellation decision.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (!currentUser) {
    return (
      <AccountAuthView
        lang={lang}
        appsScriptUrl={appsScriptUrl}
        leadCodeConfigured={leadCodeConfigured}
        resetCodeConfigured={resetCodeConfigured}
        onLeadCodeConfiguredChange={setLeadCodeConfigured}
        onResetCodeConfiguredChange={setResetCodeConfigured}
        onAuthSuccess={onAuthSuccess}
        onDirtyChange={onDirtyChange}
      />
    );
  }

  // Logged-In Volunteer / Admin Profile Dashboard
  const isLead = isLeadOrAdminRole(currentUser.preferredRole);
  const isAdmin = currentUser.preferredRole === 'Admin';
  const isMainAdminGoogle = Boolean(
    isAdmin &&
      currentUser.googleAuthVerified === true &&
      isMainAdminEmail(currentUser.email),
  );
  const visibleRecordedUsers = recordedUsers.filter((u) => {
    if (isAdmin) return true;
    if (currentUser.preferredRole === 'Volunteer Lead') {
      return u.id === currentUser.id || !isLeadOrAdminRole(u.preferredRole);
    }
    return u.id === currentUser.id;
  });
  const deletableUsersCount = visibleRecordedUsers.filter(
    (u) => u.id !== currentUser.id && !isMainAdminEmail(u.email),
  ).length;

  const handleChangeUserRole = async (
    target: VolunteerUser,
    nextRole: VolunteerRole,
  ) => {
    if (!isAdmin || updatingRoleUserId || deletingUserId || deletingAllUsers) {
      return;
    }
    if (target.id === currentUser.id || isMainAdminEmail(target.email)) {
      return;
    }
    if (target.preferredRole === nextRole) return;

    setUpdatingRoleUserId(target.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.adminUpdateUserRole(
        target,
        nextRole,
        appsScriptUrl,
      );
      setRecordedUsers(res.users);
      if (res.directory) {
        onDirectoryUpdated?.(res.directory);
      }
      if (res.shifts) {
        onRestoreShiftsState?.(res.shifts);
      }
      const userLabel = getDisplayName(target);
      const roleLabel = getRoleLabel(nextRole, lang);
      const leaderSyncNote =
        nextRole === 'Volunteer Lead'
          ? isLo
            ? ' ແລະ ເພີ່ມເຂົ້າໃນລາຍຊື່ຕິດຕໍ່ໂດຍກົງຜູ້ນຳອາສາແລ້ວ.'
            : ' and added to Direct Contact to Volunteer Leaders.'
          : target.preferredRole === 'Volunteer Lead'
            ? isLo
              ? ' ແລະ ລຶບອອກຈາກລາຍຊື່ຕິດຕໍ່ໂດຍກົງຜູ້ນຳອາສາແລ້ວ.'
              : ' and removed from Direct Contact to Volunteer Leaders.'
            : '.';
      setSuccessMsg(
        isLo
          ? `ປ່ຽນໜ້າທີ່ຂອງ "${userLabel}" ເປັນ "${roleLabel}" ສຳເລັດແລ້ວ${leaderSyncNote}`
          : `Updated "${userLabel}" role to ${roleLabel}${leaderSyncNote}`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດປ່ຽນໜ້າທີ່ຂອງຜູ້ໃຊ້ນີ້ໄດ້. ກະລຸນາລອງໃໝ່.'
            : 'Failed to update user role. Please try again.',
      );
    } finally {
      setUpdatingRoleUserId(null);
    }
  };

  const handleConfirmDeleteSingleUser = async () => {
    const target = deleteUserTarget;
    if (!isAdmin || !target || deletingUserId || deletingAllUsers) return;
    if (target.id === currentUser.id || isMainAdminEmail(target.email)) {
      setDeleteUserTarget(null);
      return;
    }

    setDeletingUserId(target.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.adminDeleteUser(target, appsScriptUrl);
      setRecordedUsers(res.users);
      if (res.leadGrants) {
        setLeadGrants(res.leadGrants);
      }
      if (res.directory) {
        onDirectoryUpdated?.(res.directory);
      }
      onUsersCascadeDeleted?.({
        shifts: res.shifts,
        directory: res.directory,
        certificateRecords: res.certificateRecords,
      });
      setDeleteUserTarget(null);
      const deletedLabel = getDisplayName(target);
      setSuccessMsg(
        isLo
          ? `ລຶບບັນຊີ "${deletedLabel}" ພ້ອມຂໍ້ມູນຮອບອາສາ, ການເຂົ້າຮ່ວມ, ການອະນຸຍາດຜູ້ນຳອາສາ, ການແຈ້ງເຕືອນ ແລະ ໃບຢັ້ງຢືນທັງໝົດສຳເລັດແລ້ວ.`
          : `Permanently deleted "${deletedLabel}" and removed all associated shift sign-ups, attendance records, leader entries, notifications, and certificates.`,
      );
    } catch (err) {
      setDeleteUserTarget(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? 'ບໍ່ສາມາດລຶບບັນຊີຜູ້ໃຊ້ນີ້ໄດ້. ກະລຸນາລອງໃໝ່.'
            : 'Failed to delete this user account. Please try again.',
      );
    } finally {
      setDeletingUserId(null);
    }
  };

  const handleConfirmDeleteAllUsers = async () => {
    if (!isMainAdminGoogle || deletingAllUsers) return;
    setDeletingAllUsers(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiService.adminDeleteAllUsers(appsScriptUrl);
      setRecordedUsers(res.users);
      setLeadGrants(res.leadGrants || []);
      if (res.directory) {
        onDirectoryUpdated?.(res.directory);
      }
      onUsersCascadeDeleted?.({
        shifts: res.shifts,
        directory: res.directory,
        certificateRecords: res.certificateRecords,
      });
      setConfirmDeleteAllUsersOpen(false);
      setSuccessMsg(
        isLo
          ? `ລຶບບັນຊີຜູ້ໃຊ້ທັງໝົດ ${res.deletedCount} ບັນຊີ ພ້ອມຮອບອາສາ, ຂໍ້ມູນການເຂົ້າຮ່ວມ, ຜູ້ນຳອາສາ ແລະ ໃບຢັ້ງຢືນທັງໝົດສຳເລັດແລ້ວ (ຮັກສາບັນຊີ Main Admin ${MAIN_ADMIN_EMAIL} ໄວ້).`
          : `Deleted ${res.deletedCount} user account${res.deletedCount === 1 ? '' : 's'} along with all associated shift rosters, attendance records, leader contacts, notifications, and certificates. Main Admin (${MAIN_ADMIN_EMAIL}) was kept.`,
      );
    } catch (err) {
      setConfirmDeleteAllUsersOpen(false);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isLo
            ? `ສະເພາະ Main Admin ທີ່ເຂົ້າລະບົບດ້ວຍ Google (${MAIN_ADMIN_EMAIL}) ເທົ່ານັ້ນຈຶ່ງສາມາດລຶບຜູ້ໃຊ້ທັງໝົດໄດ້.`
            : `Only Main Admin signed in with Google (${MAIN_ADMIN_EMAIL}) can delete all users.`,
      );
    } finally {
      setDeletingAllUsers(false);
    }
  };

  return (
    <div className="space-y-6">
      {successMsg && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-[#111111] space-y-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FB5A0A]" />
            <span>{successMsg}</span>
          </div>
          {lastShiftAlert &&
            (() => {
              const { adminLink, leadLinks } =
                buildShiftLeadAndAdminWhatsAppLinks(
                  lastShiftAlert.shift,
                  getDisplayName(currentUser),
                  lastShiftAlert.action,
                  Boolean(lastShiftAlert.pendingAdminApproval),
                  lang,
                  directoryLeaders,
                );
              return (
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <span className="text-xs font-medium text-[#111111]">
                    {isLo ? 'ແຈ້ງທາງ WhatsApp:' : 'WhatsApp Alert:'}
                  </span>
                  <a
                    href={adminLink.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#FB5A0A] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#E04D05]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    {isLo
                      ? `ແຈ້ງ ${adminLink.name}`
                      : `Notify ${adminLink.name}`}
                  </a>
                  {leadLinks.map((lead) => (
                    <a
                      key={lead.name}
                      href={lead.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#111111] hover:bg-orange-100"
                    >
                      <MessageCircle className="h-3.5 w-3.5 text-[#FB5A0A]" />
                      {isLo
                        ? `ແຈ້ງຜູ້ນຳຮອບ: ${lead.name}`
                        : `Notify Shift Lead: ${lead.name}`}
                    </a>
                  ))}
                </div>
              );
            })()}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Profile Header Card */}
      <section
        id="volunteer-profile-section"
        ref={profileSectionRef}
        className="relative overflow-hidden rounded-2xl bg-white border border-slate-200 p-6 pt-7 shadow-xs scroll-mt-20"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#FB5A0A] via-[#FF7D3B] to-[#FB5A0A]"
        />
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <button
                type="button"
                onClick={() => onOpenSettings?.(true)}
                title={
                  isLo
                    ? 'ຄລິກເພື່ອປ່ຽນຮູບ Avatar ຫຼື ແກ້ໄຂໂປຣໄຟລ໌ໃນການຕັ້ງຄ່າ'
                    : 'Click to change avatar or edit profile in Settings'
                }
                aria-label={
                  isLo
                    ? 'ປ່ຽນຮູບ Avatar ຫຼື ແກ້ໄຂໂປຣໄຟລ໌'
                    : 'Change avatar or edit profile'
                }
                className="group relative shrink-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB5A0A]"
              >
                <ProfileAvatar
                  avatarId={currentUser.avatarId}
                  fullName={currentUser.fullName}
                  nickname={currentUser.nickname}
                  size="lg"
                  className="transition-transform group-hover:scale-[1.03]"
                />
                <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#FB5A0A] text-white shadow-sm transition-transform group-hover:scale-110">
                  <Edit3 className="h-3 w-3" />
                </span>
              </button>

              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#FB5A0A]">
                  {getRoleLabel(currentUser.preferredRole, lang)} ·{' '}
                  {getModeLabel(
                    currentUser.participationMode || 'onsite',
                    lang,
                  )}{' '}
                  · {getSpokenLangLabel(currentUser.languages, lang)}
                  {currentUser.preferredRole === 'Admin'
                    ? isLo
                      ? ' · ສິດແກ້ໄຂຂໍ້ມູນເຕັມຮູບແບບ'
                      : ' · Full Manual Edit Privileges Active'
                    : ''}
                </p>
                <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111111] truncate">
                  {getDisplayName(currentUser)}
                </h1>
                <p className="mt-1 text-xs text-slate-600">
                  {isLo
                    ? 'ຊື່ ແລະ ນາມສະກຸນພາສາອັງກິດ (ສຳລັບໃບຢັ້ງຢືນ): '
                    : 'English Full Name (Certificate): '}
                  <span className="font-semibold text-[#111111]">
                    {currentUser.fullName}
                  </span>
                </p>
                <p className="mt-0.5 font-mono-tabular text-xs sm:text-sm text-slate-500">
                  {currentUser.phone}
                  {currentUser.email ? ` · ${currentUser.email}` : ''}
                </p>
              </div>
            </div>
          </div>

          {/* Shift Impact Summary Strip: Total Shift | Completed | Cancel/Not Show-up */}
          <div className="rounded-xl border border-slate-200 bg-[#FCFCFA] overflow-hidden">
            <div className="grid grid-cols-3 divide-x divide-slate-200">
              <div className="px-3 sm:px-5 py-3.5 sm:py-4 text-center sm:text-left">
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500">
                  {isLo ? 'ຮອບອາສາທັງໝົດ' : 'Total Shift'}
                </p>
                <p className="mt-1 text-2xl sm:text-3xl font-extrabold font-mono-tabular text-[#111111] leading-none">
                  {profileShiftStats.total}
                </p>
                <p className="mt-1.5 text-[11px] text-slate-500 hidden sm:block">
                  {isLo ? 'ຮອບທີ່ລົງທະບຽນທັງໝົດ' : 'Registered shifts'}
                </p>
              </div>

              <div className="px-3 sm:px-5 py-3.5 sm:py-4 text-center sm:text-left">
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500">
                  {isLo ? 'ສຳເລັດແລ້ວ' : 'Completed'}
                </p>
                <p
                  className={`mt-1 text-2xl sm:text-3xl font-extrabold font-mono-tabular leading-none ${
                    profileShiftStats.completed > 0
                      ? 'text-[#FB5A0A]'
                      : 'text-[#111111]'
                  }`}
                >
                  {profileShiftStats.completed}
                </p>
                <p className="mt-1.5 text-[11px] text-slate-500 hidden sm:block">
                  {profileShiftStats.total > 0
                    ? `${Math.round(
                        (profileShiftStats.completed /
                          profileShiftStats.total) *
                          100,
                      )}% ${isLo ? 'ສຳເລັດ' : 'completion rate'}`
                    : isLo
                      ? 'ຍັງບໍ່ມີຮອບທີ່ສຳເລັດ'
                      : 'Verified completed'}
                </p>
              </div>

              <div className="px-3 sm:px-5 py-3.5 sm:py-4 text-center sm:text-left">
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500">
                  {isLo ? 'ຍົກເລີກ / ບໍ່ມາຮ່ວມ' : 'Cancel / Not Show-up'}
                </p>
                <p
                  className={`mt-1 text-2xl sm:text-3xl font-extrabold font-mono-tabular leading-none ${
                    profileShiftStats.cancelOrNoShow > 0
                      ? 'text-rose-700'
                      : 'text-slate-400'
                  }`}
                >
                  {profileShiftStats.cancelOrNoShow}
                </p>
                <p className="mt-1.5 text-[11px] text-slate-500 hidden sm:block">
                  {profileShiftStats.cancelOrNoShow === 0
                    ? isLo
                      ? 'ບໍ່ມີປະຫວັດຂາດຮອບ'
                      : 'Perfect attendance'
                    : isLo
                      ? 'ລວມຄຳຂໍຍົກເລີກ / ຂາດຮອບ'
                      : 'Canceled or missed'}
                </p>
              </div>
            </div>

            {profileShiftStats.total > 0 && (
              <div className="h-1.5 w-full bg-slate-200/80">
                <div
                  className="h-full bg-[#FB5A0A] transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (profileShiftStats.completed /
                          profileShiftStats.total) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Admin-Only Volunteer Password Reset Code Box inside Admin Profile */}
        {isAdmin && (
          <div className="mt-5 pt-5 border-t border-slate-100">
            <div className="rounded-xl border border-slate-200 bg-[#FCFCFA] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <h2 className="text-sm font-bold text-[#111111] flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[#FB5A0A]" />
                    {isLo
                      ? 'ລະຫັດທີມສຳລັບຕັ້ງລະຫັດຜ່ານໃໝ່ (ສະເພາະຜູ້ດູແລລະບົບ)'
                      : 'Volunteer Password Reset Code (Admin Only)'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {hasEnvResetCode
                      ? isLo
                        ? 'ລະຫັດທີມຖືກຕັ້ງຄ່າຜ່ານລະບົບເຊີບເວີແລ້ວ.'
                        : 'The shared volunteer reset code is configured via server environment Secrets.'
                      : resetCodeConfigured
                        ? isLo
                          ? 'ລະຫັດທີມກຳລັງເປີດໃຊ້ງານ. ອາສາສະໝັກທີ່ລືມລະຫັດຜ່ານສາມາດໃຊ້ລະຫັດນີ້ຕັ້ງລະຫັດຜ່ານໃໝ່ໄດ້.'
                          : 'Shared team reset code is active. Volunteers who forgot their password can use it to set a new password.'
                        : isLo
                          ? 'ຍັງບໍ່ໄດ້ຕັ້ງຄ່າລະຫັດທີມ. ກະລຸນາປ້ອນລະຫັດດ້ານລຸ່ມເພື່ອເປີດໃຊ້ງານ.'
                          : 'No volunteer reset code is set yet. Enter a shared team code below to enable self-service password resets.'}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${
                    resetCodeConfigured
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {resetCodeConfigured
                    ? isLo
                      ? 'ເປີດໃຊ້ງານແລ້ວ'
                      : 'Active'
                    : isLo
                      ? 'ຍັງບໍ່ໄດ້ຕັ້ງຄ່າ'
                      : 'Not Configured'}
                </span>
              </div>

              {!hasEnvResetCode && (
                <form
                  onSubmit={handleAdminUpdateResetCode}
                  className="flex flex-wrap items-center gap-2.5"
                >
                  <input
                    type="text"
                    required
                    minLength={4}
                    value={adminNewResetCode}
                    onChange={(e) => setAdminNewResetCode(e.target.value)}
                    placeholder={
                      isLo
                        ? 'ຕັ້ງ ຫຼື ປ່ຽນລະຫັດທີມສຳລັບອາສາ (ຢ່າງໜ້ອຍ 4 ຕົວ)'
                        : 'Set or update shared volunteer reset code (min 4 chars)'
                    }
                    className="flex-1 min-w-[240px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
                  />
                  <button
                    type="submit"
                    disabled={busy || adminNewResetCode.trim().length < 4}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-4 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {resetCodeConfigured
                      ? isLo
                        ? 'ປ່ຽນລະຫັດທີມ'
                        : 'Update Reset Code'
                      : isLo
                        ? 'ເປີດໃຊ້ງານລະຫັດທີມ'
                        : 'Activate Reset Code'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </section>

      {/* My Project Certificate Eligibility Card */}
      {myCertificateSummary && (() => {
        const hasCompletedShift =
          myCertificateSummary.completedCount >= 1 ||
          Boolean(myCertificateSummary.verified);
        const canRequestEarlyHere = Boolean(
          onRequestEarlyCertificate &&
            !myCertificateSummary.verified &&
            !myCertificateSummary.earlyRequest &&
            myCertificateSummary.remainingScheduledCount === 0 &&
            (myCertificateSummary.completedCount >= 1 ||
              (myCertificateSummary.pendingLeaderVerifyCount || 0) >= 1),
        );
        const approvedSnapshot =
          myCertificateSummary.verified &&
          typeof myCertificateSummary.approvedCompletedCount === 'number'
            ? myCertificateSummary.approvedCompletedCount
            : null;
        return (
          <section
            id="account-my-certificate-section"
            className={`rounded-2xl border p-6 transition-all scroll-mt-28 ${
              hasCompletedShift
                ? 'bg-[#FB5A0A] border-[#E04D05] text-white shadow-sm'
                : 'bg-white border-slate-200 text-[#111111]'
            } ${
              highlightedSection === 'my-certificate'
                ? 'ring-4 ring-[#FB5A0A]/40 ring-offset-2'
                : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Award
                  className={`h-6 w-6 shrink-0 mt-0.5 ${
                    hasCompletedShift ? 'text-white' : 'text-[#FB5A0A]'
                  }`}
                />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      className={`text-lg font-bold ${
                        hasCompletedShift ? 'text-white' : 'text-[#111111]'
                      }`}
                    >
                      {isLo ? 'ໃບຢັ້ງຢືນຂອບໃຈ' : 'Thank You Certificate'}
                    </h2>
                    {myCertificateSummary.earlyRequest &&
                      !myCertificateSummary.verified && (
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            hasCompletedShift
                              ? 'bg-white/20 text-white'
                              : 'bg-sky-100 text-sky-900'
                          }`}
                        >
                          {isLo ? 'ຄຳຂໍລ່ວງໜ້າ (Early Request)' : 'Early Request Sent'}
                        </span>
                      )}
                  </div>
                  <p
                    className={`text-xs ${
                      hasCompletedShift ? 'text-white/90' : 'text-slate-600'
                    }`}
                  >
                    {isLo ? 'ຊື່ເທິງໃບຢັ້ງຢືນ: ' : 'Certificate Name: '}
                    <span
                      className={`font-semibold ${
                        hasCompletedShift ? 'text-white' : 'text-[#111111]'
                      }`}
                    >
                      {myCertificateSummary.fullName}
                    </span>{' '}
                    · {isLo ? 'ປະເພດ: ' : 'Type: '}
                    <span
                      className={`font-semibold ${
                        hasCompletedShift ? 'text-white' : 'text-[#111111]'
                      }`}
                    >
                      {getCertificateTypeLabel(
                        myCertificateSummary.certificateType,
                        lang,
                      )}
                    </span>{' '}
                    · {isLo ? 'ສຳເລັດແລ້ວ: ' : 'Completed: '}
                    <span
                      className={`font-mono-tabular font-bold ${
                        hasCompletedShift ? 'text-white' : 'text-[#111111]'
                      }`}
                    >
                      {myCertificateSummary.completedCount}
                    </span>{' '}
                    (
                    {isLo
                      ? `${myCertificateSummary.onsiteCompletedCount} ລົງພື້ນທີ່, ${myCertificateSummary.onlineCompletedCount} ອອນລາຍ`
                      : `${myCertificateSummary.onsiteCompletedCount} On-Site, ${myCertificateSummary.onlineCompletedCount} Online`}
                    )
                  </p>
                  <p
                    className={`text-xs ${
                      hasCompletedShift ? 'text-white/90' : 'text-slate-500'
                    }`}
                  >
                    {myCertificateSummary.verified
                      ? `${copy.certificates.unlockedLabel}${
                          myCertificateSummary.verifiedBy
                            ? isLo
                              ? ` ໂດຍ ${myCertificateSummary.verifiedBy}`
                              : ` by ${myCertificateSummary.verifiedBy}`
                            : ''
                        }${
                          approvedSnapshot !== null
                            ? isLo
                              ? ` · ນັບ ${approvedSnapshot} ຮອບທີ່ອະນຸມັດ`
                              : ` · ${approvedSnapshot} verified shift${approvedSnapshot === 1 ? '' : 's'} counted`
                            : ''
                        }`
                      : myCertificateSummary.leaderVerified
                        ? isLo
                          ? `ຜູ້ນຳອາສາກວດສອບແລ້ວ (${myCertificateSummary.leaderVerifiedBy || 'Leader'}) · ລໍຖ້າ Admin ອະນຸມັດສຸດທ້າຍ (ເບິ່ງຕົວຢ່າງໄດ້, ລັອກ Save/Print)`
                          : `Leader Verified (${myCertificateSummary.leaderVerifiedBy || 'Leader'}) · Pending Admin Final Approval (Preview available; Save & Print locked)`
                        : isLo
                          ? `ລໍຖ້າກວດສອບ ແລະ Admin ອະນຸມັດ · ເປີດປົກກະຕິ 1 ອາທິດຫຼັງຈົບໂຄງການ (${projectReleaseStatus.releaseDateLabel})`
                          : `Pending Leader Verify → Admin Approval · Standard window opens 1 week after last scheduled day (${projectReleaseStatus.releaseDateLabel})`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canRequestEarlyHere && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleQuickRequestEarlyCertificate(
                        myCertificateSummary.periodLabel,
                      )
                    }
                    className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-50 ${
                      hasCompletedShift
                        ? 'border-white/40 bg-white/15 text-white hover:bg-white/25'
                        : 'border-[#FB5A0A] bg-orange-50 text-[#FB5A0A] hover:bg-orange-100'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {isLo ? 'ຂໍໃບຢັ້ງຢືນລ່ວງໜ້າ' : 'Request Early'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setInspectedProfile(null);
                    onOpenSettings?.(true);
                  }}
                  className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    hasCompletedShift
                      ? 'border-white/40 bg-white/15 text-white hover:bg-white/25'
                      : 'border-slate-300 bg-white text-[#111111] hover:bg-slate-50'
                  }`}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  {isLo ? 'ກວດສອບຂໍ້ມູນສ່ວນຕົວ' : 'Recheck Profile'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCertificate(myCertificateSummary)}
                  className={`min-h-[42px] inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    hasCompletedShift
                      ? myCertificateSummary.verified
                        ? 'bg-white text-[#FB5A0A] hover:bg-orange-50 shadow-xs'
                        : 'bg-white text-[#111111] hover:bg-orange-50 shadow-xs'
                      : myCertificateSummary.verified
                        ? 'bg-[#FB5A0A] text-white hover:bg-[#E04D05]'
                        : 'border border-slate-300 bg-[#FCFCFA] text-[#111111] hover:bg-slate-100'
                  }`}
                >
                  {myCertificateSummary.verified ? (
                    <Award className="h-4 w-4" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  {myCertificateSummary.verified
                    ? copy.certificates.printPdfBtn
                    : isLo
                      ? 'ເບິ່ງຕົວຢ່າງໃບຢັ້ງຢືນ'
                      : 'Preview Certificate'}
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {/* My Upcoming & Past Shifts with Multi-Year & Cycle Filter */}
      <section
        id="account-my-shifts-section"
        className={`rounded-2xl bg-white border border-slate-200 p-6 scroll-mt-28 transition-all ${
          highlightedSection === 'my-shifts' && !highlightedShiftId
            ? 'ring-2 ring-[#FB5A0A] ring-offset-2'
            : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111111]">
              {copy.account.myShiftsTitle}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {isLo
                ? 'ຮອບອາສາທີ່ເຫຼືອເວລາໜ້ອຍກວ່າ 72 ຊົ່ວໂມງຈະປິດຮັບການປ່ຽນແປງເພື່ອປົກປ້ອງການດູແລຄົນເຈັບ.'
                : 'Shifts within 72 hours are locked to protect ward coverage.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {myShiftYears.length > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-[#FCFCFA] px-2.5 py-1 text-xs">
                <Calendar className="h-3.5 w-3.5 text-[#FB5A0A]" />
                <select
                  aria-label={copy.common.yearFilterLabel}
                  value={myYearFilter}
                  onChange={(e) =>
                    setMyYearFilter(
                      e.target.value === 'all' ? 'all' : Number(e.target.value),
                    )
                  }
                  className="bg-transparent font-semibold text-[#111111] focus:outline-none"
                >
                  <option value="all">{copy.common.allYears}</option>
                  {myShiftYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {myShiftCycles.length > 1 && (
              <select
                aria-label={copy.common.cycleFilterLabel}
                value={myCycleFilter}
                onChange={(e) => setMyCycleFilter(e.target.value)}
                className="min-h-[34px] rounded-lg border border-slate-200 bg-[#FCFCFA] px-2.5 py-1 text-xs font-semibold text-[#111111]"
              >
                <option value="all">{copy.common.allCycles}</option>
                {myShiftCycles.map((ck) => (
                  <option key={ck} value={ck}>
                    {formatCycleLabel(ck, lang)}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={onNavigateSchedule}
              className="min-h-[38px] rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:bg-slate-50"
            >
              {isLo ? 'ເບິ່ງຮອບອາສາທັງໝົດ' : 'Browse All Shifts'}
            </button>
          </div>
        </div>

        {filteredMyShifts.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-[#FCFCFA] p-8 text-center">
            <p className="text-sm text-slate-600">
              {myShifts.length === 0
                ? isLo
                  ? 'ທ່ານຍັງບໍ່ໄດ້ລົງຊື່ເຂົ້າຮ່ວມຮອບອາສາເທື່ອ.'
                  : 'You have not joined any shifts yet.'
                : isLo
                  ? 'ບໍ່ພົບຮອບອາສາໃນປີ ຫຼື ຮອບໂຄງການທີ່ເລືອກ.'
                  : 'No shifts found for the selected year or program cycle.'}
            </p>
            <button
              type="button"
              onClick={
                myShifts.length === 0
                  ? onNavigateSchedule
                  : () => {
                      setMyYearFilter('all');
                      setMyCycleFilter('all');
                    }
              }
              className="mt-3 min-h-[40px] rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
            >
              {myShifts.length === 0
                ? isLo
                  ? 'ເຂົ້າຮ່ວມຮອບອາສາໃນຕາຕະລາງ'
                  : 'Join a Shift in Volunteer Schedule'
                : copy.common.allYears}
            </button>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {filteredMyShifts.map((shift) => {
              const locked = isShiftWithin72Hours(shift);
              const withinOneWeek = isShiftWithinOneWeek(shift);
              const userDigits = currentUser.phone.replace(/\D/g, '');
              const mySlot = shift.participants.find(
                (p) =>
                  p.volunteerId === currentUser.id ||
                  (userDigits.length >= 7 &&
                    p.phone.replace(/\D/g, '') === userDigits),
              );
              const isPendingAdmin =
                getParticipantApprovalStatus(mySlot) === 'pending_admin';
              const isPendingCancel =
                mySlot?.cancelRequest?.status === 'pending_approval';
              const timing = getShiftPlanTimingMeta(shift, lang);
              return (
                <div
                  key={shift.id}
                  data-my-shift-id={shift.id}
                  className={`flex flex-wrap items-center justify-between gap-4 p-4 transition-colors ${
                    highlightedShiftId === shift.id
                      ? 'bg-[#FB5A0A]/10 ring-2 ring-inset ring-[#FB5A0A]'
                      : ''
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      {!shift.isPrepWindow &&
                        (timing.isTomorrowOnPlan || timing.isUpcoming) &&
                        (timing.isTomorrowOnPlan ? (
                          <span className="inline-flex items-center rounded bg-[#FB5A0A] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                            {timing.badgeLabel}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded border border-[#FB5A0A]/50 bg-[#FB5A0A]/5 px-1.5 py-0.5 text-[10px] font-mono-tabular font-bold text-[#FB5A0A]">
                            <Clock className="h-2.5 w-2.5" />
                            {timing.badgeLabel}
                          </span>
                        ))}
                      <button
                        type="button"
                        onClick={() =>
                          onOpenShiftInSchedule
                            ? onOpenShiftInSchedule(shift)
                            : onNavigateSchedule()
                        }
                        className="font-semibold text-[#111111] hover:text-[#FB5A0A] hover:underline"
                      >
                        {formatDateWithYear(shift.date, lang)}
                      </button>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {shift.timeRange}
                      </span>
                      <span className="rounded bg-[#FCFCFA] border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {formatCycleLabel(getShiftCycleKey(shift), lang)}
                      </span>
                      {isPendingAdmin && (
                        <span className="inline-flex items-center rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                          {copy.schedule.pendingApprovalBadge}
                        </span>
                      )}
                      {isPendingCancel && (
                        <span className="inline-flex items-center rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-900">
                          {isLo
                            ? 'ລໍຖ້າຜູ້ດູແລລະບົບ / ຜູ້ນຳອາສາອະນຸມັດຍົກເລີກ'
                            : 'Cancel Pending Lead/Admin Approval'}
                        </span>
                      )}
                      {locked && mySlot?.status !== 'Complete' && (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                          <Lock className="h-3.5 w-3.5" />
                          {copy.schedule.lockedBadge}
                        </span>
                      )}
                      {mySlot?.status === 'Complete' && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                          <CheckCircle2 className="h-3 w-3" />
                          {isLo
                            ? 'ສຳເລັດຮອບ (ຜູ້ນຳຢືນຢັນແລ້ວ)'
                            : 'Completed (Leader Verified)'}
                        </span>
                      )}
                      {mySlot?.status !== 'Complete' &&
                        mySlot?.completionConfirm?.status ===
                          'volunteer_confirmed' && (
                          <span className="inline-flex items-center gap-1 rounded bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                            <CheckCircle2 className="h-3 w-3" />
                            {isLo
                              ? 'ຢືນຢັນສຳເລັດແລ້ວ · ລໍຖ້າຜູ້ນຳກວດສອບ'
                              : 'Confirmed Completed · Awaiting Leader Verify'}
                          </span>
                        )}
                      {mySlot?.status !== 'Complete' &&
                        mySlot?.completionConfirm?.status ===
                          'leader_declined' && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            {isLo
                              ? 'ຜູ້ນຳສົ່ງກັບ — ກະລຸນາກວດສອບຄືນ'
                              : 'Returned by Leader — Please re-confirm'}
                          </span>
                        )}
                    </div>
                    <p className="mt-1 text-sm font-bold text-[#111111]">
                      {getShiftActivitiesText(shift, lang)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {isLo ? 'ຜູ້ນຳຮອບອາສາ: ' : 'Leads: '}
                      {shift.leaders
                        .map((l) =>
                          resolveLeaderDisplayName(l, directoryLeaders),
                        )
                        .join(', ')}
                    </p>
                    {isPendingCancel && mySlot?.cancelRequest && (
                      <p className="mt-1 text-xs text-amber-900">
                        {isLo ? 'ເຫດຜົນ: ' : 'Reason: '}
                        {mySlot.cancelRequest.reason} ·{' '}
                        {isLo ? 'ຜູ້ມາແທນ: ' : 'Cover: '}
                        {mySlot.cancelRequest.coverVolunteer}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isPendingAdmin &&
                      !isPendingCancel &&
                      mySlot &&
                      onConfirmMyCompletion &&
                      (mySlot.status === 'Complete' ? (
                        <span className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 whitespace-nowrap">
                          <CheckCircle2 className="h-4 w-4" />
                          {isLo ? 'ຢືນຢັນສຳເລັດແລ້ວ' : 'Verified Completed'}
                        </span>
                      ) : mySlot.completionConfirm?.status ===
                        'volunteer_confirmed' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleConfirmMyShiftCompletion(shift, false)
                          }
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-sky-700" />
                          {isLo ? 'ຍົກເລີກການຢືນຢັນສຳເລັດ' : 'Undo Completed'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleConfirmMyShiftCompletion(shift, true)
                          }
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {isLo ? 'ຢືນຢັນວ່າສຳເລັດຮອບແລ້ວ' : 'Confirm Completed'}
                        </button>
                      ))}

                    {mySlot?.status === 'Complete' ? null : isPendingCancel ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleWithdrawCancelRequest(shift)}
                          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-slate-50 whitespace-nowrap"
                        >
                          {isLo ? 'ຖອນຄຳຂໍຍົກເລີກ' : 'Keep Shift'}
                        </button>
                        <a
                          href={buildEmergencyLeadWhatsAppLink(
                            shift,
                            getDisplayName(currentUser),
                            lang,
                            directoryLeaders,
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-200 whitespace-nowrap"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {isLo ? 'ແຊັດຫາຜູ້ນຳທາງ WhatsApp' : 'WhatsApp Lead'}
                        </a>
                      </>
                    ) : withinOneWeek && !isLead && !isPendingAdmin ? (
                      <>
                        {!locked && (
                          <button
                            type="button"
                            onClick={() => openEditShiftModal(shift)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-orange-50 hover:border-orange-300 whitespace-nowrap"
                          >
                            <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A]" />
                            {copy.schedule.editShift}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCancelRequestTarget(shift)}
                          className="min-h-[40px] rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 whitespace-nowrap"
                        >
                          {isLo
                            ? 'ຂໍຍົກເລີກ (< 7 ວັນ)'
                            : 'Request Cancel (< 7d)'}
                        </button>
                        {locked && (
                          <a
                            href={buildEmergencyLeadWhatsAppLink(
                              shift,
                              getDisplayName(currentUser),
                              lang,
                              directoryLeaders,
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-200 whitespace-nowrap"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            {isLo
                              ? 'ແຊັດຫາຜູ້ນຳທາງ WhatsApp'
                              : 'WhatsApp Lead'}
                          </a>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditShiftModal(shift)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-orange-50 hover:border-orange-300 whitespace-nowrap"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-[#FB5A0A]" />
                          {copy.schedule.editShift}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancelTarget(shift)}
                          className="min-h-[40px] rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 whitespace-nowrap"
                        >
                          {copy.schedule.leaveShift}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Multi-Year Participation History Card */}
      {yearlyHistory.length > 0 && (
        <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-[#FB5A0A]" />
              <div>
                <h2 className="text-base font-bold text-[#111111]">
                  {copy.account.historyTitle}
                </h2>
                <p className="text-xs text-slate-500">
                  {isLo
                    ? 'ສະຫຼຸບການເຂົ້າຮ່ວມຮອບອາສາແຍກຕາມປີ ແລະ ຮອບໂຄງການ (ກົດປີເພື່ອກັ່ນຕອງຮອບອາສາຂອງຂ້ອຍ).'
                    : 'Your verified shift totals across every program year and cycle (click a year to filter your shifts below).'}
                </p>
              </div>
            </div>
            {myYearFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setMyYearFilter('all')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-[#111111] hover:bg-slate-50"
              >
                {copy.common.allYears}
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {yearlyHistory.map((item) => {
              const active = myYearFilter === item.year;
              return (
                <button
                  key={item.year}
                  type="button"
                  onClick={() =>
                    setMyYearFilter(active ? 'all' : item.year)
                  }
                  className={`text-left rounded-xl border p-4 transition-colors ${
                    active
                      ? 'border-[#FB5A0A] bg-orange-50/70'
                      : 'border-slate-200 bg-[#FCFCFA] hover:border-orange-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-base font-bold text-[#111111]">
                      {item.year}
                    </span>
                    <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-[#111111]">
                      {item.completed}/{item.total}{' '}
                      {isLo ? 'ສຳເລັດ' : 'done'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600">
                    {isLo
                      ? `${item.onsite} ລົງພື້ນທີ່ · ${item.online} ອອນລາຍ`
                      : `${item.onsite} On-Site · ${item.online} Online`}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 truncate">
                    {item.cycles
                      .map((c) => formatCycleLabel(c, lang))
                      .join(' · ')}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {isLead && inspectedProfile && (
        <section className="rounded-2xl bg-white border-2 border-[#FB5A0A]/60 p-6 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#FB5A0A]">
                {isLo
                  ? 'ກວດສອບຂໍ້ມູນ ແລະ ຮອບອາສາ (ກ່ອນຢືນຢັນໃບຢັ້ງຢືນ)'
                  : 'Profile & Shift Recheck (Before Verify & Unlock)'}
              </p>
              <h2 className="mt-1 text-xl font-bold text-[#111111]">
                {inspectedProfile.profile?.nickname?.trim()
                  ? `${inspectedProfile.profile.nickname} (${inspectedProfile.profile.fullName})`
                  : inspectedProfile.profile?.fullName ||
                    inspectedProfile.summary.fullName}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {inspectedProfile.profile
                  ? isLo
                    ? 'ກົງກັບບັນຊີອາສາສະໝັກທີ່ລົງທະບຽນແລ້ວ'
                    : 'Registered Volunteer Account Matched'
                  : isLo
                    ? 'ບັນທຶກຈາກລາຍຊື່ໃນຕາຕະລາງ'
                    : 'Shift / Roster Participant Record'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const target =
                    allCertificates.find(
                      (c) => c.key === inspectedProfile.summary.key,
                    ) || inspectedProfile.summary;
                  setSelectedCertificate(target);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {isLo
                  ? 'ກັບໄປໜ້າໃບຢັ້ງຢືນ ແລະ ຢືນຢັນ'
                  : 'Back to Certificate & Verify'}
              </button>
              <button
                type="button"
                onClick={() => setInspectedProfile(null)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copy.common.close}
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 bg-[#FCFCFA] p-4 text-xs">
            <div>
              <span className="block text-[11px] text-slate-500">
                {isLo
                  ? 'ຊື່ ແລະ ນາມສະກຸນພາສາອັງກິດ'
                  : 'English Full Name (Certificate)'}
                {inspectedProfile.profile?.nickname
                  ? isLo
                    ? ' · ຊື່ຫຼິ້ນ'
                    : ' · Nickname'
                  : ''}
              </span>
              <span className="font-semibold text-[#111111]">
                {inspectedProfile.profile?.fullName ||
                  inspectedProfile.summary.fullName}
                {inspectedProfile.profile?.nickname
                  ? ` · ${inspectedProfile.profile.nickname}`
                  : ''}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">
                {copy.account.phoneLabel}
              </span>
              <span className="font-mono-tabular font-semibold text-[#111111]">
                {inspectedProfile.profile?.phone ||
                  inspectedProfile.summary.phones?.join(', ') ||
                  (isLo ? 'ບໍ່ໄດ້ລະບຸ' : 'Not listed')}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">
                {isLo ? 'ອີເມວ' : 'Email'}
              </span>
              <span className="font-semibold text-[#111111]">
                {inspectedProfile.profile?.email ||
                  inspectedProfile.summary.emails?.join(', ') ||
                  (isLo ? 'ບໍ່ໄດ້ລະບຸ' : 'Not listed')}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">
                {isLo
                  ? 'ໜ້າທີ່, ຮູບແບບ ແລະ ພາສາ'
                  : 'Role, Mode & Languages'}
              </span>
              <span className="font-semibold text-[#111111]">
                {getRoleLabel(
                  inspectedProfile.profile?.preferredRole ||
                    inspectedProfile.summary.roles[0] ||
                    'Volunteer',
                  lang,
                )}{' '}
                ·{' '}
                {getModeLabel(
                  inspectedProfile.profile?.participationMode ||
                    inspectedProfile.summary.participationTypes[0] ||
                    'onsite',
                  lang,
                )}{' '}
                ·{' '}
                {getSpokenLangLabel(
                  inspectedProfile.profile?.languages ||
                    inspectedProfile.summary.languages,
                  lang,
                )}
              </span>
            </div>
          </div>

          {(() => {
            const liveSummary =
              allCertificates.find(
                (c) => c.key === inspectedProfile.summary.key,
              ) || inspectedProfile.summary;
            return (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
                <div className="font-mono-tabular">
                  <span className="text-[11px] text-slate-500 mr-2">
                    {isLo
                      ? 'ທັງໝົດ | ສຳເລັດ | ຍົກເລີກ / ບໍ່ມາ:'
                      : 'Total Shifts | Completed | Cancel / No-show:'}
                  </span>
                  <strong className="text-[#111111]">
                    {liveSummary.totalJoinedCount}
                  </strong>
                  <span className="mx-1.5 text-slate-300">|</span>
                  <strong className="text-emerald-700">
                    {liveSummary.completedCount}
                  </strong>
                  <span className="mx-1.5 text-slate-300">|</span>
                  <strong
                    className={
                      liveSummary.cancelOrNoShowCount > 0
                        ? 'text-rose-700'
                        : 'text-slate-600'
                    }
                  >
                    {liveSummary.cancelOrNoShowCount}
                  </strong>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {liveSummary.earlyRequest && (
                    <span className="inline-flex items-center rounded bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                      {isLo ? 'ຄຳຂໍລ່ວງໜ້າ (Early Request)' : 'Early Request'}
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                      liveSummary.verified
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : liveSummary.leaderVerified
                          ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {liveSummary.verified
                      ? isLo
                        ? 'Admin ອະນຸມັດແລ້ວ'
                        : 'Admin Approved'
                      : liveSummary.leaderVerified
                        ? isLo
                          ? 'ຂັ້ນ 1: ຜູ້ນຳກວດແລ້ວ · ລໍຖ້າ Admin'
                          : 'Step 1: Leader Verified · Pending Admin'
                        : isLo
                          ? 'ລໍຖ້າຜູ້ນຳກວດ → Admin ອະນຸມັດ'
                          : 'Pending Leader Verify → Admin Approval'}
                  </span>
                </div>
              </div>
            );
          })()}

          <div className="space-y-2">
            <h3 className="text-xs font-bold text-[#111111]">
              {isLo
                ? `ຮອບອາສາທີ່ບັນທຶກໄວ້ຂອງ ${inspectedProfile.profile?.fullName || inspectedProfile.summary.fullName}`
                : `Recorded Shifts for ${inspectedProfile.profile?.fullName || inspectedProfile.summary.fullName}`}
            </h3>
            {(() => {
              const targetKey = inspectedProfile.summary.key;
              const targetPhoneDigits = (
                inspectedProfile.profile?.phone ||
                inspectedProfile.summary.phones?.[0] ||
                ''
              ).replace(/\D/g, '');
              const matchedShifts = shifts.filter((s) =>
                s.participants.some(
                  (p) =>
                    p.name.trim().toLowerCase() === targetKey ||
                    (inspectedProfile.profile &&
                      p.volunteerId === inspectedProfile.profile.id) ||
                    (targetPhoneDigits.length >= 7 &&
                      p.phone.replace(/\D/g, '') === targetPhoneDigits),
                ),
              );
              if (matchedShifts.length === 0) {
                return (
                  <p className="text-xs text-slate-500">
                    {isLo
                      ? 'ບໍ່ມີບັນທຶກຮອບອາສາ (ລາຍການຜູ້ບໍລິຈາກ ຫຼື ລະດົມທຶນພາຍນອກ).'
                      : 'No shift slots recorded (manual or external donor/fundraiser entry).'}
                  </p>
                );
              }
              return (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {matchedShifts.map((s) => {
                    const p = s.participants.find(
                      (item) =>
                        item.name.trim().toLowerCase() === targetKey ||
                        (inspectedProfile.profile &&
                          item.volunteerId === inspectedProfile.profile.id) ||
                        (targetPhoneDigits.length >= 7 &&
                          item.phone.replace(/\D/g, '') === targetPhoneDigits),
                    );
                    const effectiveStatus: ShiftStatus =
                      p?.status === 'Complete' ||
                      (s.status === 'Complete' && p?.status !== 'Not show up')
                        ? 'Complete'
                        : p?.status || s.status;
                    return (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-[#111111]">
                            {formatDateWithYear(s.date, lang)} ({s.timeRange})
                          </span>
                          <span className="mx-2 text-slate-300">·</span>
                          <span className="font-medium text-slate-700">
                            {getShiftActivitiesText(s, lang)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="text-slate-500">
                            {getRoleLabel(p?.role || 'Volunteer', lang)}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              effectiveStatus === 'Complete'
                                ? 'bg-emerald-50 text-emerald-800'
                                : effectiveStatus === 'Not show up'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {getStatusLabel(effectiveStatus, lang)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {/* Admin Only: Authorized Volunteer Leaders & Individual Access Codes */}
      {currentUser.preferredRole === 'Admin' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <button
            type="button"
            aria-expanded={showAuthorizedLeaders}
            onClick={() => toggleAdminSection('authorizedLeaders')}
            className="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer group rounded-xl -m-1.5 p-1.5 transition-colors hover:bg-slate-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB5A0A]/50"
          >
            <span className="block min-w-0 flex-1">
              <span className="text-base font-bold text-[#111111] flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#FB5A0A] shrink-0" />
                <span>
                  {isLo
                    ? 'ອະນຸມັດຜູ້ນຳອາສາ ແລະ ລະຫັດສ່ວນບຸກຄົນ (ສະເພາະຜູ້ດູແລລະບົບ)'
                    : 'Authorized Volunteer Leaders & Individual Access Codes (Admin Only)'}
                </span>
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-[#FCFCFA] px-3 py-1 text-xs font-semibold text-[#111111] font-mono-tabular">
                {leadGrants.length} {isLo ? 'ຄົນທີ່ອະນຸມັດແລ້ວ' : 'Authorized'}
              </span>
              <span className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-[#111111] transition-colors group-hover:bg-slate-50">
                <span>
                  {showAuthorizedLeaders
                    ? isLo
                      ? 'ເຊື່ອງ'
                      : 'Hide'
                    : isLo
                      ? 'ເບິ່ງ'
                      : 'See'}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-600 transition-transform duration-200 ${
                    showAuthorizedLeaders ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </span>
          </button>

          <div
            aria-hidden={!showAuthorizedLeaders}
            className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out ${
              showAuthorizedLeaders
                ? 'grid-rows-[1fr] opacity-100 visible'
                : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
            }`}
          >
            <div className="overflow-hidden">
              <div className="pt-4 space-y-4">
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isLo
                    ? 'ຜູ້ດູແລລະບົບຕ້ອງສ້າງຊື່ ແລະ ນາມສະກຸນ, ເບີໂທ ແລະ ລະຫັດສ່ວນບຸກຄົນໃຫ້ຜູ້ນຳອາສາແຕ່ລະຄົນທີ່ນີ້ກ່ອນ. ຂໍ້ມູນທັງ 4 ຢ່າງຕ້ອງກົງກັນເວລາລົງທະບຽນ ຫຼື ຕັ້ງລະຫັດຜ່ານໃໝ່.'
                    : 'Create each new Volunteer Leader’s Full Name, Phone Number, and individual Coordinator / Admin Access Code here first. All 4 (Full Name, Phone Number, Volunteer Lead role, and individual code) must match when they register or reset their password.'}
                </p>
                <form
                onSubmit={handleSaveLeadGrant}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end rounded-xl border border-orange-200 bg-orange-50/40 p-4"
              >
            <div>
              <label
                htmlFor="lead-grant-name"
                className="block text-[11px] font-semibold text-[#111111] mb-1"
              >
                {isLo ? 'ຊື່ ແລະ ນາມສະກຸນ' : 'Full Name'}
              </label>
              <input
                id="lead-grant-name"
                type="text"
                required
                minLength={2}
                value={leadGrantName}
                onChange={(e) => setLeadGrantName(e.target.value)}
                placeholder={
                  isLo ? 'ຕົວຢ່າງ: Mailo Khamsay' : 'e.g. Mailo Khamsay'
                }
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
              />
            </div>
            <div>
              <label
                htmlFor="lead-grant-phone"
                className="block text-[11px] font-semibold text-[#111111] mb-1"
              >
                {isLo ? 'ເບີໂທ' : 'Phone Number'}
              </label>
              <input
                id="lead-grant-phone"
                type="tel"
                required
                minLength={7}
                value={leadGrantPhone}
                onChange={(e) => setLeadGrantPhone(e.target.value)}
                placeholder={
                  isLo ? 'ຕົວຢ່າງ: 02098007890' : 'e.g. 02098007890'
                }
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
              />
            </div>
            <div>
              <label
                htmlFor="lead-grant-languages"
                className="block text-[11px] font-semibold text-[#111111] mb-1"
              >
                {isLo ? 'ພາສາ (LA / EN)' : 'Languages'}
              </label>
              <select
                id="lead-grant-languages"
                value={leadGrantLang}
                onChange={(e) =>
                  setLeadGrantLang(e.target.value as SpokenLanguages)
                }
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
              >
                <option value="LA+EN">
                  {getSpokenLangLabel('LA+EN', lang)}
                </option>
                <option value="LA">{getSpokenLangLabel('LA', lang)}</option>
                <option value="EN">{getSpokenLangLabel('EN', lang)}</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="lead-grant-code"
                className="block text-[11px] font-semibold text-[#111111] mb-1"
              >
                {editingGrantId
                  ? isLo
                    ? 'ລະຫັດໃໝ່ (ທາງເລືອກ)'
                    : 'Access Code (optional)'
                  : isLo
                    ? 'ລະຫັດສ່ວນບຸກຄົນ (ຢ່າງໜ້ອຍ 4 ຕົວ)'
                    : 'Individual Access Code (min 4 chars)'}
              </label>
              <input
                id="lead-grant-code"
                type="text"
                required={!editingGrantId}
                minLength={editingGrantId ? undefined : 4}
                value={leadGrantCode}
                onChange={(e) => setLeadGrantCode(e.target.value)}
                placeholder={
                  editingGrantId
                    ? isLo
                      ? 'ປ່ອຍວ່າງເພື່ອໃຊ້ລະຫັດເດີມ'
                      : 'Leave blank to keep current'
                    : isLo
                      ? 'ຕົວຢ່າງ: Mailo_007'
                      : 'e.g. Mailo_007'
                }
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-1">
              <button
                type="submit"
                disabled={
                  busy ||
                  leadGrantName.trim().length < 2 ||
                  leadGrantPhone.trim().length < 7 ||
                  (editingGrantId
                    ? leadGrantCode.trim().length > 0 &&
                      leadGrantCode.trim().length < 4
                    : leadGrantCode.trim().length < 4)
                }
                className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FB5A0A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {editingGrantId
                  ? isLo
                    ? 'ບັນທຶກການແກ້ໄຂ'
                    : 'Save Updated Leader'
                  : isLo
                    ? 'ອະນຸມັດຜູ້ນຳອາສາ'
                    : 'Authorize Volunteer Leader'}
              </button>
              {editingGrantId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingGrantId(null);
                    setLeadGrantName('');
                    setLeadGrantPhone('');
                    setLeadGrantLang('LA+EN');
                    setLeadGrantCode('');
                  }}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {copy.common.cancel}
                </button>
              )}
            </div>
          </form>

          {recentlyAuthorizedGrant &&
            (() => {
              const bannerInvite = buildVolunteerLeaderOnboardingWhatsAppPayload(
                {
                  phone: recentlyAuthorizedGrant.phone,
                  accessCode: recentlyAuthorizedGrant.accessCode,
                },
              );
              const bannerDisabledReason = isLo
                ? bannerInvite.disabledReasonLo
                : bannerInvite.disabledReasonEn;
              return (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-950"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="font-bold text-emerald-950">
                        {isLo
                          ? `ອະນຸມັດຜູ້ນຳອາສາ ${recentlyAuthorizedGrant.fullName} ແລ້ວ`
                          : `Authorized ${recentlyAuthorizedGrant.fullName} as Volunteer Leader`}
                      </p>
                      <p className="text-[11px] text-emerald-800 mt-0.5">
                        {bannerInvite.canChat
                          ? isLo
                            ? `ພ້ອມສົ່ງລະຫັດສ່ວນບຸກຄົນ (${recentlyAuthorizedGrant.accessCode}) ຜ່ານ WhatsApp ໄປທີ່ ${recentlyAuthorizedGrant.phone}.`
                            : `Ready to send Individual Access Code (${recentlyAuthorizedGrant.accessCode}) via WhatsApp to ${recentlyAuthorizedGrant.phone}.`
                          : bannerDisabledReason}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {bannerInvite.canChat && bannerInvite.whatsappUrl ? (
                      <a
                        href={bannerInvite.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-[#FB5A0A] bg-white px-3 py-1.5 text-xs font-semibold text-[#FB5A0A] transition-colors hover:bg-orange-50 whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5 text-[#FB5A0A]" />
                        {isLo ? 'ສົ່ງຄຳເຊີນ WhatsApp' : 'Chat Invite'}
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title={bannerDisabledReason}
                        className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400 cursor-not-allowed whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        {isLo ? 'ສົ່ງຄຳເຊີນ WhatsApp' : 'Chat Invite'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRecentlyAuthorizedGrant(null)}
                      aria-label={isLo ? 'ປິດແຈ້ງເຕືອນ' : 'Dismiss banner'}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-100 transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })()}

          {leadGrants.length === 0 ? (
            <p className="text-xs text-slate-500">
              {isLo
                ? 'ຍັງບໍ່ມີລາຍຊື່ຜູ້ນຳອາສາທີ່ໄດ້ຮັບອະນຸມັດ. ກະລຸນາເພີ່ມຊື່, ເບີໂທ, ພາສາ ແລະ ລະຫັດສ່ວນບຸກຄົນດ້ານເທິງກ່ອນ.'
                : 'No Volunteer Leaders authorized yet. Add their Full Name, Phone Number, Languages, and individual Access Code above before they register.'}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#FCFCFA] font-semibold text-slate-600">
                    <th className="px-3 py-2">
                      {isLo ? 'ຊື່ ແລະ ນາມສະກຸນ' : 'Full Name'}
                    </th>
                    <th className="px-3 py-2">
                      {isLo ? 'ເບີໂທ' : 'Phone Number'}
                    </th>
                    <th className="px-3 py-2">
                      {isLo ? 'ພາສາ' : 'Languages'}
                    </th>
                    <th className="px-3 py-2">
                      {isLo ? 'ສະຖານະ' : 'Status'}
                    </th>
                    <th className="px-3 py-2">
                      {isLo ? 'ສ້າງ / ອັບເດດ' : 'Created / Updated'}
                    </th>
                    <th className="px-3 py-2 text-right">
                      {isLo ? 'ຈັດການ' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leadGrants.map((grant) => {
                    const invite = buildVolunteerLeaderOnboardingWhatsAppPayload(
                      {
                        phone: grant.phone,
                        accessCode: grant.accessCode,
                      },
                    );
                    const disabledReason = isLo
                      ? invite.disabledReasonLo
                      : invite.disabledReasonEn;
                    return (
                      <tr key={grant.id}>
                        <td className="px-3 py-2 font-semibold text-[#111111]">
                          {grant.fullName}
                        </td>
                        <td className="px-3 py-2 font-mono-tabular text-slate-700">
                          <div>{grant.phone || '—'}</div>
                          {!invite.validPhone && (
                            <div className="mt-0.5 text-[10px] font-sans font-medium text-amber-700">
                              {isLo
                                ? 'ເບີໂທບໍ່ຖືກຕ້ອງສຳລັບ WhatsApp'
                                : 'Invalid/missing phone for WhatsApp'}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {getSpokenLangLabel(grant.languages || 'LA+EN', lang)}
                        </td>
                        <td className="px-3 py-2">
                          {grant.registeredUserId ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" />
                              {isLo ? 'ລົງທະບຽນແລ້ວ' : 'Registered'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                              {isLo ? 'ລໍຖ້າລົງທະບຽນ' : 'Awaiting Registration'}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-500">
                          {formatDateWithYear(
                            new Date(grant.updatedAt || grant.createdAt)
                              .toISOString()
                              .slice(0, 10),
                            lang,
                          )}{' '}
                          · {isLo ? 'ໂດຍ ' : 'by '}
                          {grant.createdBy}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {invite.canChat && invite.whatsappUrl ? (
                              <a
                                href={invite.whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={
                                  isLo
                                    ? `ສົ່ງຂໍ້ຄວາມ WhatsApp ພ້ອມລະຫັດສ່ວນບຸກຄົນໄປຫາ ${grant.fullName}`
                                    : `Open WhatsApp invite for ${grant.fullName} with Individual Access Code`
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#FB5A0A] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#FB5A0A] hover:bg-orange-50 transition-colors whitespace-nowrap"
                              >
                                <MessageCircle className="h-3 w-3 text-[#FB5A0A]" />
                                {isLo ? 'ສົນທະນາ' : 'Chat'}
                              </a>
                            ) : (
                              <button
                                type="button"
                                disabled
                                title={disabledReason}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-400 cursor-not-allowed whitespace-nowrap"
                              >
                                <MessageCircle className="h-3 w-3" />
                                {isLo ? 'ສົນທະນາ' : 'Chat'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGrantId(grant.id);
                                setLeadGrantName(grant.fullName);
                                setLeadGrantPhone(grant.phone);
                                setLeadGrantLang(grant.languages || 'LA+EN');
                                setLeadGrantCode('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-slate-50"
                            >
                              <KeyRound className="h-3 w-3" />
                              {isLo ? 'ແກ້ໄຂ' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRevokeGrantTarget(grant)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3 w-3" />
                              {isLo ? 'ຖອນສິດ' : 'Revoke'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Daily Shift Completion Confirmation & 22:00 Follow-up Queue */}
      {isLead && pendingCompletionVerifications.length > 0 && (
        <section
          id="account-completion-verify-section"
          className={`rounded-2xl bg-sky-50/70 border-2 border-sky-300 p-5 sm:p-6 scroll-mt-28 transition-all ${
            highlightedSection === 'completion-verify'
              ? 'ring-4 ring-[#FB5A0A]/40 ring-offset-2'
              : ''
          }`}
        >
          <button
            type="button"
            aria-expanded={showDailyConfirmationQueue}
            onClick={() => toggleAdminSection('dailyConfirmationQueue')}
            className="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer group rounded-xl -m-1.5 p-1.5 transition-colors hover:bg-sky-100/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB5A0A]/50"
          >
            <span className="block min-w-0 flex-1">
              <span className="text-base font-bold text-[#111111] flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                <span>
                  {isLo
                    ? 'ຄິວຢືນຢັນສຳເລັດຮອບປະຈຳວັນ (~22:00)'
                    : 'Daily Shift Confirmation & Follow-up Queue'}
                </span>
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-white px-3 py-1 text-xs font-bold text-sky-900 font-mono-tabular">
                {pendingCompletionVerifications.length}{' '}
                {isLo ? 'ລາຍການ' : 'Pending'}
              </span>
              <span className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 py-1 text-[11px] font-semibold text-[#111111] transition-colors group-hover:bg-sky-50">
                <span>
                  {showDailyConfirmationQueue
                    ? isLo
                      ? 'ເຊື່ອງ'
                      : 'Hide'
                    : isLo
                      ? 'ເບິ່ງ'
                      : 'See'}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-600 transition-transform duration-200 ${
                    showDailyConfirmationQueue ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </span>
          </button>
          <div
            aria-hidden={!showDailyConfirmationQueue}
            className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out ${
              showDailyConfirmationQueue
                ? 'grid-rows-[1fr] opacity-100 visible'
                : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
            }`}
          >
            <div className="overflow-hidden">
              <div className="pt-3 space-y-3">
                <p className="text-xs text-slate-600">
                  {isLo
                    ? 'ກວດສອບອາສາທີ່ກົດ "ສຳເລັດ" ຫຼື ຢືນຢັນດ້ວຍຕົນເອງສຳລັບອາສາທີ່ລືມກົດຫຼັງ 22:00. ຖ້າຮອບໃດບໍ່ມີຜູ້ນຳອາສາ, Admin ສາມາດຢືນຢັນໂດຍກົງໄດ້.'
                    : 'Confirm volunteers who clicked Completed or follow up & confirm manually after 22:00 if they forgot. If a shift has no Volunteer Leader, Admin can confirm directly.'}
                </p>
                <div className="divide-y divide-sky-200/70 rounded-xl border border-sky-200 bg-white">
            {pendingCompletionVerifications.map(
              ({ shift, participant, reason, noAssignedLeader }) => {
                const participantKey = normalizeCertificateNameKey(
                  participant.name,
                );
                const volSummary = certSummaryByNameKey.get(participantKey);
                const isRowHighlighted =
                  highlightedSection === 'completion-verify' &&
                  highlightedShiftId === shift.id &&
                  (!highlightedVolunteerKey ||
                    highlightedVolunteerKey === participantKey);
                return (
                  <div
                    key={`acct-complete-${shift.id}-${participant.id}`}
                    data-completion-shift={shift.id}
                    data-completion-row={`${shift.id}::${participantKey}`}
                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs transition-colors ${
                      isRowHighlighted
                        ? 'bg-[#FB5A0A]/10 ring-2 ring-inset ring-[#FB5A0A]/60'
                        : ''
                    }`}
                  >
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-[#111111]">
                          {getDisplayName(participant)}
                        </span>
                        <span className="text-slate-600">
                          ({getRoleLabel(participant.role, lang)} ·{' '}
                          {getSpokenLangLabel(participant.languages, lang)} ·{' '}
                          {participant.phone})
                        </span>
                        {reason === 'volunteer_confirmed' ? (
                          <span className="inline-flex items-center rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                            {isLo
                              ? 'ອາສາຢືນຢັນສຳເລັດ'
                              : 'Volunteer Confirmed Completed'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                            {isLo
                              ? '22:00 ຕິດຕາມ · ຍັງບໍ່ໄດ້ກົດສຳເລັດ (ຢືນຢັນດ້ວຍຕົນເອງ)'
                              : '22:00 Follow-up · Not Clicked Yet (Manual Confirm)'}
                          </span>
                        )}
                        {noAssignedLeader && (
                          <span className="inline-flex items-center rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#FB5A0A]">
                            {isLo
                              ? 'ບໍ່ມີຜູ້ນຳ · Admin ຢືນຢັນໂດຍກົງ'
                              : 'No Leader Assigned · Admin Direct'}
                          </span>
                        )}
                      </div>
                      <div className="text-slate-600">
                        {isLo ? 'ຮອບອາສາ: ' : 'Shift: '}
                        <span className="font-semibold text-[#111111]">
                          {formatDateWithYear(shift.date, lang)} ({shift.timeRange})
                        </span>{' '}
                        — {getShiftActivitiesText(shift, lang)}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        {volSummary && (
                          <span className="font-mono-tabular">
                            {isLo
                              ? 'ທັງໝົດ | ສຳເລັດ | ຍົກເລີກ/ບໍ່ມາ: '
                              : 'Total Shifts | Completed | Cancel / No-show: '}
                            <strong className="text-[#111111]">
                              {volSummary.totalJoinedCount}
                            </strong>
                            {' | '}
                            <strong className="text-emerald-700">
                              {volSummary.completedCount}
                            </strong>
                            {' | '}
                            <strong
                              className={
                                volSummary.cancelOrNoShowCount > 0
                                  ? 'text-rose-700'
                                  : 'text-slate-600'
                              }
                            >
                              {volSummary.cancelOrNoShowCount}
                            </strong>
                          </span>
                        )}
                        {participant.completionConfirm?.confirmedAt && (
                          <span>
                            {isLo ? 'ຢືນຢັນເມື່ອ: ' : 'Confirmed at: '}
                            {formatDateTimeWithYear(
                              participant.completionConfirm.confirmedAt,
                              lang,
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleAccountVerifyCompletion(
                            shift,
                            participant,
                            'verify',
                          )
                        }
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {reason === 'daily_followup'
                          ? isLo
                            ? 'ຢືນຢັນສຳເລັດດ້ວຍຕົນເອງ'
                            : 'Confirm Manually'
                          : isLo
                            ? 'ຢືນຢັນສຳເລັດຮອບ'
                            : 'Verify Completed'}
                      </button>
                      {reason === 'volunteer_confirmed' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleAccountVerifyCompletion(
                              shift,
                              participant,
                              'decline',
                            )
                          }
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                        >
                          {isLo ? 'ສົ່ງກັບລໍຖ້າ' : 'Return Pending'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleAccountVerifyCompletion(
                            shift,
                            participant,
                            'mark_no_show',
                          )
                        }
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        {isLo ? 'ບໍ່ໄດ້ມາ' : 'Not Show Up'}
                      </button>
                    </div>
                  </div>
                );
              },
            )}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Pending Cancellation Verification Queue (< 1 Week) */}
      {isLead && pendingCancelRequests.length > 0 && (
        <section
          id="account-cancel-requests-section"
          className={`rounded-2xl bg-rose-50/60 border-2 border-rose-300 p-6 space-y-3 scroll-mt-28 transition-all ${
            highlightedSection === 'cancel-requests'
              ? 'ring-4 ring-[#FB5A0A]/40 ring-offset-2'
              : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-rose-800" />
                {isLo
                  ? `ຄຳຂໍຍົກເລີກຮອບອາສາ (< 1 ອາທິດ) — ລໍຖ້າກວດສອບ (${pendingCancelRequests.length})`
                  : `Cancellation Verification Queue (< 1 Week) (${pendingCancelRequests.length})`}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {isLo
                  ? 'ຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳອາສາຕ້ອງກວດສອບເຫດຜົນ ແລະ ຢືນຢັນວ່າມີຄົນປ່ຽນແທນກ່ອນອະນຸມັດ.'
                  : 'Admin or Volunteer Leader: verify good reason and volunteer coverage before approving cancellation.'}
              </p>
            </div>
          </div>
          <div className="divide-y divide-rose-200/70 rounded-xl border border-rose-200 bg-white">
            {pendingCancelRequests.map(({ shift, participant }) => {
              const shiftCap = getShiftCapacityState(shift);
              const participantKey = normalizeCertificateNameKey(
                participant.name,
              );
              const isRowHighlighted =
                highlightedSection === 'cancel-requests' &&
                highlightedShiftId === shift.id &&
                (!highlightedVolunteerKey ||
                  highlightedVolunteerKey === participantKey);
              return (
                <div
                  key={`acct-cancel-${shift.id}-${participant.id}`}
                  data-cancel-shift={shift.id}
                  data-cancel-row={`${shift.id}::${participantKey}`}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs transition-colors ${
                    isRowHighlighted
                      ? 'bg-[#FB5A0A]/10 ring-2 ring-inset ring-[#FB5A0A]/60'
                      : ''
                  }`}
                >
                  <div className="space-y-1 max-w-2xl">
                    <div>
                      <span className="font-bold text-[#111111]">
                        {getDisplayName(participant)}
                      </span>{' '}
                      <span className="text-slate-600">
                        ({getRoleLabel(participant.role, lang)} ·{' '}
                        {getSpokenLangLabel(participant.languages, lang)} ·{' '}
                        {participant.phone})
                      </span>
                    </div>
                    <div className="text-slate-600">
                      {isLo ? 'ຮອບອາສາ: ' : 'Shift: '}
                      <span className="font-semibold text-[#111111]">
                        {formatDateWithYear(shift.date, lang)} ({shift.timeRange})
                      </span>{' '}
                      — {getShiftActivitiesText(shift, lang)} ·{' '}
                      <span className="font-semibold text-[#FB5A0A]">
                        {shiftCap.regularCount}/{shiftCap.standardLimit}{' '}
                        {isLo ? 'ຄົນ' : 'Vol'}
                      </span>
                    </div>
                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-slate-800">
                      <span className="font-semibold text-[#111111]">
                        {isLo ? 'ເຫດຜົນ:' : 'Reason:'}
                      </span>{' '}
                      {participant.cancelRequest?.reason}
                      <span className="mx-1.5 text-slate-300">|</span>
                      <span className="font-semibold text-[#111111]">
                        {isLo ? 'ຜູ້ມາແທນ:' : 'Cover:'}
                      </span>{' '}
                      {participant.cancelRequest?.coverVolunteer}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleAccountCancelDecision(
                          shift,
                          participant,
                          'approve',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isLo
                        ? 'ກວດສອບ ແລະ ອະນຸມັດ'
                        : 'Verify & Approve Cancel'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleAccountCancelDecision(
                          shift,
                          participant,
                          'decline',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {copy.common.decline}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Admin Approval Queue: 6th+ Volunteers */}
      {currentUser.preferredRole === 'Admin' &&
        pendingShiftApprovals.length > 0 && (
          <section
            id="account-pending-approvals-section"
            className={`rounded-2xl bg-amber-50/70 border-2 border-amber-300 p-5 sm:p-6 scroll-mt-28 transition-all ${
              highlightedSection === 'pending-approvals'
                ? 'ring-4 ring-[#FB5A0A]/40 ring-offset-2'
                : ''
            }`}
          >
            <button
              type="button"
              aria-expanded={showPendingApprovalsQueue}
              onClick={togglePendingApprovalsQueue}
              className="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer group rounded-xl -m-1.5 p-1.5 transition-colors hover:bg-amber-100/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB5A0A]/50"
            >
              <span className="block min-w-0 flex-1">
                <span className="text-base font-bold text-[#111111] flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-amber-800 shrink-0" />
                  <span>
                    {isLo
                      ? 'ລໍຖ້າອະນຸມັດ: ອາສາຄົນທີ 6 ຂຶ້ນໄປ'
                      : 'Admin Approval Queue: 6th+ Volunteers'}
                  </span>
                </span>
                <span className="block mt-0.5 text-xs text-slate-600 font-normal">
                  {isLo
                    ? 'ອະນຸມັດ ຫຼື ປະຕິເສດຄຳຂໍເພີ່ມອາສາເກີນຈຳນວນຕໍ່ຮອບ. ຜູ້ນຳອາສາ ແລະ ທີມຫຼັກ BtG ບໍ່ຈຳກັດ.'
                    : 'These volunteers requested a spot on a shift or task that has already reached its regular volunteer cap.'}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-bold text-amber-900 font-mono-tabular">
                  {pendingShiftApprovals.length}{' '}
                  {isLo ? 'ລໍຖ້າ' : 'Pending'}
                </span>
                <span className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1 text-[11px] font-semibold text-[#111111] transition-colors group-hover:bg-amber-50">
                  <span>
                    {showPendingApprovalsQueue
                      ? isLo
                        ? 'ເຊື່ອງ'
                        : 'Hide'
                      : isLo
                        ? 'ເບິ່ງ'
                        : 'See'}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-600 transition-transform duration-200 ${
                      showPendingApprovalsQueue ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </span>
            </button>
            <div
              aria-hidden={!showPendingApprovalsQueue}
              className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out ${
                showPendingApprovalsQueue
                  ? 'grid-rows-[1fr] opacity-100 visible'
                  : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
              }`}
            >
              <div className="overflow-hidden">
                <div className="pt-3">
                  <div className="divide-y divide-amber-200/70 rounded-xl border border-amber-200 bg-white">
              {pendingShiftApprovals.map(({ shift, participant }) => {
                const participantKey = normalizeCertificateNameKey(
                  participant.name,
                );
                const isRowHighlighted =
                  highlightedSection === 'pending-approvals' &&
                  highlightedShiftId === shift.id &&
                  (!highlightedVolunteerKey ||
                    highlightedVolunteerKey === participantKey);
                return (
                <div
                  key={`${shift.id}-${participant.id}`}
                  data-approval-shift={shift.id}
                  data-approval-row={`${shift.id}::${participantKey}`}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs transition-colors ${
                    isRowHighlighted
                      ? 'bg-[#FB5A0A]/10 ring-2 ring-inset ring-[#FB5A0A]/60'
                      : ''
                  }`}
                >
                  <div>
                    <span className="font-bold text-[#111111]">
                      {getDisplayName(participant)}
                    </span>{' '}
                    <span className="text-slate-600">
                      ({getRoleLabel(participant.role, lang)} ·{' '}
                      {getSpokenLangLabel(participant.languages, lang)} ·{' '}
                      {participant.phone})
                    </span>
                    <div className="mt-0.5 text-slate-500">
                      {isLo ? 'ຮອບອາສາ: ' : 'Shift: '}
                      <span className="font-semibold text-[#111111]">
                        {formatDateWithYear(shift.date, lang)} ({shift.timeRange})
                      </span>{' '}
                      — {getShiftActivitiesText(shift, lang)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleAccountApprovalDecision(
                          shift,
                          participant,
                          'approve',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {copy.common.approve}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleAccountApprovalDecision(
                          shift,
                          participant,
                          'decline',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {copy.common.decline}
                    </button>
                  </div>
                </div>
                );
              })}
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}



      {/* Volunteer Completion Roster & Admin Online Volunteer Quick-Add (Admin: all users · Volunteer Lead: users on shifts they lead) */}
      {isLead && (
      <section
        id="account-certificates-section"
        className={`rounded-2xl bg-white border border-slate-200 p-6 space-y-5 scroll-mt-28 transition-all ${
          highlightedSection === 'certificates'
            ? 'ring-4 ring-[#FB5A0A]/40 ring-offset-2 border-[#FB5A0A]'
            : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-[#111111]">
                {copy.certificates.rosterTitle}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-[#FB5A0A]">
                <ShieldCheck className="h-3 w-3 shrink-0" />
                {isAdmin
                  ? isLo
                    ? `ມຸມມອງຜູ້ດູແລ: ທຸກຄົນ (${roleScopedCertificates.length})`
                    : `Admin View · All Users (${roleScopedCertificates.length})`
                  : isLo
                    ? `ມຸມມອງຜູ້ນຳອາສາ: ສະເພາະຮອບທີ່ທ່ານນຳ (${roleScopedCertificates.length})`
                    : `Volunteer Lead View · Your Led Shifts (${roleScopedCertificates.length})`}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              {isAdmin
                ? copy.certificates.subtitle
                : isLo
                  ? 'ສະແດງສະເພາະອາສາສະໝັກໃນຮອບທີ່ທ່ານເປັນຜູ້ນຳ ເພື່ອກວດສອບ ແລະ ຢືນຢັນການເຂົ້າຮ່ວມ.'
                  : 'Showing only volunteers from shifts you lead so you can check profiles and verify shift completion.'}
            </p>
            <p className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50/70 px-3 py-1 text-[11px] font-semibold text-[#111111]">
              <Award className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
              {isLo
                ? `ກຳນົດການປົກກະຕິ: ເປີດກວດສອບ 1 ອາທິດຫຼັງມື້ສຸດທ້າຍ (${projectReleaseStatus.releaseDateLabel}) · ຫຼື ຂໍລ່ວງໜ້າເມື່ອບໍ່ມີຮອບເຫຼືອ · ປົດລັອກ Save/Print ເມື່ອ Admin ອະນຸມັດ`
                : `Timeline: Opens 1 week after last scheduled day (${projectReleaseStatus.releaseDateLabel}) · Early Request if 0 shifts remain · Save/Print locked until Admin approves`}
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              {isLo
                ? 'ຂັ້ນຕອນ 2 ລະດັບ: 1. ຢືນຢັນຮອບປະຈຳວັນ (~22:00) & ຜູ້ນຳອາສາກວດສອບຂໍ້ມູນ (ຫຼື Admin ໂດຍກົງຖ້າບໍ່ມີຜູ້ນຳ) → 2. Admin ອະນຸມັດໃບຢັ້ງຢືນສຸດທ້າຍ'
                : 'Two-Step Flow: 1. Daily ~22:00 shift confirm & Volunteer Leader verifies record (or Admin directly if no Leader assigned) → 2. Admin gives final Certificate Approval'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {allScheduleYears.length > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-[#FCFCFA] px-2.5 min-h-[38px] text-xs">
                <Calendar className="h-3.5 w-3.5 text-[#FB5A0A]" />
                <select
                  aria-label={copy.common.yearFilterLabel}
                  value={certYearFilter}
                  onChange={(e) =>
                    setCertYearFilter(
                      e.target.value === 'all' ? 'all' : Number(e.target.value),
                    )
                  }
                  className="bg-transparent font-semibold text-[#111111] focus:outline-none"
                >
                  <option value="all">{copy.common.allYears}</option>
                  {allScheduleYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="relative flex-1 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={certSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setCertSearch(val);
                  if (isAdmin && val.trim()) {
                    setAdminSectionOpen('customCertificateForm', true);
                  }
                }}
                placeholder={copy.certificates.lookupPlaceholder}
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs text-[#111111]"
              />
            </div>
          </div>
        </div>

        {isAdmin && (
          <form
            onSubmit={handleRecordOnlineVolunteer}
            className="rounded-xl border border-orange-200 bg-orange-50/50 p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#111111]">
              <Globe className="h-4 w-4 text-[#FB5A0A]" />
              <span>{copy.certificates.addOnlineTitle}</span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <input
                type="text"
                required
                value={onlineName}
                onChange={(e) => setOnlineName(e.target.value)}
                placeholder={
                  isLo
                    ? 'ຊື່ ແລະ ນາມສະກຸນອາສາ *'
                    : 'Volunteer Full Name *'
                }
                className="lg:col-span-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
              />
              <input
                type="text"
                required
                value={onlineTask}
                onChange={(e) => setOnlineTask(e.target.value)}
                placeholder={
                  isLo
                    ? 'ໜ້າວຽກອອນລາຍ (ຕົວຢ່າງ: ອອກແບບໂປສເຕີ, ແປພາສາ)'
                    : 'Online Task (e.g. Posters, Translation)'
                }
                className="lg:col-span-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
              />
              <input
                type="date"
                required
                value={onlineDate}
                onChange={(e) => setOnlineDate(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular text-[#111111]"
              />
              <select
                value={onlineStatus}
                onChange={(e) => setOnlineStatus(e.target.value as ShiftStatus)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#111111]"
              >
                <option value="Complete">
                  {isLo ? 'ສຳເລັດ (ອອກໃບຢັ້ງຢືນ)' : 'Completed (Issue Cert)'}
                </option>
                <option value="Pending">
                  {getStatusLabel('Pending', lang)}
                </option>
              </select>
            </div>

            {/* Duplicate Screening in Online Volunteer Quick-Add */}
            {onlineDuplicateMatches.length > 0 && (
              <div className="rounded-lg border border-[#FB5A0A]/60 bg-white p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#111111]">
                  <AlertTriangle className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                  <span>
                    {isLo
                      ? 'ພົບອາສາທີ່ມີຂໍ້ມູນກົງກັນແລ້ວ (1 ຄົນ = 1 ບັນຊີ):'
                      : 'Matching Existing Volunteer Found (1 Person = 1 Profile):'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {onlineDuplicateMatches.slice(0, 3).map((m, idx) => (
                    <div
                      key={`${m.userId || m.fullName}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-orange-200 bg-orange-50/40 px-2.5 py-1.5 text-[11px]"
                    >
                      <div>
                        <span className="font-bold text-[#111111]">
                          {m.fullName}
                        </span>
                        {m.nickname ? ` (${m.nickname})` : ''}
                        <span className="ml-2 font-mono-tabular text-slate-600">
                          {m.phone || m.phoneMasked}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setOnlineName(m.fullName);
                          if (m.phone) setOnlinePhone(m.phone);
                          if (m.languages) setOnlineLang(m.languages);
                        }}
                        className="rounded-md bg-[#FB5A0A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#E04D05]"
                      >
                        {isLo ? 'ໃຊ້ຂໍ້ມູນອາສາເດີມ' : 'Use Existing Profile'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="tel"
                  value={onlinePhone}
                  onChange={(e) => setOnlinePhone(e.target.value)}
                  placeholder={isLo ? 'ເບີໂທ (ບໍ່ບັງຄັບ)' : 'Phone (optional)'}
                  className="min-h-[36px] w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-[#111111]"
                />
                <select
                  value={onlineLang}
                  onChange={(e) =>
                    setOnlineLang(e.target.value as SpokenLanguages)
                  }
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-[#111111]"
                >
                  <option value="LA">{getSpokenLangLabel('LA', lang)}</option>
                  <option value="EN">{getSpokenLangLabel('EN', lang)}</option>
                  <option value="LA+EN">
                    {getSpokenLangLabel('LA+EN', lang)}
                  </option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy || onlineName.trim().length < 2}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-4 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {isLo ? 'ເພີ່ມອາສາອອນລາຍ' : 'Add Online Volunteer'}
              </button>
            </div>
          </form>
        )}

        <div
          className={
            isAdmin
              ? 'rounded-xl border border-slate-200 bg-[#FCFCFA] p-4'
              : undefined
          }
        >
          {isAdmin && (
            <button
              type="button"
              aria-expanded={showCustomCertificateForm}
              onClick={() => toggleAdminSection('customCertificateForm')}
              className="w-full flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer group rounded-lg -m-1 p-1 transition-colors hover:bg-slate-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB5A0A]/50"
            >
              <span className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#111111] min-w-0">
                <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>{copy.certificates.addCustomCertTitle}</span>
                {pendingCertificateCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 font-mono-tabular">
                    {pendingCertificateCount}{' '}
                    {isLo ? 'ລໍຖ້າຢືນຢັນ' : 'Pending'}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 font-mono-tabular">
                  {filteredCertificates.length}{' '}
                  {isLo ? 'ລາຍການ' : 'Records'}
                </span>
              </span>
              <span className="min-h-[30px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] transition-colors group-hover:bg-slate-50 shrink-0">
                <span>
                  {showCustomCertificateForm
                    ? isLo
                      ? 'ເຊື່ອງ'
                      : 'Hide'
                    : isLo
                      ? 'ເບິ່ງ'
                      : 'See'}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-600 transition-transform duration-200 ${
                    showCustomCertificateForm ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>
          )}
          <div
            aria-hidden={isAdmin ? !showCustomCertificateForm : undefined}
            className={
              isAdmin
                ? `grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out ${
                    showCustomCertificateForm
                      ? 'grid-rows-[1fr] opacity-100 visible'
                      : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
                  }`
                : undefined
            }
          >
            <div className={isAdmin ? 'overflow-hidden' : undefined}>
              <div className={isAdmin ? 'pt-3 space-y-4' : undefined}>
                {isAdmin && (
                  <form
                    onSubmit={handleAddAndVerifyCustomCertificate}
                    className="space-y-3"
                  >
                    <p className="text-[11px] font-medium text-slate-500">
                      {isLo
                        ? '1 ຄົນຕໍ່ 1 ໃບ · ພ້ອມບັນທຶກ PDF ແລະ ພິມຫຼັງອະນຸມັດ'
                        : '1 certificate per person · Unlocks PDF & Print immediately'}
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
              <input
                type="text"
                required
                value={customCertName}
                onChange={(e) => setCustomCertName(e.target.value)}
                placeholder={
                  isLo
                    ? 'ຊື່ ແລະ ນາມສະກຸນຜູ້ຮັບ (ພາສາອັງກິດ) *'
                    : 'Recipient Full Name *'
                }
                className="lg:col-span-3 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#111111]"
              />
              <select
                value={customCertType}
                onChange={(e) =>
                  setCustomCertType(e.target.value as CertificateType)
                }
                className="lg:col-span-3 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#111111]"
              >
                <option value="donation">
                  {getCertificateTypeLabel('donation', lang)}
                </option>
                <option value="fundraising">
                  {getCertificateTypeLabel('fundraising', lang)}
                </option>
                <option value="volunteer">
                  {getCertificateTypeLabel('volunteer', lang)}
                </option>
                <option value="volunteer_leader">
                  {getCertificateTypeLabel('volunteer_leader', lang)}
                </option>
              </select>
              <input
                type="text"
                value={customCertPeriod}
                onChange={(e) => setCustomCertPeriod(e.target.value)}
                placeholder={
                  isLo
                    ? `ພິມເພື່ອປ່ຽນແປງ (ຄ່າເລີ່ມຕົ້ນ: ${defaultProjectPeriod})`
                    : `Type to override (default: ${defaultProjectPeriod})`
                }
                className="lg:col-span-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#111111]"
              />
              <input
                type="text"
                value={customCertNote}
                onChange={(e) => setCustomCertNote(e.target.value)}
                placeholder={
                  isLo
                    ? 'ໝາຍເຫດ (ຕົວຢ່າງ: ຜູ້ບໍລິຈາກທີ່ຢືນຢັນແລ້ວ)'
                    : 'Note (e.g. Verified donor / attended)'
                }
                className="lg:col-span-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#111111]"
              />
              <button
                type="submit"
                disabled={
                  busy ||
                  customCertName.trim().length < 2 ||
                  Boolean(existingCustomCertMatch)
                }
                className="lg:col-span-2 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {isLo ? 'ອະນຸມັດ ແລະ ເພີ່ມ' : 'Approve & Add'}
              </button>
            </div>
            {existingCustomCertMatch && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                <span>
                  {isLo ? (
                    <>
                      ອະນຸຍາດພຽງ 1 ໃບຢັ້ງຢືນຕໍ່ຄົນ:{' '}
                      <strong>{existingCustomCertMatch.fullName}</strong>{' '}
                      ມີລາຍການ{' '}
                      <strong>
                        {getCertificateTypeLabel(
                          existingCustomCertMatch.certificateType,
                          lang,
                        )}
                      </strong>{' '}
                      ແລ້ວ (
                      {existingCustomCertMatch.verified
                        ? 'ຢືນຢັນແລ້ວ'
                        : 'ລໍຖ້າ'}
                      ).
                    </>
                  ) : (
                    <>
                      Only 1 certificate per person is allowed:{' '}
                      <strong>{existingCustomCertMatch.fullName}</strong>{' '}
                      already has a{' '}
                      <strong>
                        {getCertificateTypeLabel(
                          existingCustomCertMatch.certificateType,
                          lang,
                        )}
                      </strong>{' '}
                      record (
                      {existingCustomCertMatch.verified
                        ? 'Verified'
                        : 'Pending'}
                      ).
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedCertificate(existingCustomCertMatch)
                  }
                  className="min-h-[30px] rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 whitespace-nowrap"
                >
                  {isLo ? 'ເປີດບັນທຶກເດີມ' : 'Open Existing Record'}
                </button>
              </div>
            )}
                  </form>
                )}

                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-[#FCFCFA] font-semibold text-slate-600">
                <th className="px-4 py-3">
                  {isLo ? 'ຊື່ ແລະ ນາມສະກຸນຜູ້ຮັບ' : 'Recipient Full Name'}
                </th>
                <th className="px-4 py-3">
                  {isLo ? 'ປະເພດ ແລະ ໄລຍະເວລາ' : 'Certificate Type & Period'}
                </th>
                <th className="px-4 py-3 whitespace-nowrap">
                  {isLo
                    ? 'ທັງໝົດ | ສຳເລັດ | ຍົກເລີກ / ບໍ່ມາ'
                    : 'Total Shifts | Completed | Cancel / No-show'}
                </th>
                <th className="px-4 py-3">
                  {isLo ? 'ສະຖານະການຢືນຢັນ (2 ຂັ້ນຕອນ)' : 'Approval Status (2-Step)'}
                </th>
                <th className="px-4 py-3 text-right">
                  {isLo ? 'ດຳເນີນການ' : 'Action'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCertificates.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-xs text-slate-500"
                  >
                    {isAdmin
                      ? isLo
                        ? 'ບໍ່ພົບລາຍຊື່ອາສາສະໝັກທີ່ກົງກັບການຄົ້ນຫາ.'
                        : 'No matching volunteer or certificate records found.'
                      : isLo
                        ? 'ຍັງບໍ່ມີອາສາສະໝັກໃນຮອບທີ່ທ່ານເປັນຜູ້ນຳສຳລັບກວດສອບ ແລະ ຢືນຢັນ.'
                        : 'No volunteers found on shifts you lead yet to check and verify.'}
                  </td>
                </tr>
              ) : (
                filteredCertificates.map((c) => {
                  const ledEntries = !isAdmin
                    ? ledShiftParticipantsByCertKey.get(c.key) || []
                    : [];
                  const firstPendingLedEntry =
                    ledEntries.find(
                      (entry) =>
                        entry.participant.status !== 'Complete' &&
                        entry.participant.completionConfirm?.status ===
                          'volunteer_confirmed',
                    ) ||
                    ledEntries.find(
                      (entry) =>
                        entry.participant.status !== 'Complete' &&
                        entry.participant.status !== 'Not show up',
                    );
                  const matchedRecordedProfile =
                    recordedUsers.find(
                      (u) =>
                        normalizeCertificateNameKey(u.fullName) === c.key ||
                        (c.phones || []).some(
                          (ph) =>
                            ph.replace(/\D/g, '').length >= 7 &&
                            ph.replace(/\D/g, '') === u.phone.replace(/\D/g, ''),
                        ),
                    ) || null;
                  const approvedSnapshot =
                    c.verified && typeof c.approvedCompletedCount === 'number'
                      ? c.approvedCompletedCount
                      : null;

                  const isCertRowHighlighted =
                    highlightedSection === 'certificates' &&
                    highlightedVolunteerKey === c.key;

                  return (
                    <tr
                      key={c.key}
                      data-cert-row={c.key}
                      className={`transition-colors ${
                        isCertRowHighlighted
                          ? 'bg-[#FB5A0A]/10 ring-2 ring-inset ring-[#FB5A0A]/60'
                          : 'hover:bg-orange-50/30'
                      }`}
                    >
                      <td className="px-4 py-3 font-semibold text-[#111111]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{c.fullName}</span>
                          {c.earlyRequest && (
                            <span className="inline-flex items-center rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-900">
                              {isLo ? 'ຂໍລ່ວງໜ້າ' : 'Early Request'}
                            </span>
                          )}
                          {c.hasUnassignedLeaderShift && !c.verified && (
                            <span className="inline-flex items-center rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#FB5A0A]">
                              {isLo ? 'ບໍ່ມີຜູ້ນຳ · Admin ໂດຍກົງ' : 'No Leader · Admin Direct'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-normal text-slate-500">
                          {c.source === 'manual'
                            ? isLo
                              ? 'ຜູ້ບໍລິຈາກ / ລາຍການພາຍນອກ · 1 ໃບ'
                              : 'External Donor / Custom Record · 1 cert'
                            : `${c.participationTypes
                                .map((m) => getModeLabel(m, lang))
                                .join(' & ')} · ${getSpokenLangLabel(c.languages, lang)}`}
                        </div>
                        {!isAdmin && ledEntries.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {ledEntries.slice(0, 3).map(({ shift, participant }) => (
                              <span
                                key={`${shift.id}-${participant.id}`}
                                className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 font-mono-tabular"
                              >
                                {formatDateWithYear(shift.date, lang)} ({shift.timeRange})
                              </span>
                            ))}
                            {ledEntries.length > 3 && (
                              <span className="text-[10px] font-medium text-slate-500">
                                +{ledEntries.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div className="font-semibold text-[#111111]">
                          {getCertificateTypeLabel(c.certificateType, lang)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {c.periodLabel}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular font-semibold text-[#111111] whitespace-nowrap">
                        {c.source === 'manual' ? (
                          <span>
                            {isLo ? 'ບັນທຶກທີ່ຢືນຢັນແລ້ວ' : 'Verified Entry'}
                          </span>
                        ) : (
                          <div>
                            <div className="flex items-center gap-1.5 text-xs">
                              <span title={isLo ? 'ທັງໝົດ' : 'Total Shifts'}>
                                {c.totalJoinedCount}
                              </span>
                              <span className="text-slate-300">|</span>
                              <span
                                className="text-emerald-700"
                                title={isLo ? 'ສຳເລັດ' : 'Completed'}
                              >
                                {c.completedCount}
                              </span>
                              <span className="text-slate-300">|</span>
                              <span
                                className={
                                  c.cancelOrNoShowCount > 0
                                    ? 'text-rose-700'
                                    : 'text-slate-500'
                                }
                                title={isLo ? 'ຍົກເລີກ / ບໍ່ມາ' : 'Cancel / No-show'}
                              >
                                {c.cancelOrNoShowCount}
                              </span>
                            </div>
                            <div className="text-[11px] font-normal text-slate-500">
                              {isLo
                                ? `${c.onsiteCompletedCount} ລົງພື້ນທີ່ · ${c.onlineCompletedCount} ອອນລາຍ`
                                : `${c.onsiteCompletedCount} on-site · ${c.onlineCompletedCount} online`}
                            </div>
                            {approvedSnapshot !== null &&
                              c.completedCount > approvedSnapshot && (
                                <div className="mt-0.5 text-[10px] font-medium text-emerald-800">
                                  {isLo
                                    ? `ນັບໃນໃບຢັ້ງຢືນ: ${approvedSnapshot} ຮອບ`
                                    : `Cert snapshot: ${approvedSnapshot} shift${approvedSnapshot === 1 ? '' : 's'}`}
                                </div>
                              )}
                            {(c.pendingLeaderVerifyCount || 0) > 0 && (
                              <div className="mt-0.5 text-[11px] font-semibold text-sky-800">
                                {isLo
                                  ? `+${c.pendingLeaderVerifyCount} ລໍຖ້າຜູ້ນຳກວດສອບ`
                                  : `+${c.pendingLeaderVerifyCount} awaiting daily verify`}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {c.verified ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isLo
                                ? 'Admin ອະນຸມັດແລ້ວ'
                                : 'Admin Approved'}
                            </span>
                            <div className="text-[11px] text-slate-500">
                              {c.verifiedBy
                                ? isLo
                                  ? `ໂດຍ ${c.verifiedBy} · ປົດລັອກ Save / Print`
                                  : `by ${c.verifiedBy} · Save & Print unlocked`
                                : isLo
                                  ? 'ປົດລັອກ Save PDF & ພິມແລ້ວ'
                                  : 'Save PDF & Print unlocked'}
                            </div>
                          </div>
                        ) : c.leaderVerified ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 font-semibold text-indigo-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isLo
                                ? 'ຂັ້ນຕອນ 1: ຜູ້ນຳກວດແລ້ວ · ລໍຖ້າ Admin'
                                : 'Step 1: Leader Verified · Pending Admin'}
                            </span>
                            <div className="text-[11px] text-slate-500">
                              {c.leaderVerifiedBy
                                ? isLo
                                  ? `ກວດໂດຍ ${c.leaderVerifiedBy} · ພ້ອມໃຫ້ Admin ອະນຸມັດ`
                                  : `Verified by ${c.leaderVerifiedBy} · Ready for Admin approval`
                                : isLo
                                  ? 'ພ້ອມໃຫ້ Admin ອະນຸມັດສຸດທ້າຍ'
                                  : 'Ready for Admin final approval'}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                              <Lock className="h-3.5 w-3.5" />
                              {c.hasUnassignedLeaderShift
                                ? isLo
                                  ? 'ບໍ່ມີຜູ້ນຳ · Admin ກວດ & ອະນຸມັດໄດ້'
                                  : 'No Leader · Admin Direct Available'
                                : c.completedCount >= 1
                                  ? isLo
                                    ? 'ສຳເລັດຮອບແລ້ວ · ລໍຖ້າຜູ້ນຳຢືນຢັນຂໍ້ມູນ'
                                    : 'Shift Confirmed · Pending Leader Record Verify'
                                  : (c.pendingLeaderVerifyCount || 0) > 0
                                    ? isLo
                                      ? 'ອາສາຢືນຢັນແລ້ວ · ລໍຖ້າຜູ້ນຳກວດ'
                                      : 'Awaiting Daily Leader Verify'
                                    : isLo
                                      ? 'ລໍຖ້າສຳເລັດຮອບ'
                                      : 'Pending Shift Completion'}
                            </span>
                            <div className="text-[11px] text-slate-500">
                              {c.remainingScheduledCount === 0 &&
                              c.completedCount >= 1
                                ? isLo
                                  ? 'ບໍ່ມີຮອບເຫຼືອ · ເບິ່ງຕົວຢ່າງໄດ້ (ລັອກ Save/Print)'
                                  : '0 scheduled shifts left · Preview only until approved'
                                : isLo
                                  ? 'ຕົວຢ່າງເທົ່ານັ້ນ — ລັອກ Save/Print ຈົນກວ່າ Admin ອະນຸມັດ'
                                  : 'Preview only — Save & Print locked until Admin approves'}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleQuickToggleVerify(c, !c.verified)
                              }
                              className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                                c.verified
                                  ? 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                                  : 'bg-emerald-700 text-white hover:bg-emerald-800'
                              }`}
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              {c.verified
                                ? isLo
                                  ? 'ຍົກເລີກ'
                                  : 'Revoke'
                                : c.hasUnassignedLeaderShift && !c.leaderVerified
                                  ? isLo
                                    ? 'ກວດ & ອະນຸມັດ'
                                    : 'Verify & Approve'
                                  : isLo
                                    ? 'ອະນຸມັດ'
                                    : 'Approve'}
                            </button>
                          )}
                          {isAdmin && c.verified && (
                            <button
                              type="button"
                              onClick={() =>
                                setWhatsappCertTarget({
                                  volunteerName: c.fullName,
                                  volunteerPhone:
                                    matchedRecordedProfile?.phone ||
                                    resolveVolunteerPhoneForCertificate(
                                      c.fullName,
                                      c.phones,
                                    ),
                                  adminName: currentUser?.fullName,
                                  adminPhone: currentUser?.phone,
                                })
                              }
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                              title={
                                isLo
                                  ? 'ສົ່ງຂໍ້ຄວາມ WhatsApp ແຈ້ງໃບຢັ້ງຢືນ'
                                  : 'Send Certificate WhatsApp Message'
                              }
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              WhatsApp
                            </button>
                          )}
                          {!isAdmin && firstPendingLedEntry && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleAccountVerifyCompletion(
                                  firstPendingLedEntry.shift,
                                  firstPendingLedEntry.participant,
                                  'verify',
                                )
                              }
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isLo ? 'ຢືນຢັນຮອບ' : 'Verify Shift'}
                            </button>
                          )}
                          {!isAdmin &&
                            !c.verified &&
                            onLeaderVerifyCertificate && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleQuickLeaderVerify(
                                    c,
                                    !c.leaderVerified,
                                  )
                                }
                                className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap disabled:opacity-50 ${
                                  c.leaderVerified
                                    ? 'border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                                    : 'bg-[#FB5A0A] text-white hover:bg-[#E04D05]'
                                }`}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {c.leaderVerified
                                  ? isLo
                                    ? 'ກວດຂັ້ນ 1 ແລ້ວ'
                                    : 'Step 1 Verified'
                                  : isLo
                                    ? 'ຢືນຢັນຂໍ້ມູນ (ຂັ້ນ 1)'
                                    : 'Verify Record (Step 1)'}
                              </button>
                            )}
                          {!isAdmin && (
                            <button
                              type="button"
                              onClick={() => setSelectedCertificate(c)}
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Award className="h-3.5 w-3.5 text-[#FB5A0A]" />
                              {isLo ? 'ຕົວຢ່າງ' : 'Preview'}
                            </button>
                          )}
                          {!isAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                handleGoToProfileFromCertificate(
                                  c,
                                  matchedRecordedProfile,
                                )
                              }
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              {isLo ? 'ກວດສອບ' : 'Profile'}
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setSelectedCertificate(c)}
                              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                                c.verified
                                  ? 'bg-[#FB5A0A] text-white hover:bg-[#E04D05]'
                                  : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <Award className="h-3.5 w-3.5" />
                              {isLo ? 'ປະເພດ / ເບິ່ງ' : 'Type / View'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* Role-Scoped Recorded Registered & Login Accounts */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#FB5A0A]" />
                <span className="text-xs font-bold text-[#111111]">
                  {isAdmin
                    ? isLo
                      ? `ບັນຊີທີ່ລົງທະບຽນ ແລະ ເຂົ້າລະບົບທັງໝົດ (${visibleRecordedUsers.length})`
                      : `Recorded Registered & Login Accounts (${visibleRecordedUsers.length})`
                    : isLead
                      ? isLo
                        ? `ບັນຊີຂອງຂ້ອຍ ແລະ ບັນຊີອາສາສະໝັກ (${visibleRecordedUsers.length})`
                        : `My Account & Volunteer Login Accounts (${visibleRecordedUsers.length})`
                      : isLo
                        ? `ບັນທຶກການເຂົ້າລະບົບຂອງຂ້ອຍ (${visibleRecordedUsers.length})`
                        : `My Account Login Record (${visibleRecordedUsers.length})`}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isAdmin
                  ? isLo
                    ? 'ຜູ້ດູແລລະບົບເຫັນບັນຊີທັງໝົດ (ຜູ້ດູແລລະບົບ, ຜູ້ນຳອາສາ ແລະ ອາສາສະໝັກ).'
                    : 'Admin view: all registered accounts (Admin, Volunteer Leaders, and Volunteers).'
                  : isLead
                    ? isLo
                      ? 'ຜູ້ນຳອາສາເຫັນສະເພາະບັນຊີຂອງຕົນເອງ ແລະ ບັນຊີອາສາສະໝັກເທົ່ານັ້ນ.'
                      : 'Volunteer Leader view: your own account and Volunteer accounts only.'
                    : isLo
                      ? 'ອາສາສະໝັກເຫັນສະເພາະບັນທຶກການເຂົ້າລະບົບຂອງຕົນເອງເທົ່ານັ້ນ.'
                      : 'Volunteer view: your own login record only.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isMainAdminGoogle && (
                <button
                  type="button"
                  disabled={deletableUsersCount === 0 || deletingAllUsers}
                  onClick={() => setConfirmDeleteAllUsersOpen(true)}
                  className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {isLo
                    ? `ລຶບຜູ້ໃຊ້ທັງໝົດ (${deletableUsersCount})`
                    : `Delete All Users (${deletableUsersCount})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowRecordedUsers((v) => !v)}
                className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-[#111111] hover:bg-slate-50"
              >
                {showRecordedUsers
                  ? isLo
                    ? 'ເຊື່ອງລາຍຊື່'
                    : 'Hide List'
                  : isLo
                    ? 'ເບິ່ງລາຍຊື່ບັນຊີ'
                    : 'View Login Records'}
              </button>
            </div>
          </div>

          {showRecordedUsers &&
            (visibleRecordedUsers.length === 0 ? (
              <p className="text-xs text-slate-500">
                {isLo
                  ? 'ຍັງບໍ່ມີບັນຊີອາສາສະໝັກທີ່ລົງທະບຽນເທື່ອ.'
                  : 'No registered volunteer accounts recorded yet.'}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FCFCFA] font-semibold text-slate-600">
                      <th className="px-3 py-2">
                        {isLo ? 'ຊື່ຫຼິ້ນ / ຊື່ເຕັມ' : 'Nickname / Full Name'}
                      </th>
                      <th className="px-3 py-2">
                        {isLo ? 'ເບີໂທ / ອີເມວ' : 'Phone / Email'}
                      </th>
                      <th className="px-3 py-2">
                        {isLo ? 'ໜ້າທີ່ ແລະ ຮູບແບບ' : 'Role & Mode'}
                      </th>
                      <th className="px-3 py-2">
                        {isLo ? 'ເຂົ້າລະບົບຫຼ້າສຸດ' : 'Last Login'}
                      </th>
                      {isAdmin && (
                        <th className="px-3 py-2 text-right whitespace-nowrap">
                          {isLo ? 'ການຈັດການ' : 'Actions'}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRecordedUsers.map((u) => {
                      const isOwnOrMainAdmin =
                        u.id === currentUser.id || isMainAdminEmail(u.email);
                      const isRowDeleting = deletingUserId === u.id;
                      const isRowUpdatingRole = updatingRoleUserId === u.id;
                      return (
                        <tr key={u.id}>
                          <td className="px-3 py-2 font-semibold text-[#111111]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {onOpenPeerProfile ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenPeerProfile({
                                      userId: u.id,
                                      fullName: u.fullName,
                                      nickname: u.nickname,
                                      phone: u.phone,
                                      role: u.preferredRole,
                                      languages: u.languages,
                                      participationMode: u.participationMode,
                                    })
                                  }
                                  title={
                                    isLo
                                      ? 'ກົດເພື່ອເບິ່ງໂປຣໄຟລ໌'
                                      : 'Click to view profile'
                                  }
                                  className="text-left font-semibold text-[#111111] hover:text-[#FB5A0A] hover:underline focus-visible:outline-none focus-visible:underline cursor-pointer"
                                >
                                  {getDisplayName(u)}
                                </button>
                              ) : (
                                <span>{getDisplayName(u)}</span>
                              )}
                              {u.id === currentUser.id && (
                                <span className="inline-flex items-center rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#FB5A0A]">
                                  {isLo ? 'ຂ້ອຍ' : 'You'}
                                </span>
                              )}
                            </div>
                            {u.nickname?.trim() && (
                              <div className="text-[11px] font-normal text-slate-500">
                                {u.fullName}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-slate-600">
                            {u.phone}
                            {u.email ? ` · ${u.email}` : ''}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {getRoleLabel(u.preferredRole, lang)} ·{' '}
                            {getModeLabel(u.participationMode || 'onsite', lang)}{' '}
                            · {getSpokenLangLabel(u.languages, lang)}
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-slate-500 whitespace-nowrap">
                            {formatDateTimeWithYear(
                              u.lastLoginAt || u.createdAt,
                              lang,
                            )}
                          </td>
                          {isAdmin && (
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              {isOwnOrMainAdmin ? (
                                <span
                                  className="text-[11px] text-slate-400 select-none"
                                  title={
                                    isLo
                                      ? 'ບໍ່ສາມາດແກ້ໄຂ ຫຼື ລຶບບັນຊີຜູ້ດູແລລະບົບຫຼັກໄດ້'
                                      : 'Active Admin / Main Admin session is protected'
                                  }
                                >
                                  —
                                </span>
                              ) : (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <select
                                    aria-label={
                                      isLo
                                        ? `ປ່ຽນໜ້າທີ່ຂອງ ${getDisplayName(u)}`
                                        : `Change role for ${getDisplayName(u)}`
                                    }
                                    value={u.preferredRole}
                                    disabled={
                                      Boolean(updatingRoleUserId) ||
                                      Boolean(deletingUserId) ||
                                      deletingAllUsers
                                    }
                                    onChange={(e) => {
                                      const nextRole = e.target
                                        .value as VolunteerRole;
                                      void handleChangeUserRole(u, nextRole);
                                    }}
                                    className="min-h-[28px] rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-orange-300 focus:border-[#FB5A0A] focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    title={
                                      isLo
                                        ? 'ປ່ຽນໜ້າທີ່ (ເຊັ່ນ: ອາສາສະໝັກ → ຜູ້ນຳອາສາ / ຜູ້ດູແລລະບົບ)'
                                        : 'Change / upgrade role (e.g., Volunteer → Volunteer Leader / Admin)'
                                    }
                                  >
                                    <option value="Volunteer">
                                      {getRoleLabel('Volunteer', lang)}
                                    </option>
                                    <option value="Registration/Translation">
                                      {getRoleLabel(
                                        'Registration/Translation',
                                        lang,
                                      )}
                                    </option>
                                    <option value="Donation">
                                      {getRoleLabel('Donation', lang)}
                                    </option>
                                    <option value="Fundraising">
                                      {getRoleLabel('Fundraising', lang)}
                                    </option>
                                    <option value="Volunteer Lead">
                                      {getRoleLabel('Volunteer Lead', lang)}
                                    </option>
                                    <option value="Admin">
                                      {getRoleLabel('Admin', lang)}
                                    </option>
                                  </select>
                                  {isRowUpdatingRole && (
                                    <span className="text-[10px] font-semibold text-[#FB5A0A]">
                                      {isLo ? 'ກຳລັງບັນທຶກ...' : 'Saving...'}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    disabled={
                                      Boolean(updatingRoleUserId) ||
                                      Boolean(deletingUserId) ||
                                      deletingAllUsers
                                    }
                                    onClick={() => setDeleteUserTarget(u)}
                                    className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 hover:border-rose-300 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    title={
                                      isLo
                                        ? `ລຶບບັນຊີ ${getDisplayName(u)} ແລະ ຂໍ້ມູນທັງໝົດ`
                                        : `Delete ${getDisplayName(u)} and all related records`
                                    }
                                  >
                                    <Trash2 className="h-3 w-3 shrink-0" />
                                    {isRowDeleting
                                      ? isLo
                                        ? 'ກຳລັງລຶບ...'
                                        : 'Deleting...'
                                      : isLo
                                        ? 'ລຶບ'
                                        : 'Delete'}
                                  </button>
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        lang={lang}
        title={isLo ? 'ຢືນຢັນການຍົກເລີກຮອບອາສາ?' : 'Cancel Upcoming Shift?'}
        description={
          cancelTarget
            ? isLo
              ? `ທ່ານແນ່ໃຈບໍ່ວ່າຕ້ອງການຍົກເລີກຮອບວັນທີ ${formatDateWithYear(cancelTarget.date, lang)} (${cancelTarget.timeRange})? ກະລຸນາແຈ້ງໃນກຸ່ມ WhatsApp ອາສາສະໝັກເພື່ອໃຫ້ທີມຈັດສັນຄົນແທນ.`
              : `Are you sure you want to leave the ${formatDateWithYear(cancelTarget.date, lang)} (${cancelTarget.timeRange}) shift? Please notify the volunteer WhatsApp group so the team can rebalance coverage.`
            : ''
        }
        confirmLabel={copy.schedule.leaveShift}
        tone="danger"
        loading={busy}
        onConfirm={handleConfirmCancelShift}
        onCancel={() => setCancelTarget(null)}
      />

      <ConfirmDialog
        open={confirmDeleteAllUsersOpen}
        lang={lang}
        title={
          isLo
            ? 'ລຶບບັນຊີຜູ້ໃຊ້ທັງໝົດ?'
            : 'Delete All Registered Users?'
        }
        description={
          isLo
            ? `ທ່ານແນ່ໃຈບໍ່ວ່າຕ້ອງການລຶບບັນຊີຜູ້ໃຊ້ທັງໝົດ ${deletableUsersCount} ບັນຊີ? ຂໍ້ມູນບັນຊີ, ການສະໝັກຮອບອາສາ, ສະຖິຕິການເຂົ້າຮ່ວມ, ຜູ້ນຳອາສາ, ການແຈ້ງເຕືອນ ແລະ ໃບຢັ້ງຢືນທັງໝົດຂອງພວກເຂົາຈະຖືກລຶບຖາວອນ.`
            : `Are you sure you want to permanently delete all ${deletableUsersCount} registered user account${deletableUsersCount === 1 ? '' : 's'}? All account info, shift sign-ups, attendance records, leader authorizations/contacts, notifications, and certificates for those users will be permanently removed.`
        }
        details={
          isLo
            ? [
                `ສະເພາະ Main Admin ທີ່ເຂົ້າລະບົບດ້ວຍ Google (${MAIN_ADMIN_EMAIL}) ເທົ່ານັ້ນຈຶ່ງມີສິດລຶບ.`,
                `ບັນຊີ Main Admin (${MAIN_ADMIN_EMAIL}) ຂອງທ່ານຈະຖືກຮັກສາໄວ້ເພື່ອໃຫ້ທ່ານຍັງຄົງເຂົ້າລະບົບຢູ່.`,
                'ລຶບຜູ້ໃຊ້ອອກຈາກທຸກຮອບອາສາ, ຄຳນວນຈຳນວນອາສາໃໝ່, ລຶບການອະນຸຍາດຜູ້ນຳອາສາ, ຂໍ້ມູນຕິດຕໍ່ໂດຍກົງ, ການແຈ້ງເຕືອນ ແລະ ໃບຢັ້ງຢືນທັງໝົດ.',
              ]
            : [
                `Restricted strictly to Main Admin Google Sign-In (${MAIN_ADMIN_EMAIL}).`,
                `Your Main Admin account (${MAIN_ADMIN_EMAIL}) will be kept so you stay signed in.`,
                'Removes all other users from every shift roster (recalculating headcount badges), Volunteer Leader grants & direct contacts, attendance/certificate records, and user notifications.',
              ]
        }
        requireAcknowledgeLabel={
          isLo
            ? `ຂ້ອຍເຂົ້າໃຈ ແລະ ຢືນຢັນວ່າຕ້ອງການລຶບບັນຊີຜູ້ໃຊ້ທັງໝົດ (${deletableUsersCount} ບັນຊີ) ແລະ ຂໍ້ມູນທີ່ກ່ຽວຂ້ອງທັງໝົດ.`
            : `I understand this is permanent and confirm deleting all ${deletableUsersCount} user account${deletableUsersCount === 1 ? '' : 's'} and all associated records.`
        }
        confirmLabel={isLo ? 'ລຶບຜູ້ໃຊ້ທັງໝົດ' : 'Delete All Users'}
        loadingLabel={isLo ? 'ກຳລັງລຶບ...' : 'Deleting...'}
        tone="danger"
        loading={deletingAllUsers}
        onConfirm={() => void handleConfirmDeleteAllUsers()}
        onCancel={() => {
          if (!deletingAllUsers) setConfirmDeleteAllUsersOpen(false);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        lang={lang}
        title={
          deleteUserTarget
            ? isLo
              ? `ລຶບບັນຊີ "${getDisplayName(deleteUserTarget)}"?`
              : `Delete "${getDisplayName(deleteUserTarget)}"?`
            : ''
        }
        description={
          deleteUserTarget
            ? isLo
              ? `ທ່ານແນ່ໃຈບໍ່ວ່າຕ້ອງການລຶບບັນຊີຂອງ ${getDisplayName(deleteUserTarget)} (${deleteUserTarget.phone})? ຂໍ້ມູນບັນຊີ, ການສະໝັກຮອບອາສາ, ປະຫວັດການເຂົ້າຮ່ວມ ແລະ ໃບຢັ້ງຢືນທັງໝົດຂອງຜູ້ໃຊ້ນີ້ຈະຖືກລຶບຖາວອນ ແລະ ບໍ່ສາມາດກູ້ຄືນໄດ້.`
              : `Are you sure you want to permanently delete ${getDisplayName(deleteUserTarget)} (${deleteUserTarget.phone})? All account info, shift sign-ups, attendance records, and certificates for this user will be permanently removed.`
            : ''
        }
        details={
          deleteUserTarget
            ? isLo
              ? [
                  `ບັນຊີ: ${deleteUserTarget.fullName}${deleteUserTarget.email ? ` · ${deleteUserTarget.email}` : ''}`,
                  'ລຶບອອກຈາກທຸກຮອບອາສາ ແລະ ປັບປຸງຈຳນວນອາສາສະໝັກທັນທີ.',
                  'ລຶບການອະນຸຍາດຜູ້ນຳອາສາ/ລາຍຊື່ຕິດຕໍ່ໂດຍກົງ (ຖ້າມີ), ສະຖິຕິການເຂົ້າຮ່ວມ, ໃບຢັ້ງຢືນ ແລະ ການແຈ້ງເຕືອນທີ່ກ່ຽວຂ້ອງ.',
                ]
              : [
                  `Account: ${deleteUserTarget.fullName}${deleteUserTarget.email ? ` · ${deleteUserTarget.email}` : ''}`,
                  'Removes this user from every shift roster and immediately recalculates shift headcount badges.',
                  'Removes their Volunteer Leader authorization & direct-contact entry (if any), attendance summaries, certificate records, and user-specific notifications.',
                ]
            : undefined
        }
        confirmLabel={isLo ? 'ລຶບບັນຊີຖາວອນ' : 'Delete User Permanently'}
        loadingLabel={isLo ? 'ກຳລັງລຶບ...' : 'Deleting...'}
        tone="danger"
        loading={Boolean(deletingUserId)}
        onConfirm={() => void handleConfirmDeleteSingleUser()}
        onCancel={() => {
          if (!deletingUserId) setDeleteUserTarget(null);
        }}
      />

      <CancelShiftRequestModal
        open={Boolean(cancelRequestTarget)}
        shift={cancelRequestTarget}
        lang={lang}
        loading={busy}
        onSubmit={handleSubmitCancelRequest}
        onCancel={() => {
          if (!busy) setCancelRequestTarget(null);
        }}
      />

      {editShiftTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-my-shift-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2
                  id="edit-my-shift-title"
                  className="text-lg font-bold text-[#111111]"
                >
                  {copy.schedule.editShift}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatDateWithYear(editShiftTarget.date, lang)} ·{' '}
                  {editShiftTarget.timeRange} —{' '}
                  {getShiftActivitiesText(editShiftTarget, lang)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditShiftTarget(null)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label={copy.common.close}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMyShiftEdit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {isLo
                    ? 'ວັນທີ ແລະ ກິດຈະກຳ (ປ່ຽນ ຫຼື ຍ້າຍຮອບອາສາ)'
                    : 'Shift Date & Activity (Change / Reschedule Shift)'}
                </label>
                <select
                  value={editTargetShiftId}
                  onChange={(e) => setEditTargetShiftId(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111111]"
                >
                  <option value={editShiftTarget.id}>
                    {isLo ? 'ຄົງໄວ້ຮອບເດີມ: ' : 'Keep current: '}
                    {formatDateWithYear(editShiftTarget.date, lang)} (
                    {editShiftTarget.timeRange}) —{' '}
                    {getShiftActivitiesText(editShiftTarget, lang)}
                  </option>
                  {availableRescheduleShifts.map((s) => {
                    const sCap = getShiftCapacityState(s);
                    const exempt = isExemptFromShiftLimit(currentUser);
                    const suffix =
                      !exempt && sCap.needsAdminApproval
                        ? isLo
                          ? `${sCap.regularCount}/${sCap.standardLimit} · ຕ້ອງໃຫ້ຜູ້ດູແລລະບົບອະນຸມັດ`
                          : `${sCap.regularCount}/${sCap.standardLimit} · Needs Admin Approval`
                        : `${sCap.regularCount}/${sCap.standardLimit} ${isLo ? 'ຄົນ' : 'Vol'}`;
                    return (
                      <option key={s.id} value={s.id}>
                        {isLo ? 'ຍ້າຍໄປ: ' : 'Move to: '}
                        {formatDateWithYear(s.date, lang)} ({s.timeRange}) —{' '}
                        {getShiftActivitiesText(s, lang)} ({suffix})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    {copy.account.roleLabel}
                  </label>
                  <select
                    value={editSlotRole}
                    onChange={(e) =>
                      setEditSlotRole(e.target.value as VolunteerRole)
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111111]"
                  >
                    <option value="Volunteer">
                      {getRoleLabel('Volunteer', lang)}
                    </option>
                    <option value="Registration/Translation">
                      {getRoleLabel('Registration/Translation', lang)}
                    </option>
                    <option value="Donation">
                      {getRoleLabel('Donation', lang)}
                    </option>
                    <option value="Fundraising">
                      {getRoleLabel('Fundraising', lang)}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    {copy.account.languagesLabel}
                  </label>
                  <select
                    value={editSlotLang}
                    onChange={(e) =>
                      setEditSlotLang(e.target.value as SpokenLanguages)
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111111]"
                  >
                    <option value="LA">{getSpokenLangLabel('LA', lang)}</option>
                    <option value="EN">{getSpokenLangLabel('EN', lang)}</option>
                    <option value="LA+EN">
                      {getSpokenLangLabel('LA+EN', lang)}
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {copy.account.modeLabel}
                </label>
                <select
                  value={editSlotMode}
                  onChange={(e) =>
                    setEditSlotMode(e.target.value as ParticipationMode)
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111111]"
                >
                  <option value="onsite">{copy.account.modeOnsite}</option>
                  <option value="online">{copy.account.modeOnline}</option>
                  <option value="core_team">
                    {getModeLabel('core_team', lang)}
                  </option>
                </select>
              </div>

              {(
                shifts.find((s) => s.id === editTargetShiftId) ||
                editShiftTarget
              ).category === 'registration' && (
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    {isLo
                      ? 'ຈຸດປະຈຳການມື້ລົງທະບຽນ'
                      : 'Registration Desk Assignment'}
                  </label>
                  <select
                    value={editSlotDesk}
                    onChange={(e) =>
                      setEditSlotDesk(e.target.value as RegistrationDeskType)
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111111]"
                  >
                    {(
                      [
                        'Registration Desk',
                        'Computer Desk',
                        'Discharge Desk',
                        'Nurses Desk Support',
                        'Exam Room Translation',
                      ] as RegistrationDeskType[]
                    ).map((desk) => (
                      <option key={desk} value={desk}>
                        {getRegistrationDeskLabel(desk, lang)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditShiftTarget(null)}
                  className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copy.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-50"
                >
                  {busy
                    ? isLo
                      ? 'ກຳລັງອັບເດດ...'
                      : 'Updating...'
                    : isLo
                      ? 'ບັນທຶກການປ່ຽນແປງ'
                      : 'Save Shift Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CertificateModal
        open={Boolean(activeSelectedCertificate)}
        lang={lang}
        summary={activeSelectedCertificate}
        currentUser={currentUser}
        canVerify={isAdmin}
        canLeaderVerify={isLead}
        defaultProjectPeriod={defaultProjectPeriod}
        projectReleaseStatus={projectReleaseStatus}
        onSaveDetails={onSaveCertificateDetails}
        onVerifyChange={onVerifyCertificate}
        onLeaderVerifyChange={onLeaderVerifyCertificate}
        onRequestEarlyCertificate={onRequestEarlyCertificate}
        onGoToProfile={handleGoToProfileFromCertificate}
        onApprovedNotifyWhatsApp={({ volunteerName, volunteerPhone }) =>
          setWhatsappCertTarget({
            volunteerName,
            volunteerPhone:
              volunteerPhone ||
              resolveVolunteerPhoneForCertificate(
                volunteerName,
                activeSelectedCertificate?.phones,
              ),
            adminName: currentUser?.fullName,
            adminPhone: currentUser?.phone,
          })
        }
        onClose={() => setSelectedCertificate(null)}
      />

      <CertificateWhatsAppPromptModal
        open={Boolean(whatsappCertTarget)}
        lang={lang}
        target={whatsappCertTarget}
        onClose={() => setWhatsappCertTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(revokeGrantTarget)}
        lang={lang}
        title={
          isLo
            ? 'ຖອນສິດຜູ້ນຳອາສາ?'
            : 'Revoke Volunteer Leader Authorization?'
        }
        description={
          revokeGrantTarget
            ? isLo
              ? `ຕ້ອງການລຶບລະຫັດສ່ວນບຸກຄົນຂອງຜູ້ນຳອາສາ ${revokeGrantTarget.fullName} (${revokeGrantTarget.phone}) ບໍ່? ເຂົາເຈົ້າຈະບໍ່ສາມາດໃຊ້ລະຫັດນີ້ລົງທະບຽນ ຫຼື ຕັ້ງລະຫັດຜ່ານໃໝ່ໄດ້ຈົນກວ່າຈະໄດ້ຮັບອະນຸມັດອີກຄັ້ງ.`
              : `Remove individual Volunteer Leader code access for ${revokeGrantTarget.fullName} (${revokeGrantTarget.phone})? They will no longer be able to register or reset a Volunteer Leader account with that code unless re-authorized.`
            : ''
        }
        confirmLabel={isLo ? 'ຖອນສິດ' : 'Revoke Access'}
        tone="danger"
        onConfirm={handleConfirmRevokeLeadGrant}
        onCancel={() => setRevokeGrantTarget(null)}
      />
    </div>
  );
};

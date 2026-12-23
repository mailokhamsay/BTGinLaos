import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  LeaderContact,
  ParticipationMode,
  PeerProfileTarget,
  ShiftCategory,
  ShiftParticipant,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  UILanguage,
  VolunteerUser,
} from '../types/volunteer.ts';
import { UI_COPY } from '../data/translations.ts';
import { useOverflowQueueCollapse } from '../hooks/useOverflowQueueCollapse.ts';
import {
  buildEmergencyLeadWhatsAppLink,
  buildShiftLeadAndAdminWhatsAppLinks,
  exportVolunteerScheduleCsv,
  formatCycleLabel,
  formatDateWithYear,
  getAvailableCycles,
  getAvailableYears,
  getDisplayName,
  getModeLabel,
  getOnlineTaskScheduleBadge,
  getParticipantApprovalStatus,
  getParticipantMode,
  getParticipantRoleGroupMeta,
  getPeriodLabel,
  getRoleLabel,
  getShiftActivitiesText,
  getShiftCapacityState,
  getShiftCycleKey,
  getShiftNotesText,
  getShiftPlanTimingMeta,
  getShiftRoleLabelText,
  getShiftYear,
  getSortedDistinctParticipantRoleLabels,
  getSpokenLangLabel,
  getStatusLabel,
  groupSortedShiftParticipants,
  hasOnlineTaskDeadline,
  isExemptFromShiftLimit,
  isLeadOrAdminRole,
  isOnlineTask,
  isShiftAtOrAfterDailyConfirmWindow,
  isShiftWithin72Hours,
  isShiftWithinOneWeek,
  isViewerInSameShift,
  maskPhoneNumber,
  resolveLeaderDisplayName,
  sortShiftParticipants,
} from '../utils/shiftHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { CancelShiftRequestModal } from './CancelShiftRequestModal.tsx';
import { normalizePhoneKey } from '../utils/phoneAuth.ts';

interface ScheduleTabProps {
  lang: UILanguage;
  shifts: ShiftSlot[];
  currentUser: VolunteerUser | null;
  directoryLeaders?: LeaderContact[];
  followedShiftIds?: string[];
  onToggleFollowShift?: (shiftId: string) => void;
  focusedShift?: {
    id: string;
    date: string;
    category: ShiftCategory;
  } | null;
  onClearFocusedShift?: () => void;
  onJoinShift: (shift: ShiftSlot) => Promise<boolean>;
  onLeaveShift: (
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
  onUpdateStatus: (shift: ShiftSlot, status: ShiftStatus) => Promise<void>;
  onAddIdea: (shift: ShiftSlot, ideaText: string) => Promise<void>;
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
  onConfirmAllShift?: (shift: ShiftSlot) => Promise<void>;
  onOpenCreateShift: (defaultCategory?: ShiftCategory) => void;
  onOpenEditShift: (shift: ShiftSlot) => void;
  onPromptLogin: () => void;
  onOpenPeerProfile?: (
    target: PeerProfileTarget,
    options?: { maskLeaderContacts?: boolean },
  ) => void;
}

export const ScheduleTab: React.FC<ScheduleTabProps> = ({
  lang,
  shifts,
  currentUser,
  directoryLeaders = [],
  followedShiftIds = [],
  onToggleFollowShift,
  focusedShift,
  onClearFocusedShift,
  onJoinShift,
  onLeaveShift,
  onUpdateStatus,
  onAddIdea,
  onDecideApproval,
  onDecideCancelRequest,
  onConfirmMyCompletion,
  onVerifyCompletion,
  onConfirmAllShift,
  onOpenCreateShift,
  onOpenEditShift,
  onPromptLogin,
  onOpenPeerProfile,
}) => {
  const copy = UI_COPY[lang];
  const isLead = isLeadOrAdminRole(currentUser?.preferredRole);
  const isAdmin = currentUser?.preferredRole === 'Admin';
  const isVolunteerLead = currentUser?.preferredRole === 'Volunteer Lead';
  const isExemptUser = isExemptFromShiftLimit(currentUser);
  const [maskLeaderContacts, setMaskLeaderContacts] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [highlightedShiftId, setHighlightedShiftId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    const tick = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60 * 1000);
    return () => window.clearInterval(tick);
  }, []);

  const [category, setCategory] = useState<ShiftCategory>('activity');
  const [lastOnsiteCategory, setLastOnsiteCategory] = useState<
    'activity' | 'registration'
  >('activity');
  const isOnlineBoard = category === 'online';
  const [yearFilter, setYearFilter] = useState<'ALL' | number>('ALL');
  const [cycleFilter, setCycleFilter] = useState<'ALL' | string>('ALL');
  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState<'ALL' | SpokenLanguages>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ShiftStatus>('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | ParticipationMode>('ALL');
  const [showFilters, setShowFilters] = useState(false);

  const boardCounts = useMemo(() => {
    let activity = 0;
    let registration = 0;
    let online = 0;
    for (const s of shifts) {
      if (s.category === 'online') online += 1;
      else if (s.category === 'registration') registration += 1;
      else activity += 1;
    }
    return {
      activity,
      registration,
      onsiteTotal: activity + registration,
      online,
    };
  }, [shifts]);

  const activeFilterCount =
    (isOnlineBoard ? 0 : yearFilter !== 'ALL' ? 1 : 0) +
    (isOnlineBoard ? 0 : cycleFilter !== 'ALL' ? 1 : 0) +
    (isOnlineBoard ? 0 : modeFilter !== 'ALL' ? 1 : 0) +
    (langFilter !== 'ALL' ? 1 : 0) +
    (statusFilter !== 'ALL' ? 1 : 0);
  const [ideaDrafts, setIdeaDrafts] = useState<Record<string, string>>({});
  const [activeIdeaShiftId, setActiveIdeaShiftId] = useState<string | null>(null);
  const [busyShiftId, setBusyShiftId] = useState<string | null>(null);
  const confirmJoinLockRef = useRef(false);
  const [pendingJoinShift, setPendingJoinShift] = useState<ShiftSlot | null>(null);
  const [pendingCancelShift, setPendingCancelShift] = useState<ShiftSlot | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    shift?: ShiftSlot;
    action?: 'joined' | 'canceled';
    pendingAdminApproval?: boolean;
  } | null>(null);

  const handleSelectCategory = (nextCat: ShiftCategory) => {
    setCategory(nextCat);
    if (nextCat === 'activity' || nextCat === 'registration') {
      setLastOnsiteCategory(nextCat);
    }
  };

  useEffect(() => {
    if (!focusedShift) return;
    handleSelectCategory(focusedShift.category);
    setYearFilter('ALL');
    setCycleFilter('ALL');
    setSearch('');
    setLangFilter('ALL');
    setStatusFilter('ALL');
    setModeFilter('ALL');
    setHighlightedShiftId(focusedShift.id);

    const scrollTimer = window.setTimeout(() => {
      const desktopEl = document.getElementById(`shift-row-${focusedShift.id}`);
      const mobileEl = document.getElementById(`shift-card-${focusedShift.id}`);
      const target =
        desktopEl && desktopEl.offsetParent !== null ? desktopEl : mobileEl || desktopEl;
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      onClearFocusedShift?.();
    }, 120);

    const clearTimer = window.setTimeout(() => {
      setHighlightedShiftId((cur) => (cur === focusedShift.id ? null : cur));
    }, 4500);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusedShift, onClearFocusedShift]);

  const availableYears = useMemo(() => getAvailableYears(shifts), [shifts]);
  const availableCycles = useMemo(
    () =>
      getAvailableCycles(
        yearFilter === 'ALL'
          ? shifts
          : shifts.filter((s) => getShiftYear(s) === yearFilter),
      ),
    [shifts, yearFilter],
  );

  const filteredShifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shifts.filter((s) => {
      if (s.category !== category) return false;
      if (!isOnlineBoard) {
        if (yearFilter !== 'ALL' && getShiftYear(s) !== yearFilter) return false;
        if (cycleFilter !== 'ALL' && getShiftCycleKey(s) !== cycleFilter) return false;
        if (
          modeFilter !== 'ALL' &&
          !s.participants.some((p) => getParticipantMode(p, s) === modeFilter)
        ) {
          return false;
        }
      }
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (
        langFilter !== 'ALL' &&
        !s.participants.some((p) => p.languages === langFilter)
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        s.date,
        String(getShiftYear(s)),
        s.timeRange,
        ...s.activities,
        s.activitiesLo,
        s.notes,
        s.notesLo,
        ...s.leaders,
        ...s.leaders.map((l) => resolveLeaderDisplayName(l, directoryLeaders)),
        ...s.participants.map(
          (p) =>
            `${p.nickname || ''} ${p.name} ${p.role} ${getParticipantMode(p, s)}`,
        ),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [
    shifts,
    category,
    isOnlineBoard,
    yearFilter,
    cycleFilter,
    statusFilter,
    langFilter,
    modeFilter,
    search,
    directoryLeaders,
  ]);

  const registrationBannerDate = useMemo(() => {
    const regShifts = filteredShifts.filter((s) => s.category === 'registration');
    return regShifts[0]?.date || shifts.find((s) => s.category === 'registration')?.date;
  }, [filteredShifts, shifts]);

  const pendingApprovals = useMemo(() => {
    const items: Array<{ shift: ShiftSlot; participant: ShiftParticipant }> = [];
    for (const shift of shifts) {
      for (const p of shift.participants) {
        if (getParticipantApprovalStatus(p) === 'pending_admin') {
          items.push({ shift, participant: p });
        }
      }
    }
    return items;
  }, [shifts]);

  const { isExpanded: showOverflowQueue, toggle: toggleOverflowQueue } =
    useOverflowQueueCollapse();

  const pendingCancelRequests = useMemo(() => {
    const items: Array<{ shift: ShiftSlot; participant: ShiftParticipant }> = [];
    for (const shift of shifts) {
      for (const p of shift.participants) {
        if (p.cancelRequest?.status === 'pending_approval') {
          items.push({ shift, participant: p });
        }
      }
    }
    return items;
  }, [shifts]);

  const getUserSlotInShift = (shift: ShiftSlot): ShiftParticipant | undefined => {
    if (!currentUser) return undefined;
    const userPhoneKey = normalizePhoneKey(currentUser.phone);
    const userNameNorm = currentUser.fullName.trim().toLowerCase();
    return shift.participants.find((p) => {
      if (p.volunteerId && p.volunteerId === currentUser.id) return true;
      const pPhoneKey = normalizePhoneKey(p.phone);
      if (userPhoneKey.length >= 7 && pPhoneKey === userPhoneKey) return true;
      // Cloud-synced public shifts mask volunteer phone numbers (e.g. "020 •••• 1234"):
      // match by exact volunteer name + matching last 4 digits if phone is masked
      if (
        p.phone &&
        /[•*]/.test(p.phone) &&
        userNameNorm &&
        p.name.trim().toLowerCase() === userNameNorm
      ) {
        const pTail = p.phone.replace(/\D/g, '').slice(-4);
        const uTail = userPhoneKey.slice(-4);
        if (!pTail || !uTail || pTail === uTail) return true;
      }
      return false;
    });
  };

  const canManageShiftAttendance = (shift: ShiftSlot): boolean => {
    if (isAdmin) return true;
    if (isVolunteerLead && currentUser) {
      return isViewerInSameShift(shift, currentUser);
    }
    return false;
  };

  const getPendingConfirmParticipants = (shift: ShiftSlot): ShiftParticipant[] =>
    shift.participants.filter(
      (p) =>
        p.status === 'Pending' &&
        getParticipantApprovalStatus(p) !== 'pending_admin' &&
        p.cancelRequest?.status !== 'pending_approval',
    );

  const getParticipantContactDisplay = (
    shift: ShiftSlot,
    p: ShiftParticipant,
  ): { phone: string; email?: string } => {
    if (isAdmin) {
      return { phone: p.phone, email: p.email };
    }
    const userPhoneKey = currentUser ? normalizePhoneKey(currentUser.phone) : '';
    const isSelf =
      Boolean(currentUser) &&
      ((p.volunteerId && p.volunteerId === currentUser!.id) ||
        (userPhoneKey.length >= 7 &&
          normalizePhoneKey(p.phone) === userPhoneKey));
    if (isSelf) {
      return {
        phone:
          p.phone && !/[•*]/.test(p.phone)
            ? p.phone
            : currentUser?.phone || p.phone,
        email:
          p.email && !p.email.includes('*')
            ? p.email
            : currentUser?.email || undefined,
      };
    }
    const isSameShiftLead =
      isVolunteerLead &&
      Boolean(currentUser) &&
      isViewerInSameShift(shift, currentUser);
    if (isSameShiftLead && !maskLeaderContacts) {
      return { phone: p.phone, email: p.email };
    }
    return {
      phone: maskPhoneNumber(p.phone, false),
      email: undefined,
    };
  };

  const handleExportCsv = () => {
    const tagParts: string[] = [category];
    if (yearFilter !== 'ALL') tagParts.push(String(yearFilter));
    if (cycleFilter !== 'ALL') tagParts.push(cycleFilter);
    exportVolunteerScheduleCsv(
      filteredShifts,
      lang,
      directoryLeaders,
      tagParts.join('-'),
    );
    setFeedback({
      type: 'ok',
      text:
        lang === 'lo'
          ? `ສົ່ງອອກຕາຕະລາງ CSV (${filteredShifts.length} ຮອບ) ແລ້ວ.`
          : `Exported ${filteredShifts.length} shift(s) to CSV.`,
    });
  };

  const handlePrintSchedulePdf = () => {
    document.body.setAttribute('data-print-target', 'schedule');
    const cleanup = () => {
      document.body.removeAttribute('data-print-target');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    window.setTimeout(cleanup, 1500);
  };

  const handleJoin = (shift: ShiftSlot) => {
    if (!currentUser) {
      onPromptLogin();
      return;
    }
    setPendingJoinShift(shift);
  };

  const handleConfirmJoin = async () => {
    if (!pendingJoinShift || confirmJoinLockRef.current) return;
    confirmJoinLockRef.current = true;
    const shift = pendingJoinShift;
    setBusyShiftId(shift.id);
    setFeedback(null);
    try {
      const pendingAdminApproval = await onJoinShift(shift);
      const leadList =
        shift.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin');
      const formattedDate = formatDateWithYear(shift.date, lang);
      const isTask = isOnlineTask(shift);
      const taskTitle = getShiftActivitiesText(shift, lang);
      const shiftCap = getShiftCapacityState(shift);
      if (pendingAdminApproval) {
        setFeedback({
          type: 'ok',
          text: isTask
            ? lang === 'lo'
              ? `ສົ່ງຄຳຂໍເຂົ້າຮ່ວມໜ້າວຽກ "${taskTitle}" ແລ້ວ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳ (${leadList}) ແລ້ວ (ກຳລັງລໍຖ້າອະນຸມັດ).`
              : `Request submitted for online task "${taskTitle}" — notification sent to Admin & Task Lead (${leadList}). Pending Admin approval (${shiftCap.standardLimit}/${shiftCap.standardLimit} regular slots filled).`
            : lang === 'lo'
              ? `ສົ່ງຄຳຂໍເຂົ້າຮ່ວມຮອບ ${formattedDate} (${shift.timeRange}) ແລ້ວ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳຮອບອາສາ (${leadList}) ແລ້ວ (ກຳລັງລໍຖ້າອະນຸມັດ).`
              : `Request submitted for ${formattedDate} (${shift.timeRange}) — notification sent to Admin & Shift Lead (${leadList}). Pending Admin approval (${shiftCap.standardLimit}/${shiftCap.standardLimit} regular slots filled).`,
          shift,
          action: 'joined',
          pendingAdminApproval: true,
        });
      } else {
        setFeedback({
          type: 'ok',
          text: isTask
            ? lang === 'lo'
              ? `ເຂົ້າຮ່ວມໜ້າວຽກອອນລາຍ "${taskTitle}" ສຳເລັດ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳ (${leadList}) ແລ້ວ.`
              : `Joined online task "${taskTitle}" — notification sent to Admin & Task Lead (${leadList}).`
            : lang === 'lo'
              ? `ເຂົ້າຮ່ວມຮອບ ${formattedDate} (${shift.timeRange}) ສຳເລັດ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳຮອບອາສາ (${leadList}) ແລ້ວ.`
              : `Joined ${formattedDate} (${shift.timeRange}) — ${getShiftActivitiesText(shift, 'en')}. Notification sent to Admin & Shift Lead (${leadList}).`,
          shift,
          action: 'joined',
          pendingAdminApproval: false,
        });
      }
      setPendingJoinShift(null);
    } catch (err) {
      setPendingJoinShift(null);
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດເຂົ້າຮ່ວມຮອບອາສາໄດ້.'
              : 'Could not join shift.',
      });
    } finally {
      confirmJoinLockRef.current = false;
      setBusyShiftId(null);
    }
  };

  const handleApprovalDecision = async (
    shift: ShiftSlot,
    participant: ShiftParticipant,
    decision: 'approve' | 'decline',
  ) => {
    if (!onDecideApproval) return;
    setBusyShiftId(shift.id);
    setFeedback(null);
    try {
      await onDecideApproval(shift, participant.id, decision);
      const formattedDate = formatDateWithYear(shift.date, lang);
      setFeedback({
        type: 'ok',
        text:
          lang === 'lo'
            ? decision === 'approve'
              ? `ອະນຸມັດ ${getDisplayName(participant)} ເປັນອາສາເສີມໃນວັນທີ ${formattedDate} (${shift.timeRange}) ແລ້ວ.`
              : `ປະຕິເສດຄຳຂໍທີ່ນັ່ງເສີມຂອງ ${getDisplayName(participant)} ໃນວັນທີ ${formattedDate} ແລ້ວ.`
            : decision === 'approve'
              ? `Approved ${getDisplayName(participant)} as an extra volunteer for ${formattedDate} (${shift.timeRange}).`
              : `Declined extra spot request for ${getDisplayName(participant)} on ${formattedDate}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດດຳເນີນການອະນຸມັດໄດ້.'
              : 'Failed to process approval.',
      });
    } finally {
      setBusyShiftId(null);
    }
  };

  const handleCancelDecision = async (
    shift: ShiftSlot,
    participant: ShiftParticipant,
    decision: 'approve' | 'decline',
  ) => {
    if (!onDecideCancelRequest) return;
    setBusyShiftId(shift.id);
    setFeedback(null);
    try {
      await onDecideCancelRequest(shift, participant.id, decision);
      const formattedDate = formatDateWithYear(shift.date, lang);
      setFeedback({
        type: 'ok',
        text:
          lang === 'lo'
            ? decision === 'approve'
              ? `ກວດສອບ ແລະ ອະນຸມັດການຍົກເລີກຂອງ ${getDisplayName(participant)} ໃນວັນທີ ${formattedDate} (${shift.timeRange}) ແລ້ວ.`
              : `ປະຕິເສດຄຳຂໍຍົກເລີກຂອງ ${getDisplayName(participant)} ໃນວັນທີ ${formattedDate} ແລ້ວ. ອາສາຍັງຢູ່ໃນຕາຕະລາງ.`
            : decision === 'approve'
              ? `Verified & approved cancellation for ${getDisplayName(participant)} on ${formattedDate} (${shift.timeRange}).`
              : `Declined cancellation request for ${getDisplayName(participant)} on ${formattedDate}. Volunteer remains scheduled.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດດຳເນີນການຄຳຂໍຍົກເລີກໄດ້.'
              : 'Failed to process cancellation decision.',
      });
    } finally {
      setBusyShiftId(null);
    }
  };

  const handleLeave = async (
    shift: ShiftSlot,
    options?: {
      reason?: string;
      coverVolunteer?: string;
      withdrawCancelRequest?: boolean;
    },
  ) => {
    const mySlot = getUserSlotInShift(shift);
    const isPendingJoin = getParticipantApprovalStatus(mySlot) === 'pending_admin';
    if (
      !options?.withdrawCancelRequest &&
      !options?.reason &&
      !isLead &&
      !isPendingJoin &&
      isShiftWithinOneWeek(shift)
    ) {
      setPendingCancelShift(shift);
      return;
    }

    setBusyShiftId(shift.id);
    setFeedback(null);
    try {
      const result = await onLeaveShift(shift, options);
      const leadList =
        shift.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin');
      const formattedDate = formatDateWithYear(shift.date, lang);
      const isTask = isOnlineTask(shift);
      const taskTitle = getShiftActivitiesText(shift, lang);
      if (result && result.withdrewCancelRequest) {
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ຖອນຄຳຂໍຍົກເລີກຮອບ ${formattedDate} (${shift.timeRange}) ແລ້ວ — ທ່ານຍັງຢູ່ໃນຮອບອາສານີ້.`
              : `Withdrew cancellation request for ${formattedDate} (${shift.timeRange}) — you remain on this shift.`,
        });
      } else if (result && result.pendingCancelApproval) {
        setPendingCancelShift(null);
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ສົ່ງຄຳຂໍຍົກເລີກຮອບ ${formattedDate} (${shift.timeRange}) ແລ້ວ — ລໍຖ້າຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳຮອບອາສາ (${leadList}) ກວດສອບຜູ້ປ່ຽນແທນ ແລະ ອະນຸມັດ.`
              : `Cancellation request submitted for ${formattedDate} (${shift.timeRange}) — waiting for Admin or Shift Lead (${leadList}) to verify coverage & reason and approve.`,
          shift,
          action: 'canceled',
        });
      } else {
        setPendingCancelShift(null);
        setFeedback({
          type: 'ok',
          text: isTask
            ? lang === 'lo'
              ? `ອອກຈາກໜ້າວຽກອອນລາຍ "${taskTitle}" ແລ້ວ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳ (${leadList}) ແລ້ວ.`
              : `Left online task "${taskTitle}" — notification sent to Admin & Task Lead (${leadList}).`
            : lang === 'lo'
              ? `ຍົກເລີກຮອບ ${formattedDate} (${shift.timeRange}) ແລ້ວ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳຮອບອາສາ (${leadList}) ແລ້ວ.`
              : `Canceled ${formattedDate} (${shift.timeRange}) — notification sent to Admin & Shift Lead (${leadList}).`,
          shift,
          action: 'canceled',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດຍົກເລີກຮອບອາສາໄດ້.'
              : 'Cannot cancel shift.',
      });
    } finally {
      setBusyShiftId(null);
    }
  };

  const handleConfirmMyCompletion = async (
    shift: ShiftSlot,
    completed: boolean,
  ) => {
    if (!onConfirmMyCompletion) return;
    setBusyShiftId(shift.id);
    setFeedback(null);
    try {
      await onConfirmMyCompletion(shift, completed);
      const formattedDate = formatDateWithYear(shift.date, lang);
      setFeedback({
        type: 'ok',
        text: completed
          ? lang === 'lo'
            ? `ຢືນຢັນວ່າສຳເລັດຮອບ ${formattedDate} (${shift.timeRange}) ແລ້ວ — ລໍຖ້າຜູ້ນຳອາສາກວດສອບເພື່ອໃຫ້ຜູ້ດູແລລະບົບອະນຸມັດໃບຢັ້ງຢືນ.`
            : `Confirmed "${formattedDate} (${shift.timeRange})" as Completed — sent to Volunteer Leader for verification so Admin can approve your End-of-Project Certificate.`
          : lang === 'lo'
            ? `ຍົກເລີກການຢືນຢັນສຳເລັດຮອບ ${formattedDate} ແລ້ວ.`
            : `Reverted your completion confirmation for ${formattedDate}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດອັບເດດສະຖານະສຳເລັດໄດ້.'
              : 'Could not update completion status.',
      });
    } finally {
      setBusyShiftId(null);
    }
  };

  const handleVerifyCompletion = async (
    shift: ShiftSlot,
    participant: ShiftSlot['participants'][number],
    decision: 'verify' | 'decline' | 'mark_no_show',
  ) => {
    if (!onVerifyCompletion) return;
    setBusyShiftId(shift.id);
    setFeedback(null);
    try {
      await onVerifyCompletion(shift, participant.id, decision);
      const displayName = getDisplayName(participant);
      setFeedback({
        type: 'ok',
        text:
          decision === 'verify'
            ? lang === 'lo'
              ? `ຢືນຢັນວ່າ ${displayName} ສຳເລັດຮອບແລ້ວ — ພ້ອມໃຫ້ຜູ້ດູແລລະບົບອະນຸມັດໃບຢັ້ງຢືນຫຼັງຈົບໂຄງການ.`
              : `Verified ${displayName} as Completed — ready for Admin End-of-Project Certificate approval.`
            : decision === 'mark_no_show'
              ? lang === 'lo'
                ? `ບັນທຶກ ${displayName} ເປັນ "ບໍ່ໄດ້ມາ" ແລ້ວ.`
                : `Marked ${displayName} as Not Show Up.`
              : lang === 'lo'
                ? `ສົ່ງສະຖານະຂອງ ${displayName} ກັບເປັນ "ລໍຖ້າ" ແລ້ວ.`
                : `Returned ${displayName}'s completion confirmation to Pending.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດກວດສອບການສຳເລັດຮອບໄດ້.'
              : 'Could not verify shift completion.',
      });
    } finally {
      setBusyShiftId(null);
    }
  };

  const handleConfirmAllShiftClick = async (shift: ShiftSlot) => {
    if (!onConfirmAllShift) return;
    const pendingList = getPendingConfirmParticipants(shift);
    if (pendingList.length === 0) return;
    setBusyShiftId(shift.id);
    setFeedback(null);
    try {
      await onConfirmAllShift(shift);
      const formattedDate = formatDateWithYear(shift.date, lang);
      const isTask = isOnlineTask(shift);
      const taskTitle = getShiftActivitiesText(shift, lang);
      setFeedback({
        type: 'ok',
        text: isTask
          ? lang === 'lo'
            ? `ຢືນຢັນສຳເລັດທັງໝົດ (${pendingList.length} ຄົນ) ໃນໜ້າວຽກ "${taskTitle}" ແລ້ວ.`
            : `Confirmed all (${pendingList.length}) participants as Completed for "${taskTitle}".`
          : lang === 'lo'
            ? `ຢືນຢັນສຳເລັດທັງໝົດ (${pendingList.length} ຄົນ) ໃນຮອບ ${formattedDate} (${shift.timeRange}) ແລ້ວ.`
            : `Confirmed all (${pendingList.length}) participants as Completed for ${formattedDate} (${shift.timeRange}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດຢືນຢັນທັງໝົດຂອງຮອບໄດ້.'
              : 'Could not confirm all participants for this shift.',
      });
    } finally {
      setBusyShiftId(null);
    }
  };

  const handleSubmitIdea = async (shift: ShiftSlot) => {
    const text = (ideaDrafts[shift.id] || '').trim();
    if (text.length < 2) return;
    setBusyShiftId(shift.id);
    try {
      await onAddIdea(shift, text);
      setIdeaDrafts((prev) => ({ ...prev, [shift.id]: '' }));
      setActiveIdeaShiftId(null);
      setFeedback({
        type: 'ok',
        text:
          lang === 'lo'
            ? `ເພີ່ມແນວຄວາມຄິດກິດຈະກຳໃນວັນທີ ${formatDateWithYear(shift.date, lang)} ແລ້ວ.`
            : `Added activity idea to ${formatDateWithYear(shift.date, lang)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດເພີ່ມແນວຄວາມຄິດກິດຈະກຳໄດ້.'
              : 'Could not add activity idea.',
      });
    } finally {
      setBusyShiftId(null);
    }
  };

  const renderCapacityLabel = (shift: ShiftSlot) => {
    const cap = getShiftCapacityState(shift);
    if (cap.tagKey === 'approvalRequired') {
      const nextSpot = cap.standardLimit + 1;
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#FB5A0A]">
          {lang === 'lo'
            ? `${cap.standardLimit}/${cap.standardLimit} · ຄົນທີ ${nextSpot}+ ຕ້ອງໄດ້ຮັບອະນຸມັດ`
            : `${cap.standardLimit}/${cap.standardLimit} · ${nextSpot}+ Admin Approval`}
        </span>
      );
    }
    if (cap.tagKey === 'full') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
          {copy.schedule.fullTag}
        </span>
      );
    }
    if (shift.roleLabel?.toLowerCase().includes('btg team')) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#111111]">
          {lang === 'lo' ? 'ທີມ BtG' : 'BtG Team'}
        </span>
      );
    }
    if (cap.tagKey === 'neededLead') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
          {copy.schedule.neededLeadTag}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
        {shift.category === 'registration'
          ? lang === 'lo'
            ? 'ຍັງວ່າງ'
            : 'Open'
          : copy.schedule.neededTag}
      </span>
    );
  };

  const renderActionCell = (shift: ShiftSlot) => {
    const mySlot = getUserSlotInShift(shift);
    const joined = Boolean(mySlot);
    const isPendingAdmin =
      getParticipantApprovalStatus(mySlot) === 'pending_admin';
    const isPendingCancel =
      mySlot?.cancelRequest?.status === 'pending_approval';
    const locked = isShiftWithin72Hours(shift);
    const withinOneWeek = isShiftWithinOneWeek(shift);
    const cap = getShiftCapacityState(shift);
    const isBusy = busyShiftId === shift.id;

    const isTask = isOnlineTask(shift);
    const isRegularFullForUser = !isExemptUser && cap.needsAdminApproval;
    const joinLabel = isExemptUser
      ? isVolunteerLead || isAdmin
        ? copy.schedule.joinAsLeader
        : isTask
          ? copy.schedule.joinTaskCoreTeam
          : copy.schedule.joinAsCoreTeam
      : cap.needsAdminApproval
        ? isTask
          ? copy.schedule.joinTaskFull
          : copy.schedule.joinFull
        : isTask
          ? copy.schedule.joinTask
          : copy.schedule.joinShift;

    const isFollowed = followedShiftIds.includes(shift.id);
    const canManageConfirm = canManageShiftAttendance(shift);
    const pendingConfirmList = canManageConfirm
      ? getPendingConfirmParticipants(shift)
      : [];
    const isDailyWindowOpen = isShiftAtOrAfterDailyConfirmWindow(shift, nowMs);
    const canConfirmAllNow = isAdmin || isDailyWindowOpen;
    const showConfirmAllBtn =
      Boolean(onConfirmAllShift) &&
      canManageConfirm &&
      pendingConfirmList.length > 0;

    return (
      <div className="flex w-full min-w-0 flex-col items-stretch gap-1.5">
        {(onToggleFollowShift || isLead) && (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {onToggleFollowShift && (
              <button
                type="button"
                onClick={() => onToggleFollowShift(shift.id)}
                className={`min-h-[30px] inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  isFollowed
                    ? 'border-[#FB5A0A]/40 bg-[#FB5A0A]/10 text-[#FB5A0A] hover:bg-[#FB5A0A]/20'
                    : 'border-neutral-300 bg-white text-[#111111] hover:bg-[#FCFCFA]'
                }`}
              >
                <Bookmark
                  className={`h-3 w-3 shrink-0 ${
                    isFollowed
                      ? 'fill-[#FB5A0A] text-[#FB5A0A]'
                      : 'text-neutral-500'
                  }`}
                />
                {isFollowed
                  ? lang === 'lo'
                    ? 'ຕິດຕາມແລ້ວ'
                    : 'Following'
                  : lang === 'lo'
                    ? 'ຕິດຕາມ'
                    : 'Follow'}
              </button>
            )}

            {isLead && (
              <button
                type="button"
                onClick={() => onOpenEditShift(shift)}
                className="min-h-[30px] inline-flex items-center justify-center gap-1 rounded-lg border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-2 py-1 text-[11px] font-semibold text-[#FB5A0A] hover:bg-[#FB5A0A]/20 whitespace-nowrap"
              >
                <Edit3 className="h-3 w-3 shrink-0" />
                {isTask
                  ? copy.schedule.editTask
                  : lang === 'lo'
                    ? 'ແກ້ໄຂຮອບ'
                    : 'Edit Shift'}
              </button>
            )}
          </div>
        )}

        {showConfirmAllBtn && (
          <button
            type="button"
            onClick={() => void handleConfirmAllShiftClick(shift)}
            disabled={isBusy || !canConfirmAllNow}
            title={
              !canConfirmAllNow
                ? lang === 'lo'
                  ? 'ປຸ່ມຢືນຢັນທັງໝົດຈະເປີດໃຫ້ຜູ້ນຳອາສາຕັ້ງແຕ່ 22:00 ຂອງມື້ເຮັດວຽກ (ຫຼື ຜູ້ດູແລລະບົບສາມາດຢືນຢັນໄດ້ທຸກເວລາ)'
                  : 'Opens for Volunteer Leaders at 22:00 on shift day (Admin can confirm anytime as fallback)'
                : lang === 'lo'
                  ? `ຢືນຢັນສຳເລັດທັງໝົດ ${pendingConfirmList.length} ຄົນ`
                  : `Confirm all ${pendingConfirmList.length} pending participant(s) completed`
            }
            className="min-h-[34px] w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-center text-xs font-semibold leading-tight text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isTask
                ? copy.schedule.confirmAllTask
                : shift.leaders.length === 0 && isAdmin
                  ? lang === 'lo'
                    ? 'Admin ຢືນຢັນທັງໝົດ'
                    : 'Confirm All / Shift'
                  : lang === 'lo'
                    ? 'ຢືນຢັນທັງໝົດ / ຮອບ'
                    : 'Confirm All / Shift'}
            </span>
          </button>
        )}

        {joined ? (
          isPendingAdmin ? (
            <div className="space-y-1.5 text-right">
              <div className="inline-flex items-center justify-center rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                {copy.schedule.pendingApprovalBadge}
              </div>
              {(!locked || isLead) && (
                <button
                  type="button"
                  onClick={() => handleLeave(shift)}
                  disabled={isBusy}
                  className="min-h-[34px] w-full rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-center text-xs font-semibold leading-tight text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                >
                  {lang === 'lo' ? 'ຖອນຄຳຂໍ' : 'Withdraw Request'}
                </button>
              )}
            </div>
          ) : isPendingCancel ? (
            <div className="space-y-1.5 text-right">
              <div className="inline-flex items-center justify-center rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                {lang === 'lo'
                  ? 'ລໍຖ້າຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳອະນຸມັດຍົກເລີກ'
                  : 'Cancel Pending Approval'}
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void handleLeave(shift, { withdrawCancelRequest: true })
                  }
                  disabled={isBusy}
                  className="min-h-[32px] w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-center text-[11px] font-semibold leading-tight text-[#111111] hover:bg-[#FCFCFA] disabled:opacity-50"
                >
                  {lang === 'lo' ? 'ຖອນຄຳຂໍຍົກເລີກ' : 'Keep Shift'}
                </button>
                <a
                  href={buildEmergencyLeadWhatsAppLink(
                    shift,
                    currentUser?.fullName,
                    lang,
                    directoryLeaders,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[32px] w-full inline-flex items-center justify-center gap-1 rounded-lg bg-[#FB5A0A]/12 px-2.5 py-1 text-center text-[11px] font-semibold leading-tight text-[#111111] hover:bg-[#FB5A0A]/20"
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#FB5A0A]" />
                  <span>
                    {lang === 'lo' ? 'ສົ່ງຂໍ້ຄວາມຫາຜູ້ນຳ' : 'WhatsApp Lead'}
                  </span>
                </a>
              </div>
            </div>
          ) : withinOneWeek && !isLead ? (
            <div className="space-y-1.5 text-right">
              {locked && mySlot?.status !== 'Complete' && (
                <div className="inline-flex items-center justify-end gap-1 text-[11px] font-semibold text-[#FB5A0A]">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>{copy.schedule.lockedBadge}</span>
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                {onConfirmMyCompletion &&
                  mySlot &&
                  (mySlot.status === 'Complete' ? (
                    <span className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-center text-[11px] font-semibold leading-tight text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {lang === 'lo'
                          ? 'ສຳເລັດ (ຢືນຢັນແລ້ວ)'
                          : 'Completed (Verified)'}
                      </span>
                    </span>
                  ) : mySlot.completionConfirm?.status ===
                    'volunteer_confirmed' ? (
                    <div className="flex flex-col gap-1">
                      <span className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-center text-[11px] font-semibold leading-tight text-sky-900">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {lang === 'lo'
                            ? 'ຢືນຢັນແລ້ວ · ລໍຖ້າຜູ້ນຳກວດ'
                            : 'Confirmed · Awaiting Verify'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleConfirmMyCompletion(shift, false)
                        }
                        disabled={isBusy}
                        className="min-h-[28px] w-full rounded-lg border border-neutral-300 bg-white px-2 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                      >
                        {lang === 'lo' ? 'ຍົກເລີກ' : 'Undo'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        void handleConfirmMyCompletion(shift, true)
                      }
                      disabled={isBusy}
                      className="min-h-[34px] w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-center text-xs font-semibold leading-tight text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {lang === 'lo'
                          ? 'ຢືນຢັນສຳເລັດຮອບ'
                          : 'Confirm Completed'}
                      </span>
                    </button>
                  ))}
                {mySlot?.status !== 'Complete' && (
                  <button
                    type="button"
                    onClick={() => setPendingCancelShift(shift)}
                    disabled={isBusy}
                    className="min-h-[34px] w-full rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-center text-xs font-semibold leading-tight text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                  >
                    {lang === 'lo'
                      ? 'ຂໍຍົກເລີກ (< 7 ວັນ)'
                      : 'Request Cancel (< 7d)'}
                  </button>
                )}
                {locked && mySlot?.status !== 'Complete' && (
                  <a
                    href={buildEmergencyLeadWhatsAppLink(
                      shift,
                      currentUser?.fullName,
                      lang,
                      directoryLeaders,
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[32px] w-full inline-flex items-center justify-center gap-1 rounded-lg bg-[#FB5A0A]/12 px-2.5 py-1 text-center text-[11px] font-semibold leading-tight text-[#111111] hover:bg-[#FB5A0A]/20"
                  >
                    <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#FB5A0A]" />
                    <span>
                      {lang === 'lo' ? 'ສົ່ງຂໍ້ຄວາມຫາຜູ້ນຳ' : 'WhatsApp Lead'}
                    </span>
                  </a>
                )}
              </div>
            </div>
          ) : (
            <div className="flex w-full flex-col items-stretch gap-1.5">
              {/* Regular volunteers see their own Confirm Completed button here.
                  Admins & Volunteer Leaders use per-person controls + Confirm All / Shift above to avoid duplicates. */}
              {!isLead &&
                onConfirmMyCompletion &&
                mySlot &&
                (mySlot.status === 'Complete' ? (
                  <span className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-center text-[11px] font-semibold leading-tight text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {lang === 'lo'
                        ? 'ສຳເລັດ (ຢືນຢັນແລ້ວ)'
                        : 'Completed (Verified)'}
                    </span>
                  </span>
                ) : mySlot.completionConfirm?.status ===
                  'volunteer_confirmed' ? (
                  <div className="flex flex-col gap-1">
                    <span className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-center text-[11px] font-semibold leading-tight text-sky-900">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {lang === 'lo'
                          ? 'ຢືນຢັນແລ້ວ · ລໍຖ້າຜູ້ນຳກວດ'
                          : 'Confirmed · Awaiting Verify'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleConfirmMyCompletion(shift, false)
                      }
                      disabled={isBusy}
                      className="min-h-[28px] w-full rounded-lg border border-neutral-300 bg-white px-2 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                    >
                      {lang === 'lo' ? 'ຍົກເລີກ' : 'Undo'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleConfirmMyCompletion(shift, true)}
                    disabled={isBusy}
                    className="min-h-[34px] w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-center text-xs font-semibold leading-tight text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {lang === 'lo' ? 'ຢືນຢັນສຳເລັດຮອບ' : 'Confirm Completed'}
                    </span>
                  </button>
                ))}
              {mySlot?.status !== 'Complete' && (
                <button
                  type="button"
                  onClick={() => void handleLeave(shift)}
                  disabled={isBusy}
                  className="min-h-[34px] w-full rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-center text-xs font-semibold leading-tight text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                >
                  {isBusy
                    ? lang === 'lo'
                      ? 'ກຳລັງອອກ...'
                      : 'Leaving...'
                    : isTask
                      ? copy.schedule.leaveTask
                      : copy.schedule.leaveShift}
                </button>
              )}
            </div>
          )
        ) : locked && !isLead ? (
          <div className="space-y-1 text-right">
            <div className="inline-flex items-center justify-end gap-1 text-[11px] font-medium text-[#FB5A0A]">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>{copy.schedule.lockedBadge}</span>
            </div>
            <button
              type="button"
              onClick={() => handleJoin(shift)}
              disabled={isBusy}
              className={`min-h-[34px] w-full inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-center text-xs font-semibold leading-tight transition-colors disabled:opacity-50 ${
                isRegularFullForUser
                  ? 'border border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200'
                  : 'bg-[#FB5A0A] text-white hover:bg-[#E04D05]'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isBusy
                  ? lang === 'lo'
                    ? 'ກຳລັງເຂົ້າຮ່ວມ...'
                    : 'Joining...'
                  : joinLabel}
              </span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => handleJoin(shift)}
            disabled={isBusy}
            className={`min-h-[34px] w-full inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-center text-xs font-semibold leading-tight transition-colors disabled:opacity-50 ${
              isRegularFullForUser
                ? 'border border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200'
                : 'bg-[#FB5A0A] text-white hover:bg-[#E04D05]'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isBusy
                ? lang === 'lo'
                  ? 'ກຳລັງເຂົ້າຮ່ວມ...'
                  : 'Joining...'
                : joinLabel}
            </span>
          </button>
        )}
      </div>
    );
  };

  const renderMobileCardActions = (shift: ShiftSlot) => {
    const mySlot = getUserSlotInShift(shift);
    const joined = Boolean(mySlot);
    const isPendingAdmin =
      getParticipantApprovalStatus(mySlot) === 'pending_admin';
    const isPendingCancel =
      mySlot?.cancelRequest?.status === 'pending_approval';
    const locked = isShiftWithin72Hours(shift);
    const withinOneWeek = isShiftWithinOneWeek(shift);
    const cap = getShiftCapacityState(shift);
    const isBusy = busyShiftId === shift.id;
    const isFollowed = followedShiftIds.includes(shift.id);

    const isTask = isOnlineTask(shift);
    const isRegularFullForUser = !isExemptUser && cap.needsAdminApproval;
    const joinLabel = isExemptUser
      ? isVolunteerLead || isAdmin
        ? copy.schedule.joinAsLeader
        : isTask
          ? copy.schedule.joinTaskCoreTeam
          : copy.schedule.joinAsCoreTeam
      : cap.needsAdminApproval
        ? isTask
          ? copy.schedule.joinTaskFull
          : copy.schedule.joinFull
        : isTask
          ? copy.schedule.joinTask
          : copy.schedule.joinShift;

    return (
      <div className="border-t border-neutral-200 pt-3 space-y-2.5">
        {/* Status / Lock notices if applicable */}
        {joined && isPendingAdmin && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-950 text-center">
            {copy.schedule.pendingApprovalBadge}
          </div>
        )}
        {joined && isPendingCancel && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-950 text-center">
            {lang === 'lo'
              ? 'ລໍຖ້າຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳອະນຸມັດຍົກເລີກ'
              : 'Cancel Pending Lead/Admin Approval'}
          </div>
        )}
        {locked && !isLead && (!joined || (!isPendingAdmin && !isPendingCancel)) && (
          <div className="flex items-center justify-center gap-1.5 rounded-lg bg-[#FB5A0A]/8 border border-[#FB5A0A]/25 px-3 py-1.5 text-[11px] font-semibold text-[#FB5A0A]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>{copy.schedule.lockedBadge}</span>
          </div>
        )}

        {/* Secondary Actions Row (Follow / Add Idea / Edit) */}
        <div className="flex flex-wrap items-center gap-2">
          {onToggleFollowShift && (
            <button
              type="button"
              onClick={() => onToggleFollowShift(shift.id)}
              className={`min-h-[38px] flex-1 min-w-[96px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                isFollowed
                  ? 'border-[#FB5A0A]/40 bg-[#FB5A0A]/10 text-[#FB5A0A] hover:bg-[#FB5A0A]/20'
                  : 'border-neutral-200 bg-[#FCFCFA] text-[#111111] hover:border-[#FB5A0A]/50'
              }`}
            >
              <Bookmark
                className={`h-3.5 w-3.5 shrink-0 ${
                  isFollowed ? 'fill-[#FB5A0A] text-[#FB5A0A]' : 'text-neutral-500'
                }`}
              />
              {isFollowed
                ? lang === 'lo'
                  ? 'ຕິດຕາມແລ້ວ'
                  : 'Following'
                : lang === 'lo'
                  ? 'ຕິດຕາມ'
                  : 'Follow'}
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              setActiveIdeaShiftId(
                activeIdeaShiftId === shift.id ? null : shift.id,
              )
            }
            className={`min-h-[38px] flex-1 min-w-[96px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeIdeaShiftId === shift.id
                ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                : 'border-neutral-200 bg-[#FCFCFA] text-[#111111] hover:border-[#FB5A0A]/50'
            }`}
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-[#FB5A0A]" />
            {isTask ? copy.schedule.addTaskIdea : copy.schedule.addIdea}
          </button>

          {isLead && (
            <button
              type="button"
              onClick={() => onOpenEditShift(shift)}
              className="min-h-[38px] flex-1 min-w-[96px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-3 py-1.5 text-xs font-semibold text-[#FB5A0A] hover:bg-[#FB5A0A]/20 whitespace-nowrap"
            >
              <Edit3 className="h-3.5 w-3.5 shrink-0" />
              {isTask
                ? copy.schedule.editTask
                : lang === 'lo'
                  ? 'ແກ້ໄຂຮອບ'
                  : 'Edit Shift'}
            </button>
          )}
        </div>

        {/* Shift-level Confirm All / Shift button for Admin & same-shift Leader */}
        {(() => {
          const canManageConfirm = canManageShiftAttendance(shift);
          const pendingConfirmList = canManageConfirm
            ? getPendingConfirmParticipants(shift)
            : [];
          const canConfirmAllNow =
            isAdmin || isShiftAtOrAfterDailyConfirmWindow(shift, nowMs);
          if (
            !onConfirmAllShift ||
            !canManageConfirm ||
            pendingConfirmList.length === 0
          ) {
            return null;
          }
          return (
            <button
              type="button"
              onClick={() => void handleConfirmAllShiftClick(shift)}
              disabled={isBusy || !canConfirmAllNow}
              title={
                !canConfirmAllNow
                  ? lang === 'lo'
                    ? 'ເປີດໃຫ້ຜູ້ນຳອາສາຕັ້ງແຕ່ 22:00 ຂອງມື້ເຮັດວຽກ (ຫຼື ຜູ້ດູແລລະບົບຢືນຢັນໄດ້ທຸກເວລາ)'
                    : 'Opens for Volunteer Leaders at 22:00 on shift day (Admin can confirm anytime)'
                  : undefined
              }
              className="min-h-[42px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {isTask
                  ? `${copy.schedule.confirmAllTask} (${pendingConfirmList.length})`
                  : lang === 'lo'
                    ? `ຢືນຢັນທັງໝົດ / ຮອບ (${pendingConfirmList.length})`
                    : `Confirm All / Shift (${pendingConfirmList.length})`}
              </span>
            </button>
          );
        })()}

        {/* Primary Action Row */}
        {joined ? (
          isPendingAdmin ? (
            (!locked || isLead) && (
              <button
                type="button"
                onClick={() => handleLeave(shift)}
                disabled={isBusy}
                className="min-h-[42px] w-full inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
              >
                {lang === 'lo' ? 'ຖອນຄຳຂໍ' : 'Withdraw Request'}
              </button>
            )
          ) : isPendingCancel ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  void handleLeave(shift, { withdrawCancelRequest: true })
                }
                disabled={isBusy}
                className="min-h-[42px] w-full inline-flex items-center justify-center rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] disabled:opacity-50"
              >
                {lang === 'lo' ? 'ຖອນຄຳຂໍຍົກເລີກ' : 'Keep Shift'}
              </button>
              <a
                href={buildEmergencyLeadWhatsAppLink(
                  shift,
                  currentUser?.fullName,
                  lang,
                  directoryLeaders,
                )}
                target="_blank"
                rel="noreferrer"
                className="min-h-[42px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FB5A0A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
              >
                <MessageCircle className="h-4 w-4 shrink-0" />
                {lang === 'lo' ? 'ສົ່ງຂໍ້ຄວາມຫາຜູ້ນຳ' : 'WhatsApp Lead'}
              </a>
            </div>
          ) : withinOneWeek && !isLead ? (
            <div className="space-y-2">
              {onConfirmMyCompletion &&
                mySlot &&
                (mySlot.status === 'Complete' ? (
                  <div className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {lang === 'lo' ? 'ສຳເລັດຮອບ (ຜູ້ນຳຢືນຢັນແລ້ວ)' : 'Completed (Lead Verified)'}
                  </div>
                ) : mySlot.completionConfirm?.status === 'volunteer_confirmed' ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-700" />
                      {lang === 'lo'
                        ? 'ຢືນຢັນສຳເລັດແລ້ວ · ລໍຖ້າຜູ້ນຳກວດສອບ'
                        : 'Confirmed Completed · Awaiting Lead Verify'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleConfirmMyCompletion(shift, false)}
                      disabled={isBusy}
                      className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-100 shrink-0"
                    >
                      {lang === 'lo' ? 'ຍົກເລີກ' : 'Undo'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleConfirmMyCompletion(shift, true)}
                    disabled={isBusy}
                    className="min-h-[42px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {lang === 'lo' ? 'ຢືນຢັນວ່າສຳເລັດຮອບແລ້ວ' : 'Confirm Completed'}
                  </button>
                ))}
              {mySlot?.status !== 'Complete' && (
                <div className={locked ? 'grid grid-cols-2 gap-2' : ''}>
                  <button
                    type="button"
                    onClick={() => setPendingCancelShift(shift)}
                    disabled={isBusy}
                    className="min-h-[42px] w-full inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                  >
                    {lang === 'lo'
                      ? 'ຂໍຍົກເລີກ (< 7 ວັນ)'
                      : 'Request Cancel (< 7d)'}
                  </button>
                  {locked && (
                    <a
                      href={buildEmergencyLeadWhatsAppLink(
                        shift,
                        currentUser?.fullName,
                        lang,
                        directoryLeaders,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[42px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FB5A0A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0" />
                      {lang === 'lo' ? 'ສົ່ງຂໍ້ຄວາມຫາຜູ້ນຳ' : 'WhatsApp Lead'}
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {!isLead &&
                onConfirmMyCompletion &&
                mySlot &&
                (mySlot.status === 'Complete' ? (
                  <div className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {lang === 'lo' ? 'ສຳເລັດຮອບ (ຜູ້ນຳຢືນຢັນແລ້ວ)' : 'Completed (Lead Verified)'}
                  </div>
                ) : mySlot.completionConfirm?.status === 'volunteer_confirmed' ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-700" />
                      {lang === 'lo'
                        ? 'ຢືນຢັນສຳເລັດແລ້ວ · ລໍຖ້າຜູ້ນຳກວດສອບ'
                        : 'Confirmed Completed · Awaiting Lead Verify'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleConfirmMyCompletion(shift, false)}
                      disabled={isBusy}
                      className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-100 shrink-0"
                    >
                      {lang === 'lo' ? 'ຍົກເລີກ' : 'Undo'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleConfirmMyCompletion(shift, true)}
                    disabled={isBusy}
                    className="min-h-[42px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {lang === 'lo' ? 'ຢືນຢັນວ່າສຳເລັດຮອບແລ້ວ' : 'Confirm Completed'}
                  </button>
                ))}
              {mySlot?.status !== 'Complete' && (
                <button
                  type="button"
                  onClick={() => void handleLeave(shift)}
                  disabled={isBusy}
                  className="min-h-[42px] w-full inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                >
                  {isBusy
                    ? lang === 'lo'
                      ? 'ກຳລັງອອກ...'
                      : 'Leaving...'
                    : isTask
                      ? copy.schedule.leaveTask
                      : copy.schedule.leaveShift}
                </button>
              )}
            </div>
          )
        ) : (
          <button
            type="button"
            onClick={() => handleJoin(shift)}
            disabled={isBusy}
            className={`min-h-[42px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
              isRegularFullForUser
                ? 'border border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200'
                : 'bg-[#FB5A0A] text-white hover:bg-[#E04D05]'
            }`}
          >
            <UserPlus className="h-4 w-4" />
            {isBusy
              ? lang === 'lo'
                ? 'ກຳລັງເຂົ້າຮ່ວມ...'
                : 'Joining...'
              : joinLabel}
          </button>
        )}
      </div>
    );
  };

  const volUnit = lang === 'lo' ? 'ອາສາ' : 'Vol';

  return (
    <div className="space-y-6">
      {/* Header & Category Toggle */}
      <div className="rounded-2xl bg-white border border-neutral-200 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-[#FB5A0A]">
              {copy.schedule.title}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-neutral-700">
              {copy.schedule.subtitle}
            </p>
            {!isLead && (
              <p className="mt-1 text-xs text-neutral-600">
                {copy.schedule.phoneMaskedHint}
              </p>
            )}
          </div>

          {(isAdmin || isLead) && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {/* Export Volunteer Schedule Buttons (Admin Only) */}
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={filteredShifts.length === 0}
                    className="min-h-[38px] sm:min-h-[40px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {copy.schedule.exportCsvBtn}
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintSchedulePdf}
                    disabled={filteredShifts.length === 0}
                    className="min-h-[38px] sm:min-h-[40px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {copy.schedule.exportPdfBtn}
                  </button>
                </>
              )}

              {isLead && (
                <button
                  type="button"
                  onClick={() => onOpenCreateShift(category)}
                  className="min-h-[38px] sm:min-h-[40px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#111111] px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  {isOnlineBoard
                    ? copy.schedule.addOnlineTask
                    : lang === 'lo'
                      ? 'ເພີ່ມຮອບອາສາໃໝ່'
                      : 'Add New Shift'}
                </button>
              )}
              {isVolunteerLead && (
                <button
                  type="button"
                  onClick={() => setMaskLeaderContacts((prev) => !prev)}
                  className={`min-h-[38px] sm:min-h-[40px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    maskLeaderContacts
                      ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                      : 'border-neutral-300 bg-white text-[#111111] hover:border-[#FB5A0A]'
                  }`}
                >
                  {maskLeaderContacts ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  {maskLeaderContacts
                    ? lang === 'lo'
                      ? 'ເຊື່ອງເບີ/ອີເມວຢູ່'
                      : 'Contacts Masked'
                    : lang === 'lo'
                      ? 'ເຊື່ອງເບີ/ອີເມວ'
                      : 'Mask Contacts'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Two Clear Top-Level Board Sections: On-Site Shifts vs Online Volunteer Tasks */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-neutral-100 p-1.5 border border-neutral-200">
          <button
            type="button"
            onClick={() => handleSelectCategory(lastOnsiteCategory)}
            className={`min-h-[44px] flex items-center justify-between gap-2 rounded-lg px-3.5 py-2 text-left transition-colors ${
              !isOnlineBoard
                ? 'bg-[#FB5A0A] text-white shadow-xs'
                : 'bg-transparent text-neutral-700 hover:bg-white/70 hover:text-[#111111]'
            }`}
          >
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold leading-tight">
              <Building2 className="h-4 w-4 shrink-0" />
              <span>{copy.schedule.onsiteBoardTab}</span>
            </span>
            <span
              className={`rounded-md px-2 py-0.5 font-mono-tabular text-[11px] font-bold shrink-0 ${
                !isOnlineBoard
                  ? 'bg-white/20 text-white'
                  : 'bg-neutral-200/90 text-neutral-700'
              }`}
            >
              {boardCounts.onsiteTotal}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectCategory('online')}
            className={`min-h-[44px] flex items-center justify-between gap-2 rounded-lg px-3.5 py-2 text-left transition-colors ${
              isOnlineBoard
                ? 'bg-[#FB5A0A] text-white shadow-xs'
                : 'bg-transparent text-neutral-700 hover:bg-white/70 hover:text-[#111111]'
            }`}
          >
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold leading-tight">
              <Globe className="h-4 w-4 shrink-0" />
              <span>{copy.schedule.onlineBoardTab}</span>
            </span>
            <span
              className={`rounded-md px-2 py-0.5 font-mono-tabular text-[11px] font-bold shrink-0 ${
                isOnlineBoard
                  ? 'bg-white/20 text-white'
                  : 'bg-neutral-200/90 text-neutral-700'
              }`}
            >
              {boardCounts.online}
            </span>
          </button>
        </div>

        {/* Sub-Switcher (for On-Site Shifts) + Search + Hide/Show Filters Toggle */}
        <div className="mt-3 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          {!isOnlineBoard ? (
            <div className="grid grid-cols-2 w-full sm:inline-flex sm:w-auto items-center rounded-xl bg-[#FCFCFA] p-1 border border-neutral-200 gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleSelectCategory('activity')}
                className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-center leading-tight transition-colors ${
                  category === 'activity'
                    ? 'bg-[#111111] text-white shadow-xs'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                <span>{copy.schedule.activityTab}</span>
                <span
                  className={`font-mono-tabular text-[10px] ${
                    category === 'activity' ? 'text-neutral-300' : 'text-neutral-500'
                  }`}
                >
                  ({boardCounts.activity})
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectCategory('registration')}
                className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-center leading-tight transition-colors ${
                  category === 'registration'
                    ? 'bg-[#111111] text-white shadow-xs'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                <span>{copy.schedule.registrationTab}</span>
                <span
                  className={`font-mono-tabular text-[10px] ${
                    category === 'registration'
                      ? 'text-neutral-300'
                      : 'text-neutral-500'
                  }`}
                >
                  ({boardCounts.registration})
                </span>
              </button>
            </div>
          ) : (
            <div className="text-xs font-medium text-neutral-600">
              {lang === 'lo'
                ? 'ເລືອກເຂົ້າຮ່ວມຕາມໜ້າວຽກອອນລາຍ (ບໍ່ຈຳເປັນຕ້ອງລະບຸວັນທີ)'
                : 'Sign up by remote task — Flexible / Ongoing unless Admin sets a Target Deadline'}
            </div>
          )}

          <div className="flex items-center gap-2 w-full lg:max-w-lg">
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.schedule.searchPlaceholder}
                className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white pl-9 pr-8 py-2 text-xs sm:text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              />
              {search.trim() && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label={lang === 'lo' ? 'ລ້າງການຄົ້ນຫາ' : 'Clear search'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((prev) => !prev)}
              aria-expanded={showFilters}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showFilters || activeFilterCount > 0
                  ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                  : 'border-neutral-300 bg-white text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>
                {showFilters
                  ? lang === 'lo'
                    ? 'ເຊື່ອງຕົວກັ່ນຕອງ'
                    : 'Hide Filters'
                  : lang === 'lo'
                    ? 'ສະແດງຕົວກັ່ນຕອງ'
                    : 'Filters'}
              </span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#FB5A0A] px-1 text-[10px] font-bold text-white">
                  {activeFilterCount}
                </span>
              )}
              {showFilters ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Filters Panel */}
        {showFilters && (
          <div className="mt-3 rounded-xl border border-neutral-200/80 bg-[#FCFCFA] p-2.5 sm:p-3 space-y-2.5">
            <div
              className={`grid gap-2 ${
                isOnlineBoard
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
              }`}
            >
              {!isOnlineBoard && (
                <>
                  <select
                    aria-label={copy.common.yearFilterLabel}
                    value={yearFilter}
                    onChange={(e) => {
                      const v = e.target.value;
                      setYearFilter(v === 'ALL' ? 'ALL' : Number(v));
                      setCycleFilter('ALL');
                    }}
                    className="w-full min-w-0 min-h-[38px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  >
                    <option value="ALL">{copy.common.allYears}</option>
                    {availableYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={copy.common.cycleFilterLabel}
                    value={cycleFilter}
                    onChange={(e) => setCycleFilter(e.target.value)}
                    className="w-full min-w-0 min-h-[38px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  >
                    <option value="ALL">{copy.common.allCycles}</option>
                    {availableCycles.map((cycle) => (
                      <option key={cycle} value={cycle}>
                        {formatCycleLabel(cycle, lang)}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={
                      lang === 'lo'
                        ? 'ກັ່ນຕອງຕາມຮູບແບບການເຂົ້າຮ່ວມ'
                        : 'Filter by participation mode'
                    }
                    value={modeFilter}
                    onChange={(e) =>
                      setModeFilter(e.target.value as 'ALL' | ParticipationMode)
                    }
                    className="w-full min-w-0 min-h-[38px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  >
                    <option value="ALL">{copy.schedule.filterModeAll}</option>
                    <option value="onsite">{copy.schedule.modeOnsite}</option>
                    <option value="online">{copy.schedule.modeOnline}</option>
                  </select>
                </>
              )}

              <select
                aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມພາສາ' : 'Filter by language'}
                value={langFilter}
                onChange={(e) =>
                  setLangFilter(e.target.value as 'ALL' | SpokenLanguages)
                }
                className="w-full min-w-0 min-h-[38px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              >
                <option value="ALL">{copy.schedule.filterLangAll}</option>
                <option value="LA">{getSpokenLangLabel('LA', lang)}</option>
                <option value="LA+EN">{getSpokenLangLabel('LA+EN', lang)}</option>
                <option value="EN">{getSpokenLangLabel('EN', lang)}</option>
              </select>

              <select
                aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມສະຖານະ' : 'Filter by status'}
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | ShiftStatus)
                }
                className={`w-full min-w-0 min-h-[38px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] focus:border-[#FB5A0A] focus:outline-none ${
                  isOnlineBoard ? '' : 'col-span-2 sm:col-span-1'
                }`}
              >
                <option value="ALL">{copy.schedule.filterStatusAll}</option>
                <option value="Pending">{getStatusLabel('Pending', lang)}</option>
                <option value="Complete">{getStatusLabel('Complete', lang)}</option>
                <option value="Not show up">
                  {getStatusLabel('Not show up', lang)}
                </option>
              </select>
            </div>

            {activeFilterCount > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setYearFilter('ALL');
                    setCycleFilter('ALL');
                    setModeFilter('ALL');
                    setLangFilter('ALL');
                    setStatusFilter('ALL');
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
                >
                  <X className="h-3 w-3" />
                  {lang === 'lo' ? 'ລ້າງຕົວກັ່ນຕອງທັງໝົດ' : 'Reset Filters'}
                </button>
              </div>
            )}
          </div>
        )}

        {feedback && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-sm space-y-2.5 ${
              feedback.type === 'ok'
                ? 'border-[#FB5A0A]/30 bg-[#FB5A0A]/8 text-[#111111]'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'ok' ? (
                <Bell className="h-4 w-4 shrink-0 text-[#FB5A0A]" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>

            {feedback.type === 'ok' &&
              feedback.shift &&
              feedback.action &&
              currentUser &&
              (() => {
                const { adminLink, leadLinks } =
                  buildShiftLeadAndAdminWhatsAppLinks(
                    feedback.shift,
                    getDisplayName(currentUser),
                    feedback.action,
                    Boolean(feedback.pendingAdminApproval),
                    lang,
                    directoryLeaders,
                  );
                return (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <span className="text-xs font-medium text-[#111111]">
                      {lang === 'lo' ? 'ແຈ້ງຜ່ານ WhatsApp:' : 'WhatsApp Alert:'}
                    </span>
                    <a
                      href={adminLink.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#FB5A0A] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#E04D05]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      {lang === 'lo' ? `ແຈ້ງ ${adminLink.name}` : `Notify ${adminLink.name}`}
                    </a>
                    {leadLinks.map((lead) => (
                      <a
                        key={lead.name}
                        href={lead.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#FB5A0A]/40 bg-white px-2.5 py-1 text-xs font-semibold text-[#111111] hover:bg-[#FB5A0A]/10"
                      >
                        <MessageCircle className="h-3.5 w-3.5 text-[#FB5A0A]" />
                        {lang === 'lo'
                          ? `ແຈ້ງຜູ້ນຳຮອບອາສາ: ${lead.name}`
                          : `Notify Shift Lead: ${lead.name}`}
                      </a>
                    ))}
                  </div>
                );
              })()}
          </div>
        )}
      </div>

      {/* Cancellation Verification Queue */}
      {isLead && pendingCancelRequests.length > 0 && (
        <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/60 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-rose-800" />
              <div>
                <h2 className="text-sm font-bold text-[#111111]">
                  {lang === 'lo'
                    ? `ຄຳຂໍຍົກເລີກຮອບອາສາ (< 1 ອາທິດ) — ລໍຖ້າກວດສອບ (${pendingCancelRequests.length})`
                    : `Cancellation Verification Queue (< 1 Week) (${pendingCancelRequests.length})`}
                </h2>
                <p className="text-xs text-neutral-700">
                  {lang === 'lo'
                    ? 'ຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳອາສາຕ້ອງກວດສອບເຫດຜົນ ແລະ ຢືນຢັນວ່າມີຄົນປ່ຽນແທນກ່ອນອະນຸມັດ.'
                    : 'Admin or Volunteer Leader: verify good reason and volunteer coverage before approving cancellation.'}
                </p>
              </div>
            </div>
          </div>
          <div className="divide-y divide-rose-200/70 rounded-xl border border-rose-200 bg-white">
            {pendingCancelRequests.map(({ shift, participant }) => {
              const shiftCap = getShiftCapacityState(shift);
              return (
                <div
                  key={`cancel-${shift.id}-${participant.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="space-y-1 max-w-2xl">
                    <div>
                      <span className="font-bold text-[#111111]">
                        {getDisplayName(participant)}
                      </span>{' '}
                      <span className="text-neutral-700">
                        ({getRoleLabel(participant.role, lang)} ·{' '}
                        {getSpokenLangLabel(participant.languages, lang)} ·{' '}
                        {participant.phone})
                      </span>
                    </div>
                    <div className="text-neutral-700">
                      {lang === 'lo' ? 'ຮອບອາສາ:' : 'Shift:'}{' '}
                      <span className="font-semibold text-[#111111]">
                        {formatDateWithYear(shift.date, lang)} ({shift.timeRange})
                      </span>{' '}
                      — {getShiftActivitiesText(shift, lang)} ·{' '}
                      <span className="font-semibold text-[#FB5A0A]">
                        {shiftCap.regularCount}/{shiftCap.standardLimit} {volUnit}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#FCFCFA] border border-[#FB5A0A]/30 px-2.5 py-1.5 text-[11px] text-[#111111]">
                      <span className="font-semibold">
                        {lang === 'lo' ? 'ເຫດຜົນ:' : 'Reason:'}
                      </span>{' '}
                      {participant.cancelRequest?.reason}
                      <span className="mx-1.5 text-neutral-300">|</span>
                      <span className="font-semibold">
                        {lang === 'lo' ? 'ຜູ້ປ່ຽນແທນ:' : 'Cover:'}
                      </span>{' '}
                      {participant.cancelRequest?.coverVolunteer}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyShiftId === shift.id}
                      onClick={() =>
                        void handleCancelDecision(shift, participant, 'approve')
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {lang === 'lo'
                        ? 'ກວດສອບ ແລະ ອະນຸມັດຍົກເລີກ'
                        : 'Verify & Approve Cancel'}
                    </button>
                    <button
                      type="button"
                      disabled={busyShiftId === shift.id}
                      onClick={() =>
                        void handleCancelDecision(shift, participant, 'decline')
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
      )}

      {/* Admin 6th+ Approval Queue */}
      {isAdmin && pendingApprovals.length > 0 && (
        <div className="rounded-2xl border-2 border-[#FB5A0A]/50 bg-[#FB5A0A]/5 p-5">
          <button
            type="button"
            aria-expanded={showOverflowQueue}
            onClick={toggleOverflowQueue}
            className="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer group rounded-xl -m-1.5 p-1.5 transition-colors hover:bg-[#FB5A0A]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB5A0A]/50"
          >
            <span className="flex items-start gap-2.5 min-w-0 flex-1">
              <ShieldCheck className="h-5 w-5 text-[#FB5A0A] shrink-0 mt-0.5" />
              <span className="block min-w-0">
                <span className="block text-sm font-bold text-[#111111]">
                  {lang === 'lo'
                    ? 'ລາຍການລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ: ອາສາເກີນຈຳນວນ'
                    : 'Admin Approval Queue: Overflow Volunteers'}
                </span>
                <span className="block mt-0.5 text-xs text-neutral-700 font-normal">
                  {lang === 'lo'
                    ? 'ອາສາສະໝັກເຫຼົ່ານີ້ໄດ້ຂໍເຂົ້າຮ່ວມຮອບ ຫຼື ໜ້າວຽກທີ່ມີອາສາທົ່ວໄປຄົບຈຳນວນແລ້ວ.'
                    : 'These volunteers requested a spot on a shift or task that has already reached its regular volunteer cap.'}
                </span>
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#FB5A0A]/40 bg-white px-3 py-1 text-xs font-bold text-[#FB5A0A] font-mono-tabular">
                {pendingApprovals.length}{' '}
                {lang === 'lo' ? 'ລໍຖ້າ' : 'Pending'}
              </span>
              <span className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-[#FB5A0A]/40 bg-white px-3 py-1 text-[11px] font-semibold text-[#111111] transition-colors group-hover:bg-orange-50">
                <span>
                  {showOverflowQueue
                    ? lang === 'lo'
                      ? 'ເຊື່ອງ'
                      : 'Hide'
                    : lang === 'lo'
                      ? 'ເບິ່ງ'
                      : 'See'}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-600 transition-transform duration-200 ${
                    showOverflowQueue ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </span>
          </button>
          <div
            aria-hidden={!showOverflowQueue}
            className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out ${
              showOverflowQueue
                ? 'grid-rows-[1fr] opacity-100 visible'
                : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
            }`}
          >
            <div className="overflow-hidden">
              <div className="pt-3">
                <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
            {pendingApprovals.map(({ shift, participant }) => (
              <div
                key={`${shift.id}-${participant.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  {currentUser && onOpenPeerProfile ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenPeerProfile(
                          {
                            userId: participant.volunteerId,
                            fullName: participant.name,
                            nickname: participant.nickname,
                            phone: participant.phone,
                            role: participant.role,
                            languages: participant.languages,
                            participationMode: participant.participationMode,
                            shiftId: shift.id,
                          },
                          { maskLeaderContacts },
                        )
                      }
                      className="font-bold text-[#111111] hover:text-[#FB5A0A] hover:underline focus-visible:outline-none focus-visible:underline text-left"
                    >
                      {getDisplayName(participant)}
                    </button>
                  ) : (
                    <span className="font-bold text-[#111111]">
                      {getDisplayName(participant)}
                    </span>
                  )}{' '}
                  <span className="text-neutral-700">
                    ({getRoleLabel(participant.role, lang)} ·{' '}
                    {getSpokenLangLabel(participant.languages, lang)} ·{' '}
                    {participant.phone})
                  </span>
                  <div className="mt-0.5 text-neutral-600">
                    {lang === 'lo' ? 'ຮອບອາສາ:' : 'Shift:'}{' '}
                    <span className="font-semibold text-[#111111]">
                      {formatDateWithYear(shift.date, lang)} ({shift.timeRange})
                    </span>{' '}
                    — {getShiftActivitiesText(shift, lang)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyShiftId === shift.id}
                    onClick={() => handleApprovalDecision(shift, participant, 'approve')}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {copy.common.approve}
                  </button>
                  <button
                    type="button"
                    disabled={busyShiftId === shift.id}
                    onClick={() => handleApprovalDecision(shift, participant, 'decline')}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {copy.common.decline}
                  </button>
                </div>
              </div>
            ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Registration Day Banner — strictly single language + dynamic date with 4-digit year */}
      {category === 'registration' && (
        <div className="rounded-xl border border-[#FB5A0A]/30 bg-[#FB5A0A]/8 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-[#111111]">
              {registrationBannerDate
                ? formatDateWithYear(registrationBannerDate, lang)
                : copy.schedule.registrationTab}
            </p>
            <p className="text-xs text-neutral-700">
              {lang === 'lo'
                ? 'ຕາຕະລາງມື້ລົງທະບຽນ: 07:30 ປະຊຸມຊີ້ແຈງທີມ BtG · 08:00–12:00 (ຮອບເຊົ້າ) · 13:00–16:00 (ຮອບບ່າຍ)'
                : 'Registration Day Schedule: 07:30 BtG Team Briefing · 08:00–12:00 Morning Shift · 13:00–16:00 Afternoon Shift'}
            </p>
          </div>
          <span className="inline-flex items-center rounded-full border border-[#FB5A0A]/40 bg-white px-3 py-1 text-xs font-semibold text-[#FB5A0A]">
            {lang === 'lo'
              ? 'ໂຮງໝໍມະໂຫສົດ · ມື້ລົງທະບຽນ'
              : 'Mahosot Hospital · Registration Day'}
          </span>
        </div>
      )}

      {/* Online Volunteer Tasks Banner */}
      {isOnlineBoard && (
        <div className="rounded-xl border border-orange-200 bg-orange-50/60 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-[#111111]">
              {lang === 'lo'
                ? 'ກະດານໜ້າວຽກອາສາອອນລາຍ (ລົງທະບຽນຕາມໜ້າວຽກ)'
                : 'Online Volunteer Tasks (Task-Based Remote Board)'}
            </p>
            <p className="text-xs text-neutral-700">
              {lang === 'lo'
                ? 'ອາສາອອນລາຍສາມາດເລືອກເຂົ້າຮ່ວມຕາມໜ້າວຽກໄດ້ທຸກເວລາ (ຍືດຫຍຸ່ນ / ຕໍ່ເນື່ອງ) ໂດຍບໍ່ຕ້ອງລັອກຕາມວັນທີໂຮງໝໍ. ຜູ້ດູແລລະບົບສາມາດເພີ່ມ, ແກ້ໄຂ ຫຼື ຕັ້ງກຳນົດສົ່ງໄດ້.'
                : 'Remote volunteers sign up by task rather than by hospital date. Tasks stay Flexible / Ongoing unless an Admin sets an optional Target Deadline.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FB5A0A]/40 bg-white px-3 py-1 text-xs font-semibold text-[#FB5A0A]">
            <Globe className="h-3.5 w-3.5" />
            {lang === 'lo' ? 'ອອນລາຍ · ຍືດຫຍຸ່ນ' : 'Remote · Flexible'}
          </span>
        </div>
      )}

      {/* Empty State */}
      {filteredShifts.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-600">
          {isOnlineBoard
            ? lang === 'lo'
              ? 'ບໍ່ພົບໜ້າວຽກອາສາອອນລາຍທີ່ຕົງກັບຕົວກອງທີ່ເລືອກ.'
              : 'No online volunteer tasks match your selected filters.'
            : lang === 'lo'
              ? 'ບໍ່ພົບຮອບອາສາທີ່ຕົງກັບຕົວກອງທີ່ເລືອກ.'
              : 'No shifts match your selected filters.'}
        </div>
      ) : (
        <>
          {/* Desktop Data Table */}
          <div className="hidden xl:block overflow-x-auto rounded-2xl bg-white border border-neutral-200">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-[#FCFCFA] text-xs font-semibold text-[#111111]">
                  {isOnlineBoard ? (
                    <th className="px-3.5 py-3">{copy.schedule.colTask}</th>
                  ) : (
                    <>
                      <th className="px-3 py-3 whitespace-nowrap">{copy.schedule.colDate}</th>
                      <th className="px-3 py-3 whitespace-nowrap">{copy.schedule.colTime}</th>
                      <th className="px-3 py-3">{copy.schedule.colActivities}</th>
                    </>
                  )}
                  <th className="px-3 py-3 whitespace-nowrap">{copy.schedule.colSpeak}</th>
                  <th className="px-3 py-3 whitespace-nowrap">{copy.schedule.colRole}</th>
                  <th className="px-3 py-3">{copy.schedule.colInfo}</th>
                  <th className="px-3 py-3 whitespace-nowrap">{copy.schedule.colStatus}</th>
                  <th className="px-3 py-3 whitespace-nowrap">{copy.schedule.colCapacity}</th>
                  <th className="w-[178px] min-w-[168px] pl-2.5 pr-3.5 py-3 text-right whitespace-nowrap">
                    {copy.schedule.colAction}
                  </th>
                </tr>
              </thead>
              {filteredShifts.map((shift) => {
                const cap = getShiftCapacityState(shift);
                const sortedParticipants = sortShiftParticipants(
                  shift.participants,
                );
                const localizedRoleLabel = getShiftRoleLabelText(shift, lang);
                const localizedNotes = getShiftNotesText(shift, lang);
                const timing = getShiftPlanTimingMeta(shift, lang, nowMs);
                const isHighlighted = highlightedShiftId === shift.id;
                const rowCount = Math.max(1, sortedParticipants.length);
                const canVerifyThisShift = canManageShiftAttendance(shift);
                const isTaskRow = isOnlineTask(shift);
                const taskScheduleBadge = isTaskRow
                  ? getOnlineTaskScheduleBadge(shift, lang)
                  : null;

                const dateCell = !isTaskRow ? (
                  <td
                    rowSpan={rowCount}
                    className="px-3 py-3 font-semibold text-[#111111] whitespace-nowrap align-top"
                  >
                    <div>{formatDateWithYear(shift.date, lang)}</div>
                    {!shift.isPrepWindow &&
                      (timing.isTomorrowOnPlan || timing.isUpcoming) && (
                        <div className="mt-1">
                          {timing.isTomorrowOnPlan ? (
                            <span className="inline-flex items-center rounded bg-[#FB5A0A] px-1.5 py-0.5 text-[10px] font-sans font-bold uppercase text-white">
                              {timing.badgeLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded border border-[#FB5A0A]/50 bg-[#FB5A0A]/5 px-1.5 py-0.5 text-[10px] font-mono-tabular font-bold text-[#FB5A0A]">
                              <Clock className="h-2.5 w-2.5" />
                              {timing.badgeLabel}
                            </span>
                          )}
                        </div>
                      )}
                    {shift.isPrepWindow && (
                      <div className="mt-0.5 text-[11px] font-sans font-medium text-[#FB5A0A]">
                        {lang === 'lo' ? 'ຮອບກຽມພ້ອມ 72 ຊົ່ວໂມງ' : '72h Prep Window'}
                      </div>
                    )}
                  </td>
                ) : null;

                const timeCell = !isTaskRow ? (
                  <td
                    rowSpan={rowCount}
                    className="px-3 py-3 font-mono-tabular text-xs text-neutral-700 whitespace-nowrap align-top"
                  >
                    <div className="font-semibold text-[#111111]">
                      {shift.timeRange}
                    </div>
                    <div className="text-neutral-600">
                      {getPeriodLabel(shift.period, lang)}
                    </div>
                  </td>
                ) : null;

                const activityCell = (
                  <td
                    rowSpan={rowCount}
                    className={`${
                      isTaskRow ? 'px-3.5 min-w-[260px] max-w-[340px]' : 'px-3 min-w-[175px]'
                    } py-3 align-top`}
                  >
                    <div className="font-bold text-slate-900 leading-snug">
                      {getShiftActivitiesText(shift, lang)}
                    </div>
                    {isTaskRow && taskScheduleBadge && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            taskScheduleBadge.hasDeadline
                              ? 'border border-amber-300 bg-amber-50 text-amber-900'
                              : 'border border-neutral-200 bg-[#FCFCFA] text-slate-700'
                          }`}
                        >
                          <CalendarClock className="h-3 w-3 shrink-0 text-[#FB5A0A]" />
                          {taskScheduleBadge.label}
                        </span>
                      </div>
                    )}
                    {localizedRoleLabel && sortedParticipants.length > 0 && (
                      <div className="mt-0.5 text-[11px] font-semibold text-[#FB5A0A]">
                        {localizedRoleLabel}
                      </div>
                    )}
                    {localizedNotes && (
                      <p className="mt-1.5 text-xs text-neutral-700 leading-relaxed">
                        {localizedNotes}
                      </p>
                    )}

                    {shift.activityIdeas.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs text-[#FB5A0A]">
                        {shift.activityIdeas.map((idea) => (
                          <li key={idea.id}>
                            + {idea.text} ({idea.authorName})
                          </li>
                        ))}
                      </ul>
                    )}

                    {activeIdeaShiftId === shift.id ? (
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          type="text"
                          value={ideaDrafts[shift.id] || ''}
                          onChange={(e) =>
                            setIdeaDrafts((prev) => ({
                              ...prev,
                              [shift.id]: e.target.value,
                            }))
                          }
                          placeholder={
                            isTaskRow
                              ? lang === 'lo'
                                ? 'ພິມແນວຄວາມຄິດ ຫຼື ໝາຍເຫດ...'
                                : 'Type task idea or note...'
                              : lang === 'lo'
                                ? 'ພິມແນວຄວາມຄິດກິດຈະກຳ...'
                                : 'Type activity idea...'
                          }
                          className="w-full min-h-[32px] rounded-md border border-neutral-300 px-2 py-1 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSubmitIdea(shift)}
                          className="min-h-[32px] rounded-md bg-[#FB5A0A] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#E04D05] whitespace-nowrap"
                        >
                          {copy.common.save}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveIdeaShiftId(shift.id)}
                        className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#FB5A0A] hover:text-[#E04D05]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {isTaskRow ? copy.schedule.addTaskIdea : copy.schedule.addIdea}
                      </button>
                    )}
                  </td>
                );

                const statusCell = (
                  <td
                    rowSpan={rowCount}
                    className="px-3 py-3 whitespace-nowrap align-top"
                  >
                    {isLead ? (
                      <select
                        aria-label={
                          lang === 'lo'
                            ? `ສະຖານະສຳລັບ ${formatDateWithYear(shift.date, lang)}`
                            : `Status for ${formatDateWithYear(shift.date, lang)}`
                        }
                        value={shift.status}
                        onChange={(e) =>
                          onUpdateStatus(shift, e.target.value as ShiftStatus)
                        }
                        className="min-h-[34px] rounded-lg border border-neutral-300 bg-white px-2 py-1 text-xs font-medium text-[#111111]"
                      >
                        <option value="Pending">
                          {getStatusLabel('Pending', lang)}
                        </option>
                        <option value="Complete">
                          {getStatusLabel('Complete', lang)}
                        </option>
                        <option value="Not show up">
                          {getStatusLabel('Not show up', lang)}
                        </option>
                      </select>
                    ) : (
                      <span
                        className={`text-xs font-semibold ${
                          shift.status === 'Complete'
                            ? 'text-emerald-800'
                            : shift.status === 'Not show up'
                              ? 'text-rose-700'
                              : 'text-[#FB5A0A]'
                        }`}
                      >
                        {getStatusLabel(shift.status, lang)}
                      </span>
                    )}
                  </td>
                );

                const capacityCell = (
                  <td
                    rowSpan={rowCount}
                    className="px-3 py-3 whitespace-nowrap align-top"
                  >
                    <div className="font-mono-tabular text-xs font-bold text-[#111111]">
                      {cap.regularCount}/{cap.standardLimit}{' '}
                      <span className="font-normal text-neutral-600">{volUnit}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 font-mono-tabular text-[11px]">
                      <span
                        className={
                          cap.needsLeader
                            ? 'font-semibold text-amber-800'
                            : 'font-semibold text-emerald-700'
                        }
                      >
                        {cap.leaderCount}/{cap.minLeaders}{' '}
                        {lang === 'lo' ? 'ຜູ້ນຳ' : 'Leads'}
                      </span>
                      {cap.needsLeader && (
                        <span className="font-sans text-[10px] font-semibold text-rose-700">
                          · {lang === 'lo' ? 'ຕ້ອງການຜູ້ນຳ' : 'Need Lead'}
                        </span>
                      )}
                    </div>
                    {cap.coreTeamCount > 0 && (
                      <div className="text-[11px] text-neutral-600">
                        +{cap.coreTeamCount}{' '}
                        {lang === 'lo' ? 'ທີມຫຼັກ' : 'Core Team'}
                      </div>
                    )}
                    {cap.pendingApprovalCount > 0 && (
                      <div className="text-[11px] font-semibold text-[#FB5A0A]">
                        +{cap.pendingApprovalCount}{' '}
                        {lang === 'lo' ? 'ລໍຖ້າອະນຸມັດ' : 'pending Admin'}
                      </div>
                    )}
                    <div className="mt-0.5">{renderCapacityLabel(shift)}</div>
                  </td>
                );

                const actionCell = (
                  <td
                    rowSpan={rowCount}
                    className="w-[178px] min-w-[168px] max-w-[200px] pl-2.5 pr-3.5 py-3 text-right align-top"
                  >
                    {renderActionCell(shift)}
                  </td>
                );

                return (
                  <tbody
                    key={shift.id}
                    id={`shift-row-${shift.id}`}
                    className={`border-b border-neutral-200 last:border-b-0 transition-colors ${
                      isHighlighted
                        ? 'bg-[#FB5A0A]/10 ring-2 ring-inset ring-[#FB5A0A]'
                        : 'hover:bg-[#FCFCFA]/70'
                    }`}
                  >
                    {sortedParticipants.length === 0 ? (
                      <tr className="align-top">
                        {dateCell}
                        {timeCell}
                        {activityCell}
                        <td className="px-3 py-3 text-xs text-neutral-400 whitespace-nowrap align-top">
                          —
                        </td>
                        <td className="px-3 py-3 text-xs font-semibold text-[#111111] whitespace-nowrap align-top">
                          {localizedRoleLabel || getRoleLabel('Volunteer', lang)}
                        </td>
                        <td className="px-3 py-3 min-w-[210px] text-xs text-neutral-500 align-top">
                          {lang === 'lo'
                            ? 'ຍັງບໍ່ມີອາສາສະໝັກລົງທະບຽນ.'
                            : 'No volunteers signed up yet.'}
                        </td>
                        {statusCell}
                        {capacityCell}
                        {actionCell}
                      </tr>
                    ) : (
                      sortedParticipants.map((p, idx) => {
                        const mode = getParticipantMode(p, shift);
                        const isPending =
                          getParticipantApprovalStatus(p) === 'pending_admin';
                        const modeLabel = getModeLabel(mode, lang);
                        const contact = getParticipantContactDisplay(shift, p);
                        const groupMeta = getParticipantRoleGroupMeta(p, lang);
                        const prevGroupKey =
                          idx > 0
                            ? getParticipantRoleGroupMeta(
                                sortedParticipants[idx - 1],
                                lang,
                              ).key
                            : null;
                        const isFirstInGroup = prevGroupKey !== groupMeta.key;
                        const nextGroupKey =
                          idx < sortedParticipants.length - 1
                            ? getParticipantRoleGroupMeta(
                                sortedParticipants[idx + 1],
                                lang,
                              ).key
                            : null;
                        const isLastParticipant =
                          idx === sortedParticipants.length - 1;
                        const isLastInGroup =
                          !isLastParticipant && nextGroupKey !== groupMeta.key;
                        const subRowBorderClass = isLastParticipant
                          ? ''
                          : isLastInGroup
                            ? 'border-b border-slate-200/90'
                            : 'border-b border-slate-100';
                        const cellVerticalPad =
                          sortedParticipants.length === 1
                            ? 'py-3.5'
                            : idx === 0
                              ? 'pt-3.5 pb-3'
                              : isLastParticipant
                                ? 'pt-3 pb-3.5'
                                : 'py-3';

                        return (
                          <tr key={p.id} className="align-top">
                            {idx === 0 && dateCell}
                            {idx === 0 && timeCell}
                            {idx === 0 && activityCell}
                            <td
                              className={`px-3 ${cellVerticalPad} ${subRowBorderClass} whitespace-nowrap align-top`}
                            >
                              <span className="inline-flex items-center rounded border border-neutral-200 bg-[#FCFCFA] px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-slate-800">
                                {getSpokenLangLabel(p.languages, lang)}
                              </span>
                            </td>
                            <td
                              className={`px-3 ${cellVerticalPad} ${subRowBorderClass} text-xs whitespace-nowrap align-top`}
                            >
                              {isFirstInGroup ? (
                                <span
                                  className={`font-semibold ${
                                    groupMeta.key === 'pending_admin'
                                      ? 'inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-950'
                                      : groupMeta.key === 'volunteer_lead'
                                        ? 'text-[#C2410C]'
                                        : groupMeta.key === 'admin_core'
                                          ? 'text-slate-900'
                                          : 'text-slate-700'
                                  }`}
                                >
                                  {groupMeta.label}
                                </span>
                              ) : null}
                            </td>
                            <td
                              className={`px-3 ${cellVerticalPad} ${subRowBorderClass} min-w-[230px] align-top`}
                            >
                              <div className="leading-snug">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {currentUser && onOpenPeerProfile ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenPeerProfile(
                                          {
                                            userId: p.volunteerId,
                                            fullName: p.name,
                                            nickname: p.nickname,
                                            phone: p.phone,
                                            role: p.role,
                                            languages: p.languages,
                                            participationMode:
                                              p.participationMode,
                                            shiftId: shift.id,
                                          },
                                          { maskLeaderContacts },
                                        )
                                      }
                                      title={
                                        lang === 'lo'
                                          ? 'ກົດເພື່ອເບິ່ງໂປຣໄຟລ໌'
                                          : 'Click to view profile'
                                      }
                                      className="text-sm font-bold text-slate-900 hover:text-[#FB5A0A] hover:underline decoration-[#FB5A0A]/70 underline-offset-2 focus-visible:outline-none focus-visible:text-[#FB5A0A] focus-visible:underline transition-colors text-left cursor-pointer"
                                    >
                                      {getDisplayName(p)}
                                    </button>
                                  ) : (
                                    <span className="text-sm font-bold text-slate-900">
                                      {getDisplayName(p)}
                                    </span>
                                  )}
                                  {isPending && (
                                    <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                                      {lang === 'lo'
                                        ? 'ລໍຖ້າອະນຸມັດ'
                                        : 'Pending Admin Approval'}
                                    </span>
                                  )}
                                  {p.cancelRequest?.status ===
                                    'pending_approval' && (
                                    <span className="inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                                      {lang === 'lo'
                                        ? 'ລໍຖ້າອະນຸມັດຍົກເລີກ'
                                        : 'Cancel Pending Approval'}
                                    </span>
                                  )}
                                  {p.status === 'Complete' && (
                                    <span className="inline-flex items-center rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                                      {lang === 'lo'
                                        ? 'ສຳເລັດ (ຢືນຢັນແລ້ວ)'
                                        : 'Completed ✓'}
                                    </span>
                                  )}
                                  {p.status !== 'Complete' &&
                                    p.completionConfirm?.status ===
                                      'volunteer_confirmed' && (
                                      <span className="inline-flex items-center rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                                        {lang === 'lo'
                                          ? 'ອາສາຢືນຢັນສຳເລັດ · ລໍຖ້າຜູ້ນຳກວດ'
                                          : 'Volunteer Confirmed · Verify'}
                                      </span>
                                    )}
                                  {p.status === 'Not show up' && (
                                    <span className="inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                                      {lang === 'lo' ? 'ບໍ່ໄດ້ມາ' : 'Not Show Up'}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-xs text-slate-500">
                                  ({getRoleLabel(p.role, lang)} ·{' '}
                                  <span
                                    className={
                                      mode === 'online'
                                        ? 'font-medium text-[#FB5A0A]'
                                        : mode === 'core_team'
                                          ? 'font-medium text-slate-700'
                                          : ''
                                    }
                                  >
                                    {modeLabel}
                                  </span>
                                  )
                                </div>
                                <div className="mt-0.5 font-mono-tabular text-xs text-slate-500 break-all">
                                  {contact.phone}
                                  {contact.email ? ` · ${contact.email}` : ''}
                                </div>
                                {p.cancelRequest?.status === 'pending_approval' && (
                                  <div className="mt-1.5 rounded bg-[#FCFCFA] border border-[#FB5A0A]/30 px-2 py-1 text-[10px] text-[#111111]">
                                    {lang === 'lo' ? 'ເຫດຜົນ:' : 'Reason:'}{' '}
                                    {p.cancelRequest.reason} ·{' '}
                                    {lang === 'lo' ? 'ຜູ້ແທນ:' : 'Cover:'}{' '}
                                    {p.cancelRequest.coverVolunteer}
                                  </div>
                                )}
                                {p.cancelRequest?.status === 'pending_approval' &&
                                  canVerifyThisShift &&
                                  onDecideCancelRequest && (
                                    <div className="mt-1.5 flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={busyShiftId === shift.id}
                                        onClick={() =>
                                          void handleCancelDecision(
                                            shift,
                                            p,
                                            'approve',
                                          )
                                        }
                                        className="rounded bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-800"
                                      >
                                        {lang === 'lo'
                                          ? 'ອະນຸມັດຍົກເລີກ'
                                          : 'Approve Cancel'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyShiftId === shift.id}
                                        onClick={() =>
                                          void handleCancelDecision(
                                            shift,
                                            p,
                                            'decline',
                                          )
                                        }
                                        className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 hover:bg-rose-100"
                                      >
                                        {copy.common.decline}
                                      </button>
                                    </div>
                                  )}
                                {!isPending &&
                                  p.status === 'Pending' &&
                                  p.cancelRequest?.status !== 'pending_approval' &&
                                  canVerifyThisShift &&
                                  onVerifyCompletion && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={busyShiftId === shift.id}
                                        onClick={() =>
                                          void handleVerifyCompletion(
                                            shift,
                                            p,
                                            'verify',
                                          )
                                        }
                                        className="rounded bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-800"
                                      >
                                        {p.completionConfirm?.status ===
                                        'volunteer_confirmed'
                                          ? lang === 'lo'
                                            ? 'ຜູ້ນຳຢືນຢັນສຳເລັດ'
                                            : 'Verify Completed'
                                          : shift.leaders.length === 0 && isAdmin
                                            ? lang === 'lo'
                                              ? 'ຢືນຢັນສຳເລັດ'
                                              : 'Confirm Completed'
                                            : lang === 'lo'
                                              ? 'ຢືນຢັນສຳເລັດດ້ວຍຕົນເອງ'
                                              : 'Confirm Completed'}
                                      </button>
                                      {p.completionConfirm?.status ===
                                        'volunteer_confirmed' && (
                                        <button
                                          type="button"
                                          disabled={busyShiftId === shift.id}
                                          onClick={() =>
                                            void handleVerifyCompletion(
                                              shift,
                                              p,
                                              'decline',
                                            )
                                          }
                                          className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                                        >
                                          {lang === 'lo' ? 'ສົ່ງກັບ' : 'Return'}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        disabled={busyShiftId === shift.id}
                                        onClick={() =>
                                          void handleVerifyCompletion(
                                            shift,
                                            p,
                                            'mark_no_show',
                                          )
                                        }
                                        className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 hover:bg-rose-100"
                                      >
                                        {lang === 'lo' ? 'ບໍ່ມາ' : 'No-show'}
                                      </button>
                                    </div>
                                  )}
                                {isPending && isAdmin && onDecideApproval && (
                                  <div className="mt-1.5 flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busyShiftId === shift.id}
                                      onClick={() =>
                                        handleApprovalDecision(shift, p, 'approve')
                                      }
                                      className="rounded bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-800"
                                    >
                                      {copy.common.approve}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyShiftId === shift.id}
                                      onClick={() =>
                                        handleApprovalDecision(shift, p, 'decline')
                                      }
                                      className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 hover:bg-rose-100"
                                    >
                                      {copy.common.decline}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </td>
                            {idx === 0 && statusCell}
                            {idx === 0 && capacityCell}
                            {idx === 0 && actionCell}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                );
              })}
            </table>
          </div>

          {/* Mobile & Tablet Card List */}
          <div className="grid gap-4 xl:hidden">
            {filteredShifts.map((shift) => {
              const cap = getShiftCapacityState(shift);
              const sortedParticipants = sortShiftParticipants(
                shift.participants,
              );
              const sortedRoleLabels = getSortedDistinctParticipantRoleLabels(
                sortedParticipants,
                lang,
              );
              const localizedRoleLabel = getShiftRoleLabelText(shift, lang);
              const localizedNotes = getShiftNotesText(shift, lang);
              const timing = getShiftPlanTimingMeta(shift, lang, nowMs);
              const isHighlighted = highlightedShiftId === shift.id;
              const leadsDisplay =
                shift.leaders
                  .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
                  .join(', ') || (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin');
              return (
                <div
                  key={shift.id}
                  id={`shift-card-${shift.id}`}
                  className={`rounded-2xl bg-white border p-4 sm:p-5 space-y-3.5 transition-colors ${
                    isHighlighted
                      ? 'border-[#FB5A0A] ring-2 ring-[#FB5A0A]/40 bg-[#FB5A0A]/5'
                      : 'border-neutral-200'
                  }`}
                >
                  {/* Card Header: Status / Countdown + Capacity */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!shift.isPrepWindow &&
                          (timing.isTomorrowOnPlan || timing.isUpcoming) &&
                          (timing.isTomorrowOnPlan ? (
                            <span className="inline-flex items-center rounded-md bg-[#FB5A0A] px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                              {timing.badgeLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#FB5A0A]/50 bg-[#FB5A0A]/5 px-2 py-0.5 text-[10px] font-mono-tabular font-bold text-[#FB5A0A]">
                              <Clock className="h-3 w-3" />
                              {timing.badgeLabel}
                            </span>
                          ))}
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            shift.status === 'Complete'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : shift.status === 'Not show up'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-neutral-100 text-neutral-700 border border-neutral-200'
                          }`}
                        >
                          {getStatusLabel(shift.status, lang)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                        <span className="font-mono-tabular text-xs font-bold text-[#111111]">
                          {cap.regularCount}/{cap.standardLimit} {volUnit}
                        </span>
                        <span className="text-neutral-300" aria-hidden="true">
                          |
                        </span>
                        <span
                          className={`font-mono-tabular text-xs font-semibold ${
                            cap.needsLeader ? 'text-amber-800' : 'text-emerald-700'
                          }`}
                        >
                          {cap.leaderCount}/{cap.minLeaders}{' '}
                          {lang === 'lo' ? 'ຜູ້ນຳ' : 'Leads'}
                        </span>
                        <span className="text-neutral-300" aria-hidden="true">
                          |
                        </span>
                        {renderCapacityLabel(shift)}
                      </div>
                    </div>

                    {/* Date/Time (On-Site) OR Flexible/Deadline Badge (Online Task) + Title */}
                    <div>
                      {isOnlineTask(shift) ? (
                        (() => {
                          const taskBadge = getOnlineTaskScheduleBadge(shift, lang);
                          return (
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                  taskBadge.hasDeadline
                                    ? 'border border-amber-300 bg-amber-50 text-amber-900'
                                    : 'border border-neutral-200 bg-[#FCFCFA] text-slate-700'
                                }`}
                              >
                                <CalendarClock className="h-3 w-3 shrink-0 text-[#FB5A0A]" />
                                {taskBadge.label}
                              </span>
                            </div>
                          );
                        })()
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-bold text-[#111111]">
                            {formatDateWithYear(shift.date, lang)}
                          </span>
                          <span className="font-mono-tabular font-medium text-neutral-600">
                            {shift.timeRange}
                          </span>
                        </div>
                      )}

                      <h3 className="mt-1.5 text-base font-bold text-[#111111] leading-snug">
                        {getShiftActivitiesText(shift, lang)}
                      </h3>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600">
                        <span>
                          <span className="font-medium text-neutral-500">
                            {lang === 'lo' ? 'ຜູ້ນຳ:' : 'Leads:'}{' '}
                          </span>
                          <span className="font-semibold text-[#111111]">
                            {currentUser && onOpenPeerProfile && shift.leaders.length > 0 ? (
                              shift.leaders.map((rawLeader, idx) => {
                                const resolvedLabel = resolveLeaderDisplayName(
                                  rawLeader,
                                  directoryLeaders,
                                );
                                const matchedDirLead = directoryLeaders.find(
                                  (dl) =>
                                    dl.name.trim().toLowerCase() ===
                                      rawLeader.trim().toLowerCase() ||
                                    dl.name.trim().toLowerCase() ===
                                      resolvedLabel.trim().toLowerCase(),
                                );
                                return (
                                  <React.Fragment key={`${shift.id}-lead-${idx}-${rawLeader}`}>
                                    {idx > 0 && ', '}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenPeerProfile(
                                          {
                                            fullName: matchedDirLead?.name || rawLeader,
                                            nickname: matchedDirLead?.nickname,
                                            phone: matchedDirLead?.phone,
                                            role: 'Volunteer Lead',
                                            languages: matchedDirLead?.languages,
                                            shiftId: shift.id,
                                          },
                                          { maskLeaderContacts },
                                        )
                                      }
                                      className="font-semibold text-[#111111] hover:text-[#FB5A0A] hover:underline focus-visible:outline-none focus-visible:underline cursor-pointer"
                                    >
                                      {resolvedLabel}
                                    </button>
                                  </React.Fragment>
                                );
                              })
                            ) : (
                              leadsDisplay
                            )}
                          </span>
                        </span>
                        {(localizedRoleLabel || sortedRoleLabels.length > 0) && (
                          <span className="font-semibold text-[#FB5A0A]">
                            {lang === 'lo' ? 'ໜ້າທີ່:' : 'Role:'}{' '}
                            {localizedRoleLabel || sortedRoleLabels.join(', ')}
                            {localizedRoleLabel && sortedRoleLabels.length > 0 && (
                              <span className="font-normal text-neutral-600">
                                {' '}
                                ({sortedRoleLabels.join(', ')})
                              </span>
                            )}
                          </span>
                        )}
                      </div>

                      {(cap.needsLeader ||
                        cap.coreTeamCount > 0 ||
                        cap.pendingApprovalCount > 0) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                          {cap.needsLeader && (
                            <span className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 font-semibold text-rose-700">
                              {lang === 'lo'
                                ? `ຕ້ອງການຜູ້ນຳ (${cap.leaderCount}/${cap.minLeaders})`
                                : `Need Lead (${cap.leaderCount}/${cap.minLeaders})`}
                            </span>
                          )}
                          {cap.coreTeamCount > 0 && (
                            <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-medium text-neutral-700">
                              +{cap.coreTeamCount}{' '}
                              {lang === 'lo' ? 'ທີມຫຼັກ' : 'Core Team'}
                            </span>
                          )}
                          {cap.pendingApprovalCount > 0 && (
                            <span className="rounded bg-[#FB5A0A]/10 px-1.5 py-0.5 font-semibold text-[#FB5A0A]">
                              +{cap.pendingApprovalCount}{' '}
                              {lang === 'lo' ? 'ລໍຖ້າອະນຸມັດ' : 'pending Admin'}
                            </span>
                          )}
                        </div>
                      )}

                      {localizedNotes && (
                        <p className="mt-1.5 text-xs text-neutral-600 leading-relaxed">
                          {localizedNotes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Volunteers Roster Box */}
                  <div className="rounded-xl border border-neutral-200/80 bg-[#FCFCFA] overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-1.5 border-b border-neutral-200/70 bg-neutral-100/60 text-[11px] font-semibold text-neutral-600">
                      <span>
                        {lang === 'lo' ? 'ລາຍຊື່ອາສາສະໝັກ' : 'Volunteers'}
                      </span>
                      <span className="font-mono-tabular text-[#111111]">
                        {shift.participants.length}
                      </span>
                    </div>

                    {shift.participants.length === 0 ? (
                      <p className="px-3 py-2.5 text-xs text-neutral-500">
                        {lang === 'lo'
                          ? 'ຍັງບໍ່ມີອາສາສະໝັກລົງທະບຽນ.'
                          : 'No volunteers signed up yet.'}
                      </p>
                    ) : (
                      <div>
                        {groupSortedShiftParticipants(
                          sortedParticipants,
                          lang,
                        ).map((group, groupIdx) => (
                          <div
                            key={`${shift.id}-grp-${group.key}`}
                            className={
                              groupIdx > 0
                                ? 'border-t border-neutral-200/90'
                                : ''
                            }
                          >
                            <div
                              className={`flex items-center justify-between px-3 py-1 text-[10px] font-bold uppercase tracking-wide border-b border-neutral-200/70 ${
                                group.key === 'pending_admin'
                                  ? 'bg-amber-50/90 text-amber-950'
                                  : group.key === 'volunteer_lead'
                                    ? 'bg-[#FB5A0A]/8 text-[#C2410C]'
                                    : group.key === 'admin_core'
                                      ? 'bg-neutral-200/70 text-[#111111]'
                                      : 'bg-neutral-100/80 text-neutral-700'
                              }`}
                            >
                              <span>{group.label}</span>
                              <span className="font-mono-tabular">
                                {group.items.length}
                              </span>
                            </div>
                            <div className="bg-white">
                              {group.items.map((p, itemIdx) => {
                                const mode = getParticipantMode(p, shift);
                                const isPending =
                                  getParticipantApprovalStatus(p) ===
                                  'pending_admin';
                                const modeLabel = getModeLabel(mode, lang);
                                const contact = getParticipantContactDisplay(
                                  shift,
                                  p,
                                );
                                const isLastInMobileGroup =
                                  itemIdx === group.items.length - 1;
                                return (
                                  <div
                                    key={p.id}
                                    className={`px-3.5 py-3 space-y-2 ${
                                      isLastInMobileGroup
                                        ? ''
                                        : 'border-b border-slate-100'
                                    }`}
                                  >
                                    <div className="flex items-start gap-2.5">
                                      <span className="mt-0.5 inline-flex items-center rounded border border-neutral-300 bg-[#FCFCFA] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-slate-800 shrink-0">
                                        {getSpokenLangLabel(p.languages, lang)}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {currentUser && onOpenPeerProfile ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                onOpenPeerProfile(
                                                  {
                                                    userId: p.volunteerId,
                                                    fullName: p.name,
                                                    nickname: p.nickname,
                                                    phone: p.phone,
                                                    role: p.role,
                                                    languages: p.languages,
                                                    participationMode:
                                                      p.participationMode,
                                                    shiftId: shift.id,
                                                  },
                                                  { maskLeaderContacts },
                                                )
                                              }
                                              title={
                                                lang === 'lo'
                                                  ? 'ກົດເພື່ອເບິ່ງໂປຣໄຟລ໌'
                                                  : 'Click to view profile'
                                              }
                                              className="text-sm sm:text-base font-bold text-slate-900 hover:text-[#FB5A0A] hover:underline decoration-[#FB5A0A]/70 underline-offset-2 focus-visible:outline-none focus-visible:text-[#FB5A0A] focus-visible:underline transition-colors text-left cursor-pointer leading-snug"
                                            >
                                              {getDisplayName(p)}
                                            </button>
                                          ) : (
                                            <span className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                                              {getDisplayName(p)}
                                            </span>
                                          )}
                                          {isPending && (
                                            <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                                              {lang === 'lo'
                                                ? 'ລໍຖ້າອະນຸມັດ'
                                                : 'Pending Admin'}
                                            </span>
                                          )}
                                          {p.cancelRequest?.status ===
                                            'pending_approval' && (
                                            <span className="inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                                              {lang === 'lo'
                                                ? 'ລໍຖ້າອະນຸມັດຍົກເລີກ'
                                                : 'Cancel Pending'}
                                            </span>
                                          )}
                                          {p.status === 'Complete' && (
                                            <span className="inline-flex items-center rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                                              {lang === 'lo'
                                                ? 'ສຳເລັດ ✓'
                                                : 'Completed ✓'}
                                            </span>
                                          )}
                                          {p.status !== 'Complete' &&
                                            p.completionConfirm?.status ===
                                              'volunteer_confirmed' && (
                                              <span className="inline-flex items-center rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                                                {lang === 'lo'
                                                  ? 'ອາສາຢືນຢັນສຳເລັດ'
                                                  : 'Confirmed · Verify'}
                                              </span>
                                            )}
                                          {p.status === 'Not show up' && (
                                            <span className="inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                                              {lang === 'lo'
                                                ? 'ບໍ່ໄດ້ມາ'
                                                : 'Not Show Up'}
                                            </span>
                                          )}
                                        </div>
                                        <p className="mt-0.5 text-xs text-slate-500">
                                          ({getRoleLabel(p.role, lang)} ·{' '}
                                          <span
                                            className={
                                              mode === 'online'
                                                ? 'font-medium text-[#FB5A0A]'
                                                : mode === 'core_team'
                                                  ? 'font-medium text-slate-700'
                                                  : ''
                                            }
                                          >
                                            {modeLabel}
                                          </span>
                                          )
                                        </p>
                                        <div className="mt-0.5 font-mono-tabular text-xs text-slate-500 break-all">
                                          {contact.phone}
                                          {contact.email
                                            ? ` · ${contact.email}`
                                            : ''}
                                        </div>
                                      </div>
                                    </div>

                                    {p.cancelRequest?.status ===
                                      'pending_approval' && (
                                      <div className="rounded-lg bg-white border border-[#FB5A0A]/30 px-2.5 py-1.5 text-[11px] text-[#111111]">
                                        <span className="font-semibold">
                                          {lang === 'lo'
                                            ? 'ເຫດຜົນ:'
                                            : 'Reason:'}
                                        </span>{' '}
                                        {p.cancelRequest.reason} ·{' '}
                                        <span className="font-semibold">
                                          {lang === 'lo' ? 'ຜູ້ແທນ:' : 'Cover:'}
                                        </span>{' '}
                                        {p.cancelRequest.coverVolunteer}
                                      </div>
                                    )}

                                    {p.cancelRequest?.status ===
                                      'pending_approval' &&
                                      canManageShiftAttendance(shift) &&
                                      onDecideCancelRequest && (
                                        <div className="flex items-center gap-1.5 pt-0.5">
                                          <button
                                            type="button"
                                            disabled={busyShiftId === shift.id}
                                            onClick={() =>
                                              void handleCancelDecision(
                                                shift,
                                                p,
                                                'approve',
                                              )
                                            }
                                            className="min-h-[30px] rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                                          >
                                            {lang === 'lo'
                                              ? 'ອະນຸມັດຍົກເລີກ'
                                              : 'Approve Cancel'}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={busyShiftId === shift.id}
                                            onClick={() =>
                                              void handleCancelDecision(
                                                shift,
                                                p,
                                                'decline',
                                              )
                                            }
                                            className="min-h-[30px] rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800"
                                          >
                                            {copy.common.decline}
                                          </button>
                                        </div>
                                      )}

                                    {!isPending &&
                                      p.status === 'Pending' &&
                                      p.cancelRequest?.status !==
                                        'pending_approval' &&
                                      canManageShiftAttendance(shift) &&
                                      onVerifyCompletion && (
                                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                          <button
                                            type="button"
                                            disabled={busyShiftId === shift.id}
                                            onClick={() =>
                                              void handleVerifyCompletion(
                                                shift,
                                                p,
                                                'verify',
                                              )
                                            }
                                            className="min-h-[30px] rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                                          >
                                            {p.completionConfirm?.status ===
                                            'volunteer_confirmed'
                                              ? lang === 'lo'
                                                ? 'ຜູ້ນຳຢືນຢັນສຳເລັດ'
                                                : 'Verify Completed'
                                              : shift.leaders.length === 0 &&
                                                  isAdmin
                                                ? lang === 'lo'
                                                  ? 'ຢືນຢັນສຳເລັດ'
                                                  : 'Confirm Completed'
                                                : lang === 'lo'
                                                  ? 'ຢືນຢັນສຳເລັດດ້ວຍຕົນເອງ'
                                                  : 'Confirm Completed'}
                                          </button>
                                          {p.completionConfirm?.status ===
                                            'volunteer_confirmed' && (
                                            <button
                                              type="button"
                                              disabled={
                                                busyShiftId === shift.id
                                              }
                                              onClick={() =>
                                                void handleVerifyCompletion(
                                                  shift,
                                                  p,
                                                  'decline',
                                                )
                                              }
                                              className="min-h-[30px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900"
                                            >
                                              {lang === 'lo'
                                                ? 'ສົ່ງກັບ'
                                                : 'Return'}
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            disabled={busyShiftId === shift.id}
                                            onClick={() =>
                                              void handleVerifyCompletion(
                                                shift,
                                                p,
                                                'mark_no_show',
                                              )
                                            }
                                            className="min-h-[30px] rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800"
                                          >
                                            {lang === 'lo'
                                              ? 'ບໍ່ມາ'
                                              : 'No-show'}
                                          </button>
                                        </div>
                                      )}

                                    {isPending &&
                                      isAdmin &&
                                      onDecideApproval && (
                                        <div className="flex items-center gap-1.5 pt-0.5">
                                          <button
                                            type="button"
                                            disabled={busyShiftId === shift.id}
                                            onClick={() =>
                                              handleApprovalDecision(
                                                shift,
                                                p,
                                                'approve',
                                              )
                                            }
                                            className="min-h-[30px] rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                                          >
                                            {copy.common.approve}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={busyShiftId === shift.id}
                                            onClick={() =>
                                              handleApprovalDecision(
                                                shift,
                                                p,
                                                'decline',
                                              )
                                            }
                                            className="min-h-[30px] rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800"
                                          >
                                            {copy.common.decline}
                                          </button>
                                        </div>
                                      )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Organized Two-Tier Action Footer */}
                  {renderMobileCardActions(shift)}

                  {activeIdeaShiftId === shift.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={ideaDrafts[shift.id] || ''}
                        onChange={(e) =>
                          setIdeaDrafts((prev) => ({
                            ...prev,
                            [shift.id]: e.target.value,
                          }))
                        }
                        placeholder={
                          lang === 'lo'
                            ? 'ສະເໜີແນວຄວາມຄິດກິດຈະກຳ...'
                            : 'Suggest an activity idea...'
                        }
                        className="flex-1 min-h-[40px] rounded-xl border border-neutral-300 px-3 py-1.5 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSubmitIdea(shift)}
                        className="min-h-[40px] rounded-xl bg-[#FB5A0A] hover:bg-[#E04D05] px-4 py-1.5 text-xs font-semibold text-white"
                      >
                        {copy.common.save}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Print-ready PDF Volunteer Schedule View (visible only during window.print() with data-print-target="schedule") */}
      <div className="print-schedule-view hidden bg-white text-[#111111]">
        <div className="border-b-2 border-[#FB5A0A] pb-3 mb-4 flex items-end justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#FB5A0A]">
              {copy.projectTitle}
            </p>
            <h1 className="text-xl font-bold text-[#111111] mt-0.5">
              {copy.schedule.title} —{' '}
              {category === 'activity'
                ? copy.schedule.activityTab
                : category === 'registration'
                  ? copy.schedule.registrationTab
                  : copy.schedule.onlineTab}
            </h1>
            <p className="text-xs text-neutral-700 mt-0.5">
              {copy.common.yearFilterLabel}:{' '}
              {yearFilter === 'ALL' ? copy.common.allYears : yearFilter} ·{' '}
              {copy.common.cycleFilterLabel}:{' '}
              {cycleFilter === 'ALL'
                ? copy.common.allCycles
                : formatCycleLabel(cycleFilter, lang)}
            </p>
          </div>
          <p className="text-xs font-mono-tabular text-neutral-600">
            {new Date().toISOString().slice(0, 10)}
          </p>
        </div>

        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b-2 border-[#111111] bg-neutral-100">
              {isOnlineBoard ? (
                <>
                  <th className="py-2 px-2 font-bold">{copy.schedule.colTask}</th>
                  <th className="py-2 px-2 font-bold">
                    {lang === 'lo' ? 'ໄລຍະເວລາ / ກຳນົດສົ່ງ' : 'Schedule / Deadline'}
                  </th>
                </>
              ) : (
                <>
                  <th className="py-2 px-2 font-bold">{copy.schedule.colDate}</th>
                  <th className="py-2 px-2 font-bold">{copy.schedule.colTime}</th>
                  <th className="py-2 px-2 font-bold">{copy.schedule.colActivities}</th>
                </>
              )}
              <th className="py-2 px-2 font-bold">
                {lang === 'lo' ? 'ຜູ້ນຳຮອບອາສາ' : 'Shift Leads'}
              </th>
              <th className="py-2 px-2 font-bold">{copy.schedule.colInfo}</th>
              <th className="py-2 px-2 font-bold">{copy.schedule.colStatus}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-300">
            {filteredShifts.map((shift) => (
              <tr key={`print-${shift.id}`} className="align-top">
                {isOnlineBoard ? (
                  <>
                    <td className="py-2 px-2">
                      <div className="font-semibold">
                        {getShiftActivitiesText(shift, lang)}
                      </div>
                      {getShiftNotesText(shift, lang) && (
                        <div className="text-[10px] text-neutral-700">
                          {getShiftNotesText(shift, lang)}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      {getOnlineTaskScheduleBadge(shift, lang).label}
                    </td>
                  </>
                ) : (
                  <>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <div className="font-semibold">
                        {formatDateWithYear(shift.date, lang)}
                      </div>
                    </td>
                    <td className="py-2 px-2 font-mono-tabular whitespace-nowrap">
                      {shift.timeRange}
                    </td>
                    <td className="py-2 px-2">
                      <div className="font-semibold">
                        {getShiftActivitiesText(shift, lang)}
                      </div>
                      {getShiftNotesText(shift, lang) && (
                        <div className="text-[10px] text-neutral-700">
                          {getShiftNotesText(shift, lang)}
                        </div>
                      )}
                    </td>
                  </>
                )}
                <td className="py-2 px-2">
                  {shift.leaders
                    .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
                    .join(', ') || '—'}
                </td>
                <td className="py-2 px-2">
                  {shift.participants.length > 0
                    ? sortShiftParticipants(shift.participants)
                        .map((p) => {
                          const roleText =
                            getParticipantApprovalStatus(p) === 'pending_admin'
                              ? lang === 'lo'
                                ? 'ລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ'
                                : 'Pending Admin Approval'
                              : getRoleLabel(p.role, lang);
                          return `${getDisplayName(p)} (${roleText}, ${getSpokenLangLabel(p.languages, lang)})`;
                        })
                        .join('; ')
                    : '—'}
                </td>
                <td className="py-2 px-2 whitespace-nowrap">
                  {getStatusLabel(shift.status, lang)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Confirm Before Joining Shift / Online Task (Strict Single Language) */}
      <ConfirmDialog
        open={Boolean(pendingJoinShift)}
        lang={lang}
        title={
          pendingJoinShift && isOnlineTask(pendingJoinShift)
            ? lang === 'lo'
              ? 'ຢືນຢັນການເຂົ້າຮ່ວມໜ້າວຽກອອນລາຍ'
              : 'Confirm Joining Online Volunteer Task'
            : lang === 'lo'
              ? 'ກະລຸນາຢືນຢັນການມາຮ່ວມກ່ອນເຂົ້າຮ່ວມຮອບອາສາ'
              : 'Important Notice Before Joining Shift'
        }
        description={
          pendingJoinShift
            ? isOnlineTask(pendingJoinShift)
              ? lang === 'lo'
                ? `ທ່ານກຳລັງເຂົ້າຮ່ວມໜ້າວຽກອອນລາຍ "${getShiftActivitiesText(pendingJoinShift, 'lo')}" (${getOnlineTaskScheduleBadge(pendingJoinShift, 'lo').label}).`
                : `You are joining the remote task "${getShiftActivitiesText(pendingJoinShift, 'en')}" (${getOnlineTaskScheduleBadge(pendingJoinShift, 'en').label}).`
              : lang === 'lo'
                ? `ກະລຸນາກວດສອບໃຫ້ແນ່ໃຈວ່າທ່ານສາມາດມາຮ່ວມໄດ້ໃນວັນທີ ${formatDateWithYear(pendingJoinShift.date, 'lo')} (${pendingJoinShift.timeRange}) ສຳລັບກິດຈະກຳ: ${getShiftActivitiesText(pendingJoinShift, 'lo')}.`
                : `Please make sure you can come on ${formatDateWithYear(pendingJoinShift.date, 'en')} (${pendingJoinShift.timeRange}) for ${getShiftActivitiesText(pendingJoinShift, 'en')}.`
            : ''
        }
        warningBanner={
          pendingJoinShift &&
          !isExemptUser &&
          getShiftCapacityState(pendingJoinShift).needsAdminApproval
            ? lang === 'lo'
              ? 'ຮອບ/ໜ້າວຽກນີ້ເຕັມແລ້ວ—ກະລຸນາພິຈາລະນາເຂົ້າຮ່ວມລາຍການອື່ນ. ຖ້າທ່ານຍັງຕ້ອງການເຂົ້າຮ່ວມ ທ່ານສາມາດດຳເນີນການຕໍ່ໄດ້, ແຕ່ຜູ້ດູແລລະບົບຕ້ອງອະນຸມັດທີ່ນັ່ງຂອງທ່ານກ່ອນ (ຫຼື ທ່ານສາມາດລໍຖ້າຈົນກວ່າຈະມີບ່ອນວ່າງ).'
              : 'This shift is full—please consider joining another shift. If you still want to join this shift, you can go ahead, but Admin must approve your spot (or you can wait until a spot becomes available).'
            : undefined
        }
        details={
          pendingJoinShift
            ? isOnlineTask(pendingJoinShift)
              ? lang === 'lo'
                ? [
                    'ໜ້າວຽກອອນລາຍສາມາດເຮັດຈາກທາງໄກໄດ້ແບບຍືດຫຍຸ່ນ ໂດຍບໍ່ຕ້ອງມາທີ່ໂຮງໝໍ.',
                    `ກະລຸນາປະສານງານກັບຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳໜ້າວຽກ (${pendingJoinShift.leaders.map((l) => resolveLeaderDisplayName(l, directoryLeaders)).join(', ') || 'ຜູ້ດູແລລະບົບ'}) ຜ່ານກຸ່ມ WhatsApp.`,
                    ...(hasOnlineTaskDeadline(pendingJoinShift)
                      ? [
                          `ກຳນົດສົ່ງເປົ້າໝາຍ: ${formatDateWithYear(pendingJoinShift.date, 'lo')}. ກະລຸນາແຈ້ງທີມລ່ວງໜ້າຫາກບໍ່ສະດວກ.`,
                        ]
                      : [
                          'ຫາກທ່ານບໍ່ສະດວກຊ່ວຍຕໍ່, ກະລຸນາອອກຈາກໜ້າວຽກ ຫຼື ແຈ້ງທີມລ່ວງໜ້າ.',
                        ]),
                  ]
                : [
                    'Online tasks are remote and flexible — no on-site hospital attendance is required.',
                    `Please stay connected in the Volunteer WhatsApp group and coordinate with Admin or your Task Lead (${pendingJoinShift.leaders.map((l) => resolveLeaderDisplayName(l, directoryLeaders)).join(', ') || 'Admin'}).`,
                    ...(hasOnlineTaskDeadline(pendingJoinShift)
                      ? [
                          `Target Deadline: ${formatDateWithYear(pendingJoinShift.date, 'en')}. Please let the team know early if your availability changes.`,
                        ]
                      : [
                          'If your availability changes, please leave the task or notify the team so another volunteer can step in.',
                        ]),
                  ]
              : lang === 'lo'
                ? [
                    'ຮອບອາສານີ້ບໍ່ສາມາດຍົກເລີກດ້ວຍຕົນເອງໄດ້ພາຍໃນ 3 ວັນ ຫາ 1 ອາທິດ ກ່ອນວັນທີກຳນົດ.',
                    `ຫາກມີເຫດຈຳເປັນມາບໍ່ໄດ້, ທ່ານຕ້ອງຂໍໃຫ້ອາສາສະໝັກທ່ານອື່ນມາປ່ຽນແທນ ແລະ ແຈ້ງຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳຮອບອາສາ (${pendingJoinShift.leaders.map((l) => resolveLeaderDisplayName(l, directoryLeaders)).join(', ') || 'ຜູ້ດູແລລະບົບ'}).`,
                    'ເພາະຖ້າທ່ານບໍ່ມາໂດຍບໍ່ມີຄົນແທນ ຈະບໍ່ມີໃຜດຳເນີນກິດຈະກຳໃຫ້ເດັກນ້ອຍ.',
                  ]
                : [
                    'You cannot cancel this shift directly 3 days to 1 week before the scheduled date.',
                    `If an urgent issue occurs, you must ask another volunteer to cover your shift and notify Admin or your Shift Lead (${pendingJoinShift.leaders.map((l) => resolveLeaderDisplayName(l, directoryLeaders)).join(', ') || 'Admin'}).`,
                    'If you do not show up without someone covering, no one will be there to run the activity for the children.',
                  ]
            : []
        }
        requireAcknowledgeLabel={
          pendingJoinShift
            ? isOnlineTask(pendingJoinShift)
              ? lang === 'lo'
                ? `ຂ້ອຍຢືນຢັນວ່າຈະຊ່ວຍເຫຼືອໜ້າວຽກອອນລາຍ "${getShiftActivitiesText(pendingJoinShift, 'lo')}" ແລະ ປະສານງານກັບທີມຜ່ານ WhatsApp.`
                : `I confirm I can contribute remotely to "${getShiftActivitiesText(pendingJoinShift, 'en')}" and will coordinate with the team on WhatsApp.`
              : lang === 'lo'
                ? `ຂ້ອຍຢືນຢັນວ່າສາມາດມາຮ່ວມໄດ້ໃນວັນທີ ${pendingJoinShift.date} ແລະ ຈະຫາອາສາຄົນອື່ນມາແທນຫາກມາບໍ່ໄດ້.`
                : `I confirm I can attend on ${pendingJoinShift.date} and will find another volunteer to cover my shift if I am unable to come.`
            : undefined
        }
        confirmLabel={
          pendingJoinShift && isOnlineTask(pendingJoinShift)
            ? lang === 'lo'
              ? 'ຢືນຢັນ ແລະ ເຂົ້າຮ່ວມໜ້າວຽກ'
              : 'Confirm & Join Task'
            : lang === 'lo'
              ? 'ຢືນຢັນ ແລະ ເຂົ້າຮ່ວມຮອບອາສາ'
              : 'Confirm & Join Shift'
        }
        cancelLabel={lang === 'lo' ? 'ກັບຄືນ' : 'Go Back'}
        loading={Boolean(pendingJoinShift && busyShiftId === pendingJoinShift.id)}
        loadingLabel={lang === 'lo' ? 'ກຳລັງເຂົ້າຮ່ວມ...' : 'Joining...'}
        onConfirm={() => void handleConfirmJoin()}
        onCancel={() => {
          if (!busyShiftId) setPendingJoinShift(null);
        }}
      />

      <CancelShiftRequestModal
        open={Boolean(pendingCancelShift)}
        shift={pendingCancelShift}
        lang={lang}
        loading={Boolean(
          pendingCancelShift && busyShiftId === pendingCancelShift.id,
        )}
        onSubmit={async ({ reason, coverVolunteer }) => {
          if (!pendingCancelShift) return;
          await handleLeave(pendingCancelShift, { reason, coverVolunteer });
        }}
        onCancel={() => {
          if (!busyShiftId) setPendingCancelShift(null);
        }}
      />
    </div>
  );
};

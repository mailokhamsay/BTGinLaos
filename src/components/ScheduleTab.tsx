import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  CheckCheck,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  LeaderContact,
  ParticipationMode,
  ShiftCategory,
  ShiftNotification,
  ShiftParticipant,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  UILanguage,
  VolunteerUser,
} from '../types/volunteer.ts';
import { UI_COPY } from '../data/translations.ts';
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
  getNotificationBadgeMeta,
  getParticipantApprovalStatus,
  getParticipantMode,
  getPeriodLabel,
  getRoleLabel,
  getShiftActivitiesText,
  getShiftCapacityState,
  getShiftCycleKey,
  getShiftNotesText,
  getShiftPlanTimingMeta,
  getShiftRoleLabelText,
  getShiftYear,
  getSpokenLangLabel,
  getStatusLabel,
  isExemptFromShiftLimit,
  isLeadOrAdminRole,
  isShiftWithin72Hours,
  isShiftWithinOneWeek,
  resolveLeaderDisplayName,
} from '../utils/shiftHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { CancelShiftRequestModal } from './CancelShiftRequestModal.tsx';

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
  notifications?: ShiftNotification[];
  unreadNotificationCount?: number;
  onMarkNotificationsRead?: (notificationId?: string) => void;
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
  onOpenCreateShift: () => void;
  onOpenEditShift: (shift: ShiftSlot) => void;
  onPromptLogin: () => void;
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
  notifications = [],
  unreadNotificationCount = 0,
  onMarkNotificationsRead,
  onJoinShift,
  onLeaveShift,
  onUpdateStatus,
  onAddIdea,
  onDecideApproval,
  onDecideCancelRequest,
  onOpenCreateShift,
  onOpenEditShift,
  onPromptLogin,
}) => {
  const copy = UI_COPY[lang];
  const isLead = isLeadOrAdminRole(currentUser?.preferredRole);
  const isAdmin = currentUser?.preferredRole === 'Admin';
  const isExemptUser = isExemptFromShiftLimit(currentUser);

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
  const [yearFilter, setYearFilter] = useState<'ALL' | number>('ALL');
  const [cycleFilter, setCycleFilter] = useState<'ALL' | string>('ALL');
  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState<'ALL' | SpokenLanguages>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ShiftStatus>('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | ParticipationMode>('ALL');
  const [ideaDrafts, setIdeaDrafts] = useState<Record<string, string>>({});
  const [activeIdeaShiftId, setActiveIdeaShiftId] = useState<string | null>(null);
  const [busyShiftId, setBusyShiftId] = useState<string | null>(null);
  const [pendingJoinShift, setPendingJoinShift] = useState<ShiftSlot | null>(null);
  const [pendingCancelShift, setPendingCancelShift] = useState<ShiftSlot | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    shift?: ShiftSlot;
    action?: 'joined' | 'canceled';
    pendingAdminApproval?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!focusedShift) return;
    setCategory(focusedShift.category);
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
      if (yearFilter !== 'ALL' && getShiftYear(s) !== yearFilter) return false;
      if (cycleFilter !== 'ALL' && getShiftCycleKey(s) !== cycleFilter) return false;
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (
        langFilter !== 'ALL' &&
        !s.participants.some((p) => p.languages === langFilter)
      ) {
        return false;
      }
      if (
        modeFilter !== 'ALL' &&
        !s.participants.some((p) => getParticipantMode(p, s) === modeFilter)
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
    const userPhoneDigits = currentUser.phone.replace(/\D/g, '');
    return shift.participants.find(
      (p) =>
        p.volunteerId === currentUser.id ||
        (userPhoneDigits.length >= 7 &&
          p.phone.replace(/\D/g, '') === userPhoneDigits),
    );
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
    if (!pendingJoinShift) return;
    const shift = pendingJoinShift;
    setBusyShiftId(shift.id);
    setFeedback(null);
    try {
      const pendingAdminApproval = await onJoinShift(shift);
      const leadList =
        shift.leaders
          .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
          .join(', ') || (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin');
      if (pendingAdminApproval) {
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ສົ່ງຄຳຂໍເຂົ້າຮ່ວມຮອບ ${shift.date} (${shift.timeRange}) ແລ້ວ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳຮອບອາສາ (${leadList}) ແລ້ວ (ກຳລັງລໍຖ້າອະນຸມັດ).`
              : `Request submitted for ${shift.date} (${shift.timeRange}) — notification sent to Admin & Shift Lead (${leadList}). Pending Admin approval (5/5 regular slots filled).`,
          shift,
          action: 'joined',
          pendingAdminApproval: true,
        });
      } else {
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ເຂົ້າຮ່ວມຮອບ ${shift.date} (${shift.timeRange}) ສຳເລັດ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳຮອບອາສາ (${leadList}) ແລ້ວ.`
              : `Joined ${shift.date} (${shift.timeRange}) — ${getShiftActivitiesText(shift, 'en')}. Notification sent to Admin & Shift Lead (${leadList}).`,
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
      setFeedback({
        type: 'ok',
        text:
          lang === 'lo'
            ? decision === 'approve'
              ? `ອະນຸມັດ ${getDisplayName(participant)} ເປັນອາສາເສີມໃນວັນທີ ${shift.date} (${shift.timeRange}) ແລ້ວ.`
              : `ປະຕິເສດຄຳຂໍທີ່ນັ່ງເສີມຂອງ ${getDisplayName(participant)} ໃນວັນທີ ${shift.date} ແລ້ວ.`
            : decision === 'approve'
              ? `Approved ${getDisplayName(participant)} as an extra volunteer for ${shift.date} (${shift.timeRange}).`
              : `Declined extra spot request for ${getDisplayName(participant)} on ${shift.date}.`,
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
      setFeedback({
        type: 'ok',
        text:
          lang === 'lo'
            ? decision === 'approve'
              ? `ກວດສອບ ແລະ ອະນຸມັດການຍົກເລີກຂອງ ${getDisplayName(participant)} ໃນວັນທີ ${shift.date} (${shift.timeRange}) ແລ້ວ.`
              : `ປະຕິເສດຄຳຂໍຍົກເລີກຂອງ ${getDisplayName(participant)} ໃນວັນທີ ${shift.date} ແລ້ວ. ອາສາຍັງຢູ່ໃນຕາຕະລາງ.`
            : decision === 'approve'
              ? `Verified & approved cancellation for ${getDisplayName(participant)} on ${shift.date} (${shift.timeRange}).`
              : `Declined cancellation request for ${getDisplayName(participant)} on ${shift.date}. Volunteer remains scheduled.`,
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
      if (result && result.withdrewCancelRequest) {
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ຖອນຄຳຂໍຍົກເລີກຮອບ ${shift.date} (${shift.timeRange}) ແລ້ວ — ທ່ານຍັງຢູ່ໃນຮອບອາສານີ້.`
              : `Withdrew cancellation request for ${shift.date} (${shift.timeRange}) — you remain on this shift.`,
        });
      } else if (result && result.pendingCancelApproval) {
        setPendingCancelShift(null);
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ສົ່ງຄຳຂໍຍົກເລີກຮອບ ${shift.date} (${shift.timeRange}) ແລ້ວ — ລໍຖ້າຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳຮອບອາສາ (${leadList}) ກວດສອບຜູ້ປ່ຽນແທນ ແລະ ອະນຸມັດ.`
              : `Cancellation request submitted for ${shift.date} (${shift.timeRange}) — waiting for Admin or Shift Lead (${leadList}) to verify coverage & reason and approve.`,
          shift,
          action: 'canceled',
        });
      } else {
        setPendingCancelShift(null);
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ຍົກເລີກຮອບ ${shift.date} (${shift.timeRange}) ແລ້ວ — ແຈ້ງເຕືອນໄປຫາຜູ້ດູແລລະບົບ ແລະ ຜູ້ນຳຮອບອາສາ (${leadList}) ແລ້ວ.`
              : `Canceled ${shift.date} (${shift.timeRange}) — notification sent to Admin & Shift Lead (${leadList}).`,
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
            ? `ເພີ່ມແນວຄວາມຄິດກິດຈະກຳໃນວັນທີ ${shift.date} ແລ້ວ.`
            : `Added activity idea to ${shift.date}.`,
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
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#FB5A0A]">
          {copy.schedule.approvalRequiredTag}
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

    const joinLabel = isExemptUser
      ? copy.schedule.joinUnlimited
      : cap.needsAdminApproval
        ? copy.schedule.requestExtraSpot
        : copy.schedule.joinShift;

    const isFollowed = followedShiftIds.includes(shift.id);

    return (
      <div className="flex flex-col items-end gap-1.5">
        {onToggleFollowShift && (
          <button
            type="button"
            onClick={() => onToggleFollowShift(shift.id)}
            className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              isFollowed
                ? 'border-[#FB5A0A]/40 bg-[#FB5A0A]/10 text-[#FB5A0A] hover:bg-[#FB5A0A]/20'
                : 'border-neutral-300 bg-white text-[#111111] hover:bg-[#FCFCFA]'
            }`}
          >
            <Bookmark
              className={`h-3.5 w-3.5 ${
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

        {isLead && (
          <button
            type="button"
            onClick={() => onOpenEditShift(shift)}
            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-2.5 py-1 text-xs font-semibold text-[#FB5A0A] hover:bg-[#FB5A0A]/20 whitespace-nowrap"
          >
            <Edit3 className="h-3.5 w-3.5" />
            {lang === 'lo' ? 'ແກ້ໄຂຮອບ' : 'Edit Shift'}
          </button>
        )}

        {joined ? (
          isPendingAdmin ? (
            <div className="space-y-1.5 text-right">
              <div className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                {copy.schedule.pendingApprovalBadge}
              </div>
              {(!locked || isLead) && (
                <div>
                  <button
                    type="button"
                    onClick={() => handleLeave(shift)}
                    disabled={isBusy}
                    className="min-h-[34px] rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    {lang === 'lo' ? 'ຖອນຄຳຂໍ' : 'Withdraw Request'}
                  </button>
                </div>
              )}
            </div>
          ) : isPendingCancel ? (
            <div className="space-y-1.5 text-right">
              <div className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                {lang === 'lo'
                  ? 'ລໍຖ້າຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳອະນຸມັດຍົກເລີກ'
                  : 'Cancel Pending Lead/Admin Approval'}
              </div>
              <div className="flex flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void handleLeave(shift, { withdrawCancelRequest: true })
                  }
                  disabled={isBusy}
                  className="min-h-[32px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-[#FCFCFA] disabled:opacity-50 whitespace-nowrap"
                >
                  {lang === 'lo' ? 'ຖອນຄຳຂໍຍົກເລີກ' : 'Keep Shift'}
                </button>
                <a
                  href={buildEmergencyLeadWhatsAppLink(
                    shift,
                    currentUser?.fullName,
                    lang,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[32px] inline-flex items-center gap-1 rounded-lg bg-[#FB5A0A]/12 px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-[#FB5A0A]/20 whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#FB5A0A]" />
                  {lang === 'lo' ? 'ສົ່ງຂໍ້ຄວາມຫາຜູ້ນຳ' : 'WhatsApp Lead'}
                </a>
              </div>
            </div>
          ) : withinOneWeek && !isLead ? (
            <div className="space-y-1.5 text-right">
              {locked && (
                <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FB5A0A]">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>{copy.schedule.lockedBadge}</span>
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingCancelShift(shift)}
                  disabled={isBusy}
                  className="min-h-[36px] rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap shrink-0"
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
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-[#FB5A0A]/12 px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-[#FB5A0A]/20 whitespace-nowrap"
                  >
                    <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#FB5A0A]" />
                    {lang === 'lo' ? 'ສົ່ງຂໍ້ຄວາມຫາຜູ້ນຳ' : 'WhatsApp Lead'}
                  </a>
                )}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleLeave(shift)}
              disabled={isBusy}
              className="min-h-[36px] rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {copy.schedule.leaveShift}
            </button>
          )
        ) : locked && !isLead ? (
          <div className="space-y-1 text-right">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[#FB5A0A]">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>{copy.schedule.lockedBadge}</span>
            </div>
            <button
              type="button"
              onClick={() => handleJoin(shift)}
              disabled={isBusy}
              className={`min-h-[36px] inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 ${
                !isExemptUser && cap.needsAdminApproval
                  ? 'border border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#111111] hover:bg-[#FB5A0A]/20'
                  : 'bg-[#FB5A0A] text-white hover:bg-[#E04D05]'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              {joinLabel}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => handleJoin(shift)}
            disabled={isBusy}
            className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 ${
              !isExemptUser && cap.needsAdminApproval
                ? 'border border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#111111] hover:bg-[#FB5A0A]/20'
                : 'bg-[#FB5A0A] text-white hover:bg-[#E04D05]'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            {joinLabel}
          </button>
        )}
      </div>
    );
  };

  const volUnit = lang === 'lo' ? 'ອາສາ' : 'Vol';

  return (
    <div className="space-y-6">
      {/* Header & Category Toggle */}
      <div className="rounded-2xl bg-white border border-neutral-200 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#111111]">{copy.schedule.title}</h1>
            <p className="mt-1 text-sm text-neutral-700">{copy.schedule.subtitle}</p>
            {!isLead && (
              <p className="mt-1 text-xs text-neutral-600">
                {copy.schedule.phoneMaskedHint}
              </p>
            )}
          </div>

          {(isAdmin || isLead) && (
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Export Volunteer Schedule Buttons (Admin Only) */}
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={filteredShifts.length === 0}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {copy.schedule.exportCsvBtn}
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintSchedulePdf}
                    disabled={filteredShifts.length === 0}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5 text-[#FB5A0A]" />
                    {copy.schedule.exportPdfBtn}
                  </button>
                </>
              )}

              {isLead && (
                <button
                  type="button"
                  onClick={onOpenCreateShift}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#111111] px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  {lang === 'lo' ? 'ເພີ່ມຮອບອາສາໃໝ່' : 'Add New Shift'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Category Switcher + Year & Program Cycle Selector */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center rounded-xl bg-neutral-100 p-1 border border-neutral-200">
            <button
              type="button"
              onClick={() => setCategory('activity')}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                category === 'activity'
                  ? 'bg-white text-[#111111] shadow-xs'
                  : 'text-neutral-600 hover:text-[#111111]'
              }`}
            >
              {copy.schedule.activityTab}
            </button>
            <button
              type="button"
              onClick={() => setCategory('registration')}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                category === 'registration'
                  ? 'bg-white text-[#111111] shadow-xs'
                  : 'text-neutral-600 hover:text-[#111111]'
              }`}
            >
              {copy.schedule.registrationTab}
            </button>
            <button
              type="button"
              onClick={() => setCategory('online')}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                category === 'online'
                  ? 'bg-white text-[#111111] shadow-xs'
                  : 'text-neutral-600 hover:text-[#111111]'
              }`}
            >
              {copy.schedule.onlineTab}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={copy.common.yearFilterLabel}
              value={yearFilter}
              onChange={(e) => {
                const v = e.target.value;
                setYearFilter(v === 'ALL' ? 'ALL' : Number(v));
                setCycleFilter('ALL');
              }}
              className="min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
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
              className="min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
            >
              <option value="ALL">{copy.common.allCycles}</option>
              {availableCycles.map((cycle) => (
                <option key={cycle} value={cycle}>
                  {formatCycleLabel(cycle, lang)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={copy.schedule.searchPlaceholder}
              className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white pl-9 pr-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
            />
          </div>

          <select
            aria-label={
              lang === 'lo' ? 'ກັ່ນຕອງຕາມຮູບແບບການເຂົ້າຮ່ວມ' : 'Filter by participation mode'
            }
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'ALL' | ParticipationMode)}
            className="min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
          >
            <option value="ALL">{copy.schedule.filterModeAll}</option>
            <option value="onsite">{copy.schedule.modeOnsite}</option>
            <option value="online">{copy.schedule.modeOnline}</option>
          </select>

          <select
            aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມພາສາ' : 'Filter by language'}
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value as 'ALL' | SpokenLanguages)}
            className="min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
          >
            <option value="ALL">{copy.schedule.filterLangAll}</option>
            <option value="LA">{getSpokenLangLabel('LA', lang)}</option>
            <option value="LA+EN">{getSpokenLangLabel('LA+EN', lang)}</option>
            <option value="EN">{getSpokenLangLabel('EN', lang)}</option>
          </select>

          <select
            aria-label={lang === 'lo' ? 'ກັ່ນຕອງຕາມສະຖານະ' : 'Filter by status'}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ShiftStatus)}
            className="min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
          >
            <option value="ALL">{copy.schedule.filterStatusAll}</option>
            <option value="Pending">{getStatusLabel('Pending', lang)}</option>
            <option value="Complete">{getStatusLabel('Complete', lang)}</option>
            <option value="Not show up">{getStatusLabel('Not show up', lang)}</option>
          </select>
        </div>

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

      {/* Notifications Feed */}
      {currentUser && notifications.length > 0 && (
        <div className="rounded-2xl border border-[#FB5A0A]/30 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#FB5A0A]" />
              <div>
                <h2 className="text-sm font-bold text-[#111111]">
                  {copy.common.notificationsTitle} ({unreadNotificationCount}{' '}
                  {copy.common.unreadSuffix})
                </h2>
                <p className="text-xs text-neutral-600">
                  {lang === 'lo'
                    ? isAdmin
                      ? 'ລາຍການແຈ້ງເຕືອນຜູ້ດູແລລະບົບ: ທຸກການເຂົ້າຮ່ວມ, ການຍົກເລີກ ແລະ ການອັບເດດຮອບ.'
                      : isLead
                        ? 'ລາຍການແຈ້ງເຕືອນຜູ້ນຳອາສາ: ການເຂົ້າຮ່ວມ, ການຍົກເລີກ ແລະ ການອັບເດດສຳລັບຮອບຂອງທ່ານ.'
                        : 'ການອັບເດດຈາກຜູ້ດູແລລະບົບ, ຜູ້ນຳອາສາ ແລະ ຮອບຂອງທ່ານ.'
                    : isAdmin
                      ? 'Admin feed: every volunteer join, cancel & shift update.'
                      : isLead
                        ? 'Volunteer Lead feed: joins, cancellations & updates for your shifts.'
                        : 'Updates from Admin, Volunteer Leader & changes to your shifts.'}
                </p>
              </div>
            </div>
            {unreadNotificationCount > 0 && onMarkNotificationsRead && (
              <button
                type="button"
                onClick={() => onMarkNotificationsRead()}
                className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-[#FCFCFA] px-3 py-1 text-xs font-semibold text-[#111111] hover:bg-neutral-100"
              >
                <CheckCheck className="h-3.5 w-3.5 text-[#FB5A0A]" />
                {copy.common.markAllRead}
              </button>
            )}
          </div>
          <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 max-h-60 overflow-y-auto">
            {notifications.slice(0, 12).map((n) => {
              const isUnread =
                Boolean(currentUser) && !n.readByUserIds.includes(currentUser!.id);
              const badge = getNotificationBadgeMeta(n, lang);
              return (
                <div
                  key={n.id}
                  className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs ${
                    isUnread ? 'bg-[#FB5A0A]/5' : 'bg-white'
                  }`}
                >
                  <div>
                    <span
                      className={`mr-2 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.badgeClass}`}
                    >
                      {badge.label}
                    </span>
                    <span className="font-bold text-[#111111]">
                      {n.summary || n.volunteerName}
                    </span>{' '}
                    <span className="text-neutral-600">
                      {!n.summary ? `(${n.volunteerPhone}) · ` : '· '}
                      {n.shiftDate} ({n.shiftTimeRange}) —{' '}
                      {n.shiftActivities.join(', ')}
                    </span>
                    <span className="ml-2 text-[11px] text-neutral-500">
                      {n.actorName
                        ? `${lang === 'lo' ? 'ຈາກ' : 'From'} ${n.actorName} · `
                        : ''}
                      {lang === 'lo' ? 'ຜູ້ນຳ:' : 'Lead(s):'}{' '}
                      {n.shiftLeaders
                        .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
                        .join(', ') || (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-[11px] text-neutral-500">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                    {isUnread && onMarkNotificationsRead && (
                      <button
                        type="button"
                        onClick={() => onMarkNotificationsRead(n.id)}
                        className="rounded border border-neutral-200 px-2 py-0.5 text-[11px] font-semibold text-[#111111] hover:bg-neutral-100"
                      >
                        {copy.common.markRead}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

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
                      <span className="font-mono-tabular font-semibold text-[#111111]">
                        {shift.date} ({shift.timeRange})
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
        <div className="rounded-2xl border-2 border-[#FB5A0A]/50 bg-[#FB5A0A]/5 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#FB5A0A]" />
              <div>
                <h2 className="text-sm font-bold text-[#111111]">
                  {lang === 'lo'
                    ? `ລາຍການລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ: ອາສາຄົນທີ 6+ (${pendingApprovals.length})`
                    : `Admin Approval Queue: 6th+ Volunteers (${pendingApprovals.length})`}
                </h2>
                <p className="text-xs text-neutral-700">
                  {lang === 'lo'
                    ? 'ອາສາສະໝັກເຫຼົ່ານີ້ໄດ້ຂໍເຂົ້າຮ່ວມຮອບທີ່ມີອາສາທົ່ວໄປຄົບ 5/5 ຄົນແລ້ວ.'
                    : 'These volunteers requested a spot on a shift that already has 5/5 regular volunteers.'}
                </p>
              </div>
            </div>
          </div>
          <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
            {pendingApprovals.map(({ shift, participant }) => (
              <div
                key={`${shift.id}-${participant.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-bold text-[#111111]">
                    {getDisplayName(participant)}
                  </span>{' '}
                  <span className="text-neutral-700">
                    ({getRoleLabel(participant.role, lang)} ·{' '}
                    {getSpokenLangLabel(participant.languages, lang)} ·{' '}
                    {participant.phone})
                  </span>
                  <div className="mt-0.5 text-neutral-600">
                    {lang === 'lo' ? 'ຮອບອາສາ:' : 'Shift:'}{' '}
                    <span className="font-mono-tabular font-semibold text-[#111111]">
                      {shift.date} ({shift.timeRange})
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
      )}

      {/* Registration Day Banner — strictly single language + dynamic date with 4-digit year */}
      {category === 'registration' && (
        <div className="rounded-xl border border-[#FB5A0A]/30 bg-[#FB5A0A]/8 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-[#111111]">
              {registrationBannerDate
                ? `${formatDateWithYear(registrationBannerDate, lang)} (${registrationBannerDate})`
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

      {/* Empty State */}
      {filteredShifts.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-600">
          {lang === 'lo'
            ? 'ບໍ່ພົບຮອບອາສາທີ່ຕົງກັບຕົວກອງທີ່ເລືອກ.'
            : 'No shifts match your selected filters.'}
        </div>
      ) : (
        <>
          {/* Desktop Data Table */}
          <div className="hidden lg:block overflow-x-auto rounded-2xl bg-white border border-neutral-200">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-[#FCFCFA] text-xs font-semibold text-[#111111]">
                  <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colDate}</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colTime}</th>
                  <th className="px-4 py-3.5">{copy.schedule.colActivities}</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colSpeak}</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colRole}</th>
                  <th className="px-4 py-3.5">{copy.schedule.colInfo}</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colStatus}</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colCapacity}</th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">
                    {copy.schedule.colAction}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {filteredShifts.map((shift) => {
                  const cap = getShiftCapacityState(shift);
                  const distinctLangs = Array.from(
                    new Set(shift.participants.map((p) => p.languages)),
                  );
                  const distinctRoles = Array.from(
                    new Set(shift.participants.map((p) => p.role)),
                  );
                  const localizedRoleLabel = getShiftRoleLabelText(shift, lang);
                  const localizedNotes = getShiftNotesText(shift, lang);
                  const timing = getShiftPlanTimingMeta(shift, lang, nowMs);
                  const isHighlighted = highlightedShiftId === shift.id;

                  return (
                    <tr
                      key={shift.id}
                      id={`shift-row-${shift.id}`}
                      className={`align-top transition-colors ${
                        isHighlighted
                          ? 'bg-[#FB5A0A]/10 ring-2 ring-inset ring-[#FB5A0A]'
                          : 'hover:bg-[#FCFCFA]'
                      }`}
                    >
                      <td className="px-4 py-3.5 font-mono-tabular font-semibold text-[#111111] whitespace-nowrap">
                        <div>{shift.date}</div>
                        <div className="mt-0.5 text-[11px] font-sans font-normal text-neutral-600">
                          {formatDateWithYear(shift.date, lang)}
                        </div>
                        {!shift.isPrepWindow && (timing.isTomorrowOnPlan || timing.isUpcoming) && (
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
                      <td className="px-4 py-3.5 font-mono-tabular text-xs text-neutral-700 whitespace-nowrap">
                        <div className="font-semibold text-[#111111]">{shift.timeRange}</div>
                        <div className="text-neutral-600">
                          {getPeriodLabel(shift.period, lang)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 min-w-[240px]">
                        <div className="font-semibold text-[#111111]">
                          {getShiftActivitiesText(shift, lang)}
                        </div>
                        {localizedNotes && (
                          <p className="mt-1 text-xs text-neutral-700 leading-relaxed">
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
                                lang === 'lo'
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
                            {copy.schedule.addIdea}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold text-[#111111] whitespace-nowrap">
                        {distinctLangs.length > 0
                          ? distinctLangs
                              .map((l) => getSpokenLangLabel(l, lang))
                              .join(' / ')
                          : getSpokenLangLabel('LA', lang)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-neutral-700 whitespace-nowrap">
                        <div className="font-semibold text-[#111111]">
                          {localizedRoleLabel ||
                            (distinctRoles.length > 0
                              ? distinctRoles
                                  .map((r) => getRoleLabel(r, lang))
                                  .join(', ')
                              : getRoleLabel('Volunteer', lang))}
                        </div>
                        {localizedRoleLabel && distinctRoles.length > 0 && (
                          <div className="mt-0.5 text-[11px] text-neutral-600">
                            {distinctRoles.map((r) => getRoleLabel(r, lang)).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 min-w-[230px]">
                        <div className="space-y-1.5">
                          {shift.participants.map((p) => {
                            const mode = getParticipantMode(p, shift);
                            const isPending =
                              getParticipantApprovalStatus(p) === 'pending_admin';
                            const modeLabel = getModeLabel(mode, lang);
                            return (
                              <div key={p.id} className="text-xs leading-snug">
                                <span className="font-semibold text-[#111111]">
                                  {getDisplayName(p)}
                                </span>{' '}
                                <span className="text-neutral-600">
                                  ({getRoleLabel(p.role, lang)} ·{' '}
                                  <span
                                    className={
                                      mode === 'online'
                                        ? 'font-semibold text-[#FB5A0A]'
                                        : mode === 'core_team'
                                          ? 'font-semibold text-[#111111]'
                                          : ''
                                    }
                                  >
                                    {modeLabel}
                                  </span>
                                  )
                                </span>
                                {isPending && (
                                  <span className="ml-1.5 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                                    {lang === 'lo'
                                      ? 'ລໍຖ້າອະນຸມັດ'
                                      : 'Pending Admin Approval'}
                                  </span>
                                )}
                                {p.cancelRequest?.status === 'pending_approval' && (
                                  <span className="ml-1.5 inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                                    {lang === 'lo'
                                      ? 'ລໍຖ້າອະນຸມັດຍົກເລີກ'
                                      : 'Cancel Pending Approval'}
                                  </span>
                                )}
                                <div className="font-mono-tabular text-[11px] text-neutral-600">
                                  {p.phone}
                                  {p.email ? ` · ${p.email}` : ''}
                                </div>
                                {p.cancelRequest?.status === 'pending_approval' && (
                                  <div className="mt-1 rounded bg-[#FCFCFA] border border-[#FB5A0A]/30 px-2 py-1 text-[10px] text-[#111111]">
                                    {lang === 'lo' ? 'ເຫດຜົນ:' : 'Reason:'}{' '}
                                    {p.cancelRequest.reason} ·{' '}
                                    {lang === 'lo' ? 'ຜູ້ແທນ:' : 'Cover:'}{' '}
                                    {p.cancelRequest.coverVolunteer}
                                  </div>
                                )}
                                {p.cancelRequest?.status === 'pending_approval' &&
                                  isLead &&
                                  onDecideCancelRequest && (
                                    <div className="mt-1 flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={busyShiftId === shift.id}
                                        onClick={() =>
                                          void handleCancelDecision(shift, p, 'approve')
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
                                          void handleCancelDecision(shift, p, 'decline')
                                        }
                                        className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 hover:bg-rose-100"
                                      >
                                        {copy.common.decline}
                                      </button>
                                    </div>
                                  )}
                                {isPending && isAdmin && onDecideApproval && (
                                  <div className="mt-1 flex items-center gap-1.5">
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
                            );
                          })}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isLead ? (
                          <select
                            aria-label={
                              lang === 'lo'
                                ? `ສະຖານະສຳລັບ ${shift.date}`
                                : `Status for ${shift.date}`
                            }
                            value={shift.status}
                            onChange={(e) =>
                              onUpdateStatus(shift, e.target.value as ShiftStatus)
                            }
                            className="min-h-[34px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-[#111111]"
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
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-mono-tabular text-xs font-bold text-[#111111]">
                          {cap.regularCount}/{cap.standardLimit}{' '}
                          <span className="font-normal text-neutral-600">{volUnit}</span>
                        </div>
                        {cap.unlimitedCount > 0 && (
                          <div className="text-[11px] text-neutral-600">
                            +{cap.unlimitedCount}{' '}
                            {lang === 'lo' ? 'ທີມຫຼັກ (∞)' : 'Lead/Core (∞)'}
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
                      <td className="px-4 py-3.5 text-right">{renderActionCell(shift)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Card List */}
          <div className="grid gap-4 lg:hidden">
            {filteredShifts.map((shift) => {
              const cap = getShiftCapacityState(shift);
              const localizedRoleLabel = getShiftRoleLabelText(shift, lang);
              const localizedNotes = getShiftNotesText(shift, lang);
              const timing = getShiftPlanTimingMeta(shift, lang, nowMs);
              const isHighlighted = highlightedShiftId === shift.id;
              return (
                <div
                  key={shift.id}
                  id={`shift-card-${shift.id}`}
                  className={`rounded-2xl bg-white border p-4 space-y-3 transition-colors ${
                    isHighlighted
                      ? 'border-[#FB5A0A] ring-2 ring-[#FB5A0A]/40 bg-[#FB5A0A]/5'
                      : 'border-neutral-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600">
                        {!shift.isPrepWindow && (timing.isTomorrowOnPlan || timing.isUpcoming) && (
                          timing.isTomorrowOnPlan ? (
                            <span className="inline-flex items-center rounded bg-[#FB5A0A] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                              {timing.badgeLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded border border-[#FB5A0A]/50 bg-[#FB5A0A]/5 px-1.5 py-0.5 text-[10px] font-mono-tabular font-bold text-[#FB5A0A]">
                              <Clock className="h-2.5 w-2.5" />
                              {timing.badgeLabel}
                            </span>
                          )
                        )}
                        <span className="font-mono-tabular font-semibold text-[#111111]">
                          {formatDateWithYear(shift.date, lang)} ({shift.date})
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{shift.timeRange}</span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-[#111111]">
                        {getShiftActivitiesText(shift, lang)}
                      </h3>
                      {localizedRoleLabel && (
                        <p className="mt-1 text-xs font-semibold text-[#FB5A0A]">
                          {lang === 'lo' ? 'ໜ້າທີ່:' : 'Role:'} {localizedRoleLabel}
                        </p>
                      )}
                      {localizedNotes && (
                        <p className="mt-1 text-xs text-neutral-700 leading-relaxed">
                          {localizedNotes}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono-tabular text-sm font-bold text-[#111111]">
                        {cap.regularCount}/{cap.standardLimit} {volUnit}
                      </span>
                      {cap.unlimitedCount > 0 && (
                        <div className="text-[11px] text-neutral-600">
                          +{cap.unlimitedCount}{' '}
                          {lang === 'lo' ? 'ທີມຫຼັກ (∞)' : 'Lead/Core (∞)'}
                        </div>
                      )}
                      {cap.pendingApprovalCount > 0 && (
                        <div className="text-[11px] font-semibold text-[#FB5A0A]">
                          +{cap.pendingApprovalCount}{' '}
                          {lang === 'lo' ? 'ລໍຖ້າອະນຸມັດ' : 'pending Admin'}
                        </div>
                      )}
                      <div>{renderCapacityLabel(shift)}</div>
                    </div>
                  </div>

                  <div className="border-t border-neutral-200 pt-2.5 space-y-1.5 text-xs">
                    {shift.participants.map((p) => {
                      const mode = getParticipantMode(p, shift);
                      const isPending =
                        getParticipantApprovalStatus(p) === 'pending_admin';
                      const modeLabel = getModeLabel(mode, lang);
                      return (
                        <div key={p.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#111111]">
                              {getDisplayName(p)}{' '}
                              <span className="text-neutral-600">
                                ({getRoleLabel(p.role, lang)} · {modeLabel} ·{' '}
                                {getSpokenLangLabel(p.languages, lang)})
                              </span>
                              {isPending && (
                                <span className="ml-1 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                                  {lang === 'lo' ? 'ລໍຖ້າອະນຸມັດ' : 'Pending Admin'}
                                </span>
                              )}
                              {p.cancelRequest?.status === 'pending_approval' && (
                                <span className="ml-1 inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                                  {lang === 'lo' ? 'ລໍຖ້າອະນຸມັດຍົກເລີກ' : 'Cancel Pending'}
                                </span>
                              )}
                            </span>
                            <span className="font-mono-tabular text-neutral-600">
                              {p.phone}
                            </span>
                          </div>
                          {p.cancelRequest?.status === 'pending_approval' && (
                            <div className="rounded bg-[#FCFCFA] border border-[#FB5A0A]/30 px-2 py-1 text-[10px] text-[#111111]">
                              {lang === 'lo' ? 'ເຫດຜົນ:' : 'Reason:'}{' '}
                              {p.cancelRequest.reason} ·{' '}
                              {lang === 'lo' ? 'ຜູ້ແທນ:' : 'Cover:'}{' '}
                              {p.cancelRequest.coverVolunteer}
                            </div>
                          )}
                          {p.cancelRequest?.status === 'pending_approval' &&
                            isLead &&
                            onDecideCancelRequest && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busyShiftId === shift.id}
                                  onClick={() =>
                                    void handleCancelDecision(shift, p, 'approve')
                                  }
                                  className="rounded bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white"
                                >
                                  {lang === 'lo' ? 'ອະນຸມັດຍົກເລີກ' : 'Approve Cancel'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyShiftId === shift.id}
                                  onClick={() =>
                                    void handleCancelDecision(shift, p, 'decline')
                                  }
                                  className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800"
                                >
                                  {copy.common.decline}
                                </button>
                              </div>
                            )}
                          {isPending && isAdmin && onDecideApproval && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyShiftId === shift.id}
                                onClick={() =>
                                  handleApprovalDecision(shift, p, 'approve')
                                }
                                className="rounded bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white"
                              >
                                {copy.common.approve}
                              </button>
                              <button
                                type="button"
                                disabled={busyShiftId === shift.id}
                                onClick={() =>
                                  handleApprovalDecision(shift, p, 'decline')
                                }
                                className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800"
                              >
                                {copy.common.decline}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIdeaShiftId(
                          activeIdeaShiftId === shift.id ? null : shift.id,
                        )
                      }
                      className="min-h-[38px] inline-flex items-center gap-1 text-xs font-medium text-[#FB5A0A]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {copy.schedule.addIdea}
                    </button>
                    <div>{renderActionCell(shift)}</div>
                  </div>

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
                        className="flex-1 min-h-[40px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs text-[#111111]"
                      />
                      <button
                        type="button"
                        onClick={() => handleSubmitIdea(shift)}
                        className="min-h-[40px] rounded-lg bg-[#FB5A0A] hover:bg-[#E04D05] px-3.5 py-1.5 text-xs font-semibold text-white"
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
              <th className="py-2 px-2 font-bold">{copy.schedule.colDate}</th>
              <th className="py-2 px-2 font-bold">{copy.schedule.colTime}</th>
              <th className="py-2 px-2 font-bold">{copy.schedule.colActivities}</th>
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
                <td className="py-2 px-2 font-mono-tabular whitespace-nowrap">
                  <div className="font-semibold">{shift.date}</div>
                  <div className="text-[10px] text-neutral-700">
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
                <td className="py-2 px-2">
                  {shift.leaders
                    .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
                    .join(', ') || '—'}
                </td>
                <td className="py-2 px-2">
                  {shift.participants.length > 0
                    ? shift.participants
                        .map(
                          (p) =>
                            `${getDisplayName(p)} (${getRoleLabel(p.role, lang)}, ${getSpokenLangLabel(p.languages, lang)})`,
                        )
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

      {/* Confirm Before Joining Shift (Strict Single Language) */}
      <ConfirmDialog
        open={Boolean(pendingJoinShift)}
        lang={lang}
        title={
          lang === 'lo'
            ? 'ກະລຸນາຢືນຢັນການມາຮ່ວມກ່ອນເຂົ້າຮ່ວມຮອບອາສາ'
            : 'Important Notice Before Joining Shift'
        }
        description={
          pendingJoinShift
            ? lang === 'lo'
              ? `ກະລຸນາກວດສອບໃຫ້ແນ່ໃຈວ່າທ່ານສາມາດມາຮ່ວມໄດ້ໃນວັນທີ ${formatDateWithYear(pendingJoinShift.date, 'lo')} (${pendingJoinShift.date}, ${pendingJoinShift.timeRange}) ສຳລັບກິດຈະກຳ: ${getShiftActivitiesText(pendingJoinShift, 'lo')}.`
              : `Please make sure you can come on ${formatDateWithYear(pendingJoinShift.date, 'en')} (${pendingJoinShift.date}, ${pendingJoinShift.timeRange}) for ${getShiftActivitiesText(pendingJoinShift, 'en')}.`
            : ''
        }
        details={
          pendingJoinShift
            ? lang === 'lo'
              ? [
                  'ຮອບອາສານີ້ບໍ່ສາມາດຍົກເລີກດ້ວຍຕົນເອງໄດ້ພາຍໃນ 3 ວັນ ຫາ 1 ອາທິດ ກ່ອນວັນທີກຳນົດ.',
                  `ຫາກມີເຫດຈຳເປັນມາບໍ່ໄດ້, ທ່ານຕ້ອງຂໍໃຫ້ອາສາສະໝັກທ່ານອື່ນມາປ່ຽນແທນ ແລະ ແຈ້ງຜູ້ດູແລລະບົບ ຫຼື ຜູ້ນຳຮອບອາສາ (${pendingJoinShift.leaders.map((l) => resolveLeaderDisplayName(l, directoryLeaders)).join(', ') || 'Mailo'}).`,
                  'ເພາະຖ້າທ່ານບໍ່ມາໂດຍບໍ່ມີຄົນແທນ ຈະບໍ່ມີໃຜດຳເນີນກິດຈະກຳໃຫ້ເດັກນ້ອຍ.',
                ]
              : [
                  'You cannot cancel this shift directly 3 days to 1 week before the scheduled date.',
                  `If an urgent issue occurs, you must ask another volunteer to cover your shift and notify Admin or your Shift Lead (${pendingJoinShift.leaders.map((l) => resolveLeaderDisplayName(l, directoryLeaders)).join(', ') || 'Mailo'}).`,
                  'If you do not show up without someone covering, no one will be there to run the activity for the children.',
                ]
            : []
        }
        requireAcknowledgeLabel={
          pendingJoinShift
            ? lang === 'lo'
              ? `ຂ້ອຍຢືນຢັນວ່າສາມາດມາຮ່ວມໄດ້ໃນວັນທີ ${pendingJoinShift.date} ແລະ ຈະຫາອາສາຄົນອື່ນມາແທນຫາກມາບໍ່ໄດ້.`
              : `I confirm I can attend on ${pendingJoinShift.date} and will find another volunteer to cover my shift if I am unable to come.`
            : undefined
        }
        confirmLabel={
          lang === 'lo' ? 'ຢືນຢັນ ແລະ ເຂົ້າຮ່ວມຮອບອາສາ' : 'Confirm & Join Shift'
        }
        cancelLabel={lang === 'lo' ? 'ກັບຄືນ' : 'Go Back'}
        loading={Boolean(pendingJoinShift && busyShiftId === pendingJoinShift.id)}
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

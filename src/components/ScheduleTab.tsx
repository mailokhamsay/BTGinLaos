import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  CheckCheck,
  CheckCircle2,
  Edit3,
  Lock,
  MessageCircle,
  Plus,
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
  getDisplayName,
  getNotificationBadgeMeta,
  getParticipantApprovalStatus,
  getParticipantMode,
  getShiftCapacityState,
  isExemptFromShiftLimit,
  isLeadOrAdminRole,
  isShiftWithin72Hours,
  isShiftWithinOneWeek,
  resolveLeaderDisplayName,
  WHATSAPP_GROUP_INVITE_URL,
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

  const [category, setCategory] = useState<ShiftCategory>('activity');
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

  const filteredShifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shifts.filter((s) => {
      if (s.category !== category) return false;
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
  }, [shifts, category, statusFilter, langFilter, modeFilter, search, directoryLeaders]);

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
          .join(', ') || 'Admin';
      if (pendingAdminApproval) {
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ສົ່ງຄຳຂໍເຂົ້າຮ່ວມກະ ${shift.date} (${shift.timeRange}) ແລ້ວ — ແຈ້ງເຕືອນໄປຫາ Admin ແລະ ຜູ້ນຳກະ (${leadList}) ແລ້ວ (ກຳລັງລໍຖ້າ Admin ອະນຸມັດ).`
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
              ? `ເຂົ້າຮ່ວມກະ ${shift.date} (${shift.timeRange}) ສຳເລັດ — ແຈ້ງເຕືອນໄປຫາ Admin ແລະ ຜູ້ນຳກະ (${leadList}) ແລ້ວ.`
              : `Joined ${shift.date} (${shift.timeRange}) — ${shift.activities.join(', ')}. Notification sent to Admin & Shift Lead (${leadList}).`,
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
        text: err instanceof Error ? err.message : 'Could not join shift.',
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
          decision === 'approve'
            ? `Approved ${getDisplayName(participant)} as an extra volunteer for ${shift.date} (${shift.timeRange}).`
            : `Declined extra spot request for ${getDisplayName(participant)} on ${shift.date}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to process approval.',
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
          decision === 'approve'
            ? `Verified & approved cancellation for ${getDisplayName(participant)} on ${shift.date} (${shift.timeRange}).`
            : `Declined cancellation request for ${getDisplayName(participant)} on ${shift.date}. Volunteer remains scheduled.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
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
      const leadList = shift.leaders.join(', ') || 'Admin';
      if (result && result.withdrewCancelRequest) {
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ຖອນຄຳຂໍຍົກເລີກກະ ${shift.date} (${shift.timeRange}) ແລ້ວ — ທ່ານຍັງຢູ່ໃນກະອາສານີ້.`
              : `Withdrew cancellation request for ${shift.date} (${shift.timeRange}) — you remain on this shift.`,
        });
      } else if (result && result.pendingCancelApproval) {
        setPendingCancelShift(null);
        setFeedback({
          type: 'ok',
          text:
            lang === 'lo'
              ? `ສົ່ງຄຳຂໍຍົກເລີກກະ ${shift.date} (${shift.timeRange}) ແລ້ວ — ລໍຖ້າ Admin ຫຼື ຜູ້ນຳກະ (${leadList}) ກວດສອບຜູ້ປ່ຽນແທນ ແລະ ອະນຸມັດ.`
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
              ? `ຍົກເລີກກະ ${shift.date} (${shift.timeRange}) ແລ້ວ — ແຈ້ງເຕືອນໄປຫາ Admin ແລະ ຜູ້ນຳກະ (${leadList}) ແລ້ວ.`
              : `Canceled ${shift.date} (${shift.timeRange}) — notification sent to Admin & Shift Lead (${leadList}).`,
          shift,
          action: 'canceled',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Cannot cancel shift.',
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
        text: `Added activity idea to ${shift.date}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not add activity idea.',
      });
    } finally {
      setBusyShiftId(null);
    }
  };

  const renderCapacityLabel = (shift: ShiftSlot) => {
    const cap = getShiftCapacityState(shift);
    if (cap.tagKey === 'approvalRequired') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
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
    if (shift.roleLabel?.includes('BtG team')) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F2942]">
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
            ? 'ຍັງວ່າງ / Open'
            : 'Open / ຍັງວ່າງ'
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
                ? 'border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Bookmark
              className={`h-3.5 w-3.5 ${
                isFollowed ? 'fill-orange-600 text-orange-600' : 'text-slate-500'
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
            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800 hover:bg-orange-100 whitespace-nowrap"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit Shift
          </button>
        )}

        {joined ? (
          isPendingAdmin ? (
            <div className="space-y-1.5 text-right">
              <div className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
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
                    Withdraw Request
                  </button>
                </div>
              )}
            </div>
          ) : isPendingCancel ? (
            <div className="space-y-1.5 text-right">
              <div className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                {lang === 'lo'
                  ? 'ລໍຖ້າ Admin/ຜູ້ນຳອະນຸມັດຍົກເລີກ'
                  : 'Cancel Pending Lead/Admin Approval'}
              </div>
              <div className="flex flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void handleLeave(shift, { withdrawCancelRequest: true })
                  }
                  disabled={isBusy}
                  className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  {lang === 'lo' ? 'ຖອນຄຳຂໍ (Keep Shift)' : 'Keep Shift'}
                </button>
                <a
                  href={buildEmergencyLeadWhatsAppLink(shift, currentUser?.fullName)}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[32px] inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-200 whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                  WhatsApp Lead
                </a>
              </div>
            </div>
          ) : withinOneWeek && !isLead ? (
            <div className="space-y-1.5 text-right">
              {locked && (
                <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800">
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
                    href={buildEmergencyLeadWhatsAppLink(shift, currentUser?.fullName)}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-200 whitespace-nowrap"
                  >
                    <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                    WhatsApp Lead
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
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>{copy.schedule.lockedBadge}</span>
            </div>
            <button
              type="button"
              onClick={() => handleJoin(shift)}
              disabled={isBusy}
              className={`min-h-[36px] inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 ${
                !isExemptUser && cap.needsAdminApproval
                  ? 'border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                  : 'bg-orange-700 text-white hover:bg-orange-800'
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
                ? 'border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                : 'bg-orange-700 text-white hover:bg-orange-800'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            {joinLabel}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Category Toggle */}
      <div className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#0F2942]">{copy.schedule.title}</h1>
            <p className="mt-1 text-sm text-slate-600">{copy.schedule.subtitle}</p>
            {!isLead && (
              <p className="mt-1 text-xs text-slate-500">
                {copy.schedule.phoneMaskedHint}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isLead && (
              <button
                type="button"
                onClick={onOpenCreateShift}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Add New Shift
              </button>
            )}

            <div className="inline-flex flex-wrap items-center rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setCategory('activity')}
                className={`min-h-[40px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  category === 'activity'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {copy.schedule.activityTab}
              </button>
              <button
                type="button"
                onClick={() => setCategory('registration')}
                className={`min-h-[40px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  category === 'registration'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {copy.schedule.registrationTab}
              </button>
              <button
                type="button"
                onClick={() => setCategory('online')}
                className={`min-h-[40px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  category === 'online'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {copy.schedule.onlineTab}
              </button>
            </div>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={copy.schedule.searchPlaceholder}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-[#0F2942] focus:border-orange-600 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by participation mode"
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'ALL' | ParticipationMode)}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
          >
            <option value="ALL">{copy.schedule.filterModeAll}</option>
            <option value="onsite">{copy.schedule.modeOnsite}</option>
            <option value="online">{copy.schedule.modeOnline}</option>
          </select>

          <select
            aria-label="Filter by language"
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value as 'ALL' | SpokenLanguages)}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
          >
            <option value="ALL">{copy.schedule.filterLangAll}</option>
            <option value="LA">LA Only</option>
            <option value="LA+EN">LA+EN Bilingual</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ShiftStatus)}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2942]"
          >
            <option value="ALL">{copy.schedule.filterStatusAll}</option>
            <option value="Pending">Pending (ລໍຖ້າ)</option>
            <option value="Complete">Complete (ສຳເລັດ)</option>
            <option value="Not show up">Not show up (ບໍ່ໄດ້ມາ)</option>
          </select>
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-sm space-y-2.5 ${
              feedback.type === 'ok'
                ? 'border-orange-200 bg-orange-50 text-orange-950'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'ok' ? (
                <Bell className="h-4 w-4 shrink-0 text-orange-700" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>

            {feedback.type === 'ok' &&
              feedback.shift &&
              feedback.action &&
              currentUser && (() => {
                const { adminLink, leadLinks } =
                  buildShiftLeadAndAdminWhatsAppLinks(
                    feedback.shift,
                    getDisplayName(currentUser),
                    feedback.action,
                    Boolean(feedback.pendingAdminApproval),
                  );
                return (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <span className="text-xs font-medium text-orange-900">
                      WhatsApp Alert:
                    </span>
                    <a
                      href={adminLink.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-orange-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-orange-800"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Notify {adminLink.name}
                    </a>
                    {leadLinks.map((lead) => (
                      <a
                        key={lead.name}
                        href={lead.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#0F2942] hover:bg-orange-100"
                      >
                        <MessageCircle className="h-3.5 w-3.5 text-orange-700" />
                        Notify Shift Lead: {lead.name}
                      </a>
                    ))}
                  </div>
                );
              })()}
          </div>
        )}
      </div>

      {currentUser && notifications.length > 0 && (
        <div className="rounded-2xl border border-orange-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-orange-700" />
              <div>
                <h2 className="text-sm font-bold text-[#0F2942]">
                  Notifications ({unreadNotificationCount} unread)
                </h2>
                <p className="text-xs text-slate-500">
                  {isAdmin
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
                className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-[#0F2942] hover:bg-slate-100"
              >
                <CheckCheck className="h-3.5 w-3.5 text-orange-700" />
                Mark all read
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 max-h-60 overflow-y-auto">
            {notifications.slice(0, 12).map((n) => {
              const isUnread =
                Boolean(currentUser) &&
                !n.readByUserIds.includes(currentUser!.id);
              const badge = getNotificationBadgeMeta(n);
              return (
                <div
                  key={n.id}
                  className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs ${
                    isUnread ? 'bg-orange-50/50' : 'bg-white'
                  }`}
                >
                  <div>
                    <span
                      className={`mr-2 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.badgeClass}`}
                    >
                      {badge.label}
                    </span>
                    <span className="font-bold text-[#0F2942]">
                      {n.summary || n.volunteerName}
                    </span>{' '}
                    <span className="text-slate-500">
                      {!n.summary ? `(${n.volunteerPhone}) · ` : '· '}
                      {n.shiftDate} ({n.shiftTimeRange}) —{' '}
                      {n.shiftActivities.join(', ')}
                    </span>
                    <span className="ml-2 text-[11px] text-slate-400">
                      {n.actorName ? `From ${n.actorName} · ` : ''}
                      Lead(s):{' '}
                      {n.shiftLeaders
                        .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
                        .join(', ') || 'Admin'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-[11px] text-slate-400">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                    {isUnread && onMarkNotificationsRead && (
                      <button
                        type="button"
                        onClick={() => onMarkNotificationsRead(n.id)}
                        className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-100"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {isLead && pendingCancelRequests.length > 0 && (
        <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/60 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-rose-800" />
              <div>
                <h2 className="text-sm font-bold text-[#0F2942]">
                  {lang === 'lo'
                    ? `ຄຳຂໍຍົກເລີກກະ (< 1 ອາທິດ) — ລໍຖ້າ Admin / ຜູ້ນຳອາສາກວດສອບ (${pendingCancelRequests.length})`
                    : `Cancellation Verification Queue (< 1 Week) (${pendingCancelRequests.length})`}
                </h2>
                <p className="text-xs text-slate-600">
                  {lang === 'lo'
                    ? 'Admin ຫຼື ຜູ້ນຳອາສາຕ້ອງກວດສອບເຫດຜົນ ແລະ ຢືນຢັນວ່າມີຄົນປ່ຽນແທນກ່ອນອະນຸມັດ.'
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
                      <span className="font-bold text-[#0F2942]">
                        {getDisplayName(participant)}
                      </span>{' '}
                      <span className="text-slate-600">
                        ({participant.role} · {participant.languages} · {participant.phone})
                      </span>
                    </div>
                    <div className="text-slate-600">
                      Shift:{' '}
                      <span className="font-mono-tabular font-semibold text-[#0F2942]">
                        {shift.date} ({shift.timeRange})
                      </span>{' '}
                      — {shift.activities.join(', ')} ·{' '}
                      <span className="font-semibold text-orange-800">
                        {shiftCap.regularCount}/{shiftCap.standardLimit} Vol
                      </span>
                    </div>
                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-slate-800">
                      <span className="font-semibold text-[#0F2942]">Reason:</span>{' '}
                      {participant.cancelRequest?.reason}
                      <span className="mx-1.5 text-slate-300">|</span>
                      <span className="font-semibold text-[#0F2942]">Cover:</span>{' '}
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
                      Verify &amp; Approve Cancel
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
                      Decline
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {isAdmin && pendingApprovals.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-amber-800" />
              <div>
                <h2 className="text-sm font-bold text-[#0F2942]">
                  Admin Approval Queue: 6th+ Volunteers ({pendingApprovals.length})
                </h2>
                <p className="text-xs text-slate-600">
                  These volunteers requested a spot on a shift that already has 5/5 regular volunteers.
                </p>
              </div>
            </div>
          </div>
          <div className="divide-y divide-amber-200/70 rounded-xl border border-amber-200 bg-white">
            {pendingApprovals.map(({ shift, participant }) => (
              <div
                key={`${shift.id}-${participant.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-bold text-[#0F2942]">
                    {getDisplayName(participant)}
                  </span>{' '}
                  <span className="text-slate-600">
                    ({participant.role} · {participant.languages} · {participant.phone})
                  </span>
                  <div className="mt-0.5 text-slate-500">
                    Shift: <span className="font-mono-tabular font-semibold text-[#0F2942]">{shift.date} ({shift.timeRange})</span> — {shift.activities.join(', ')}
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
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyShiftId === shift.id}
                    onClick={() => handleApprovalDecision(shift, participant, 'decline')}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {category === 'registration' && (
        <div className="rounded-xl border border-orange-200 bg-orange-50/70 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-[#0F2942]">
              ວັນອາທິດ / Sunday · 10 ມັງກອນ / January 2027
            </p>
            <p className="text-xs text-slate-600">
              {lang === 'lo'
                ? 'ຕາຕະລາງມື້ລົງທະບຽນ: 07:30 ປະຊຸມຊີ້ແຈງທີມ BtG · 08:00–12:00 (ຮອບເຊົ້າ) · 13:00–16:00 (ຮອບບ່າຍ)'
                : 'Registration Day Schedule: 07:30 BtG Team Briefing · 08:00–12:00 Morning Shift · 13:00–16:00 Afternoon Shift'}
            </p>
          </div>
          <span className="inline-flex items-center rounded-full border border-orange-300 bg-white px-3 py-1 text-xs font-semibold text-orange-800">
            Mahosot Hospital · Registration Day
          </span>
        </div>
      )}

      {/* Desktop Data Table mirroring Google Sheet Structure */}
      <div className="hidden lg:block overflow-x-auto rounded-2xl bg-white border border-slate-200">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colDate}</th>
              <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colTime}</th>
              <th className="px-4 py-3.5">{copy.schedule.colActivities}</th>
              <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colSpeak}</th>
              <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colRole}</th>
              <th className="px-4 py-3.5">{copy.schedule.colInfo}</th>
              <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colStatus}</th>
              <th className="px-4 py-3.5 whitespace-nowrap">{copy.schedule.colCapacity}</th>
              <th className="px-4 py-3.5 text-right whitespace-nowrap">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredShifts.map((shift) => {
              const cap = getShiftCapacityState(shift);
              const distinctLangs = Array.from(
                new Set(shift.participants.map((p) => p.languages)),
              );
              const distinctRoles = Array.from(
                new Set(shift.participants.map((p) => p.role)),
              );
              return (
                <tr key={shift.id} className="align-top hover:bg-orange-50/30">
                  <td className="px-4 py-3.5 font-mono-tabular font-semibold text-[#0F2942] whitespace-nowrap">
                    {shift.date}
                    {shift.isPrepWindow && (
                      <div className="mt-0.5 text-[11px] font-sans font-medium text-amber-800">
                        72h Prep Window
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                    <div>{shift.timeRange}</div>
                    <div className="text-slate-400">{shift.period}</div>
                  </td>
                  <td className="px-4 py-3.5 min-w-[240px]">
                    <div className="font-semibold text-[#0F2942]">
                      {shift.activities.join(', ')}
                    </div>
                    <div className="text-xs text-slate-500">{shift.activitiesLo}</div>
                    {shift.notes && (
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                        {shift.notes}
                      </p>
                    )}

                    {shift.activityIdeas.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs text-orange-800">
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
                          placeholder="Type activity idea..."
                          className="w-full min-h-[32px] rounded-md border border-slate-300 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleSubmitIdea(shift)}
                          className="min-h-[32px] rounded-md bg-orange-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-orange-800 whitespace-nowrap"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveIdeaShiftId(shift.id)}
                        className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-orange-700 hover:text-orange-900"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {copy.schedule.addIdea}
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-xs font-semibold text-[#0F2942] whitespace-nowrap">
                    {distinctLangs.join(' / ') || 'LA'}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                    <div className="font-semibold text-[#0F2942]">
                      {shift.roleLabel ||
                        (shift.category === 'registration'
                          ? 'ອາສາສະໝັກ / Volunteer'
                          : distinctRoles.join(', ') || 'ອາສາສະໝັກ / Volunteer')}
                    </div>
                    {shift.roleLabel && distinctRoles.length > 0 && (
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {distinctRoles.join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 min-w-[230px]">
                    <div className="space-y-1.5">
                      {shift.participants.map((p) => {
                        const mode = getParticipantMode(p, shift);
                        const isPending =
                          getParticipantApprovalStatus(p) === 'pending_admin';
                        const modeLabel =
                          mode === 'online'
                            ? 'Online'
                            : mode === 'core_team'
                              ? 'BTG Core Team'
                              : 'On-Site';
                        return (
                          <div key={p.id} className="text-xs leading-snug">
                            <span className="font-semibold text-[#0F2942]">
                              {getDisplayName(p)}
                            </span>{' '}
                            <span className="text-slate-500">
                              ({p.role} ·{' '}
                              <span
                                className={
                                  mode === 'online'
                                    ? 'font-semibold text-orange-700'
                                    : mode === 'core_team'
                                      ? 'font-semibold text-[#0F2942]'
                                      : ''
                                }
                              >
                                {modeLabel}
                              </span>
                              )
                            </span>
                            {isPending && (
                              <span className="ml-1.5 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                Pending Admin Approval
                              </span>
                            )}
                            {p.cancelRequest?.status === 'pending_approval' && (
                              <span className="ml-1.5 inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                                Cancel Pending Approval
                              </span>
                            )}
                            <div className="font-mono-tabular text-[11px] text-slate-500">
                              {p.phone}
                              {p.email ? ` · ${p.email}` : ''}
                            </div>
                            {p.cancelRequest?.status === 'pending_approval' && (
                              <div className="mt-1 rounded bg-amber-50 border border-amber-200 px-2 py-1 text-[10px] text-slate-700">
                                Reason: {p.cancelRequest.reason} · Cover:{' '}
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
                                    Approve Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyShiftId === shift.id}
                                    onClick={() =>
                                      void handleCancelDecision(shift, p, 'decline')
                                    }
                                    className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 hover:bg-rose-100"
                                  >
                                    Decline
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
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busyShiftId === shift.id}
                                  onClick={() =>
                                    handleApprovalDecision(shift, p, 'decline')
                                  }
                                  className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 hover:bg-rose-100"
                                >
                                  Decline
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
                        aria-label={`Status for ${shift.date}`}
                        value={shift.status}
                        onChange={(e) =>
                          onUpdateStatus(shift, e.target.value as ShiftStatus)
                        }
                        className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#0F2942]"
                      >
                        <option value="Pending">Pending (ລໍຖ້າ)</option>
                        <option value="Complete">Complete (ສຳເລັດ)</option>
                        <option value="Not show up">Not show up (ບໍ່ໄດ້ມາ)</option>
                      </select>
                    ) : (
                      <span
                        className={`text-xs font-semibold ${
                          shift.status === 'Complete'
                            ? 'text-emerald-800'
                            : shift.status === 'Not show up'
                              ? 'text-rose-700'
                              : 'text-amber-800'
                        }`}
                      >
                        {shift.status}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="font-mono-tabular text-xs font-bold text-[#0F2942]">
                      {cap.regularCount}/{cap.standardLimit}{' '}
                      <span className="font-normal text-slate-500">Vol</span>
                    </div>
                    {cap.unlimitedCount > 0 && (
                      <div className="text-[11px] text-slate-600">
                        +{cap.unlimitedCount} Lead/Core (∞)
                      </div>
                    )}
                    {cap.pendingApprovalCount > 0 && (
                      <div className="text-[11px] font-semibold text-amber-800">
                        +{cap.pendingApprovalCount} pending Admin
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
          return (
            <div
              key={shift.id}
              className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono-tabular font-semibold text-[#0F2942]">
                      {shift.date}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{shift.timeRange}</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-[#0F2942]">
                    {shift.activities.join(', ')}
                  </h3>
                  <p className="text-xs text-slate-500">{shift.activitiesLo}</p>
                  {shift.roleLabel && (
                    <p className="mt-1 text-xs font-semibold text-orange-800">
                      Role: {shift.roleLabel}
                    </p>
                  )}
                  {shift.notes && (
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      {shift.notes}
                    </p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono-tabular text-sm font-bold text-[#0F2942]">
                    {cap.regularCount}/{cap.standardLimit} Vol
                  </span>
                  {cap.unlimitedCount > 0 && (
                    <div className="text-[11px] text-slate-500">
                      +{cap.unlimitedCount} Lead/Core (∞)
                    </div>
                  )}
                  {cap.pendingApprovalCount > 0 && (
                    <div className="text-[11px] font-semibold text-amber-800">
                      +{cap.pendingApprovalCount} pending Admin
                    </div>
                  )}
                  <div>{renderCapacityLabel(shift)}</div>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-2.5 space-y-1.5 text-xs">
                {shift.participants.map((p) => {
                  const mode = getParticipantMode(p, shift);
                  const isPending =
                    getParticipantApprovalStatus(p) === 'pending_admin';
                  const modeLabel =
                    mode === 'online'
                      ? 'Online'
                      : mode === 'core_team'
                        ? 'BTG Core Team'
                        : 'On-Site';
                  return (
                    <div key={p.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#0F2942]">
                          {getDisplayName(p)}{' '}
                          <span className="text-slate-500">
                            ({p.role} · {modeLabel} · {p.languages})
                          </span>
                          {isPending && (
                            <span className="ml-1 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              Pending Admin
                            </span>
                          )}
                          {p.cancelRequest?.status === 'pending_approval' && (
                            <span className="ml-1 inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                              Cancel Pending
                            </span>
                          )}
                        </span>
                        <span className="font-mono-tabular text-slate-500">
                          {p.phone}
                        </span>
                      </div>
                      {p.cancelRequest?.status === 'pending_approval' && (
                        <div className="rounded bg-amber-50 border border-amber-200 px-2 py-1 text-[10px] text-slate-700">
                          Reason: {p.cancelRequest.reason} · Cover:{' '}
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
                              Approve Cancel
                            </button>
                            <button
                              type="button"
                              disabled={busyShiftId === shift.id}
                              onClick={() =>
                                void handleCancelDecision(shift, p, 'decline')
                              }
                              className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800"
                            >
                              Decline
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
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyShiftId === shift.id}
                            onClick={() =>
                              handleApprovalDecision(shift, p, 'decline')
                            }
                            className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800"
                          >
                            Decline
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() =>
                    setActiveIdeaShiftId(
                      activeIdeaShiftId === shift.id ? null : shift.id,
                    )
                  }
                  className="min-h-[38px] inline-flex items-center gap-1 text-xs font-medium text-orange-700"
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
                    placeholder="Suggest an activity idea..."
                    className="flex-1 min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleSubmitIdea(shift)}
                    className="min-h-[40px] rounded-lg bg-orange-700 px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(pendingJoinShift)}
        title={
          lang === 'lo'
            ? 'ກະລຸນາຢືນຢັນການມາຮ່ວມກ່ອນເພີ່ມກະອາສາ'
            : 'Important Notice Before Joining Shift'
        }
        description={
          pendingJoinShift
            ? lang === 'lo'
              ? `ກະລຸນາກວດສອບໃຫ້ແນ່ໃຈວ່າທ່ານສາມາດມາຮ່ວມໄດ້ໃນວັນທີ ${pendingJoinShift.date} (${pendingJoinShift.timeRange}) ສຳລັບກິດຈະກຳ: ${pendingJoinShift.activities.join(', ')}.`
              : `Please make sure you can come on ${pendingJoinShift.date} (${pendingJoinShift.timeRange}) for ${pendingJoinShift.activities.join(', ')}.`
            : ''
        }
        details={
          pendingJoinShift
            ? lang === 'lo'
              ? [
                  'ກະອາສານີ້ບໍ່ສາມາດຍົກເລີກໄດ້ພາຍໃນ 3 ວັນ ຫາ 1 ອາທິດ ກ່ອນວັນທີກຳນົດ.',
                  `ຫາກມີເຫດຈຳເປັນມາບໍ່ໄດ້, ທ່ານຕ້ອງຂໍໃຫ້ຄົນອື່ນ ຫຼື ອາສາສະໝັກທ່ານອື່ນມາປ່ຽນແທນກະຂອງທ່ານ ແລະ ແຈ້ງ Admin / ຜູ້ນຳກະ (${pendingJoinShift.leaders.join(', ') || 'Mailo'}).`,
                  'ເພາະຖ້າທ່ານບໍ່ມາໂດຍບໍ່ມີຄົນແທນ ຈະບໍ່ມີໃຜດຳເນີນກິດຈະກຳໃຫ້ເດັກນ້ອຍ.',
                  'Cannot cancel 3 days to 1 week before the date. You must ask another volunteer to cover your shift if you cannot attend.',
                ]
              : [
                  'You cannot cancel this shift 3 days to 1 week before the scheduled date.',
                  `If an urgent issue occurs, you must ask someone or another volunteer to cover your shift and notify Admin / Shift Lead (${pendingJoinShift.leaders.join(', ') || 'Mailo'}).`,
                  'If you do not show up without someone covering, no one will be there to run the activity for the children.',
                  'ກະລຸນາແນ່ໃຈວ່າທ່ານສາມາດມາຕາມວັນທີໄດ້ — ບໍ່ສາມາດຍົກເລີກກ່ອນມື້ງານ 3 ວັນ ຫາ 1 ອາທິດ; ຫາກມາບໍ່ໄດ້ຕ້ອງຫາອາສາຄົນອື່ນມາປ່ຽນແທນ.',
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
          lang === 'lo' ? 'ຢືນຢັນ ແລະ ເຂົ້າຮ່ວມກະ' : 'Confirm & Join Shift'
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

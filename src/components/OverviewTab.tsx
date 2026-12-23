import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  CertificateVerificationRecord,
  LeaderContact,
  ShiftSlot,
  ShiftStatus,
  UILanguage,
  VolunteerUser,
} from '../types/volunteer.ts';
import { UI_COPY } from '../data/translations.ts';
import {
  aggregateVolunteerCertificates,
  formatCycleLabel,
  formatDateWithYear,
  getAvailableCycles,
  getAvailableYears,
  getDisplayName,
  getParticipantApprovalStatus,
  getPlannedScheduleShifts,
  getRoleLabel,
  getShiftActivitiesText,
  getShiftCapacityState,
  getShiftCycleKey,
  getShiftPlanTimingMeta,
  getShiftStartTimestamp,
  getShiftYear,
  getStatusLabel,
  isLeadOrAdminRole,
  isShiftWithin72Hours,
  resolveLeaderDisplayName,
  sortShiftParticipants,
} from '../utils/shiftHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface OverviewTabProps {
  lang: UILanguage;
  shifts: ShiftSlot[];
  certificateRecords?: CertificateVerificationRecord[];
  currentUser: VolunteerUser | null;
  directoryLeaders?: LeaderContact[];
  followedShiftIds?: string[];
  onToggleFollowShift?: (shiftId: string) => void;
  onNavigateTab: (tab: 'schedule' | 'guidelines' | 'support' | 'account') => void;
  onOpenShiftInSchedule?: (shift: ShiftSlot) => void;
  onUpdateShiftStatus: (shift: ShiftSlot, nextStatus: ShiftStatus) => Promise<void>;
  onEditShift?: (shift: ShiftSlot) => void;
  onOpenCreateCalendarShift?: (defaultDate?: string, isPrepWindow?: boolean) => void;
  onDeleteCalendarShift?: (shift: ShiftSlot) => Promise<void>;
  onRemoveCalendarDate?: (date: string, scope: 'project' | 'prep') => Promise<void>;
}

const HERO_PHOTOS = [
  {
    src: './assets/aistudio/DSC06318_8d707207.jpg',
    altEn:
      'Bridge the Gap volunteers and families coloring together on Registration Day at Mahosot Hospital',
    altLo: 'ອາສາສະໝັກ Bridge the Gap ແລະ ຄອບຄົວແຕ້ມຮູບຮ່ວມກັນໃນມື້ລົງທະບຽນ ຢູ່ໂຮງໝໍມະໂຫສົດ',
    positionClass: 'object-[50%_58%]',
  },
  {
    src: './assets/aistudio/Btg26-11_4477c8df.jpg',
    altEn:
      'Volunteer and child coloring together on the play mat at Mahosot Hospital Zone A',
    altLo: 'ອາສາສະໝັກ ແລະ ເດັກນ້ອຍແຕ້ມຮູບຮ່ວມກັນຢູ່ເສື່ອຫຼິ້ນ ໂຊນ A ໂຮງໝໍມະໂຫສົດ',
    positionClass: 'object-[50%_45%]',
  },
  {
    src: './assets/aistudio/WhatsApp_Image_2025-01-20_at_14.48.47_2f0690d2.jpeg',
    altEn:
      'Smiling Bridge the Gap volunteers and children doing origami together in the Mahosot Hospital ward',
    altLo: 'ອາສາສະໝັກ Bridge the Gap ແລະ ເດັກນ້ອຍພັບເຈ້ຍຮ່ວມກັນໃນຕຶກຜ່າຕັດໂຮງໝໍມະໂຫສົດ',
    positionClass: 'object-[50%_30%]',
  },
  {
    src: './assets/aistudio/Btg26-5_d5fdad95.jpg',
    altEn: 'Child coloring happily on the woven play mat at Mahosot Hospital Zone A',
    altLo: 'ເດັກນ້ອຍແຕ້ມຮູບຢ່າງມີຄວາມສຸກຢູ່ໂຊນ A ໂຮງໝໍມະໂຫສົດ',
    positionClass: 'object-[50%_42%]',
  },
  {
    src: './assets/aistudio/Btg26-8_068e6a6f.jpg',
    altEn:
      'Bridge the Gap volunteers playing building blocks and reading with pediatric patients at Mahosot Hospital',
    altLo: 'ອາສາສະໝັກ Bridge the Gap ຫຼິ້ນບລັອກ ແລະ ອ່ານປຶ້ມກັບເດັກນ້ອຍຢູ່ໂຮງໝໍມະໂຫສົດ',
    positionClass: 'object-[50%_40%]',
  },
];

export const OverviewTab: React.FC<OverviewTabProps> = ({
  lang,
  shifts,
  certificateRecords = [],
  currentUser,
  directoryLeaders = [],
  followedShiftIds = [],
  onToggleFollowShift,
  onNavigateTab,
  onOpenShiftInSchedule,
  onUpdateShiftStatus,
  onEditShift,
  onOpenCreateCalendarShift,
  onDeleteCalendarShift,
  onRemoveCalendarDate,
}) => {
  const copy = UI_COPY[lang];
  const isLead = isLeadOrAdminRole(currentUser?.preferredRole);
  const isAdmin = currentUser?.preferredRole === 'Admin';
  const [heroPhotoIdx, setHeroPhotoIdx] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setHeroPhotoIdx((prev) => (prev + 1) % HERO_PHOTOS.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, []);

  // Multi-year & Program Cycle selectors (collapsible hide/view)
  const [showFilterBar, setShowFilterBar] = useState(false);
  const availableYears = useMemo(() => getAvailableYears(shifts), [shifts]);
  const [yearFilter, setYearFilter] = useState<'ALL' | number>('ALL');
  const availableCycles = useMemo(
    () =>
      getAvailableCycles(
        yearFilter === 'ALL'
          ? shifts
          : shifts.filter((s) => getShiftYear(s) === yearFilter),
      ),
    [shifts, yearFilter],
  );
  const [cycleFilter, setCycleFilter] = useState<'ALL' | string>('ALL');

  useEffect(() => {
    if (!isAdmin) {
      setShowFilterBar(false);
      setYearFilter('ALL');
      setCycleFilter('ALL');
    }
  }, [isAdmin]);

  const scopedShifts = useMemo(() => {
    return shifts.filter((s) => {
      if (yearFilter !== 'ALL' && getShiftYear(s) !== yearFilter) return false;
      if (cycleFilter !== 'ALL' && getShiftCycleKey(s) !== cycleFilter) return false;
      return true;
    });
  }, [shifts, yearFilter, cycleFilter]);

  const [calendarScope, setCalendarScope] = useState<'week' | 'prep' | 'project'>('week');
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    setWeekOffset(0);
  }, [yearFilter, cycleFilter]);
  const [showCalendarShiftList, setShowCalendarShiftList] = useState(false);
  const [draggedShiftId, setDraggedShiftId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [pendingDeleteShift, setPendingDeleteShift] = useState<ShiftSlot | null>(null);
  const [pendingRemoveDate, setPendingRemoveDate] = useState<{
    date: string;
    shiftCount: number;
    scope: 'project' | 'prep';
  } | null>(null);

  const activityShifts = useMemo(
    () => scopedShifts.filter((s) => s.category === 'activity'),
    [scopedShifts],
  );

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const tick = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60 * 1000);
    return () => window.clearInterval(tick);
  }, []);

  const { todayLaos, tomorrowLaos } = useMemo(() => {
    const toLaosDate = (daysOffset: number) =>
      new Date(
        nowMs + 7 * 60 * 60 * 1000 + daysOffset * 24 * 60 * 60 * 1000,
      )
        .toISOString()
        .slice(0, 10);
    return {
      todayLaos: toLaosDate(0),
      tomorrowLaos: toLaosDate(1),
    };
  }, [nowMs]);

  const nextImmediateShifts = useMemo(() => {
    // Only use real planned/scheduled mission shifts (exclude synthetic prep-window demos)
    const plannedShifts = getPlannedScheduleShifts(scopedShifts);
    const pool = plannedShifts.length > 0 ? plannedShifts : activityShifts;
    const sorted = [...pool].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    const upcoming = sorted.filter(
      (s) => getShiftStartTimestamp(s) > nowMs || s.date >= todayLaos,
    );
    return (upcoming.length > 0 ? upcoming : sorted).slice(0, 1);
  }, [scopedShifts, activityShifts, todayLaos, nowMs]);

  const myUpcomingShifts = useMemo(() => {
    if (!currentUser) return [];
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const userNameLower = currentUser.fullName.trim().toLowerCase();
    const userFirstLower = userNameLower.split(/\s+/)[0] || '';
    const userNickLower = currentUser.nickname?.trim().toLowerCase() || '';

    const matched = scopedShifts
      .map((shift) => {
        const myParticipant = shift.participants.find(
          (p) =>
            p.volunteerId === currentUser.id ||
            (userDigits.length >= 7 && p.phone.replace(/\D/g, '') === userDigits),
        );
        const isAssignedLead =
          isLead &&
          !shift.isPrepWindow &&
          shift.leaders.some((l) => {
            const lLower = l.trim().toLowerCase();
            return (
              lLower === userNameLower ||
              (userNickLower.length >= 2 && lLower === userNickLower) ||
              (userFirstLower.length >= 2 && lLower === userFirstLower)
            );
          });
        if (!myParticipant && !isAssignedLead) return null;
        return { shift, myParticipant, isAssignedLead };
      })
      .filter(
        (
          item,
        ): item is {
          shift: ShiftSlot;
          myParticipant: ShiftSlot['participants'][number] | undefined;
          isAssignedLead: boolean;
        } => Boolean(item),
      )
      .sort((a, b) =>
        `${a.shift.date} ${a.shift.startTime}`.localeCompare(
          `${b.shift.date} ${b.shift.startTime}`,
        ),
      );

    const upcoming = matched.filter(
      (m) => getShiftStartTimestamp(m.shift) > nowMs || m.shift.date >= todayLaos,
    );
    return upcoming.length > 0 ? upcoming : matched;
  }, [scopedShifts, currentUser, isLead, todayLaos, nowMs]);

  const followingShiftItems = useMemo(() => {
    const myIds = new Set(myUpcomingShifts.map((m) => m.shift.id));
    const heroNextIds = new Set(nextImmediateShifts.map((s) => s.id));
    const followedSet = new Set(followedShiftIds);

    // Keep explicitly followed shifts, and for "Next Shifts" use only real planned schedule shifts
    const plannedPool = getPlannedScheduleShifts(scopedShifts);
    const basePool = plannedPool.length > 0 ? plannedPool : scopedShifts;

    const allSorted = [...scopedShifts].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    const explicitlyFollowed = allSorted.filter(
      (s) =>
        followedSet.has(s.id) &&
        !heroNextIds.has(s.id) &&
        (getShiftStartTimestamp(s) > nowMs || s.date >= todayLaos),
    );

    const plannedSorted = [...basePool].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    const upcomingPlanned = plannedSorted.filter(
      (s) => getShiftStartTimestamp(s) > nowMs || s.date >= todayLaos,
    );
    const nextPool = upcomingPlanned.length > 0 ? upcomingPlanned : plannedSorted;

    const afterAnchorDate =
      myUpcomingShifts[0]?.shift.date && myUpcomingShifts[0].shift.date >= todayLaos
        ? myUpcomingShifts[0].shift.date
        : todayLaos;
    const nextFollowing = nextPool.filter(
      (s) =>
        !myIds.has(s.id) &&
        !heroNextIds.has(s.id) &&
        !followedSet.has(s.id) &&
        s.date >= afterAnchorDate,
    );

    const combined = [...explicitlyFollowed, ...nextFollowing];
    return combined.slice(0, 4).map((shift) => ({
      shift,
      isFollowed: followedSet.has(shift.id),
    }));
  }, [scopedShifts, myUpcomingShifts, nextImmediateShifts, followedShiftIds, todayLaos, nowMs]);

  const totalStats = useMemo(() => {
    let filled = 0;
    let needed = 0;
    for (const s of scopedShifts) {
      const cap = getShiftCapacityState(s);
      filled += cap.totalActiveCount;
      needed += Math.max(0, cap.standardLimit - cap.regularCount);
    }
    const eligibleCertificates = aggregateVolunteerCertificates(
      scopedShifts,
      certificateRecords,
      yearFilter === 'ALL' ? undefined : yearFilter,
    ).filter((c) => c.verified).length;
    return { filled, needed, eligibleCertificates };
  }, [scopedShifts, certificateRecords, yearFilter]);

  const projectDates = useMemo(() => {
    const set = new Set<string>();
    activityShifts
      .filter((s) => !s.isPrepWindow)
      .forEach((s) => set.add(s.date));
    return Array.from(set).sort();
  }, [activityShifts]);

  const missionDateHeadline = useMemo(() => {
    const validIso = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
    const onSiteMissionDates = scopedShifts
      .filter((s) => !s.isPrepWindow && s.category !== 'online' && validIso(s.date))
      .map((s) => s.date)
      .sort();
    const fallbackDates = scopedShifts
      .filter((s) => validIso(s.date))
      .map((s) => s.date)
      .sort();
    const dates = onSiteMissionDates.length > 0 ? onSiteMissionDates : fallbackDates;

    if (dates.length === 0) {
      return lang === 'lo' ? 'ຕາຕະລາງໂຄງການຜ່າຕັດ' : 'Surgical Mission Schedule';
    }

    const startIso = dates[0];
    const endIso = dates[dates.length - 1];
    if (startIso === endIso) {
      return lang === 'lo'
        ? `ໂຄງການຜ່າຕັດ ${formatDateWithYear(startIso, 'lo')}`
        : `${formatDateWithYear(startIso, 'en')} Surgical Mission`;
    }
    return lang === 'lo'
      ? `ໂຄງການຜ່າຕັດ ${formatDateWithYear(startIso, 'lo')} – ${formatDateWithYear(endIso, 'lo')}`
      : `${formatDateWithYear(startIso, 'en')} – ${formatDateWithYear(endIso, 'en')} Surgical Mission`;
  }, [scopedShifts, lang]);

  const prepDates = useMemo(() => {
    const set = new Set<string>();
    activityShifts
      .filter((s) => Boolean(s.isPrepWindow))
      .forEach((s) => set.add(s.date));
    return Array.from(set).sort();
  }, [activityShifts]);

  const weekDates = useMemo(() => {
    const addDaysIso = (isoDate: string, days: number): string => {
      const [y, m, d] = isoDate.split('-').map(Number);
      const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
      return dt.toISOString().slice(0, 10);
    };
    const upcomingDate = projectDates.find((d) => d >= todayLaos);
    const anchorDate = upcomingDate || projectDates[0] || todayLaos;
    const startDate = addDaysIso(anchorDate, weekOffset * 7);
    return Array.from({ length: 7 }, (_, idx) => addDaysIso(startDate, idx));
  }, [projectDates, todayLaos, weekOffset]);

  const visibleDates =
    calendarScope === 'week'
      ? weekDates
      : calendarScope === 'project'
        ? projectDates
        : prepDates;
  const activeSelectedDate =
    selectedDate && visibleDates.includes(selectedDate) ? selectedDate : null;

  const filteredCalendarShifts = useMemo(() => {
    const base =
      calendarScope === 'week'
        ? activityShifts.filter(
            (s) => !s.isPrepWindow && weekDates.includes(s.date),
          )
        : activityShifts.filter((s) =>
            calendarScope === 'project'
              ? !s.isPrepWindow
              : Boolean(s.isPrepWindow),
          );
    if (!activeSelectedDate) return base;
    return base.filter((s) => s.date === activeSelectedDate);
  }, [activityShifts, calendarScope, weekDates, activeSelectedDate]);

  const handleConfirmDeleteCalendarShift = async () => {
    if (!pendingDeleteShift || !onDeleteCalendarShift) return;
    setCalendarBusy(true);
    setCalendarError(null);
    try {
      await onDeleteCalendarShift(pendingDeleteShift);
      setPendingDeleteShift(null);
    } catch (err) {
      setCalendarError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດລຶບຮອບອາສາອອກຈາກປະຕິທິນໄດ້.'
            : 'Failed to remove shift from calendar.',
      );
    } finally {
      setCalendarBusy(false);
    }
  };

  const handleConfirmRemoveCalendarDate = async () => {
    if (!pendingRemoveDate || !onRemoveCalendarDate) return;
    setCalendarBusy(true);
    setCalendarError(null);
    try {
      await onRemoveCalendarDate(pendingRemoveDate.date, pendingRemoveDate.scope);
      if (selectedDate === pendingRemoveDate.date) {
        setSelectedDate(null);
      }
      setPendingRemoveDate(null);
    } catch (err) {
      setCalendarError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດລຶບວັນທີອອກຈາກປະຕິທິນໄດ້.'
            : 'Failed to remove date from calendar.',
      );
    } finally {
      setCalendarBusy(false);
    }
  };

  const kanbanShifts = useMemo(
    () =>
      scopedShifts.filter((s) => s.category === 'activity' || s.category === 'online'),
    [scopedShifts],
  );

  const kanbanGroups = useMemo(() => {
    return {
      Pending: kanbanShifts.filter((s) => s.status === 'Pending'),
      Complete: kanbanShifts.filter((s) => s.status === 'Complete'),
      'Not show up': kanbanShifts.filter((s) => s.status === 'Not show up'),
    };
  }, [kanbanShifts]);

  const handleDropOnColumn = async (targetStatus: ShiftStatus) => {
    if (!draggedShiftId || !isLead) return;
    const shift = shifts.find((s) => s.id === draggedShiftId);
    setDraggedShiftId(null);
    if (!shift || shift.status === targetStatus) return;
    setStatusError(null);
    try {
      await onUpdateShiftStatus(shift, targetStatus);
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດອັບເດດສະຖານະໄດ້.'
            : 'Status update failed.',
      );
    }
  };

  const volUnit = lang === 'lo' ? 'ອາສາ' : 'Vol';

  return (
    <div className="space-y-8">
      {/* Compact Welcome Strip + Small Secondary Year/Cycle Toggle */}
      <div className="rounded-xl bg-white border border-neutral-200 px-3.5 py-2 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs sm:text-[13px] font-semibold text-[#DC2626] leading-snug">
            {lang === 'lo'
              ? 'ຮ່ວມກັບພວກເຮົາໃນການສ້າງຄວາມສຸກ, ຄວາມອົບອຸ່ນ ແລະ ຮອຍຍິ້ມໃຫ້ແກ່ຄົນເຈັບເດັກນ້ອຍຢູ່ໂຮງໝໍມະໂຫສົດ ກັບ Bridge the Gap ໃນລາວ, ໃນເດືອນມັງກອນ 2027.'
              : 'Join us in bringing joy, comfort, and smiles to young patients at Mahosot Hospital with Bridge the Gap in Laos, running in January 2027.'}
          </p>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="https://sites.google.com/view/bridge-the-gap-2027/about-us?authuser=0"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#FB5A0A]/30 bg-[#FB5A0A]/5 px-2.5 py-1 text-xs font-semibold text-[#FB5A0A] hover:bg-[#FB5A0A] hover:text-white transition-colors whitespace-nowrap"
            >
              <span>
                {lang === 'lo'
                  ? 'ຮຽນຮູ້ເພີ່ມເຕີມກ່ຽວກັບ BTG ໃນລາວ'
                  : 'Learn more about BTG in Laos'}
              </span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>

            {isAdmin && (
              <div className="flex items-center gap-1.5 shrink-0">
                {(yearFilter !== 'ALL' || cycleFilter !== 'ALL') && (
                  <span className="rounded bg-[#FB5A0A]/10 border border-[#FB5A0A]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[#111111]">
                    {yearFilter !== 'ALL' ? yearFilter : copy.common.allYears} ·{' '}
                    {cycleFilter !== 'ALL'
                      ? formatCycleLabel(cycleFilter, lang)
                      : copy.common.allCycles}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowFilterBar((prev) => !prev)}
                  aria-expanded={showFilterBar}
                  className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-[#FCFCFA] px-2 py-1 text-[11px] font-medium text-neutral-600 hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors whitespace-nowrap"
                >
                  <CalendarIcon className="h-3 w-3 text-[#FB5A0A]" />
                  <span>
                    {lang === 'lo' ? 'ປີ / ຮອບ' : 'Year / Cycle'}
                  </span>
                  {showFilterBar ? (
                    <EyeOff className="h-3 w-3" />
                  ) : (
                    <Eye className="h-3 w-3" />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {isAdmin && showFilterBar && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-100 pt-2">
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-600">
              <span>{copy.common.yearFilterLabel}</span>
              <select
                aria-label={copy.common.yearFilterLabel}
                value={yearFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setYearFilter(v === 'ALL' ? 'ALL' : Number(v));
                  setCycleFilter('ALL');
                  setSelectedDate(null);
                }}
                className="min-h-[28px] rounded-md border border-neutral-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              >
                <option value="ALL">{copy.common.allYears}</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-600">
              <span>{copy.common.cycleFilterLabel}</span>
              <select
                aria-label={copy.common.cycleFilterLabel}
                value={cycleFilter}
                onChange={(e) => {
                  setCycleFilter(e.target.value);
                  setSelectedDate(null);
                }}
                className="min-h-[28px] rounded-md border border-neutral-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
              >
                <option value="ALL">{copy.common.allCycles}</option>
                {availableCycles.map((cycle) => (
                  <option key={cycle} value={cycle}>
                    {formatCycleLabel(cycle, lang)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      {/* Compact KPI Summary Bar (Directly below Year / Cycle) */}
      <div className="rounded-2xl bg-[#FB5A0A] border border-[#E04D05] px-5 py-4 grid grid-cols-2 sm:grid-cols-4 gap-4 items-center text-white shadow-sm">
        <div>
          <p className="text-xs font-bold text-white/85">{copy.banner.slotsFilled}</p>
          <p className="mt-0.5 font-mono-tabular text-2xl font-extrabold text-white">
            {totalStats.filled}
          </p>
        </div>
        <div>
          <p className="text-xs font-bold text-white/85">{copy.banner.slotsNeeded}</p>
          <p className="mt-0.5 font-mono-tabular text-2xl font-extrabold text-white">
            {totalStats.needed}
          </p>
        </div>
        <div>
          <p className="text-xs font-bold text-white/85">
            {lang === 'lo' ? 'ໃບຢັ້ງຢືນພ້ອມອອກ' : 'Certificates Ready'}
          </p>
          <p className="mt-0.5 font-mono-tabular text-2xl font-extrabold text-white">
            {totalStats.eligibleCertificates}
          </p>
        </div>
        <div className="col-span-2 sm:col-span-1 flex items-center justify-start sm:justify-end">
          <button
            type="button"
            onClick={() => onNavigateTab('account')}
            className="min-h-[42px] w-full sm:w-auto rounded-lg bg-white px-4 py-2 text-sm font-bold text-[#FB5A0A] hover:bg-orange-50 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            {currentUser
              ? copy.account.myShiftsTitle
              : lang === 'lo'
                ? 'ສະໝັກ / ໃບຢັ້ງຢືນ'
                : 'Apply / Certificates'}
          </button>
        </div>
      </div>

      {/* 1. Upcoming & Live Updates Hero Split */}
      <section className="grid gap-6 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl bg-white border border-neutral-200 p-6 sm:p-8">
          <div>
            <p className="text-xs font-semibold text-[#FB5A0A]">
              {copy.locationBadge}
            </p>
            <h1 className="mt-2 text-lg sm:text-xl font-bold tracking-tight text-[#111111]">
              {copy.projectTitle}
            </h1>

            <div className="mt-4 rounded-xl bg-[#FB5A0A]/10 border-2 border-[#FB5A0A] px-5 py-4">
              <p className="text-base sm:text-lg font-extrabold text-[#DC2626] leading-snug">
                {copy.banner.reminder}
              </p>
            </div>

            <div className="mt-6">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-sm font-bold text-[#111111]">
                  {copy.banner.nextShifts}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigateTab('schedule')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FB5A0A] hover:text-[#E04D05] whitespace-nowrap shrink-0"
                >
                  {copy.banner.viewAll}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-3 space-y-3">
                {nextImmediateShifts.map((shift) => {
                  const cap = getShiftCapacityState(shift);
                  const locked = isShiftWithin72Hours(shift, nowMs);
                  const timing = getShiftPlanTimingMeta(shift, lang, nowMs);
                  const leadDisplay =
                    shift.leaders
                      .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
                      .join(', ') || (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin');

                  return (
                    <div
                      key={shift.id}
                      onClick={() =>
                        onOpenShiftInSchedule
                          ? onOpenShiftInSchedule(shift)
                          : onNavigateTab('schedule')
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (onOpenShiftInSchedule) {
                            onOpenShiftInSchedule(shift);
                          } else {
                            onNavigateTab('schedule');
                          }
                        }
                      }}
                      className="rounded-xl border border-[#FB5A0A]/40 bg-white overflow-hidden cursor-pointer transition-all hover:border-[#FB5A0A] hover:shadow-sm"
                    >
                      {/* Zone 1: Header with Date + Live Timing Badge */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 bg-[#FB5A0A]/6 px-4 py-2.5">
                        <div className="flex flex-wrap items-baseline gap-1.5">
                          <span className="text-sm sm:text-base font-bold text-[#111111]">
                            {formatDateWithYear(shift.date, lang)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {locked && (
                            <span className="inline-flex items-center gap-1 rounded bg-white border border-[#FB5A0A]/40 px-1.5 py-0.5 text-[10px] font-semibold text-[#FB5A0A]">
                              <Lock className="h-3 w-3" />
                              {copy.schedule.lockedBadge}
                            </span>
                          )}
                          {timing.isTomorrowOnPlan ? (
                            <span className="inline-flex items-center rounded bg-[#FB5A0A] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                              {timing.badgeLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded border border-[#FB5A0A] bg-white px-2 py-0.5 text-[10px] font-bold font-mono-tabular text-[#FB5A0A]">
                              <Clock className="h-3 w-3" />
                              {timing.badgeLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Zone 2: Activity Title + Time & Capacity Box */}
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 bg-white">
                        <div className="min-w-0 flex-1">
                          <p className="text-base sm:text-lg font-extrabold text-[#111111] truncate">
                            {getShiftActivitiesText(shift, lang)}
                          </p>
                          <p className="mt-0.5 font-mono-tabular text-xs sm:text-sm font-medium text-neutral-600">
                            {shift.timeRange}
                          </p>
                        </div>

                        <div className="rounded-lg border border-neutral-200 bg-[#FCFCFA] px-3 py-1.5 text-right shrink-0">
                          <span className="font-mono-tabular text-base sm:text-lg font-extrabold text-[#FB5A0A]">
                            {cap.regularCount}/{cap.standardLimit} {volUnit}
                          </span>
                          <p className="text-[11px] font-semibold text-[#111111]">
                            {cap.needsAdminApproval
                              ? lang === 'lo'
                                ? 'ຄົນທີ 6+ ຕ້ອງອະນຸມັດ'
                                : '6+ Admin Approval'
                              : lang === 'lo'
                                ? `ຍັງວ່າງ ${cap.standardLimit - cap.regularCount}`
                                : `${cap.standardLimit - cap.regularCount} open`}
                            {` · ${cap.leaderCount}/${cap.minLeaders} ${lang === 'lo' ? 'ຜູ້ນຳ' : 'Leads'}`}
                            {cap.needsLeader
                              ? ` (${lang === 'lo' ? 'ຕ້ອງການຜູ້ນຳ' : 'Need Lead'})`
                              : ''}
                          </p>
                        </div>
                      </div>

                      {/* Zone 3: Leads & Registered Volunteers Strip */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 bg-[#FCFCFA] px-4 py-2.5 text-xs">
                        <div className="min-w-0 truncate text-neutral-700">
                          <span className="font-medium text-neutral-500">
                            {lang === 'lo' ? 'ຜູ້ນຳ:' : 'Leads:'}{' '}
                          </span>
                          <span className="font-semibold text-[#111111]">
                            {leadDisplay}
                          </span>
                          {shift.participants.length > 0 && (
                            <span className="text-neutral-600">
                              {' '}
                              ·{' '}
                              {sortShiftParticipants(shift.participants)
                                .map((p) => getDisplayName(p))
                                .join(', ')}
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FB5A0A] shrink-0">
                          {lang === 'lo' ? 'ເບິ່ງໃນຕາຕະລາງ' : 'View in Schedule'}
                          <ArrowRight className="h-3 w-3" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Hero Photo Panel */}
        <div className="lg:col-span-5 relative overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-100 aspect-[3/2] lg:aspect-auto min-h-[260px] lg:min-h-[340px] group">
          <img
            src={HERO_PHOTOS[heroPhotoIdx].src}
            alt={
              lang === 'lo'
                ? HERO_PHOTOS[heroPhotoIdx].altLo
                : HERO_PHOTOS[heroPhotoIdx].altEn
            }
            className={`h-full w-full object-cover ${HERO_PHOTOS[heroPhotoIdx].positionClass} brightness-[1.02] contrast-[1.03] saturate-[1.04] lg:absolute lg:inset-0 transition-all duration-300`}
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
          <div className="absolute top-3 right-3 flex items-center gap-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() =>
                setHeroPhotoIdx(
                  (prev) => (prev - 1 + HERO_PHOTOS.length) % HERO_PHOTOS.length,
                )
              }
              aria-label={lang === 'lo' ? 'ຮູບກ່ອນໜ້າ' : 'Previous photo'}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80 backdrop-blur-xs"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setHeroPhotoIdx((prev) => (prev + 1) % HERO_PHOTOS.length)
              }
              aria-label={lang === 'lo' ? 'ຮູບຖັດໄປ' : 'Next photo'}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80 backdrop-blur-xs"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="absolute bottom-0 left-0 right-0 p-5 text-white flex items-end justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-orange-200">
                {lang === 'lo'
                  ? 'ໂຮງໝໍມະໂຫສົດ · ໂຊນ A · ຫ້ອງ 9/10'
                  : 'Mahosot Hospital · Zone A · Room 9/10'}
              </p>
              <p className="mt-1 text-base font-semibold">
                <button
                  type="button"
                  onClick={() => onNavigateTab('schedule')}
                  className="inline-flex items-center gap-1.5 text-left text-white hover:text-orange-200 no-underline transition-colors cursor-pointer"
                  title={
                    lang === 'lo'
                      ? 'ກົດເພື່ອເປີດຕາຕະລາງອາສາ'
                      : 'Open Volunteer Schedule'
                  }
                >
                  <span>{missionDateHeadline}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
              </p>
            </div>
            <div className="flex items-center gap-1.5 pb-1 shrink-0">
              {HERO_PHOTOS.map((photo, idx) => (
                <button
                  key={photo.src}
                  type="button"
                  onClick={() => setHeroPhotoIdx(idx)}
                  aria-label={
                    lang === 'lo' ? `ສະແດງຮູບທີ ${idx + 1}` : `Show photo ${idx + 1}`
                  }
                  className={`h-2 rounded-full transition-all ${
                    idx === heroPhotoIdx
                      ? 'w-5 bg-[#FB5A0A]'
                      : 'w-2 bg-white/60 hover:bg-white'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. My Upcoming Shift (Logged-in Users Only) & Following / Next Shifts */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111111]">
              {currentUser
                ? lang === 'lo'
                  ? 'ຮອບອາສາທີ່ຈະມາເຖິງຂອງຂ້ອຍ ແລະ ຮອບທີ່ຕິດຕາມ'
                  : 'My Upcoming Shift & Following'
                : lang === 'lo'
                  ? 'ຮອບຕໍ່ໄປ ແລະ ຮອບທີ່ຕິດຕາມ'
                  : 'Following & Next Shifts'}
            </h2>
            <p className="mt-0.5 text-sm text-neutral-700">
              {currentUser
                ? lang === 'lo'
                  ? 'ຮອບອາສາທີ່ທ່ານໄດ້ລົງຊື່ໄວ້ ແລະ ຮອບຕໍ່ໄປຕາມແຜນທີ່ທ່ານກຳລັງຕິດຕາມ.'
                  : 'Your upcoming registered shift(s) and following planned shifts on the schedule.'
                : lang === 'lo'
                  ? 'ຮອບອາສາຕາມແຜນທີ່ຈະມາເຖິງ ພ້ອມເວລານັບຖອຍຫຼັງ ແລະ ປຸ່ມເຊື່ອມຕໍ່ໄປຫາຕາຕະລາງ.'
                  : 'Upcoming planned shifts on the schedule with live countdown and direct links to the schedule.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currentUser && (
              <button
                type="button"
                onClick={() => onNavigateTab('account')}
                className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                {copy.account.myShiftsTitle}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('schedule')}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#FB5A0A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] whitespace-nowrap shrink-0"
            >
              {copy.banner.viewAll}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div
          className={`mt-5 grid gap-5 ${
            currentUser ? 'lg:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {/* Column 1: My Upcoming Shift(s) — Visible ONLY to Logged-In Users */}
          {currentUser && (
            <div className="rounded-xl border border-neutral-200 bg-[#FCFCFA] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#111111]">
                  {lang === 'lo'
                    ? 'ຮອບອາສາທີ່ຈະມາເຖິງຂອງຂ້ອຍ'
                    : 'My Upcoming Shift(s)'}
                </h3>
                <span className="font-mono-tabular text-xs font-semibold text-[#FB5A0A]">
                  {myUpcomingShifts.length}{' '}
                  {lang === 'lo'
                    ? 'ຮອບ'
                    : myUpcomingShifts.length === 1
                      ? 'shift'
                      : 'shifts'}
                </span>
              </div>

              {myUpcomingShifts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-5 text-center space-y-3">
                  <p className="text-xs sm:text-sm text-neutral-700">
                    {lang === 'lo'
                      ? 'ທ່ານຍັງບໍ່ໄດ້ລົງທະບຽນເຂົ້າຮ່ວມຮອບອາສາໃດເທື່ອ.'
                      : 'You have not joined any upcoming shifts yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('schedule')}
                    className="min-h-[38px] rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
                  >
                    {lang === 'lo'
                      ? 'ເລືອກຮອບອາສາໃນຕາຕະລາງ'
                      : 'Join a Shift in Schedule'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {myUpcomingShifts
                    .slice(0, 4)
                    .map(({ shift, myParticipant, isAssignedLead }, idx) => {
                      const timing = getShiftPlanTimingMeta(shift, lang, nowMs);
                      const isNext = idx === 0;
                      const locked = isShiftWithin72Hours(shift, nowMs);
                      const cap = getShiftCapacityState(shift);
                      const isPendingApproval =
                        myParticipant &&
                        getParticipantApprovalStatus(myParticipant) ===
                          'pending_admin';
                      return (
                        <div
                          key={shift.id}
                          onClick={() =>
                            onOpenShiftInSchedule
                              ? onOpenShiftInSchedule(shift)
                              : onNavigateTab('schedule')
                          }
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (onOpenShiftInSchedule) {
                                onOpenShiftInSchedule(shift);
                              } else {
                                onNavigateTab('schedule');
                              }
                            }
                          }}
                          className={`rounded-xl border p-3.5 transition-colors cursor-pointer hover:border-[#FB5A0A] ${
                            isNext || timing.isTomorrowOnPlan
                              ? 'border-[#FB5A0A]/50 bg-[#FB5A0A]/5 border-l-4 border-l-[#FB5A0A]'
                              : 'border-neutral-200 bg-white'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              {timing.isTomorrowOnPlan ? (
                                <span className="inline-flex items-center rounded bg-[#FB5A0A] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                                  {timing.badgeLabel}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded border border-[#FB5A0A] bg-white px-1.5 py-0.5 text-[10px] font-bold font-mono-tabular text-[#FB5A0A]">
                                  <Clock className="h-3 w-3" />
                                  {timing.badgeLabel}
                                </span>
                              )}
                              {isNext && (
                                <span className="inline-flex items-center rounded bg-[#111111] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                                  {lang === 'lo' ? 'ຮອບຕໍ່ໄປ' : 'My Next'}
                                </span>
                              )}
                              <span className="font-semibold text-[#111111]">
                                {formatDateWithYear(shift.date, lang)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-tabular text-neutral-700">
                                {shift.timeRange}
                              </span>
                            </div>
                            <span className="font-mono-tabular text-xs font-bold text-[#111111]">
                              {cap.regularCount}/{cap.standardLimit} {volUnit}
                            </span>
                          </div>

                          <p
                            className={`mt-1.5 font-bold text-[#111111] ${
                              isNext || timing.isTomorrowOnPlan
                                ? 'text-sm sm:text-base'
                                : 'text-sm'
                            }`}
                          >
                            {getShiftActivitiesText(shift, lang)}
                          </p>

                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-neutral-700">
                            <span>
                              {lang === 'lo' ? 'ບົດບາດ:' : 'Role:'}{' '}
                              <strong className="text-[#111111]">
                                {getRoleLabel(
                                  myParticipant?.role ||
                                    (isAssignedLead
                                      ? 'Volunteer Lead'
                                      : currentUser.preferredRole),
                                  lang,
                                )}
                              </strong>
                            </span>
                            {isPendingApproval && (
                              <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-950">
                                {copy.schedule.pendingApprovalBadge}
                              </span>
                            )}
                            {locked && (
                              <span className="inline-flex items-center gap-1 font-medium text-[#FB5A0A]">
                                <Lock className="h-3 w-3" />
                                {copy.schedule.lockedBadge}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {/* Column 2: Following & Next Shifts (Linked to Schedule with Tomorrow-on-Plan / day:hour Countdown) */}
          <div className="rounded-xl border border-neutral-200 bg-[#FCFCFA] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#111111]">
                {lang === 'lo'
                  ? 'ຮອບຕໍ່ໄປ ແລະ ຮອບທີ່ຕິດຕາມ'
                  : 'Following & Next Shifts'}
              </h3>
              <span className="font-mono-tabular text-xs text-neutral-600">
                {followedShiftIds.length}{' '}
                {lang === 'lo' ? 'ກຳລັງຕິດຕາມ' : 'following'}
              </span>
            </div>

            {followingShiftItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-5 text-center text-xs text-neutral-600">
                {lang === 'lo'
                  ? 'ຍັງບໍ່ມີຮອບອາສາຕໍ່ໄປໃນຕາຕະລາງ.'
                  : 'No following shifts on the schedule yet.'}
              </div>
            ) : (
              <div
                className={
                  currentUser
                    ? 'space-y-2.5'
                    : 'grid gap-3 md:grid-cols-2'
                }
              >
                {followingShiftItems.map(({ shift, isFollowed }, idx) => {
                  const timing = getShiftPlanTimingMeta(shift, lang, nowMs);
                  const cap = getShiftCapacityState(shift);
                  const isFeatured = timing.isTomorrowOnPlan || idx === 0;
                  return (
                    <div
                      key={shift.id}
                      onClick={() =>
                        onOpenShiftInSchedule
                          ? onOpenShiftInSchedule(shift)
                          : onNavigateTab('schedule')
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (onOpenShiftInSchedule) {
                            onOpenShiftInSchedule(shift);
                          } else {
                            onNavigateTab('schedule');
                          }
                        }
                      }}
                      className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors hover:border-[#FB5A0A] ${
                        isFeatured
                          ? 'border-[#FB5A0A]/50 bg-[#FB5A0A]/5 border-l-4 border-l-[#FB5A0A]'
                          : isFollowed
                            ? 'border-[#FB5A0A]/30 bg-white'
                            : 'border-neutral-200 bg-white'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {isFollowed && (
                            <span className="inline-flex items-center gap-1 rounded bg-[#FB5A0A]/12 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#FB5A0A]">
                              <Bookmark className="h-3 w-3 fill-[#FB5A0A] text-[#FB5A0A]" />
                              {lang === 'lo' ? 'ກຳລັງຕິດຕາມ' : 'Following'}
                            </span>
                          )}
                          {timing.isTomorrowOnPlan ? (
                            <span className="inline-flex items-center rounded bg-[#FB5A0A] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                              {timing.badgeLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded border border-[#FB5A0A] bg-white px-1.5 py-0.5 text-[10px] font-bold font-mono-tabular text-[#FB5A0A]">
                              <Clock className="h-3 w-3" />
                              {timing.badgeLabel}
                            </span>
                          )}
                          <span className="font-semibold text-[#111111]">
                            {formatDateWithYear(shift.date, lang)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular text-neutral-700">
                            {shift.timeRange}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-[#111111] truncate">
                          {getShiftActivitiesText(shift, lang)}
                        </p>
                        <p className="text-[11px] text-neutral-600">
                          {lang === 'lo' ? 'ຜູ້ນຳ:' : 'Leads:'}{' '}
                          {shift.leaders
                            .map((l) =>
                              resolveLeaderDisplayName(l, directoryLeaders),
                            )
                            .join(', ') ||
                            (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin')}{' '}
                          ·{' '}
                          <span className="font-mono-tabular font-semibold text-[#111111]">
                            {cap.regularCount}/{cap.standardLimit} {volUnit}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {onToggleFollowShift && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFollowShift(shift.id);
                            }}
                            className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                              isFollowed
                                ? 'border-[#FB5A0A]/40 bg-[#FB5A0A]/10 text-[#FB5A0A] hover:bg-[#FB5A0A]/20'
                                : 'border-neutral-300 bg-white text-[#111111] hover:bg-[#FCFCFA]'
                            }`}
                          >
                            <Bookmark
                              className={`h-3.5 w-3.5 ${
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
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Interactive Schedule Calendar */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#111111]">
              {copy.overview.calendarTitle}
            </h2>
            <p className="mt-0.5 text-sm text-neutral-700">
              {copy.overview.calendarSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && onOpenCreateCalendarShift && (
              <button
                type="button"
                onClick={() =>
                  onOpenCreateCalendarShift(
                    activeSelectedDate ||
                      (calendarScope === 'prep'
                        ? prepDates[0]
                        : calendarScope === 'week'
                          ? weekDates[0] || todayLaos
                          : projectDates[0] || todayLaos),
                    calendarScope === 'prep',
                  )
                }
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                {lang === 'lo' ? 'ເພີ່ມຕາຕະລາງ' : 'Add to Calendar'}
              </button>
            )}

            <div className="inline-flex items-center rounded-lg bg-neutral-100 p-1 border border-neutral-200">
              <button
                type="button"
                onClick={() => {
                  setCalendarScope('week');
                  setSelectedDate(null);
                }}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  calendarScope === 'week'
                    ? 'bg-[#FB5A0A] text-white shadow-xs'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {lang === 'lo' ? 'ອາທິດ' : 'Week'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalendarScope('prep');
                  setSelectedDate(null);
                }}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  calendarScope === 'prep'
                    ? 'bg-[#FB5A0A] text-white shadow-xs'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {copy.overview.prepBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalendarScope('project');
                  setSelectedDate(null);
                }}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  calendarScope === 'project'
                    ? 'bg-[#FB5A0A] text-white shadow-xs'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {copy.overview.projectCalendarBtn}
              </button>
            </div>

            {activeSelectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="min-h-[36px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#FCFCFA] whitespace-nowrap shrink-0"
              >
                {copy.overview.showAllDates}
              </button>
            )}
          </div>
        </div>

        {calendarScope === 'week' && weekDates.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-[#FCFCFA] px-3.5 py-2">
            <span className="text-xs font-semibold text-[#111111]">
              {formatDateWithYear(weekDates[0], lang)} –{' '}
              {formatDateWithYear(weekDates[weekDates.length - 1], lang)}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setWeekOffset((prev) => prev - 1);
                  setSelectedDate(null);
                }}
                aria-label={lang === 'lo' ? 'ອາທິດກ່ອນໜ້າ' : 'Previous week'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-700 hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {weekOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setWeekOffset(0);
                    setSelectedDate(null);
                  }}
                  className="h-7 rounded-md border border-neutral-200 bg-white px-2 text-[11px] font-semibold text-neutral-700 hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
                >
                  {lang === 'lo' ? 'ອາທິດນີ້' : 'This Week'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setWeekOffset((prev) => prev + 1);
                  setSelectedDate(null);
                }}
                aria-label={lang === 'lo' ? 'ອາທິດຖັດໄປ' : 'Next week'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-700 hover:border-[#FB5A0A] hover:text-[#FB5A0A] transition-colors"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {calendarError && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {calendarError}
          </div>
        )}

        {/* Date Picker Grid with explicit 4-digit year */}
        {visibleDates.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-neutral-300 bg-[#FCFCFA] p-6 text-center text-xs text-neutral-600">
            {lang === 'lo'
              ? 'ຍັງບໍ່ມີວັນທີໃນປະຕິທິນນີ້.'
              : 'No dates in this Schedule Calendar view yet.'}
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 gap-2.5">
            {visibleDates.map((dateStr) => {
              const dayShifts = activityShifts.filter(
                (s) =>
                  s.date === dateStr &&
                  (calendarScope === 'prep'
                    ? Boolean(s.isPrepWindow)
                    : !s.isPrepWindow),
              );
              const isSelected = activeSelectedDate === dateStr;
              const totalPeople = dayShifts.reduce(
                (acc, s) => acc + s.participants.length,
                0,
              );
              const formattedTileDate = formatDateWithYear(dateStr, lang);

              return (
                <div key={dateStr} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (isSelected) {
                        setSelectedDate(null);
                      } else {
                        setSelectedDate(dateStr);
                        setShowCalendarShiftList(true);
                      }
                    }}
                    className={`flex w-full h-full flex-col justify-between items-start rounded-xl border p-3 text-left transition-colors min-h-[88px] ${
                      isSelected
                        ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#111111]'
                        : 'border-neutral-200 bg-[#FCFCFA] hover:border-[#FB5A0A]/60 text-[#111111]'
                    }`}
                  >
                    <span className="pr-5 text-xs sm:text-[13px] font-bold leading-snug text-[#111111]">
                      {formattedTileDate}
                    </span>
                    <span className="mt-2 font-mono-tabular text-[11px] text-neutral-700">
                      {dayShifts.length}{' '}
                      {lang === 'lo' ? 'ຮອບ' : 'shifts'} · {totalPeople}{' '}
                      {lang === 'lo' ? 'ຄົນ' : 'vol'}
                    </span>
                  </button>

                  {isAdmin && onRemoveCalendarDate && dayShifts.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingRemoveDate({
                          date: dateStr,
                          shiftCount: dayShifts.length,
                          scope: calendarScope === 'prep' ? 'prep' : 'project',
                        })
                      }
                      aria-label={
                        lang === 'lo'
                          ? `ລຶບວັນທີ ${formattedTileDate} ອອກຈາກປະຕິທິນ`
                          : `Remove ${formattedTileDate} from Schedule Calendar`
                      }
                      title={
                        lang === 'lo'
                          ? `ລຶບ ${formattedTileDate} (${dayShifts.length} ຮອບ)`
                          : `Remove ${formattedTileDate} (${dayShifts.length} shift${dayShifts.length === 1 ? '' : 's'})`
                      }
                      className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Filtered Day Shifts Detail List (Hide / See All) */}
        <div className="mt-6 border-t border-neutral-200 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#111111]">
              {activeSelectedDate
                ? lang === 'lo'
                  ? `ຮອບອາສາວັນທີ ${formatDateWithYear(activeSelectedDate, 'lo')}`
                  : `Shifts on ${formatDateWithYear(activeSelectedDate, 'en')}`
                : calendarScope === 'week'
                  ? weekDates.length > 0
                    ? lang === 'lo'
                      ? `ຮອບອາສາປະຈຳອາທິດ (${formatDateWithYear(weekDates[0], 'lo')} – ${formatDateWithYear(weekDates[weekDates.length - 1], 'lo')})`
                      : `Weekly Shifts (${formatDateWithYear(weekDates[0], 'en')} – ${formatDateWithYear(weekDates[weekDates.length - 1], 'en')})`
                    : lang === 'lo'
                      ? 'ຮອບອາສາປະຈຳອາທິດ'
                      : 'Weekly Shifts'
                  : calendarScope === 'project'
                    ? projectDates.length > 0
                      ? lang === 'lo'
                        ? `ຮອບອາສາທັງໝົດໃນປະຕິທິນ (${formatDateWithYear(projectDates[0], 'lo')} – ${formatDateWithYear(projectDates[projectDates.length - 1], 'lo')})`
                        : `All Schedule Calendar Shifts (${formatDateWithYear(projectDates[0], 'en')} – ${formatDateWithYear(projectDates[projectDates.length - 1], 'en')})`
                      : lang === 'lo'
                        ? 'ຮອບອາສາທັງໝົດໃນປະຕິທິນ'
                        : 'All Schedule Calendar Shifts'
                    : lang === 'lo'
                      ? 'ຮອບກຽມຄວາມພ້ອມ 72 ຊົ່ວໂມງ'
                      : 'Upcoming 72-Hour Prep Shifts'}
            </h3>

            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono-tabular text-xs text-neutral-600">
                {filteredCalendarShifts.length}{' '}
                {lang === 'lo' ? 'ຮອບ' : 'shift(s)'}
              </span>
              <button
                type="button"
                onClick={() => setShowCalendarShiftList((prev) => !prev)}
                aria-expanded={showCalendarShiftList}
                className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  showCalendarShiftList
                    ? 'border-[#FB5A0A] bg-[#FB5A0A]/10 text-[#FB5A0A]'
                    : 'border-neutral-300 bg-white text-[#111111] hover:border-[#FB5A0A] hover:text-[#FB5A0A]'
                }`}
              >
                {showCalendarShiftList ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    {lang === 'lo' ? 'ເຊື່ອງ' : 'Hide'}
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    {lang === 'lo' ? 'ເບິ່ງທັງໝົດ' : 'See All'}
                  </>
                )}
              </button>
            </div>
          </div>

          {showCalendarShiftList && (
            <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filteredCalendarShifts.map((shift) => (
                <div
                  key={shift.id}
                  className="rounded-xl border border-neutral-200 bg-[#FCFCFA] p-4 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-neutral-600">
                      <span className="font-semibold text-[#111111] flex items-center gap-1">
                        <CalendarIcon className="h-3.5 w-3.5 text-[#FB5A0A]" />
                        {formatDateWithYear(shift.date, lang)}
                      </span>
                      <span className="font-mono-tabular">{shift.timeRange}</span>
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-[#111111]">
                      {getShiftActivitiesText(shift, lang)}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-neutral-200 text-xs text-neutral-700 flex items-center justify-between gap-2">
                    <span className="truncate">
                      <span className="font-medium text-[#111111]">
                        {lang === 'lo' ? 'ອາສາສະໝັກ: ' : 'Volunteers: '}
                      </span>
                      {shift.participants.length > 0
                        ? sortShiftParticipants(shift.participants)
                            .map((p) => getDisplayName(p))
                            .join(', ')
                        : '0'}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {isLead && onEditShift && (
                        <button
                          type="button"
                          onClick={() => onEditShift(shift)}
                          className="inline-flex items-center gap-1 text-[#FB5A0A] font-semibold hover:text-[#E04D05]"
                        >
                          <Edit3 className="h-3 w-3" />
                          {copy.common.edit}
                        </button>
                      )}
                      {isAdmin && onDeleteCalendarShift && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteShift(shift)}
                          className="inline-flex items-center gap-1 text-rose-700 font-semibold hover:text-rose-900"
                          aria-label={
                            lang === 'lo'
                              ? `ລຶບ ${formatDateWithYear(shift.date, lang)} ${shift.timeRange}`
                              : `Remove ${formatDateWithYear(shift.date, lang)} ${shift.timeRange}`
                          }
                        >
                          <Trash2 className="h-3 w-3" />
                          {copy.common.remove}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 4. Shift Status Kanban Board */}
      <section className="rounded-2xl bg-white border border-neutral-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111111]">
              {copy.overview.kanbanTitle}
            </h2>
            <p className="mt-0.5 text-sm text-neutral-700">
              {copy.overview.kanbanSubtitle}
            </p>
          </div>
          {!isLead && (
            <span className="text-xs text-neutral-600">
              {copy.overview.leadOnlyHint}
            </span>
          )}
        </div>

        {statusError && (
          <div className="mt-3 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
            {statusError}
          </div>
        )}

        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          {(
            [
              {
                key: 'Pending' as ShiftStatus,
                label: copy.overview.colPending,
                icon: Clock,
                toneClass: 'text-[#FB5A0A]',
              },
              {
                key: 'Complete' as ShiftStatus,
                label: copy.overview.colComplete,
                icon: CheckCircle2,
                toneClass: 'text-emerald-800',
              },
              {
                key: 'Not show up' as ShiftStatus,
                label: copy.overview.colNoShow,
                icon: XCircle,
                toneClass: 'text-rose-800',
              },
            ] as const
          ).map((col) => {
            const Icon = col.icon;
            const colShifts = kanbanGroups[col.key];
            return (
              <div
                key={col.key}
                onDragOver={(e) => {
                  if (isLead) e.preventDefault();
                }}
                onDrop={() => handleDropOnColumn(col.key)}
                className="rounded-xl border border-neutral-200 bg-[#FCFCFA] p-4 flex flex-col max-h-[460px]"
              >
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-200">
                  <div className={`flex items-center gap-2 text-sm font-semibold ${col.toneClass}`}>
                    <Icon className="h-4 w-4" />
                    <span>{col.label}</span>
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-neutral-700">
                    {colShifts.length}
                  </span>
                </div>

                <div className="mt-3 space-y-2.5 overflow-y-auto pr-1">
                  {colShifts.length === 0 ? (
                    <p className="py-8 text-center text-xs text-neutral-500">
                      {lang === 'lo'
                        ? 'ບໍ່ມີຮອບອາສາໃນຄໍລຳນີ້.'
                        : 'No shifts in this column.'}
                    </p>
                  ) : (
                    colShifts.map((shift) => (
                      <div
                        key={shift.id}
                        draggable={isLead}
                        onDragStart={() => setDraggedShiftId(shift.id)}
                        className={`rounded-lg border border-neutral-200 bg-white p-3 text-xs ${
                          isLead ? 'cursor-grab active:cursor-grabbing' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-neutral-600">
                          <span className="font-semibold text-[#111111]">
                            {formatDateWithYear(shift.date, lang)}
                          </span>
                          <span className="font-mono-tabular">{shift.timeRange}</span>
                        </div>
                        <p className="mt-1 font-semibold text-sm text-[#111111]">
                          {getShiftActivitiesText(shift, lang)}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-neutral-700">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Users className="h-3.5 w-3.5 text-[#FB5A0A] shrink-0" />
                            {shift.leaders
                              .map((l) =>
                                resolveLeaderDisplayName(l, directoryLeaders),
                              )
                              .join(', ') ||
                              (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin')}
                          </span>
                          <span className="font-mono-tabular shrink-0">
                            {(() => {
                              const cap = getShiftCapacityState(shift);
                              return `${cap.regularCount}/${cap.standardLimit}${
                                cap.unlimitedCount > 0 ? ` (+${cap.unlimitedCount}∞)` : ''
                              }`;
                            })()}
                          </span>
                        </div>

                        {isLead && (
                          <div className="mt-2.5 pt-2 border-t border-neutral-200 flex items-center gap-2">
                            <select
                              aria-label={
                                lang === 'lo'
                                  ? `ປ່ຽນສະຖານະສຳລັບ ${formatDateWithYear(shift.date, lang)}`
                                  : `Change status for ${formatDateWithYear(shift.date, lang)}`
                              }
                              value={shift.status}
                              onChange={(e) =>
                                onUpdateShiftStatus(
                                  shift,
                                  e.target.value as ShiftStatus,
                                )
                              }
                              className="flex-1 min-h-[34px] rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs font-medium text-[#111111]"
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
                            {onEditShift && (
                              <button
                                type="button"
                                onClick={() => onEditShift(shift)}
                                className="min-h-[34px] rounded-md border border-[#FB5A0A]/40 bg-[#FB5A0A]/10 px-2.5 py-1 text-xs font-semibold text-[#FB5A0A] hover:bg-[#FB5A0A]/20"
                              >
                                {copy.common.edit}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingDeleteShift)}
        lang={lang}
        tone="danger"
        title={
          lang === 'lo'
            ? 'ລຶບຮອບອາສາອອກຈາກປະຕິທິນຫຼືບໍ່?'
            : 'Remove Shift from Schedule Calendar?'
        }
        description={
          lang === 'lo'
            ? 'ການກະທຳນີ້ຈະລຶບຮອບອາສາທີ່ເລືອກອອກຈາກປະຕິທິນ ແລະ ຕາຕະລາງອາສາສະໝັກ (ສາມາດກົດຍົກເລີກການແກ້ໄຂໄດ້ທັນທີ).'
            : 'This removes the selected shift from the Schedule Calendar and Volunteer Schedule (you can undo right afterward).'
        }
        details={
          pendingDeleteShift
            ? [
                `${formatDateWithYear(pendingDeleteShift.date, lang)} · ${pendingDeleteShift.timeRange}`,
                getShiftActivitiesText(pendingDeleteShift, lang),
              ]
            : undefined
        }
        confirmLabel={lang === 'lo' ? 'ລຶບຮອບອາສາ' : 'Remove Shift'}
        loading={calendarBusy}
        onConfirm={handleConfirmDeleteCalendarShift}
        onCancel={() => setPendingDeleteShift(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingRemoveDate)}
        lang={lang}
        tone="danger"
        title={
          lang === 'lo'
            ? 'ລຶບວັນທີອອກຈາກປະຕິທິນຫຼືບໍ່?'
            : 'Remove Date from Schedule Calendar?'
        }
        description={
          lang === 'lo'
            ? 'ຮອບອາສາກິດຈະກຳທັງໝົດໃນວັນທີນີ້ຈະຖືກລຶບອອກ (ສາມາດກົດຍົກເລີກການແກ້ໄຂໄດ້ທັນທີ).'
            : 'All activity shifts on this date in the current calendar view will be removed (you can undo right afterward).'
        }
        details={
          pendingRemoveDate
            ? [
                `${lang === 'lo' ? 'ວັນທີ' : 'Date'}: ${formatDateWithYear(pendingRemoveDate.date, lang)}`,
                `${lang === 'lo' ? 'ຈຳນວນຮອບທີ່ຈະລຶບ' : 'Shifts to remove'}: ${pendingRemoveDate.shiftCount}`,
              ]
            : undefined
        }
        confirmLabel={lang === 'lo' ? 'ລຶບວັນທີ' : 'Remove Date'}
        loading={calendarBusy}
        onConfirm={handleConfirmRemoveCalendarDate}
        onCancel={() => setPendingRemoveDate(null)}
      />
    </div>
  );
};

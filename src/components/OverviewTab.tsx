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
  getDisplayName,
  getParticipantApprovalStatus,
  getShiftCapacityState,
  isLeadOrAdminRole,
  isShiftWithin72Hours,
  resolveLeaderDisplayName,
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
  onUpdateShiftStatus: (shift: ShiftSlot, nextStatus: ShiftStatus) => Promise<void>;
  onEditShift?: (shift: ShiftSlot) => void;
  onOpenCreateCalendarShift?: (defaultDate?: string, isPrepWindow?: boolean) => void;
  onDeleteCalendarShift?: (shift: ShiftSlot) => Promise<void>;
  onRemoveCalendarDate?: (date: string, scope: 'project' | 'prep') => Promise<void>;
}

const HERO_PHOTOS = [
  {
    src: './assets/aistudio/DSC06318_8d707207.jpg',
    alt: 'Bridge the Gap volunteers and families coloring together on Registration Day at Mahosot Hospital',
    positionClass: 'object-[50%_58%]',
  },
  {
    src: './assets/aistudio/Btg26-11_4477c8df.jpg',
    alt: 'Volunteer and child coloring together on the play mat at Mahosot Hospital Zone A',
    positionClass: 'object-[50%_45%]',
  },
  {
    src: './assets/aistudio/WhatsApp_Image_2025-01-20_at_14.48.47_2f0690d2.jpeg',
    alt: 'Smiling Bridge the Gap volunteers and children doing origami together in the Mahosot Hospital ward',
    positionClass: 'object-[50%_30%]',
  },
  {
    src: './assets/aistudio/Btg26-5_d5fdad95.jpg',
    alt: 'Child coloring happily on the woven play mat at Mahosot Hospital Zone A',
    positionClass: 'object-[50%_42%]',
  },
  {
    src: './assets/aistudio/Btg26-8_068e6a6f.jpg',
    alt: 'Bridge the Gap volunteers playing building blocks and reading with pediatric patients at Mahosot Hospital',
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

  const [calendarScope, setCalendarScope] = useState<'jan2027' | 'prep'>('jan2027');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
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
    () => shifts.filter((s) => s.category === 'activity'),
    [shifts],
  );

  const { todayLaos, tomorrowLaos } = useMemo(() => {
    const toLaosDate = (daysOffset: number) =>
      new Date(
        Date.now() + 7 * 60 * 60 * 1000 + daysOffset * 24 * 60 * 60 * 1000,
      )
        .toISOString()
        .slice(0, 10);
    return {
      todayLaos: toLaosDate(0),
      tomorrowLaos: toLaosDate(1),
    };
  }, []);

  const nextImmediateShifts = useMemo(() => {
    const sorted = [...activityShifts].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    const upcoming = sorted.filter((s) => s.date >= todayLaos);
    return (upcoming.length > 0 ? upcoming : sorted).slice(0, 3);
  }, [activityShifts, todayLaos]);

  const myUpcomingShifts = useMemo(() => {
    if (!currentUser) return [];
    const userDigits = currentUser.phone.replace(/\D/g, '');
    const userNameLower = currentUser.fullName.trim().toLowerCase();
    const userFirstLower = userNameLower.split(/\s+/)[0] || '';
    const userNickLower = currentUser.nickname?.trim().toLowerCase() || '';

    const matched = shifts
      .map((shift) => {
        const myParticipant = shift.participants.find(
          (p) =>
            p.volunteerId === currentUser.id ||
            (userDigits.length >= 7 && p.phone.replace(/\D/g, '') === userDigits),
        );
        const isAssignedLead =
          isLead &&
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

    const upcoming = matched.filter((m) => m.shift.date >= todayLaos);
    return upcoming.length > 0 ? upcoming : matched;
  }, [shifts, currentUser, isLead, todayLaos]);

  const followingShiftItems = useMemo(() => {
    const myIds = new Set(myUpcomingShifts.map((m) => m.shift.id));
    const followedSet = new Set(followedShiftIds);
    const sorted = [...shifts].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    const upcoming = sorted.filter((s) => s.date >= todayLaos);
    const pool = upcoming.length > 0 ? upcoming : sorted;

    const explicitlyFollowed = pool.filter((s) => followedSet.has(s.id));
    const afterAnchorDate =
      myUpcomingShifts[0]?.shift.date && myUpcomingShifts[0].shift.date >= todayLaos
        ? myUpcomingShifts[0].shift.date
        : todayLaos;
    const nextFollowing = pool.filter(
      (s) => !myIds.has(s.id) && !followedSet.has(s.id) && s.date >= afterAnchorDate,
    );

    const combined = [...explicitlyFollowed, ...nextFollowing];
    return combined.slice(0, 4).map((shift) => ({
      shift,
      isFollowed: followedSet.has(shift.id),
    }));
  }, [shifts, myUpcomingShifts, followedShiftIds, todayLaos]);

  const totalStats = useMemo(() => {
    let filled = 0;
    let needed = 0;
    for (const s of shifts) {
      const cap = getShiftCapacityState(s);
      filled += cap.totalActiveCount;
      needed += Math.max(0, cap.standardLimit - cap.regularCount);
    }
    const eligibleCertificates = aggregateVolunteerCertificates(
      shifts,
      certificateRecords,
    ).filter((c) => c.verified).length;
    return { filled, needed, eligibleCertificates };
  }, [shifts, certificateRecords]);

  const projectDates = useMemo(() => {
    const set = new Set<string>();
    activityShifts
      .filter((s) => !s.isPrepWindow)
      .forEach((s) => set.add(s.date));
    return Array.from(set).sort();
  }, [activityShifts]);

  const missionDateHeadline = useMemo(() => {
    const LAO_MONTHS = [
      'ມັງກອນ',
      'ກຸມພາ',
      'ມີນາ',
      'ເມສາ',
      'ພຶດສະພາ',
      'ມິຖຸນາ',
      'ກໍລະກົດ',
      'ສິງຫາ',
      'ກັນຍາ',
      'ຕຸລາ',
      'ພະຈິກ',
      'ທັນວາ',
    ];
    const validIso = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
    const onSiteMissionDates = shifts
      .filter((s) => !s.isPrepWindow && s.category !== 'online' && validIso(s.date))
      .map((s) => s.date)
      .sort();
    const fallbackDates = shifts
      .filter((s) => validIso(s.date))
      .map((s) => s.date)
      .sort();
    const dates = onSiteMissionDates.length > 0 ? onSiteMissionDates : fallbackDates;

    const startIso = dates[0] || '2027-01-09';
    const endIso = dates[dates.length - 1] || startIso;
    const startDt = new Date(`${startIso}T12:00:00Z`);
    const endDt = new Date(`${endIso}T12:00:00Z`);

    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime())) {
      return lang === 'lo'
        ? `ໂຄງການຜ່າຕັດ ${startIso} – ${endIso}`
        : `${startIso} – ${endIso} Surgical Mission`;
    }

    const startYear = startDt.getUTCFullYear();
    const endYear = endDt.getUTCFullYear();

    if (lang === 'lo') {
      const startDay = startDt.getUTCDate();
      const startMonth = LAO_MONTHS[startDt.getUTCMonth()] || '';
      const endDay = endDt.getUTCDate();
      const endMonth = LAO_MONTHS[endDt.getUTCMonth()] || '';
      if (startIso === endIso) {
        return `ໂຄງການຜ່າຕັດ ${startDay} ${startMonth} ${startYear}`;
      }
      if (startYear === endYear) {
        return `ໂຄງການຜ່າຕັດ ${startDay} ${startMonth} – ${endDay} ${endMonth} ${endYear}`;
      }
      return `ໂຄງການຜ່າຕັດ ${startDay} ${startMonth} ${startYear} – ${endDay} ${endMonth} ${endYear}`;
    }

    const formatEnShort = (dt: Date, includeYear: boolean) =>
      dt.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        ...(includeYear ? { year: 'numeric' } : {}),
        timeZone: 'UTC',
      });

    if (startIso === endIso) {
      return `${formatEnShort(startDt, true)} Surgical Mission`;
    }
    if (startYear === endYear) {
      return `${formatEnShort(startDt, false)} – ${formatEnShort(endDt, true)} Surgical Mission`;
    }
    return `${formatEnShort(startDt, true)} – ${formatEnShort(endDt, true)} Surgical Mission`;
  }, [shifts, lang]);

  const prepDates = useMemo(() => {
    const set = new Set<string>();
    activityShifts
      .filter((s) => Boolean(s.isPrepWindow))
      .forEach((s) => set.add(s.date));
    return Array.from(set).sort();
  }, [activityShifts]);

  const visibleDates = calendarScope === 'jan2027' ? projectDates : prepDates;
  const activeSelectedDate =
    selectedDate && visibleDates.includes(selectedDate) ? selectedDate : null;

  const filteredCalendarShifts = useMemo(() => {
    const base = activityShifts.filter((s) =>
      calendarScope === 'jan2027' ? !s.isPrepWindow : Boolean(s.isPrepWindow),
    );
    if (!activeSelectedDate) return base;
    return base.filter((s) => s.date === activeSelectedDate);
  }, [activityShifts, calendarScope, activeSelectedDate]);

  const handleConfirmDeleteCalendarShift = async () => {
    if (!pendingDeleteShift || !onDeleteCalendarShift) return;
    setCalendarBusy(true);
    setCalendarError(null);
    try {
      await onDeleteCalendarShift(pendingDeleteShift);
      setPendingDeleteShift(null);
    } catch (err) {
      setCalendarError(
        err instanceof Error ? err.message : 'Failed to remove shift from calendar.',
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
        err instanceof Error ? err.message : 'Failed to remove date from calendar.',
      );
    } finally {
      setCalendarBusy(false);
    }
  };

  const kanbanShifts = useMemo(
    () => shifts.filter((s) => s.category === 'activity' || s.category === 'online'),
    [shifts],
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
      setStatusError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  return (
    <div className="space-y-10">
      {/* 1. Upcoming & Live Updates Hero Split */}
      <section className="grid gap-6 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl bg-white border border-slate-200 p-6 sm:p-8">
          <div>
            <p className="text-xs font-semibold text-orange-700">
              {copy.locationBadge}
            </p>
            <h1 className="mt-2 text-lg sm:text-xl font-bold tracking-tight text-[#0F2942]">
              {copy.projectTitle}
            </h1>

            <div className="mt-4 rounded-xl bg-amber-300 border-2 border-orange-600 px-5 py-4 shadow-sm">
              <p className="text-lg sm:text-xl font-extrabold text-red-700 leading-snug">
                {copy.banner.reminder}
              </p>
              <p className="mt-1 text-base sm:text-lg font-bold text-[#0F2942] leading-snug">
                {copy.banner.reminderBilingual}
              </p>
            </div>

            <div className="mt-6">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-sm font-semibold text-[#0F2942]">
                  {copy.banner.nextShifts}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigateTab('schedule')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700 hover:text-orange-800 whitespace-nowrap shrink-0"
                >
                  {copy.banner.viewAll}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-[#FAF9F6] overflow-hidden">
                {nextImmediateShifts.map((shift) => {
                  const cap = getShiftCapacityState(shift);
                  const locked = isShiftWithin72Hours(shift);
                  const isTomorrow = shift.date === tomorrowLaos;
                  return (
                    <div
                      key={shift.id}
                      className={`flex flex-wrap items-center justify-between gap-3 ${
                        isTomorrow
                          ? 'bg-amber-50 border-l-4 border-l-orange-600 px-5 py-4 sm:py-5'
                          : 'px-4 py-2.5 text-sm'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          className={`flex flex-wrap items-center gap-2 ${
                            isTomorrow
                              ? 'text-xs sm:text-sm text-slate-700'
                              : 'text-xs text-slate-500'
                          }`}
                        >
                          {isTomorrow && (
                            <span className="inline-flex items-center rounded-md bg-orange-600 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                              {lang === 'lo' ? 'ມື້ອື່ນ · Tomorrow' : 'Tomorrow · ມື້ອື່ນ'}
                            </span>
                          )}
                          <span
                            className={`font-mono-tabular ${
                              isTomorrow
                                ? 'text-sm sm:text-base font-bold text-[#0F2942]'
                                : 'font-semibold text-[#0F2942]'
                            }`}
                          >
                            {shift.date}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono-tabular ${
                              isTomorrow ? 'font-semibold text-[#0F2942]' : ''
                            }`}
                          >
                            {shift.timeRange}
                          </span>
                          {locked && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                                <Lock className="h-3 w-3" />
                                {'< 72h Locked'}
                              </span>
                            </>
                          )}
                        </div>
                        <p
                          className={`mt-1 truncate ${
                            isTomorrow
                              ? 'text-base sm:text-lg font-extrabold text-[#0F2942]'
                              : 'font-semibold text-[#0F2942]'
                          }`}
                        >
                          {shift.activities.join(', ')}
                        </p>
                        <p
                          className={
                            isTomorrow
                              ? 'mt-0.5 text-xs sm:text-sm font-medium text-slate-700'
                              : 'text-xs text-slate-600'
                          }
                        >
                          Leads:{' '}
                          {shift.leaders
                            .map((l) =>
                              resolveLeaderDisplayName(l, directoryLeaders),
                            )
                            .join(', ')}
                          {shift.participants.length > 0
                            ? ` · ${shift.participants.map((p) => getDisplayName(p)).join(', ')}`
                            : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-mono-tabular font-bold ${
                            isTomorrow
                              ? 'text-lg sm:text-xl font-extrabold text-orange-700'
                              : 'text-sm text-[#0F2942]'
                          }`}
                        >
                          {cap.regularCount}/{cap.standardLimit} Vol
                        </span>
                        <p
                          className={
                            isTomorrow
                              ? 'text-xs sm:text-sm font-semibold text-orange-900'
                              : 'text-xs text-slate-500'
                          }
                        >
                          {cap.needsAdminApproval
                            ? '6+ Admin Approval'
                            : `${cap.standardLimit - cap.regularCount} open`}
                          {cap.unlimitedCount > 0
                            ? ` · +${cap.unlimitedCount} Lead/Core (∞)`
                            : ''}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Summary KPI Strip */}
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-slate-100 pt-5">
            <div>
              <p className="text-xs text-slate-500">{copy.banner.slotsFilled}</p>
              <p className="mt-0.5 font-mono-tabular text-2xl font-bold text-[#0F2942]">
                {totalStats.filled}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">{copy.banner.slotsNeeded}</p>
              <p className="mt-0.5 font-mono-tabular text-2xl font-bold text-orange-700">
                {totalStats.needed}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Certificates Ready</p>
              <p className="mt-0.5 font-mono-tabular text-2xl font-bold text-emerald-800">
                {totalStats.eligibleCertificates}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1 flex items-end justify-start sm:justify-end">
              <button
                type="button"
                onClick={() => onNavigateTab('account')}
                className="min-h-[42px] w-full sm:w-auto rounded-lg bg-orange-700 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-800 transition-colors whitespace-nowrap shrink-0"
              >
                {currentUser ? copy.account.myShiftsTitle : 'Apply / Certificates'}
              </button>
            </div>
          </div>
        </div>

        {/* Hero Photo Panel */}
        <div className="lg:col-span-5 relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 aspect-[3/2] lg:aspect-auto min-h-[260px] lg:min-h-[340px] group">
          <img
            src={HERO_PHOTOS[heroPhotoIdx].src}
            alt={HERO_PHOTOS[heroPhotoIdx].alt}
            className={`h-full w-full object-cover ${HERO_PHOTOS[heroPhotoIdx].positionClass} brightness-[1.02] contrast-[1.03] saturate-[1.04] lg:absolute lg:inset-0 transition-all duration-300`}
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#0F2942]/85 via-[#0F2942]/35 to-transparent" />
          <div className="absolute top-3 right-3 flex items-center gap-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() =>
                setHeroPhotoIdx(
                  (prev) => (prev - 1 + HERO_PHOTOS.length) % HERO_PHOTOS.length,
                )
              }
              aria-label="Previous photo"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/55 text-white hover:bg-slate-900/80 backdrop-blur-xs"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setHeroPhotoIdx((prev) => (prev + 1) % HERO_PHOTOS.length)
              }
              aria-label="Next photo"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/55 text-white hover:bg-slate-900/80 backdrop-blur-xs"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="absolute bottom-0 left-0 right-0 p-5 text-white flex items-end justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-orange-200">
                Mahosot Hospital · Zone A · Room 9/10
              </p>
              <p className="mt-1 text-base font-semibold">
                <button
                  type="button"
                  onClick={() => onNavigateTab('schedule')}
                  className="inline-flex items-center gap-1.5 text-left text-white hover:text-orange-200 underline decoration-white/45 underline-offset-4 transition-colors cursor-pointer"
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
                  aria-label={`Show photo ${idx + 1}`}
                  className={`h-2 rounded-full transition-all ${
                    idx === heroPhotoIdx
                      ? 'w-5 bg-orange-400'
                      : 'w-2 bg-white/60 hover:bg-white'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. My Upcoming Shift & Following */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942]">
              {lang === 'lo'
                ? 'ກະອາສາທີ່ຈະມາເຖິງຂອງຂ້ອຍ ແລະ ກະທີ່ຕິດຕາມ'
                : 'My Upcoming Shift & Following'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              {lang === 'lo'
                ? 'ກະອາສາທ່ານໄດ້ລົງຊື່ໄວ້ ແລະ ກະຕໍ່ໄປທີ່ທ່ານກຳລັງຕິດຕາມ.'
                : 'Your upcoming registered shift(s) and following shifts on the schedule.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currentUser && (
              <button
                type="button"
                onClick={() => onNavigateTab('account')}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copy.account.myShiftsTitle}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('schedule')}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-orange-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-800 whitespace-nowrap shrink-0"
            >
              {copy.banner.viewAll}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          {/* Column 1: My Upcoming Shift(s) */}
          <div className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F2942]">
                {lang === 'lo' ? 'ກະອາສາທີ່ຈະມາເຖິງຂອງຂ້ອຍ' : 'My Upcoming Shift(s)'}
              </h3>
              {currentUser && (
                <span className="font-mono-tabular text-xs font-semibold text-orange-700">
                  {myUpcomingShifts.length}{' '}
                  {lang === 'lo' ? 'ກະ' : myUpcomingShifts.length === 1 ? 'shift' : 'shifts'}
                </span>
              )}
            </div>

            {!currentUser ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center space-y-3">
                <p className="text-xs sm:text-sm text-slate-600">
                  {lang === 'lo'
                    ? 'ກະລຸນາເຂົ້າສູ່ລະບົບເພື່ອເບິ່ງກະອາສາທີ່ຈະມາເຖິງຂອງທ່ານ.'
                    : 'Sign in to see your upcoming shift(s) and manage shifts you follow.'}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('account')}
                  className="min-h-[38px] rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  {lang === 'lo' ? 'ເຂົ້າສູ່ລະບົບ / ສະໝັກ' : 'Sign In / Register'}
                </button>
              </div>
            ) : myUpcomingShifts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center space-y-3">
                <p className="text-xs sm:text-sm text-slate-600">
                  {lang === 'lo'
                    ? 'ທ່ານຍັງບໍ່ໄດ້ລົງທະບຽນເຂົ້າຮ່ວມກະອາສາໃດເທື່ອ.'
                    : 'You have not joined any upcoming shifts yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('schedule')}
                  className="min-h-[38px] rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-800"
                >
                  {lang === 'lo' ? 'ເລືອກກະອາສາໃນຕາຕະລາງ' : 'Join a Shift in Schedule'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {myUpcomingShifts.slice(0, 4).map(({ shift, myParticipant, isAssignedLead }, idx) => {
                  const isTomorrow = shift.date === tomorrowLaos;
                  const isNext = idx === 0;
                  const locked = isShiftWithin72Hours(shift);
                  const cap = getShiftCapacityState(shift);
                  const isPendingApproval =
                    myParticipant &&
                    getParticipantApprovalStatus(myParticipant) === 'pending_admin';
                  return (
                    <div
                      key={shift.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        isNext || isTomorrow
                          ? 'border-orange-300 bg-amber-50/90 border-l-4 border-l-orange-600'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              isTomorrow
                                ? 'bg-orange-600 text-white'
                                : isNext
                                  ? 'bg-[#0F2942] text-white'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isTomorrow
                              ? lang === 'lo'
                                ? 'ມື້ອື່ນ · Tomorrow'
                                : 'Tomorrow'
                              : isNext
                                ? lang === 'lo'
                                  ? 'ກະຕໍ່ໄປຂອງຂ້ອຍ'
                                  : 'My Next Shift'
                                : lang === 'lo'
                                  ? 'ກະທີ່ລົງໄວ້'
                                  : 'Upcoming'}
                          </span>
                          <span className="font-mono-tabular font-bold text-[#0F2942]">
                            {shift.date}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular text-slate-600">
                            {shift.timeRange}
                          </span>
                        </div>
                        <span className="font-mono-tabular text-xs font-bold text-[#0F2942]">
                          {cap.regularCount}/{cap.standardLimit} Vol
                        </span>
                      </div>

                      <p
                        className={`mt-1.5 font-bold text-[#0F2942] ${
                          isNext || isTomorrow ? 'text-sm sm:text-base' : 'text-sm'
                        }`}
                      >
                        {shift.activities.join(', ')}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                        <span>
                          Role:{' '}
                          <strong className="text-[#0F2942]">
                            {myParticipant?.role ||
                              (isAssignedLead ? 'Volunteer Lead' : currentUser.preferredRole)}
                          </strong>
                        </span>
                        {isPendingApproval && (
                          <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                            Pending Admin Approval (6th+)
                          </span>
                        )}
                        {locked && (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                            <Lock className="h-3 w-3" />
                            {'< 72h Locked'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Column 2: Following Shifts */}
          <div className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F2942]">
                {lang === 'lo' ? 'ກະຕໍ່ໄປ ແລະ ກະທີ່ຕິດຕາມ' : 'Following & Next Shifts'}
              </h3>
              <span className="font-mono-tabular text-xs text-slate-500">
                {followedShiftIds.length}{' '}
                {lang === 'lo' ? 'ກຳລັງຕິດຕາມ' : 'following'}
              </span>
            </div>

            {followingShiftItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500">
                {lang === 'lo'
                  ? 'ຍັງບໍ່ມີກະອາສາຕໍ່ໄປໃນຕາຕະລາງ.'
                  : 'No following shifts on the schedule yet.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {followingShiftItems.map(({ shift, isFollowed }) => {
                  const isTomorrow = shift.date === tomorrowLaos;
                  const cap = getShiftCapacityState(shift);
                  return (
                    <div
                      key={shift.id}
                      className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                        isTomorrow
                          ? 'border-orange-300 bg-amber-50/90 border-l-4 border-l-orange-600'
                          : isFollowed
                            ? 'border-orange-200 bg-white'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {isFollowed && (
                            <span className="inline-flex items-center gap-1 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-orange-800">
                              <Bookmark className="h-3 w-3 fill-orange-600 text-orange-600" />
                              {lang === 'lo' ? 'ກຳລັງຕິດຕາມ' : 'Following'}
                            </span>
                          )}
                          {isTomorrow && (
                            <span className="inline-flex items-center rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                              {lang === 'lo' ? 'ມື້ອື່ນ' : 'Tomorrow'}
                            </span>
                          )}
                          <span className="font-mono-tabular font-semibold text-[#0F2942]">
                            {shift.date}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular text-slate-600">
                            {shift.timeRange}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-[#0F2942] truncate">
                          {shift.activities.join(', ')}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Leads:{' '}
                          {shift.leaders
                            .map((l) =>
                              resolveLeaderDisplayName(l, directoryLeaders),
                            )
                            .join(', ') || 'Admin'}{' '}
                          ·{' '}
                          <span className="font-mono-tabular font-semibold text-[#0F2942]">
                            {cap.regularCount}/{cap.standardLimit} Vol
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {onToggleFollowShift && (
                          <button
                            type="button"
                            onClick={() => onToggleFollowShift(shift.id)}
                            className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                              isFollowed
                                ? 'border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <Bookmark
                              className={`h-3.5 w-3.5 ${
                                isFollowed
                                  ? 'fill-orange-600 text-orange-600'
                                  : 'text-slate-500'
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
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942]">
              {copy.overview.calendarTitle}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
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
                        : projectDates[0] || '2027-01-11'),
                    calendarScope === 'prep',
                  )
                }
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                {lang === 'lo' ? 'ເພີ່ມຕາຕະລາງ' : 'Add to Calendar'}
              </button>
            )}

            <div className="inline-flex items-center rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setCalendarScope('jan2027');
                  setSelectedDate(null);
                }}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  calendarScope === 'jan2027'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {copy.overview.jan2027Btn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalendarScope('prep');
                  setSelectedDate(null);
                }}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  calendarScope === 'prep'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {copy.overview.prepBtn}
              </button>
            </div>

            {activeSelectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="min-h-[36px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copy.overview.showAllDates}
              </button>
            )}
          </div>
        </div>

        {calendarError && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {calendarError}
          </div>
        )}

        {/* Date Picker Grid */}
        {visibleDates.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-[#FAF9F6] p-6 text-center text-xs text-slate-500">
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
                  (calendarScope === 'jan2027'
                    ? !s.isPrepWindow
                    : Boolean(s.isPrepWindow)),
              );
              const isSelected = activeSelectedDate === dateStr;
              const totalPeople = dayShifts.reduce(
                (acc, s) => acc + s.participants.length,
                0,
              );
              const dt = new Date(`${dateStr}T09:00:00+07:00`);
              const weekday = dt.toLocaleDateString('en-US', { weekday: 'short' });
              const dayNum = dateStr.slice(8, 10);
              const monthLabel = dt.toLocaleDateString('en-US', { month: 'short' });

              return (
                <div key={dateStr} className="relative">
                  <button
                    type="button"
                    onClick={() => setSelectedDate(isSelected ? null : dateStr)}
                    className={`flex w-full h-full flex-col items-start rounded-xl border p-3 text-left transition-colors min-h-[78px] ${
                      isSelected
                        ? 'border-orange-600 bg-orange-50/70 text-[#0F2942]'
                        : 'border-slate-200 bg-[#FAF9F6] hover:border-orange-400 text-[#0F2942]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between text-xs text-slate-500">
                      <span>{weekday}</span>
                      <span className="font-mono-tabular">{monthLabel}</span>
                    </div>
                    <span className="mt-0.5 font-mono-tabular text-lg font-bold">
                      {dayNum}
                    </span>
                    <span className="mt-1 font-mono-tabular text-[11px] text-slate-600">
                      {dayShifts.length} shifts · {totalPeople} vol
                    </span>
                  </button>

                  {isAdmin && onRemoveCalendarDate && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingRemoveDate({
                          date: dateStr,
                          shiftCount: dayShifts.length,
                          scope: calendarScope === 'prep' ? 'prep' : 'project',
                        })
                      }
                      aria-label={`Remove ${dateStr} from Schedule Calendar`}
                      title={`Remove ${dateStr} (${dayShifts.length} shift${dayShifts.length === 1 ? '' : 's'})`}
                      className="absolute right-2 top-8 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Filtered Day Shifts Detail List */}
        <div className="mt-6 border-t border-slate-100 pt-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-[#0F2942]">
              {activeSelectedDate
                ? `Shifts on ${activeSelectedDate}`
                : calendarScope === 'jan2027'
                  ? projectDates.length > 0
                    ? `All Schedule Calendar Shifts (${projectDates[0]} – ${projectDates[projectDates.length - 1]})`
                    : 'All Schedule Calendar Shifts'
                  : 'Upcoming 72-Hour Prep Shifts'}
            </h3>
            <span className="font-mono-tabular text-xs text-slate-500">
              {filteredCalendarShifts.length} shift(s)
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredCalendarShifts.map((shift) => (
              <div
                key={shift.id}
                className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-4 flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-mono-tabular font-semibold text-[#0F2942] flex items-center gap-1">
                      <CalendarIcon className="h-3.5 w-3.5 text-orange-600" />
                      {shift.date}
                    </span>
                    <span className="font-mono-tabular">{shift.timeRange}</span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-[#0F2942]">
                    {shift.activities.join(', ')}
                  </p>
                  <p className="text-xs text-slate-500">{shift.activitiesLo}</p>
                </div>

                <div className="pt-2 border-t border-slate-200/70 text-xs text-slate-700 flex items-center justify-between gap-2">
                  <span className="truncate">
                    <span className="font-medium">Volunteers: </span>
                    {shift.participants.length > 0
                      ? shift.participants.map((p) => getDisplayName(p)).join(', ')
                      : '0'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {isLead && onEditShift && (
                      <button
                        type="button"
                        onClick={() => onEditShift(shift)}
                        className="inline-flex items-center gap-1 text-orange-700 font-semibold hover:text-orange-900"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit
                      </button>
                    )}
                    {isAdmin && onDeleteCalendarShift && (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteShift(shift)}
                        className="inline-flex items-center gap-1 text-rose-700 font-semibold hover:text-rose-900"
                        aria-label={`Remove ${shift.date} ${shift.timeRange} from Schedule Calendar`}
                      >
                        <Trash2 className="h-3 w-3" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Shift Status Kanban Board */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942]">
              {copy.overview.kanbanTitle}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              {copy.overview.kanbanSubtitle}
            </p>
          </div>
          {!isLead && (
            <span className="text-xs text-slate-500">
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
                toneClass: 'text-amber-800',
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
                className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-4 flex flex-col max-h-[460px]"
              >
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div className={`flex items-center gap-2 text-sm font-semibold ${col.toneClass}`}>
                    <Icon className="h-4 w-4" />
                    <span>{col.label}</span>
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-slate-600">
                    {colShifts.length}
                  </span>
                </div>

                <div className="mt-3 space-y-2.5 overflow-y-auto pr-1">
                  {colShifts.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      No shifts in this column.
                    </p>
                  ) : (
                    colShifts.map((shift) => (
                      <div
                        key={shift.id}
                        draggable={isLead}
                        onDragStart={() => setDraggedShiftId(shift.id)}
                        className={`rounded-lg border border-slate-200 bg-white p-3 text-xs ${
                          isLead ? 'cursor-grab active:cursor-grabbing' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-slate-500">
                          <span className="font-mono-tabular font-semibold text-[#0F2942]">
                            {shift.date}
                          </span>
                          <span className="font-mono-tabular">{shift.timeRange}</span>
                        </div>
                        <p className="mt-1 font-semibold text-sm text-[#0F2942]">
                          {shift.activities.join(', ')}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-slate-600">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Users className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                            {shift.leaders
                              .map((l) =>
                                resolveLeaderDisplayName(l, directoryLeaders),
                              )
                              .join(', ')}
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
                          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center gap-2">
                            <select
                              aria-label={`Change status for ${shift.date} ${shift.activities.join(', ')}`}
                              value={shift.status}
                              onChange={(e) =>
                                onUpdateShiftStatus(
                                  shift,
                                  e.target.value as ShiftStatus,
                                )
                              }
                              className="flex-1 min-h-[34px] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-[#0F2942]"
                            >
                              <option value="Pending">Pending (ລໍຖ້າ)</option>
                              <option value="Complete">Complete (ສຳເລັດ)</option>
                              <option value="Not show up">Not show up (ບໍ່ໄດ້ມາ)</option>
                            </select>
                            {onEditShift && (
                              <button
                                type="button"
                                onClick={() => onEditShift(shift)}
                                className="min-h-[34px] rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800 hover:bg-orange-100"
                              >
                                Edit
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
        tone="danger"
        title="Remove Shift from Schedule Calendar?"
        description="This removes the selected shift from the Schedule Calendar and Volunteer Schedule."
        details={
          pendingDeleteShift
            ? [
                `${pendingDeleteShift.date} (${pendingDeleteShift.timeRange})`,
                pendingDeleteShift.activities.join(', '),
              ]
            : undefined
        }
        confirmLabel="Remove Shift"
        loading={calendarBusy}
        onConfirm={handleConfirmDeleteCalendarShift}
        onCancel={() => setPendingDeleteShift(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingRemoveDate)}
        tone="danger"
        title="Remove Date from Schedule Calendar?"
        description="All activity shifts on this date in the current calendar view will be removed."
        details={
          pendingRemoveDate
            ? [
                `Date: ${pendingRemoveDate.date}`,
                `Shifts to remove: ${pendingRemoveDate.shiftCount}`,
              ]
            : undefined
        }
        confirmLabel="Remove Date"
        loading={calendarBusy}
        onConfirm={handleConfirmRemoveCalendarDate}
        onCancel={() => setPendingRemoveDate(null)}
      />
    </div>
  );
};

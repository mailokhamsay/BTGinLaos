import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Trash2,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  DuplicateMatchCandidate,
  DuplicateMatchReason,
  ParticipationMode,
  RegistrationDeskType,
  ShiftCategory,
  ShiftParticipant,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  TimePeriod,
  UILanguage,
  VolunteerRole,
} from '../types/volunteer.ts';
import { apiService } from '../services/apiService.ts';
import {
  formatDateWithYear,
  getDisplayName,
  getModeLabel,
  getParticipantApprovalStatus,
  getPeriodLabel,
  getRegistrationDeskLabel,
  getRoleLabel,
  getShiftActivitiesText,
  getShiftCapacityState,
  getShiftCycleKey,
  getShiftYear,
  getSpokenLangLabel,
  getStatusLabel,
  isIsoDateString,
  MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
  normalizeCertificateNameKey,
  normalizePhoneKey,
  ONLINE_TASK_DEFAULT_SCHEDULE,
  ONLINE_TASK_FLEXIBLE_DATE,
  screenDuplicateParticipantsClient,
  sortShiftParticipants,
} from '../utils/shiftHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface AdminShiftModalProps {
  open: boolean;
  lang: UILanguage;
  shift: ShiftSlot | null; // null = create new shift
  shifts?: ShiftSlot[];
  defaultDate?: string;
  defaultIsPrepWindow?: boolean;
  defaultCategory?: ShiftCategory;
  isAdmin?: boolean;
  onDirtyChange?: (sourceKey: string, isDirty: boolean) => void;
  onSaved: (updatedOrCreated: ShiftSlot, prevSnapshot?: ShiftSlot) => void;
  onDeleted: (deletedId: string, deletedSnapshot?: ShiftSlot) => void;
  onClose: () => void;
}

const DIRTY_KEY = 'admin-shift-modal';

function computeDefaultCycle(dateStr: string, isPrep: boolean): string {
  const yr = getShiftYear(dateStr);
  if (isPrep) return `prep-${yr}`;
  const m = (dateStr || '').match(/^(\d{4})-(\d{2})-\d{2}$/);
  return m ? `${m[1]}-${m[2]}` : String(yr);
}

function formatMatchReason(reason: DuplicateMatchReason, lang: UILanguage): string {
  if (lang === 'lo') {
    if (reason === 'fullName') return 'ຊື່ເຕັມ';
    if (reason === 'nickname') return 'ຊື່ຫຼິ້ນ';
    if (reason === 'phone') return 'ເບີໂທ';
    return 'ອີເມວ';
  }
  if (reason === 'fullName') return 'Full Name';
  if (reason === 'nickname') return 'Nickname';
  if (reason === 'phone') return 'Phone';
  return 'Email';
}

export const AdminShiftModal: React.FC<AdminShiftModalProps> = ({
  open,
  lang,
  shift,
  shifts = [],
  defaultDate,
  defaultIsPrepWindow = false,
  defaultCategory = 'activity',
  isAdmin = false,
  onDirtyChange,
  onSaved,
  onDeleted,
  onClose,
}) => {
  const isEditing = Boolean(shift);
  const initialCategory: ShiftCategory = shift?.category || defaultCategory || 'activity';
  const initialDate =
    initialCategory === 'online'
      ? shift && isIsoDateString(shift.date)
        ? shift.date
        : ''
      : shift?.date || defaultDate || '2027-01-11';
  const initialPrep = Boolean(shift ? shift.isPrepWindow : defaultIsPrepWindow);

  const [date, setDate] = useState(initialDate);
  const [timeRange, setTimeRange] = useState(
    shift?.timeRange ||
      (initialCategory === 'online'
        ? ONLINE_TASK_DEFAULT_SCHEDULE
        : '09:30 - 11:30'),
  );
  const [startTime, setStartTime] = useState(
    shift?.startTime || (initialCategory === 'online' ? '09:00' : '09:30'),
  );
  const [period, setPeriod] = useState<TimePeriod>(shift?.period || 'Morning');
  const [category, setCategory] = useState<ShiftCategory>(initialCategory);
  const [deskType, setDeskType] = useState<RegistrationDeskType>(
    shift?.deskType || 'Registration Desk',
  );
  const [roleLabel, setRoleLabel] = useState(shift?.roleLabel || '');
  const [roleLabelLo, setRoleLabelLo] = useState(shift?.roleLabelLo || '');
  const [activitiesText, setActivitiesText] = useState(
    shift?.activities.join(', ') || '',
  );
  const [activitiesLo, setActivitiesLo] = useState(shift?.activitiesLo || '');
  const [leadersText, setLeadersText] = useState(shift?.leaders.join(', ') || '');
  const [minVolunteers, setMinVolunteers] = useState(shift?.minVolunteers ?? 2);
  const [maxVolunteers, setMaxVolunteers] = useState(
    Math.max(
      MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
      shift?.maxVolunteers ?? MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
    ),
  );
  const [status, setStatus] = useState<ShiftStatus>(shift?.status || 'Pending');
  const [notes, setNotes] = useState(shift?.notes || '');
  const [notesLo, setNotesLo] = useState(shift?.notesLo || '');
  const [isPrepWindow, setIsPrepWindow] = useState(initialPrep);
  const [cohortYear, setCohortYear] = useState<number>(
    shift?.cohortYear ||
      (isIsoDateString(initialDate) ? getShiftYear(initialDate) : 2027),
  );
  const [programCycle, setProgramCycle] = useState<string>(
    shift
      ? getShiftCycleKey(shift)
      : initialCategory === 'online'
        ? 'online-tasks'
        : computeDefaultCycle(initialDate, initialPrep),
  );

  // Manual volunteer add form
  const [volName, setVolName] = useState('');
  const [volNickname, setVolNickname] = useState('');
  const [volPhone, setVolPhone] = useState('');
  const [volEmail, setVolEmail] = useState('');
  const [volLang, setVolLang] = useState<SpokenLanguages>('LA+EN');
  const [volRole, setVolRole] = useState<VolunteerRole>('Volunteer');
  const [volMode, setVolMode] = useState<ParticipationMode>(
    initialCategory === 'online' ? 'online' : 'onsite',
  );
  const [volStatus, setVolStatus] = useState<ShiftStatus>('Pending');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const baselineValues = useMemo(() => {
    const baseCategory: ShiftCategory =
      shift?.category || defaultCategory || 'activity';
    const isBaseOnline = baseCategory === 'online';
    const baseDate = isBaseOnline
      ? shift && isIsoDateString(shift.date)
        ? shift.date
        : ''
      : shift?.date || defaultDate || '2027-01-11';
    const basePrep = Boolean(shift ? shift.isPrepWindow : defaultIsPrepWindow);
    const baseMax =
      baseCategory === 'registration'
        ? Math.max(1, shift?.maxVolunteers ?? 1)
        : Math.max(
            MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
            shift?.maxVolunteers ?? MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
          );
    return {
      date: baseDate,
      timeRange:
        shift?.timeRange ||
        (isBaseOnline ? ONLINE_TASK_DEFAULT_SCHEDULE : '09:30 - 11:30'),
      startTime: shift?.startTime || (isBaseOnline ? '09:00' : '09:30'),
      period: shift?.period || ('Morning' as TimePeriod),
      category: baseCategory,
      deskType: shift?.deskType || ('Registration Desk' as RegistrationDeskType),
      roleLabel: shift?.roleLabel || '',
      roleLabelLo: shift?.roleLabelLo || '',
      activitiesText: shift?.activities.join(', ') || '',
      activitiesLo: shift?.activitiesLo || '',
      leadersText: shift?.leaders.join(', ') || '',
      minVolunteers: shift?.minVolunteers ?? 2,
      maxVolunteers: baseMax,
      status: shift?.status || ('Pending' as ShiftStatus),
      notes: shift?.notes || '',
      notesLo: shift?.notesLo || '',
      isPrepWindow: isBaseOnline ? false : basePrep,
      cohortYear:
        shift?.cohortYear ||
        (isIsoDateString(baseDate) ? getShiftYear(baseDate) : 2027),
      programCycle: shift
        ? getShiftCycleKey(shift)
        : isBaseOnline
          ? 'online-tasks'
          : computeDefaultCycle(baseDate, basePrep),
    };
  }, [shift, defaultDate, defaultIsPrepWindow, defaultCategory]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setDate(baselineValues.date);
    setTimeRange(baselineValues.timeRange);
    setStartTime(baselineValues.startTime);
    setPeriod(baselineValues.period);
    setCategory(baselineValues.category);
    setDeskType(baselineValues.deskType);
    setRoleLabel(baselineValues.roleLabel);
    setRoleLabelLo(baselineValues.roleLabelLo);
    setActivitiesText(baselineValues.activitiesText);
    setActivitiesLo(baselineValues.activitiesLo);
    setLeadersText(baselineValues.leadersText);
    setMinVolunteers(baselineValues.minVolunteers);
    setMaxVolunteers(baselineValues.maxVolunteers);
    setStatus(baselineValues.status);
    setNotes(baselineValues.notes);
    setNotesLo(baselineValues.notesLo);
    setIsPrepWindow(baselineValues.isPrepWindow);
    setCohortYear(baselineValues.cohortYear);
    setProgramCycle(baselineValues.programCycle);
    setVolName('');
    setVolNickname('');
    setVolPhone('');
    setVolEmail('');
    setVolMode(baselineValues.category === 'online' ? 'online' : 'onsite');
    setVolStatus(baselineValues.status);
  }, [open, baselineValues]);

  const isDirty = useMemo(() => {
    if (!open) return false;
    const shiftFormChanged =
      date !== baselineValues.date ||
      timeRange !== baselineValues.timeRange ||
      startTime !== baselineValues.startTime ||
      period !== baselineValues.period ||
      category !== baselineValues.category ||
      (category === 'registration' && deskType !== baselineValues.deskType) ||
      roleLabel !== baselineValues.roleLabel ||
      roleLabelLo !== baselineValues.roleLabelLo ||
      activitiesText !== baselineValues.activitiesText ||
      activitiesLo !== baselineValues.activitiesLo ||
      leadersText !== baselineValues.leadersText ||
      minVolunteers !== baselineValues.minVolunteers ||
      maxVolunteers !== baselineValues.maxVolunteers ||
      status !== baselineValues.status ||
      notes !== baselineValues.notes ||
      notesLo !== baselineValues.notesLo ||
      isPrepWindow !== baselineValues.isPrepWindow ||
      cohortYear !== baselineValues.cohortYear ||
      programCycle !== baselineValues.programCycle;

    const addParticipantDraft =
      volName.trim().length > 0 ||
      volNickname.trim().length > 0 ||
      volPhone.trim().length > 0 ||
      volEmail.trim().length > 0;

    return shiftFormChanged || addParticipantDraft;
  }, [
    open,
    date,
    timeRange,
    startTime,
    period,
    category,
    deskType,
    roleLabel,
    roleLabelLo,
    activitiesText,
    activitiesLo,
    leadersText,
    minVolunteers,
    maxVolunteers,
    status,
    notes,
    notesLo,
    isPrepWindow,
    cohortYear,
    programCycle,
    volName,
    volNickname,
    volPhone,
    volEmail,
    baselineValues,
  ]);

  useEffect(() => {
    onDirtyChange?.(DIRTY_KEY, isDirty);
    return () => {
      onDirtyChange?.(DIRTY_KEY, false);
    };
  }, [isDirty, onDirtyChange]);

  // Duplicate volunteer screening against existing schedule roster
  const duplicateMatches = useMemo(() => {
    if (!open || !isEditing) return [];
    return screenDuplicateParticipantsClient(
      {
        fullName: volName,
        nickname: volNickname,
        phone: volPhone,
        email: volEmail,
      },
      shifts,
    ).slice(0, 5);
  }, [open, isEditing, volName, volNickname, volPhone, volEmail, shifts]);

  const alreadyOnCurrentShift = useMemo(() => {
    if (!shift) return false;
    const qName = normalizeCertificateNameKey(volName);
    const qPhone = normalizePhoneKey(volPhone);
    const qEmail = volEmail.trim().toLowerCase();
    return shift.participants.some((p) => {
      const pName = normalizeCertificateNameKey(p.name);
      const pPhone = normalizePhoneKey(p.phone);
      const pEmail = (p.email || '').trim().toLowerCase();
      return (
        (qName.length >= 2 && pName === qName) ||
        (qPhone.length >= 7 && pPhone && pPhone === qPhone) ||
        (qEmail.length >= 3 && pEmail && pEmail === qEmail)
      );
    });
  }, [shift, volName, volPhone, volEmail]);

  if (!open) return null;

  const handleCategoryChange = (nextCategory: ShiftCategory) => {
    setCategory(nextCategory);
    if (nextCategory === 'online') {
      setIsPrepWindow(false);
      setVolMode('online');
      if (!isEditing && date === (defaultDate || '2027-01-11')) {
        setDate('');
      }
      if (!timeRange.trim() || /^\d{2}:\d{2}\s*-\s*\d{2}:\d{2}$/.test(timeRange.trim())) {
        setTimeRange(ONLINE_TASK_DEFAULT_SCHEDULE);
      }
      if (!programCycle.trim() || programCycle.trim() === computeDefaultCycle(date, isPrepWindow)) {
        setProgramCycle('online-tasks');
      }
    } else {
      setVolMode('onsite');
      const restoredDate = isIsoDateString(date)
        ? date
        : defaultDate || '2027-01-11';
      if (!isIsoDateString(date)) {
        setDate(restoredDate);
      }
      if (timeRange.trim() === ONLINE_TASK_DEFAULT_SCHEDULE) {
        setTimeRange('09:30 - 11:30');
      }
      if (!programCycle.trim() || programCycle.trim() === 'online-tasks') {
        setProgramCycle(computeDefaultCycle(restoredDate, false));
      }
    }
  };

  const handleDateChange = (nextDate: string) => {
    const prevDateYear = isIsoDateString(date) ? getShiftYear(date) : cohortYear;
    const prevDefaultCycle =
      category === 'online'
        ? 'online-tasks'
        : computeDefaultCycle(date, isPrepWindow);
    setDate(nextDate);
    if (isIsoDateString(nextDate)) {
      const nextYear = getShiftYear(nextDate);
      if (cohortYear === prevDateYear) {
        setCohortYear(nextYear);
      }
      if (
        category !== 'online' &&
        (!programCycle.trim() || programCycle.trim() === prevDefaultCycle)
      ) {
        setProgramCycle(computeDefaultCycle(nextDate, isPrepWindow));
      }
    }
  };

  const handlePrepWindowToggle = (nextPrep: boolean) => {
    const prevDefaultCycle = computeDefaultCycle(date, isPrepWindow);
    setIsPrepWindow(nextPrep);
    if (!programCycle.trim() || programCycle.trim() === prevDefaultCycle) {
      setProgramCycle(computeDefaultCycle(date, nextPrep));
    }
  };

  const handleApplyDuplicateProfile = (candidate: DuplicateMatchCandidate) => {
    setVolName(candidate.fullName);
    setVolNickname(candidate.nickname || '');
    setVolPhone(candidate.phone || '');
    setVolEmail(candidate.email || '');
    if (candidate.languages) setVolLang(candidate.languages);
    if (candidate.preferredRole) setVolRole(candidate.preferredRole);
    if (candidate.participationMode) setVolMode(candidate.participationMode);
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    const activities = activitiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const leaders = leadersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const isOnlineCat = category === 'online';
    const resolvedDate = isOnlineCat
      ? isIsoDateString(date.trim())
        ? date.trim()
        : ONLINE_TASK_FLEXIBLE_DATE
      : date.trim();
    const resolvedTimeRange = isOnlineCat
      ? timeRange.trim() || ONLINE_TASK_DEFAULT_SCHEDULE
      : timeRange.trim();
    const resolvedStartTime = isOnlineCat
      ? startTime.trim() || '09:00'
      : startTime.trim();

    const parsedYear =
      Number.isFinite(Number(cohortYear)) && Number(cohortYear) >= 2020
        ? Number(cohortYear)
        : isIsoDateString(resolvedDate)
          ? getShiftYear(resolvedDate)
          : 2027;
    const resolvedCycle =
      programCycle.trim() ||
      (isOnlineCat
        ? 'online-tasks'
        : computeDefaultCycle(
            resolvedDate,
            category === 'activity' ? isPrepWindow : false,
          ));

    const payload = {
      date: resolvedDate,
      timeRange: resolvedTimeRange,
      startTime: resolvedStartTime,
      period: isOnlineCat ? 'Morning' : period,
      category,
      deskType: category === 'registration' ? deskType : undefined,
      roleLabel: roleLabel.trim() || undefined,
      roleLabelLo: roleLabelLo.trim() || undefined,
      activities,
      activitiesLo,
      leaders,
      minVolunteers: Number.isFinite(Number(minVolunteers))
        ? Math.max(0, Number(minVolunteers))
        : 2,
      maxVolunteers:
        category === 'registration'
          ? Math.max(1, Number(maxVolunteers) || 1)
          : Math.max(
              MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
              Number(maxVolunteers) || MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
            ),
      status,
      notes,
      notesLo,
      isPrepWindow: category === 'activity' ? isPrepWindow : false,
      cohortYear: parsedYear,
      programCycle: resolvedCycle,
    };

    try {
      if (isEditing && shift) {
        const prevSnapshot = structuredClone(shift);
        const updated = await apiService.adminUpdateShift(shift.id, payload);
        onDirtyChange?.(DIRTY_KEY, false);
        onSaved(updated, prevSnapshot);
      } else {
        const created = await apiService.adminCreateShift(payload);
        onDirtyChange?.(DIRTY_KEY, false);
        onSaved(created);
      }
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດບັນທຶກຮອບອາສາໄດ້.'
            : 'Failed to save shift.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddParticipant = async () => {
    if (!shift || volName.trim().length < 2) return;
    setBusy(true);
    setErrorMsg(null);
    const prevSnapshot = structuredClone(shift);
    try {
      const updated = await apiService.adminAddParticipant(shift.id, {
        name: volName.trim(),
        nickname: volNickname.trim() || undefined,
        phone: volPhone.trim() || '020 00000000',
        email: volEmail.trim() || undefined,
        languages: volLang,
        role: volRole,
        participationMode: volMode,
        status: volStatus,
      });
      onSaved(updated, prevSnapshot);
      setVolName('');
      setVolNickname('');
      setVolPhone('');
      setVolEmail('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດເພີ່ມອາສາສະໝັກໄດ້.'
            : 'Failed to add volunteer.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateParticipant = async (
    participant: ShiftParticipant,
    patch: { status?: ShiftStatus; participationMode?: ParticipationMode },
  ) => {
    if (!shift) return;
    setBusy(true);
    setErrorMsg(null);
    const prevSnapshot = structuredClone(shift);
    try {
      const updated = await apiService.adminUpdateParticipant(
        shift.id,
        participant.id,
        patch,
      );
      onSaved(updated, prevSnapshot);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດປັບປຸງຂໍ້ມູນອາສາສະໝັກໄດ້.'
            : 'Failed to update volunteer.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveParticipant = async (participantId: string) => {
    if (!shift) return;
    setBusy(true);
    setErrorMsg(null);
    const prevSnapshot = structuredClone(shift);
    try {
      const updated = await apiService.adminRemoveParticipant(
        shift.id,
        participantId,
      );
      onSaved(updated, prevSnapshot);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດນຳອາສາສະໝັກອອກຈາກຮອບໄດ້.'
            : 'Failed to remove volunteer.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDecideApproval = async (
    participantId: string,
    decision: 'approve' | 'decline',
  ) => {
    if (!shift) return;
    setBusy(true);
    setErrorMsg(null);
    const prevSnapshot = structuredClone(shift);
    try {
      const updated = await apiService.adminDecideShiftApproval(
        shift.id,
        participantId,
        decision,
      );
      onSaved(updated, prevSnapshot);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດອັບເດດການອະນຸມັດໄດ້.'
            : 'Failed to update volunteer approval.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!shift) return;
    setBusy(true);
    setErrorMsg(null);
    const deletedSnapshot = structuredClone(shift);
    try {
      await apiService.adminDeleteShift(shift.id);
      setConfirmDeleteOpen(false);
      onDirtyChange?.(DIRTY_KEY, false);
      onDeleted(shift.id, deletedSnapshot);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດລຶບຮອບອາສາໄດ້.'
            : 'Failed to delete shift.',
      );
      setConfirmDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-shift-modal-title"
      >
        <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-neutral-200 shadow-2xl p-6 text-[#111111]">
          <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4">
            <div>
              <h2
                id="admin-shift-modal-title"
                className="text-xl font-bold text-[#111111]"
              >
                {category === 'online'
                  ? lang === 'lo'
                    ? isEditing
                      ? 'ຜູ້ດູແລລະບົບ: ແກ້ໄຂໜ້າວຽກອອນລາຍ ແລະ ອາສາສະໝັກ'
                      : 'ຜູ້ດູແລລະບົບ: ເພີ່ມໜ້າວຽກອາສາອອນລາຍໃໝ່'
                    : isEditing
                      ? 'Admin: Edit Online Task & Volunteers'
                      : 'Admin: Add Online Volunteer Task'
                  : lang === 'lo'
                    ? isEditing
                      ? 'ຜູ້ດູແລລະບົບ: ແກ້ໄຂຮອບອາສາ ແລະ ລາຍຊື່ອາສາສະໝັກ'
                      : 'ຜູ້ດູແລລະບົບ: ເພີ່ມຮອບອາສາໃໝ່'
                    : isEditing
                      ? 'Admin: Edit Shift & Volunteers'
                      : 'Admin: Add New Shift'}
              </h2>
              <p className="mt-0.5 text-xs text-neutral-600">
                {category === 'online'
                  ? lang === 'lo'
                    ? 'ກຳນົດຊື່ໜ້າວຽກອອນລາຍ, ລາຍລະອຽດ, ກຳນົດສົ່ງ (ຖ້າມີ ຫຼື ປ່ອຍວ່າງໄວ້ເປັນແບບຍືດຫຍຸ່ນ), ແລະ ຈັດການອາສາສະໝັກ.'
                    : 'Configure task title, scope, optional target deadline (leave empty for Flexible / Ongoing), capacity, and assigned volunteers.'
                  : lang === 'lo'
                    ? 'ປັບປຸງວັນທີ, ເວລາ, ຈຳນວນຮັບ, ຜູ້ນຳອາສາ ແລະ ລາຍຊື່ອາສາສະໝັກໃນຮອບນີ້.'
                    : 'Manually update shift schedule, capacity, leaders, program cycle, and assigned volunteers.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-[#FCFCFA] hover:text-[#111111]"
              aria-label={lang === 'lo' ? 'ປິດໜ້າຕ່າງ' : 'Close modal'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {errorMsg && (
            <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSaveShift} className="mt-5 space-y-4">
            {/* Category & Status Row */}
            <div
              className={`grid gap-3 ${
                category === 'online' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
              }`}
            >
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {lang === 'lo' ? 'ປະເພດ' : 'Category'}
                </label>
                <select
                  value={category}
                  onChange={(e) =>
                    handleCategoryChange(e.target.value as ShiftCategory)
                  }
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                >
                  <option value="activity">
                    {lang === 'lo'
                      ? 'ຮອບລົງພື້ນທີ່ (PLAY / ກິດຈະກຳ)'
                      : 'On-Site Shift (PLAY / Activity)'}
                  </option>
                  <option value="registration">
                    {lang === 'lo'
                      ? 'ຮອບລົງພື້ນທີ່ (ມື້ລົງທະບຽນ)'
                      : 'On-Site Shift (Registration Day)'}
                  </option>
                  <option value="online">
                    {lang === 'lo'
                      ? 'ໜ້າວຽກອາສາອອນລາຍ (ທາງໄກ)'
                      : 'Online Volunteer Task (Remote)'}
                  </option>
                </select>
              </div>
              {category !== 'online' && (
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    {lang === 'lo' ? 'ຊ່ວງເວລາຂອງມື້' : 'Period'}
                  </label>
                  <select
                    value={period}
                    onChange={(e) => setPeriod(e.target.value as TimePeriod)}
                    className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  >
                    <option value="Morning">
                      {getPeriodLabel('Morning', lang)}
                    </option>
                    <option value="Afternoon">
                      {getPeriodLabel('Afternoon', lang)}
                    </option>
                    <option value="Evening">
                      {getPeriodLabel('Evening', lang)}
                    </option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {lang === 'lo' ? 'ສະຖານະ' : 'Status'}
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ShiftStatus)}
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                >
                  <option value="Pending">{getStatusLabel('Pending', lang)}</option>
                  <option value="Complete">
                    {getStatusLabel('Complete', lang)}
                  </option>
                  <option value="Not show up">
                    {getStatusLabel('Not show up', lang)}
                  </option>
                </select>
              </div>
            </div>

            {category === 'online' ? (
              <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-neutral-200 bg-[#FCFCFA] p-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#111111]">
                      {lang === 'lo'
                        ? 'ກຳນົດສົ່ງ (ບໍ່ບັງຄັບ)'
                        : 'Target Deadline (Optional)'}
                    </label>
                    {date && (
                      <button
                        type="button"
                        onClick={() => setDate('')}
                        className="text-[11px] font-semibold text-[#FB5A0A] hover:underline"
                      >
                        {lang === 'lo' ? 'ລ້າງ (ຍືດຫຍຸ່ນ)' : 'Clear (Flexible)'}
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={isIsoDateString(date) ? date : ''}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-neutral-600">
                    {lang === 'lo'
                      ? 'ປ່ອຍວ່າງໄວ້ເພື່ອສະແດງເປັນ "ຍືດຫຍຸ່ນ / ຕໍ່ເນື່ອງ"'
                      : 'Leave empty to display as Flexible / Ongoing'}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    {lang === 'lo' ? 'ປ້າຍໄລຍະເວລາ' : 'Schedule Label'}
                  </label>
                  <input
                    type="text"
                    value={timeRange}
                    onChange={(e) => setTimeRange(e.target.value)}
                    placeholder={ONLINE_TASK_DEFAULT_SCHEDULE}
                    className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-neutral-600">
                    {lang === 'lo'
                      ? 'ຕົວຢ່າງ: Flexible / Ongoing ຫຼື Pre-Mission'
                      : 'e.g. Flexible / Ongoing or Weekly Updates'}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {lang === 'lo' ? 'ວັນທີ (YYYY-MM-DD)' : 'Date (YYYY-MM-DD)'}
                    </label>
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {lang === 'lo' ? 'ຊ່ວງເວລາ' : 'Time Range'}
                    </label>
                    <input
                      type="text"
                      required
                      value={timeRange}
                      onChange={(e) => setTimeRange(e.target.value)}
                      placeholder="09:30 - 11:30"
                      className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {lang === 'lo' ? 'ເວລາເລີ່ມ (24 ຊົ່ວໂມງ)' : 'Start Time (24h)'}
                    </label>
                    <input
                      type="time"
                      required
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Multi-Year & Program Cycle */}
                <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-neutral-200 bg-[#FCFCFA] p-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {lang === 'lo'
                        ? 'ປີໂຄງການ (4 ຕົວເລກ)'
                        : 'Program Year (4-digit)'}
                    </label>
                    <input
                      type="number"
                      min={2024}
                      max={2100}
                      required
                      value={cohortYear}
                      onChange={(e) => setCohortYear(Number(e.target.value))}
                      className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-mono-tabular text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      {lang === 'lo'
                        ? 'ຮອບໂຄງການ / ລຸ້ນ (ຕົວຢ່າງ: 2027-01)'
                        : 'Program Cycle / Cohort (e.g. 2027-01)'}
                    </label>
                    <input
                      type="text"
                      value={programCycle}
                      onChange={(e) => setProgramCycle(e.target.value)}
                      placeholder={
                        lang === 'lo'
                          ? 'ຕົວຢ່າງ: 2027-01 ຫຼື prep-2026'
                          : 'e.g. 2027-01 or prep-2026'
                      }
                      className="w-full min-h-[38px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            {category === 'registration' && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    {lang === 'lo' ? 'ຈຸດປະຈຳການວັນລົງທະບຽນ' : 'Registration Desk Role'}
                  </label>
                  <select
                    value={deskType}
                    onChange={(e) =>
                      setDeskType(e.target.value as RegistrationDeskType)
                    }
                    className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  >
                    <option value="Registration Desk">
                      {getRegistrationDeskLabel('Registration Desk', lang)}
                    </option>
                    <option value="Computer Desk">
                      {getRegistrationDeskLabel('Computer Desk', lang)}
                    </option>
                    <option value="Discharge Desk">
                      {getRegistrationDeskLabel('Discharge Desk', lang)}
                    </option>
                    <option value="Nurses Desk Support">
                      {getRegistrationDeskLabel('Nurses Desk Support', lang)}
                    </option>
                    <option value="Exam Room Translation">
                      {getRegistrationDeskLabel('Exam Room Translation', lang)}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    {lang === 'lo' ? 'ປ້າຍບົດບາດ (ພາສາອັງກິດ)' : 'Role Label (English)'}
                  </label>
                  <input
                    type="text"
                    value={roleLabel}
                    onChange={(e) => setRoleLabel(e.target.value)}
                    placeholder={lang === 'lo' ? 'ຕົວຢ່າງ: Volunteer' : 'e.g. Volunteer'}
                    className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    {lang === 'lo' ? 'ປ້າຍບົດບາດ (ພາສາລາວ)' : 'Role Label (Lao)'}
                  </label>
                  <input
                    type="text"
                    value={roleLabelLo}
                    onChange={(e) => setRoleLabelLo(e.target.value)}
                    placeholder={lang === 'lo' ? 'ຕົວຢ່າງ: ອາສາສະໝັກ' : 'Lao role label'}
                    className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {category === 'online'
                    ? lang === 'lo'
                      ? 'ຊື່ໜ້າວຽກ (ພາສາອັງກິດ)'
                      : 'Task Title (English)'
                    : lang === 'lo'
                      ? 'ກິດຈະກຳ (ພາສາອັງກິດ, ຂັ້ນດ້ວຍຈຸດ)'
                      : 'Activities (English, comma-separated)'}
                </label>
                <input
                  type="text"
                  required
                  value={activitiesText}
                  onChange={(e) => setActivitiesText(e.target.value)}
                  placeholder={
                    category === 'online'
                      ? 'Facebook Post & Content'
                      : lang === 'lo'
                        ? 'PLAY, Storytelling'
                        : 'PLAY, Storytelling'
                  }
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {category === 'online'
                    ? lang === 'lo'
                      ? 'ຊື່ໜ້າວຽກ (ພາສາລາວ)'
                      : 'Task Title (Lao)'
                    : lang === 'lo'
                      ? 'ກິດຈະກຳ (ພາສາລາວ)'
                      : 'Activities (Lao)'}
                </label>
                <input
                  type="text"
                  value={activitiesLo}
                  onChange={(e) => setActivitiesLo(e.target.value)}
                  placeholder={
                    category === 'online'
                      ? lang === 'lo'
                        ? 'ໂພສ Facebook ແລະ ເນື້ອຫາປະຊາສຳພັນ'
                        : 'Lao task title'
                      : lang === 'lo'
                        ? 'ກິດຈະກຳຫຼິ້ນຮ່ວມກັບເດັກ'
                        : 'Lao translation of activities'
                  }
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {lang === 'lo' ? 'ຜູ້ນຳອາສາ' : 'Volunteer Leaders'}
                </label>
                <input
                  type="text"
                  value={leadersText}
                  onChange={(e) => setLeadersText(e.target.value)}
                  placeholder={
                    lang === 'lo'
                      ? 'ຊື່ຜູ້ນຳອາສາ (ຂັ້ນດ້ວຍຈຸດ)'
                      : 'Leader name(s), comma-separated'
                  }
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {lang === 'lo' ? 'ອາສາຂັ້ນຕ່ຳ' : 'Min Volunteers'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={minVolunteers}
                  onChange={(e) => setMinVolunteers(Number(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-mono-tabular text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {lang === 'lo'
                    ? category === 'registration'
                      ? 'ຈຳນວນຮັບມາດຕະຖານ (ຂັ້ນຕ່ຳ 1)'
                      : 'ຈຳນວນຮັບມາດຕະຖານ (ຂັ້ນຕ່ຳ 5)'
                    : category === 'registration'
                      ? 'Standard Volunteers (Min 1)'
                      : 'Standard Volunteers (Min 5)'}
                </label>
                <input
                  type="number"
                  min={
                    category === 'registration'
                      ? 1
                      : MIN_STANDARD_VOLUNTEERS_PER_SHIFT
                  }
                  max={30}
                  value={maxVolunteers}
                  onChange={(e) => setMaxVolunteers(Number(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-mono-tabular text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
                <p className="mt-1 text-[10px] text-neutral-600">
                  {lang === 'lo'
                    ? category === 'registration'
                      ? 'ຄົນທີ່ເກີນຈຳນວນຕ້ອງລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ'
                      : 'ຄົນທີ 6+ ຕ້ອງລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ; ຜູ້ນຳ ແລະ ທີມຫຼັກບໍ່ຈຳກັດ'
                    : category === 'registration'
                      ? 'Extra volunteers above limit require Admin approval'
                      : '6+ needs Admin approval; Leads & Core Team unlimited'}
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {category === 'online'
                    ? lang === 'lo'
                      ? 'ລາຍລະອຽດໜ້າວຽກ (ພາສາອັງກິດ, ບໍ່ບັງຄັບ)'
                      : 'Task Details / Scope (English, Optional)'
                    : lang === 'lo'
                      ? 'ໝາຍເຫດ (ພາສາອັງກິດ, ບໍ່ບັງຄັບ)'
                      : 'Notes (English, Optional)'}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    category === 'online'
                      ? 'Captions, bilingual EN/LA updates, event reminders...'
                      : lang === 'lo'
                        ? 'ຄຳແນະນຳເພີ່ມເຕີມເປັນພາສາອັງກິດ...'
                        : 'Special instructions or supply reminders...'
                  }
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  {category === 'online'
                    ? lang === 'lo'
                      ? 'ລາຍລະອຽດໜ້າວຽກ (ພາສາລາວ, ບໍ່ບັງຄັບ)'
                      : 'Task Details / Scope (Lao, Optional)'
                    : lang === 'lo'
                      ? 'ໝາຍເຫດ (ພາສາລາວ, ບໍ່ບັງຄັບ)'
                      : 'Notes (Lao, Optional)'}
                </label>
                <input
                  type="text"
                  value={notesLo}
                  onChange={(e) => setNotesLo(e.target.value)}
                  placeholder={
                    category === 'online'
                      ? lang === 'lo'
                        ? 'ຂຽນຄຳອະທິບາຍໜ້າວຽກອອນລາຍ...'
                        : 'Lao task description...'
                      : lang === 'lo'
                        ? 'ຄຳແນະນຳພິເສດ ຫຼື ອຸປະກອນທີ່ຕ້ອງກຽມ...'
                        : 'Lao notes or supply reminders...'
                  }
                  className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                />
              </div>
            </div>

            {category === 'activity' && (
              <label className="flex items-center gap-2.5 rounded-lg border border-neutral-200 bg-[#FCFCFA] px-3 py-2 text-xs font-medium text-[#111111] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPrepWindow}
                  onChange={(e) => handlePrepWindowToggle(e.target.checked)}
                  className="h-4 w-4 rounded border-neutral-300 accent-[#FB5A0A]"
                />
                <span>
                  {lang === 'lo'
                    ? 'ຊ່ວງກະກຽມ 72 ຊົ່ວໂມງ (ສະແດງໃນໝວດຊ່ວງກະກຽມເທິງປະຕິທິນ)'
                    : '72h Prep Window (list under Prep Window on Schedule Calendar)'}
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              {isEditing ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {category === 'online'
                    ? lang === 'lo'
                      ? 'ລຶບໜ້າວຽກ'
                      : 'Delete Task'
                    : lang === 'lo'
                      ? 'ລຶບຮອບອາສາ'
                      : 'Delete Shift'}
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] rounded-lg border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA]"
                >
                  {lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E04D05] disabled:opacity-50"
                >
                  {busy
                    ? lang === 'lo'
                      ? 'ກຳລັງບັນທຶກ...'
                      : 'Saving...'
                    : category === 'online'
                      ? isEditing
                        ? lang === 'lo'
                          ? 'ບັນທຶກໜ້າວຽກ'
                          : 'Save Task Changes'
                        : lang === 'lo'
                          ? 'ສ້າງໜ້າວຽກອອນລາຍ'
                          : 'Create Online Task'
                      : isEditing
                        ? lang === 'lo'
                          ? 'ບັນທຶກການປ່ຽນແປງ'
                          : 'Save Shift Changes'
                        : lang === 'lo'
                          ? 'ສ້າງຮອບອາສາ'
                          : 'Create Shift'}
                </button>
              </div>
            </div>
          </form>

          {/* Manage Participants Manually (when editing existing shift) */}
          {isEditing &&
            shift &&
            (() => {
              const cap = getShiftCapacityState(shift);
              return (
                <div className="mt-6 pt-5 border-t border-neutral-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#111111]">
                      {lang === 'lo'
                        ? `ອາສາສະໝັກໃນຮອບ (${cap.regularCount}/${cap.standardLimit} ທົ່ວໄປ · ${cap.leaderCount}/${cap.minLeaders} ຜູ້ນຳ)`
                        : `Assigned Volunteers (${cap.regularCount}/${cap.standardLimit} Regular · ${cap.leaderCount}/${cap.minLeaders} Leads)`}
                    </h3>
                    {cap.pendingApprovalCount > 0 && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                        {lang === 'lo'
                          ? `${cap.pendingApprovalCount} ລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ`
                          : `${cap.pendingApprovalCount} Pending Admin Approval`}
                      </span>
                    )}
                  </div>

                  <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-[#FCFCFA]">
                    {shift.participants.length === 0 ? (
                      <p className="px-4 py-4 text-xs text-neutral-600 text-center">
                        {lang === 'lo'
                          ? 'ຍັງບໍ່ມີອາສາສະໝັກໃນຮອບນີ້.'
                          : 'No volunteers assigned to this shift yet.'}
                      </p>
                    ) : (
                      sortShiftParticipants(shift.participants).map((p) => {
                        const isPending =
                          getParticipantApprovalStatus(p) === 'pending_admin';
                        const resolvedMode: ParticipationMode =
                          p.participationMode ||
                          (shift.category === 'online' ? 'online' : 'onsite');
                        const modeText = getModeLabel(resolvedMode, lang);
                        return (
                          <div
                            key={p.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-[#111111]">
                                {getDisplayName(
                                  p,
                                  lang === 'lo' ? 'ອາສາສະໝັກ' : 'Volunteer',
                                )}
                              </span>{' '}
                              <span className="text-neutral-600">
                                · {getRoleLabel(p.role, lang)} · {modeText} ·{' '}
                                {getSpokenLangLabel(p.languages, lang)} ·{' '}
                                <span className="font-mono-tabular">
                                  {p.phone}
                                </span>
                              </span>
                              {isPending && (
                                <span className="ml-2 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                  {lang === 'lo'
                                    ? 'ລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ'
                                    : 'Pending Admin Approval'}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {isPending && isAdmin && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      handleDecideApproval(p.id, 'approve')
                                    }
                                    className="min-h-[30px] inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    {lang === 'lo' ? 'ອະນຸມັດ' : 'Approve'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      handleDecideApproval(p.id, 'decline')
                                    }
                                    className="min-h-[30px] inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    {lang === 'lo' ? 'ປະຕິເສດ' : 'Decline'}
                                  </button>
                                </>
                              )}
                              <select
                                aria-label={
                                  lang === 'lo'
                                    ? `ຮູບແບບຂອງ ${getDisplayName(p)}`
                                    : `Mode for ${getDisplayName(p)}`
                                }
                                value={resolvedMode}
                                onChange={(e) =>
                                  handleUpdateParticipant(p, {
                                    participationMode: e.target
                                      .value as ParticipationMode,
                                  })
                                }
                                className="min-h-[32px] rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs text-[#111111]"
                              >
                                <option value="onsite">
                                  {getModeLabel('onsite', lang)}
                                </option>
                                <option value="online">
                                  {getModeLabel('online', lang)}
                                </option>
                                <option value="core_team">
                                  {getModeLabel('core_team', lang)}
                                </option>
                              </select>
                              <select
                                aria-label={
                                  lang === 'lo'
                                    ? `ສະຖານະຂອງ ${getDisplayName(p)}`
                                    : `Status for ${getDisplayName(p)}`
                                }
                                value={p.status}
                                onChange={(e) =>
                                  handleUpdateParticipant(p, {
                                    status: e.target.value as ShiftStatus,
                                  })
                                }
                                className="min-h-[32px] rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs text-[#111111]"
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
                              <button
                                type="button"
                                onClick={() => handleRemoveParticipant(p.id)}
                                disabled={busy}
                                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-md text-rose-700 hover:bg-rose-100"
                                title={
                                  lang === 'lo'
                                    ? 'ນຳອາສາສະໝັກອອກຈາກຮອບ'
                                    : 'Remove volunteer from shift'
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Add Volunteer Manually with Duplicate Screening */}
                  <div className="rounded-xl border border-neutral-200 bg-[#FCFCFA] p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-[#111111] flex items-center gap-1.5">
                      <UserPlus className="h-3.5 w-3.5 text-[#FB5A0A]" />
                      {lang === 'lo'
                        ? 'ເພີ່ມອາສາສະໝັກເຂົ້າຮອບດ້ວຍຕົນເອງ'
                        : 'Manually Add Volunteer to Shift'}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={volName}
                        onChange={(e) => setVolName(e.target.value)}
                        placeholder={
                          lang === 'lo'
                            ? 'ຊື່ ແລະ ນາມສະກຸນພາສາອັງກິດ (ສຳລັບໃບຢັ້ງຢືນ)'
                            : 'English Full Name (Certificate)'
                        }
                        className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={volNickname}
                        onChange={(e) => setVolNickname(e.target.value)}
                        placeholder={
                          lang === 'lo'
                            ? 'ຊື່ຫຼິ້ນ (ບໍ່ບັງຄັບ)'
                            : 'Nickname (optional)'
                        }
                        className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                      />
                      <input
                        type="tel"
                        value={volPhone}
                        onChange={(e) => setVolPhone(e.target.value)}
                        placeholder={
                          lang === 'lo'
                            ? 'ເບີໂທ (ຕົວຢ່າງ: 020 xxxx xxxx)'
                            : 'Phone (e.g. 020 xxxx xxxx)'
                        }
                        className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                      />
                      <input
                        type="email"
                        value={volEmail}
                        onChange={(e) => setVolEmail(e.target.value)}
                        placeholder={
                          lang === 'lo'
                            ? 'ອີເມວ (ບໍ່ບັງຄັບ)'
                            : 'Email (optional)'
                        }
                        className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs text-[#111111] focus:border-[#FB5A0A] focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <select
                          value={volMode}
                          onChange={(e) =>
                            setVolMode(e.target.value as ParticipationMode)
                          }
                          className="flex-1 min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2 py-1 text-xs text-[#111111]"
                        >
                          <option value="onsite">
                            {lang === 'lo'
                              ? 'ລົງພື້ນທີ່ (ໂຮງໝໍ)'
                              : 'On-Site (Hospital)'}
                          </option>
                          <option value="online">
                            {lang === 'lo'
                              ? 'ອອນລາຍ (ທາງໄກ)'
                              : 'Online (Remote)'}
                          </option>
                          <option value="core_team">
                            {getModeLabel('core_team', lang)}
                          </option>
                        </select>
                        <select
                          value={volLang}
                          onChange={(e) =>
                            setVolLang(e.target.value as SpokenLanguages)
                          }
                          className="w-28 min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2 py-1 text-xs text-[#111111]"
                        >
                          <option value="LA">
                            {getSpokenLangLabel('LA', lang)}
                          </option>
                          <option value="EN">
                            {getSpokenLangLabel('EN', lang)}
                          </option>
                          <option value="LA+EN">
                            {getSpokenLangLabel('LA+EN', lang)}
                          </option>
                        </select>
                      </div>
                      <select
                        value={volRole}
                        onChange={(e) =>
                          setVolRole(e.target.value as VolunteerRole)
                        }
                        className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2 py-1 text-xs text-[#111111]"
                      >
                        <option value="Volunteer">
                          {getRoleLabel('Volunteer', lang)}
                        </option>
                        <option value="Volunteer Lead">
                          {getRoleLabel('Volunteer Lead', lang)}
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
                      <select
                        value={volStatus}
                        onChange={(e) =>
                          setVolStatus(e.target.value as ShiftStatus)
                        }
                        className="min-h-[36px] rounded-lg border border-neutral-300 bg-white px-2 py-1 text-xs text-[#111111]"
                      >
                        <option value="Pending">
                          {lang === 'lo'
                            ? 'ສະຖານະ: ລໍຖ້າ'
                            : 'Status: Pending'}
                        </option>
                        <option value="Complete">
                          {lang === 'lo'
                            ? 'ສະຖານະ: ສຳເລັດ (ພ້ອມອອກໃບຢັ້ງຢືນ)'
                            : 'Status: Complete (Certificate Ready)'}
                        </option>
                        <option value="Not show up">
                          {lang === 'lo'
                            ? 'ສະຖານະ: ບໍ່ໄດ້ມາ'
                            : 'Status: Not show up'}
                        </option>
                      </select>
                    </div>

                    {/* Duplicate Volunteer Screening Banner (1 Person = 1 Profile) */}
                    {(alreadyOnCurrentShift || duplicateMatches.length > 0) && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="h-4 w-4 text-[#FB5A0A] shrink-0 mt-0.5" />
                          <div className="text-xs text-[#111111]">
                            <p className="font-bold">
                              {alreadyOnCurrentShift
                                ? lang === 'lo'
                                  ? 'ອາສາສະໝັກທ່ານນີ້ມີລາຍຊື່ໃນຮອບນີ້ແລ້ວ'
                                  : 'This volunteer is already assigned to this shift'
                                : lang === 'lo'
                                  ? 'ພົບຂໍ້ມູນອາສາສະໝັກທີ່ກົງກັນ (1 ຄົນ = 1 ບັນຊີ)'
                                  : 'Matching Existing Volunteer Found (1 Person = 1 Profile)'}
                            </p>
                            <p className="text-[11px] text-neutral-700">
                              {lang === 'lo'
                                ? 'ກົດເລືອກຂໍ້ມູນທີ່ມີຢູ່ແລ້ວ ເພື່ອໃຊ້ຊື່ ແລະ ເບີໂທດຽວກັນ ບໍ່ໃຫ້ນັບຊ້ຳ.'
                                : 'Use the existing profile below to keep spelling, phone, and certificate records unified without duplicating this person.'}
                            </p>
                          </div>
                        </div>
                        {duplicateMatches.length > 0 && (
                          <div className="space-y-1.5">
                            {duplicateMatches.map((m, idx) => (
                              <div
                                key={`${m.fullName}-${m.phone || idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#111111]">
                                    {m.fullName}
                                    {m.nickname ? ` (${m.nickname})` : ''}
                                  </p>
                                  <p className="text-neutral-600">
                                    {m.phone || m.phoneMasked}
                                    {m.email ? ` · ${m.email}` : ''}
                                    {m.totalShifts
                                      ? lang === 'lo'
                                        ? ` · ${m.totalShifts} ຮອບ`
                                        : ` · ${m.totalShifts} shift(s)`
                                      : ''}
                                    {m.cohortYears && m.cohortYears.length > 0
                                      ? ` · ${m.cohortYears.join(', ')}`
                                      : ''}
                                  </p>
                                  <p className="text-[10px] font-semibold text-[#FB5A0A]">
                                    {lang === 'lo' ? 'ກົງກັນທີ່: ' : 'Matched on: '}
                                    {m.reasons
                                      .map((r) => formatMatchReason(r, lang))
                                      .join(', ')}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleApplyDuplicateProfile(m)}
                                  className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-[#FB5A0A] bg-[#FB5A0A]/10 px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-[#FB5A0A] hover:text-white transition-colors shrink-0"
                                >
                                  <UserCheck className="h-3.5 w-3.5" />
                                  {lang === 'lo'
                                    ? 'ໃຊ້ຂໍ້ມູນທີ່ມີຢູ່ແລ້ວ'
                                    : 'Use Existing Profile'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleAddParticipant}
                      disabled={busy || volName.trim().length < 2}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {lang === 'lo' ? 'ເພີ່ມອາສາສະໝັກ' : 'Add Volunteer'}
                    </button>
                  </div>
                </div>
              );
            })()}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        lang={lang}
        title={lang === 'lo' ? 'ລຶບຮອບອາສານີ້ບໍ?' : 'Delete Shift?'}
        description={
          shift
            ? lang === 'lo'
              ? `ຢືນຢັນການລຶບຮອບວັນທີ ${formatDateWithYear(shift.date, lang)} (${shift.timeRange}) — ${getShiftActivitiesText(shift, lang)}?`
              : `Delete ${formatDateWithYear(shift.date, lang)} (${shift.timeRange}) — ${getShiftActivitiesText(shift, lang)}?`
            : ''
        }
        confirmLabel={lang === 'lo' ? 'ລຶບຮອບອາສາ' : 'Delete Shift'}
        tone="danger"
        loading={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
};

import type {
  CertificateType,
  CertificateVerificationRecord,
  DuplicateMatchCandidate,
  DuplicateMatchReason,
  LeaderContact,
  ParticipantApprovalStatus,
  ParticipationMode,
  RegistrationDeskType,
  ShiftNotification,
  ShiftParticipant,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  TimePeriod,
  UILanguage,
  VolunteerAttendanceSummary,
  VolunteerCertificateSummary,
  VolunteerRole,
  VolunteerUser,
} from '../types/volunteer.ts';
import { getLeaderPhone, WHATSAPP_GROUP_INVITE_URL } from '../data/initialSchedule.ts';

export const LOCK_HOURS = 72;
export const LOCK_MS = LOCK_HOURS * 60 * 60 * 1000;
export const WEEK_LOCK_HOURS = 168; // 7 days before shift start
export const WEEK_LOCK_MS = WEEK_LOCK_HOURS * 60 * 60 * 1000;
export const MIN_STANDARD_VOLUNTEERS_PER_SHIFT = 5;
export const MIN_LEADERS_PER_SHIFT = 2;
export const ONLINE_TASK_FLEXIBLE_DATE = 'Flexible';
export const ONLINE_TASK_DEFAULT_SCHEDULE = 'Flexible / Ongoing';

export function isIsoDateString(value?: string | null): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test((value || '').trim());
}

export function isOnlineTask(
  shift?: Pick<ShiftSlot, 'category'> | null,
): boolean {
  return shift?.category === 'online';
}

export function hasOnlineTaskDeadline(
  shift?: Pick<ShiftSlot, 'category' | 'date'> | null,
): boolean {
  return Boolean(shift && shift.category === 'online' && isIsoDateString(shift.date));
}

export function getOnlineTaskScheduleBadge(
  shift: Pick<ShiftSlot, 'category' | 'date' | 'timeRange'>,
  lang: UILanguage,
): { hasDeadline: boolean; label: string; subLabel?: string } {
  if (hasOnlineTaskDeadline(shift)) {
    const formatted = formatDateWithYear(shift.date, lang);
    return {
      hasDeadline: true,
      label:
        lang === 'lo'
          ? `ກຳນົດເປົ້າໝາຍ: ${formatted}`
          : `Target Deadline: ${formatted}`,
      subLabel:
        shift.timeRange &&
        !/flexible|ongoing/i.test(shift.timeRange)
          ? shift.timeRange
          : undefined,
    };
  }
  const customRange = (shift.timeRange || '').trim();
  const isDefaultFlexible =
    !customRange ||
    /^(flexible(\s*\(online\)|\s*\/\s*ongoing)?|ongoing)$/i.test(customRange);
  return {
    hasDeadline: false,
    label:
      lang === 'lo' ? 'ຍືດຫຍຸ່ນ / ຕໍ່ເນື່ອງ' : 'Flexible / Ongoing',
    subLabel: isDefaultFlexible ? undefined : customRange,
  };
}

const EN_MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const EN_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const LO_MONTHS = [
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

const EN_WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN_WEEKDAYS_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const LO_WEEKDAYS = [
  'ວັນອາທິດ',
  'ວັນຈັນ',
  'ວັນອັງຄານ',
  'ວັນພຸດ',
  'ວັນພະຫັດ',
  'ວັນສຸກ',
  'ວັນເສົາ',
];

export function isExemptFromShiftLimit(
  subject?: {
    role?: VolunteerRole | string | null;
    preferredRole?: VolunteerRole | string | null;
    participationMode?: ParticipationMode | null;
  } | null,
): boolean {
  if (!subject) return false;
  const role = subject.role || subject.preferredRole;
  if (role === 'Volunteer Lead' || role === 'Admin') return true;
  if (subject.participationMode === 'core_team') return true;
  return false;
}

export function getParticipantApprovalStatus(
  participant?: Pick<ShiftParticipant, 'approvalStatus'> | null,
): ParticipantApprovalStatus {
  return participant?.approvalStatus || 'approved';
}

/**
 * Strict priority order for shift Role & Volunteer Info columns:
 * 0: Admin / BTG Core Team
 * 1: Volunteer Lead
 * 2: Confirmed / active regular Volunteer
 * 3: Pending Admin Approval (overflow 6th+ volunteer waiting for approval)
 */
export function getParticipantSortPriority(
  participant: Pick<
    ShiftParticipant,
    'role' | 'participationMode' | 'approvalStatus'
  >,
): number {
  if (getParticipantApprovalStatus(participant) === 'pending_admin') {
    return 3;
  }
  const normalizedRole = String(participant.role || '')
    .trim()
    .toLowerCase();
  if (
    participant.role === 'Admin' ||
    participant.participationMode === 'core_team' ||
    normalizedRole === 'admin' ||
    normalizedRole.includes('btg core') ||
    normalizedRole.includes('core team') ||
    normalizedRole.includes('btg team')
  ) {
    return 0;
  }
  if (
    participant.role === 'Volunteer Lead' ||
    normalizedRole === 'volunteer lead' ||
    normalizedRole === 'volunteer leader'
  ) {
    return 1;
  }
  return 2;
}

function getParticipantJoinTimeMs(participant: ShiftParticipant): number {
  if (!participant.joinedAt) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(participant.joinedAt);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

export function sortShiftParticipants(
  participants: ShiftParticipant[],
): ShiftParticipant[] {
  if (!Array.isArray(participants) || participants.length <= 1) {
    return Array.isArray(participants) ? [...participants] : [];
  }
  return participants
    .map((participant, index) => ({ participant, index }))
    .sort((a, b) => {
      const priorityDiff =
        getParticipantSortPriority(a.participant) -
        getParticipantSortPriority(b.participant);
      if (priorityDiff !== 0) return priorityDiff;

      // Within Tier 0, put Admin before non-Admin BTG Core Team
      if (getParticipantSortPriority(a.participant) === 0) {
        const aIsAdmin = a.participant.role === 'Admin' ? 0 : 1;
        const bIsAdmin = b.participant.role === 'Admin' ? 0 : 1;
        if (aIsAdmin !== bIsAdmin) return aIsAdmin - bIsAdmin;
      }

      // Tie-breaker 1: earliest join timestamp first
      const timeA = getParticipantJoinTimeMs(a.participant);
      const timeB = getParticipantJoinTimeMs(b.participant);
      if (timeA !== timeB) return timeA - timeB;

      // Tie-breaker 2: alphabetical by display name
      const nameDiff = getDisplayName(a.participant).localeCompare(
        getDisplayName(b.participant),
        undefined,
        { sensitivity: 'base' },
      );
      if (nameDiff !== 0) return nameDiff;

      // Tie-breaker 3: original array index for stability
      return a.index - b.index;
    })
    .map((entry) => entry.participant);
}

export function getSortedDistinctParticipantRoleLabels(
  participants: ShiftParticipant[],
  lang: UILanguage,
): string[] {
  if (!Array.isArray(participants) || participants.length === 0) return [];

  const entries = new Map<
    string,
    { priority: number; subPriority: number; label: string }
  >();

  for (const p of sortShiftParticipants(participants)) {
    const priority = getParticipantSortPriority(p);
    let label: string;
    let subPriority = 0;

    if (priority === 3) {
      label =
        lang === 'lo' ? 'ລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ' : 'Pending Admin Approval';
    } else if (priority === 0) {
      if (p.role === 'Admin') {
        label = getRoleLabel('Admin', lang);
        subPriority = 0;
      } else {
        label = getModeLabel('core_team', lang);
        subPriority = 1;
      }
    } else if (priority === 1) {
      label = getRoleLabel('Volunteer Lead', lang);
    } else {
      label = getRoleLabel(p.role || 'Volunteer', lang);
      subPriority = p.role === 'Volunteer' ? 0 : 1;
    }

    const key = `${priority}:${label.toLowerCase()}`;
    if (!entries.has(key)) {
      entries.set(key, { priority, subPriority, label });
    }
  }

  return Array.from(entries.values())
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.subPriority !== b.subPriority) return a.subPriority - b.subPriority;
      return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
    })
    .map((entry) => entry.label);
}

export type ParticipantRoleGroupKey =
  | 'admin_core'
  | 'volunteer_lead'
  | 'volunteer'
  | 'pending_admin';

export interface ParticipantRoleGroupMeta {
  key: ParticipantRoleGroupKey;
  priority: number;
  label: string;
}

export function getParticipantRoleGroupMeta(
  participant: Pick<
    ShiftParticipant,
    'role' | 'participationMode' | 'approvalStatus'
  >,
  lang: UILanguage,
): ParticipantRoleGroupMeta {
  const priority = getParticipantSortPriority(participant);
  if (priority === 3) {
    return {
      key: 'pending_admin',
      priority: 3,
      label:
        lang === 'lo' ? 'ລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ' : 'Pending Admin Approval',
    };
  }
  if (priority === 0) {
    return {
      key: 'admin_core',
      priority: 0,
      label:
        lang === 'lo'
          ? 'ຜູ້ດູແລລະບົບ / ທີມຫຼັກ BtG'
          : 'Admin / BTG Core Team',
    };
  }
  if (priority === 1) {
    return {
      key: 'volunteer_lead',
      priority: 1,
      label: getRoleLabel('Volunteer Lead', lang),
    };
  }
  return {
    key: 'volunteer',
    priority: 2,
    label: getRoleLabel('Volunteer', lang),
  };
}

export function groupSortedShiftParticipants(
  participants: ShiftParticipant[],
  lang: UILanguage,
): Array<ParticipantRoleGroupMeta & { items: ShiftParticipant[] }> {
  const sorted = sortShiftParticipants(participants);
  const groups: Array<ParticipantRoleGroupMeta & { items: ShiftParticipant[] }> =
    [];
  for (const p of sorted) {
    const meta = getParticipantRoleGroupMeta(p, lang);
    const last = groups[groups.length - 1];
    if (last && last.key === meta.key) {
      last.items.push(p);
    } else {
      groups.push({ ...meta, items: [p] });
    }
  }
  return groups;
}

export function getShiftStartTimestamp(
  shift: Pick<ShiftSlot, 'date' | 'startTime'>,
): number {
  if (!isIsoDateString(shift.date)) {
    return Number.POSITIVE_INFINITY;
  }
  const [year, month, day] = shift.date.split('-').map(Number);
  const [hour, minute] = (shift.startTime || '09:30').split(':').map(Number);
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+07:00`;
  return new Date(iso).getTime();
}

export function isShiftWithin72Hours(
  shift: Pick<ShiftSlot, 'date' | 'startTime'> & Partial<Pick<ShiftSlot, 'category'>>,
  nowMs = Date.now(),
): boolean {
  if (shift.category === 'online' || !isIsoDateString(shift.date)) {
    return false;
  }
  const shiftStart = getShiftStartTimestamp(shift);
  if (!Number.isFinite(shiftStart)) return false;
  return shiftStart - nowMs < LOCK_MS;
}

export function isShiftWithinOneWeek(
  shift: Pick<ShiftSlot, 'date' | 'startTime'> & Partial<Pick<ShiftSlot, 'category'>>,
  nowMs = Date.now(),
): boolean {
  if (shift.category === 'online' || !isIsoDateString(shift.date)) {
    return false;
  }
  const shiftStart = getShiftStartTimestamp(shift);
  if (!Number.isFinite(shiftStart)) return false;
  return shiftStart - nowMs < WEEK_LOCK_MS;
}

export function getHoursUntilShift(
  shift: Pick<ShiftSlot, 'date' | 'startTime'>,
  nowMs = Date.now(),
): number {
  const shiftStart = getShiftStartTimestamp(shift);
  if (!Number.isFinite(shiftStart)) return Number.POSITIVE_INFINITY;
  const diff = shiftStart - nowMs;
  return Math.round(diff / (60 * 60 * 1000));
}

export function getPlannedScheduleShifts<
  T extends Pick<ShiftSlot, 'isPrepWindow' | 'category'>,
>(shifts: T[]): T[] {
  return shifts.filter((s) => !s.isPrepWindow && s.category !== 'online');
}

export function getShiftPlanTimingMeta(
  shift: Pick<ShiftSlot, 'date' | 'startTime' | 'isPrepWindow'>,
  lang: UILanguage,
  nowMs = Date.now(),
): {
  isTomorrowOnPlan: boolean;
  diffMs: number;
  isUpcoming: boolean;
  days: number;
  hours: number;
  countdownLabel: string;
  badgeLabel: string;
} {
  if (!isIsoDateString(shift.date)) {
    return {
      isTomorrowOnPlan: false,
      diffMs: 0,
      isUpcoming: false,
      days: 0,
      hours: 0,
      countdownLabel: '',
      badgeLabel: lang === 'lo' ? 'ຍືດຫຍຸ່ນ / ຕໍ່ເນື່ອງ' : 'Flexible / Ongoing',
    };
  }
  const LAOS_OFFSET_MS = 7 * 60 * 60 * 1000;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const tomorrowLaos = new Date(nowMs + LAOS_OFFSET_MS + DAY_MS)
    .toISOString()
    .slice(0, 10);
  const isTomorrowOnPlan = !shift.isPrepWindow && shift.date === tomorrowLaos;
  const rawDiffMs = getShiftStartTimestamp(shift) - nowMs;
  const diffMs = Math.max(0, rawDiffMs);
  const isUpcoming = rawDiffMs > 0;
  const totalHours = Math.floor(diffMs / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const countdownLabel =
    lang === 'lo'
      ? `${days} ມື້:${String(hours).padStart(2, '0')} ຊມ`
      : `${days}d:${String(hours).padStart(2, '0')}h`;
  const badgeLabel = isTomorrowOnPlan
    ? lang === 'lo'
      ? 'ມື້ອື່ນ'
      : 'Tomorrow'
    : isUpcoming
      ? countdownLabel
      : lang === 'lo'
        ? 'ກຳລັງດຳເນີນ'
        : 'Now';

  return {
    isTomorrowOnPlan,
    diffMs,
    isUpcoming,
    days,
    hours,
    countdownLabel,
    badgeLabel,
  };
}

export function isLeadOrAdminRole(
  role?: VolunteerRole | string | null,
): boolean {
  return role === 'Volunteer Lead' || role === 'Admin';
}

export function getParticipantMode(
  participant: Pick<ShiftParticipant, 'participationMode'>,
  shift?: Pick<ShiftSlot, 'category'>,
): ParticipationMode {
  if (participant.participationMode === 'online') return 'online';
  if (participant.participationMode === 'core_team') return 'core_team';
  if (participant.participationMode === 'onsite') return 'onsite';
  return shift?.category === 'online' ? 'online' : 'onsite';
}

export function normalizeCertificateNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function getDisplayName(
  subject?: {
    nickname?: string | null;
    fullName?: string | null;
    name?: string | null;
  } | null,
  fallback = 'Volunteer',
): string {
  const nick = subject?.nickname?.trim();
  if (nick) return nick;
  const full = subject?.fullName?.trim();
  if (full) return full;
  const name = subject?.name?.trim();
  if (name) return name;
  return fallback;
}

export function resolveLeaderDisplayName(
  leaderName: string,
  leadersList?: Array<{ name: string; nickname?: string }>,
): string {
  const clean = leaderName.trim();
  if (!clean) return 'Admin';
  if (!leadersList || leadersList.length === 0) return clean;
  const cleanLower = clean.toLowerCase();
  const cleanFirst = cleanLower.split(/\s+/)[0] || '';
  const matched =
    leadersList.find((l) => l.name.trim().toLowerCase() === cleanLower) ||
    leadersList.find((l) => {
      const lLower = l.name.trim().toLowerCase();
      const lFirst = lLower.split(/\s+/)[0] || '';
      return (
        (cleanFirst.length >= 2 && lFirst === cleanFirst) ||
        lLower === cleanFirst
      );
    });
  if (matched) {
    return matched.nickname?.trim() || matched.name.trim() || clean;
  }
  return clean;
}

// --- Multi-Year & Cohort Helpers ---

export function getShiftYear(
  shiftOrDate: Pick<ShiftSlot, 'date' | 'cohortYear'> | string,
): number {
  if (typeof shiftOrDate !== 'string') {
    if (
      typeof shiftOrDate.cohortYear === 'number' &&
      shiftOrDate.cohortYear >= 2020 &&
      shiftOrDate.cohortYear <= 2100
    ) {
      return shiftOrDate.cohortYear;
    }
    const match = (shiftOrDate.date || '').match(/^(\d{4})-\d{2}-\d{2}$/);
    if (match) return Number(match[1]);
    return new Date().getFullYear();
  }
  const match = shiftOrDate.match(/^(\d{4})-\d{2}-\d{2}$/);
  if (match) return Number(match[1]);
  const yrMatch = shiftOrDate.match(/\b(20\d{2})\b/);
  if (yrMatch) return Number(yrMatch[1]);
  return new Date().getFullYear();
}

export function getShiftCycleKey(
  shift: Pick<ShiftSlot, 'date' | 'cohortYear' | 'programCycle' | 'isPrepWindow'>,
): string {
  if (shift.programCycle && shift.programCycle.trim()) {
    return shift.programCycle.trim();
  }
  if (shift.isPrepWindow) {
    return `prep-${getShiftYear(shift)}`;
  }
  const match = (shift.date || '').match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (match) {
    return `${match[1]}-${match[2]}`;
  }
  return String(getShiftYear(shift));
}

export function formatCycleLabel(cycleKey: string, lang: UILanguage): string {
  if (cycleKey === 'online-tasks') {
    return lang === 'lo' ? 'ໜ້າວຽກອອນລາຍ' : 'Online Tasks';
  }
  const prepMatch = cycleKey.match(/^prep-(\d{4})$/);
  if (prepMatch) {
    return lang === 'lo'
      ? `ຊ່ວງກະກຽມ ${prepMatch[1]}`
      : `Prep Window ${prepMatch[1]}`;
  }
  const ymMatch = cycleKey.match(/^(\d{4})-(\d{2})$/);
  if (ymMatch) {
    const year = ymMatch[1];
    const monthIdx = Math.max(0, Math.min(11, Number(ymMatch[2]) - 1));
    return lang === 'lo'
      ? `${LO_MONTHS[monthIdx]} ${year}`
      : `${EN_MONTHS_SHORT[monthIdx]} ${year}`;
  }
  return cycleKey;
}

export function getAvailableYears(
  shifts: Array<Pick<ShiftSlot, 'date' | 'cohortYear'>>,
): number[] {
  const set = new Set<number>();
  for (const s of shifts) {
    set.add(getShiftYear(s));
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function getAvailableCycles(
  shifts: Array<
    Pick<ShiftSlot, 'date' | 'cohortYear' | 'programCycle' | 'isPrepWindow'>
  >,
  yearFilter?: number | 'all',
): string[] {
  const set = new Set<string>();
  for (const s of shifts) {
    if (yearFilter && yearFilter !== 'all' && getShiftYear(s) !== yearFilter) {
      continue;
    }
    set.add(getShiftCycleKey(s));
  }
  return Array.from(set).sort();
}

export function formatDateWithYear(
  dateStr: string,
  lang: UILanguage,
  options?: { includeWeekday?: boolean; long?: boolean },
): string {
  if (!dateStr) return '';
  let isoDate = dateStr.trim();
  if (/^(flexible(\s*\/\s*ongoing)?|ongoing)$/i.test(isoDate)) {
    return lang === 'lo' ? 'ຍືດຫຍຸ່ນ / ຕໍ່ເນື່ອງ' : 'Flexible / Ongoing';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return dateStr;
    const laos = new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
    isoDate = laos.toISOString().slice(0, 10);
  }
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(d.getTime())) return dateStr;
  const weekdayIdx = d.getUTCDay();
  const monthIdx = Math.max(0, Math.min(11, month - 1));
  const includeWeekday = options?.includeWeekday !== false;

  if (lang === 'lo') {
    const core = `${LO_MONTHS[monthIdx]} ${day}, ${year}`;
    return includeWeekday ? `${LO_WEEKDAYS[weekdayIdx]}, ${core}` : core;
  }
  const monthName = options?.long
    ? EN_MONTHS_LONG[monthIdx]
    : EN_MONTHS_SHORT[monthIdx];
  const core = `${monthName} ${day}, ${year}`;
  if (!includeWeekday) return core;
  const wd = options?.long
    ? EN_WEEKDAYS_LONG[weekdayIdx]
    : EN_WEEKDAYS_SHORT[weekdayIdx];
  return `${wd}, ${core}`;
}

export function formatDateTimeWithYear(
  isoStr: string,
  lang: UILanguage,
): string {
  if (!isoStr) return '';
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) {
    return formatDateWithYear(isoStr, lang);
  }
  const laos = new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
  const datePart = laos.toISOString().slice(0, 10);
  const timePart = laos.toISOString().slice(11, 16);
  return `${formatDateWithYear(datePart, lang)} · ${timePart}`;
}

export function formatMonthShort(dateStr: string, lang: UILanguage): string {
  const match = (dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  return lang === 'lo'
    ? `${LO_MONTHS[monthIdx]} ${match[1]}`
    : `${EN_MONTHS_SHORT[monthIdx]} ${match[1]}`;
}

export function formatWeekdayShort(dateStr: string, lang: UILanguage): string {
  const match = (dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const d = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  if (Number.isNaN(d.getTime())) return '';
  const idx = d.getUTCDay();
  return lang === 'lo' ? LO_WEEKDAYS[idx] : EN_WEEKDAYS_SHORT[idx];
}

// --- Strict Single-Language Field & Label Helpers ---

export function getShiftActivitiesText(
  shift: Pick<ShiftSlot, 'activities' | 'activitiesLo'>,
  lang: UILanguage,
): string {
  if (lang === 'lo') {
    return shift.activitiesLo?.trim() || shift.activities.join(', ');
  }
  return shift.activities.join(', ') || shift.activitiesLo || '';
}

export function getShiftRoleLabelText(
  shift: Pick<ShiftSlot, 'roleLabel' | 'roleLabelLo'>,
  lang: UILanguage,
): string | undefined {
  if (lang === 'lo') {
    return shift.roleLabelLo?.trim() || shift.roleLabel?.trim() || undefined;
  }
  return shift.roleLabel?.trim() || undefined;
}

export function getShiftNotesText(
  shift: Pick<ShiftSlot, 'notes' | 'notesLo'>,
  lang: UILanguage,
): string | undefined {
  if (lang === 'lo') {
    return shift.notesLo?.trim() || shift.notes?.trim() || undefined;
  }
  return shift.notes?.trim() || undefined;
}

export function getStatusLabel(status: ShiftStatus, lang: UILanguage): string {
  if (lang === 'lo') {
    if (status === 'Complete') return 'ສຳເລັດ';
    if (status === 'Not show up') return 'ບໍ່ໄດ້ມາ';
    return 'ລໍຖ້າ';
  }
  if (status === 'Complete') return 'Completed';
  return status;
}

export function getRoleLabel(
  role: VolunteerRole | string,
  lang: UILanguage,
): string {
  if (lang === 'en') return role;
  switch (role) {
    case 'Admin':
      return 'ຜູ້ດູແລລະບົບ';
    case 'Volunteer Lead':
      return 'ຜູ້ນຳອາສາ';
    case 'Registration/Translation':
      return 'ລົງທະບຽນ ແລະ ແປພາສາ';
    case 'Donation':
      return 'ບໍລິຈາກ';
    case 'Fundraising':
      return 'ລະດົມທຶນ';
    case 'Volunteer':
    default:
      return 'ອາສາສະໝັກ';
  }
}

export function getModeLabel(
  mode: ParticipationMode,
  lang: UILanguage,
): string {
  if (lang === 'lo') {
    if (mode === 'online') return 'ອອນລາຍ';
    if (mode === 'core_team') return 'ທີມຫຼັກ BtG';
    return 'ລົງພື້ນທີ່';
  }
  if (mode === 'online') return 'Online';
  if (mode === 'core_team') return 'BTG Core Team';
  return 'On-Site';
}

export function getSpokenLangLabel(
  langs: SpokenLanguages,
  lang: UILanguage,
): string {
  if (lang === 'en') return langs;
  if (langs === 'LA') return 'ລາວ';
  if (langs === 'EN') return 'ອັງກິດ';
  return 'ລາວ + ອັງກິດ';
}

export function getPeriodLabel(period: TimePeriod, lang: UILanguage): string {
  if (lang === 'en') return period;
  if (period === 'Afternoon') return 'ຕອນບ່າຍ';
  if (period === 'Evening') return 'ຕອນແລງ';
  return 'ຕອນເຊົ້າ';
}

export function getRegistrationDeskLabel(
  desk: RegistrationDeskType,
  lang: UILanguage,
): string {
  if (lang === 'en') return desk;
  switch (desk) {
    case 'Computer Desk':
      return 'ໂຕະຄອມພິວເຕີ';
    case 'Discharge Desk':
      return 'ໂຕະຈຳໜ່າຍ';
    case 'Nurses Desk Support':
      return 'ຊ່ວຍໂຕະພະຍາບານ';
    case 'Exam Room Translation':
      return 'ແປພາສາຫ້ອງກວດ';
    case 'Registration Desk':
    default:
      return 'ໂຕະລົງທະບຽນ';
  }
}

// --- Certificate Helpers ---

export interface ProjectCertificateReleaseStatus {
  projectEnded: boolean;
  verificationOpen: boolean; // Standard timeline: 1 week (+7 days) after last scheduled day
  lastScheduleDate: string;
  lastScheduleDateLabel: string;
  releaseDate: string; // Standard verification/approval opening date (+7 days)
  releaseDateLabel: string;
  releaseTimestamp: number;
}

function addDaysToIsoDate(ymd: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return ymd;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function getProjectCertificateReleaseStatus(
  shifts: Array<
    Pick<ShiftSlot, 'date' | 'timeRange' | 'isPrepWindow'> &
      Partial<Pick<ShiftSlot, 'startTime' | 'category' | 'cohortYear'>>
  > = [],
  nowMs = Date.now(),
  lang: UILanguage = 'en',
  yearFilter?: number | 'all',
): ProjectCertificateReleaseStatus {
  const validIso = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const scopedShifts =
    typeof yearFilter === 'number'
      ? shifts.filter((s) => {
          const yr =
            typeof s.cohortYear === 'number' && s.cohortYear >= 2020
              ? s.cohortYear
              : validIso(s.date)
                ? Number(s.date.slice(0, 4))
                : NaN;
          return yr === yearFilter;
        })
      : shifts;

  const onSiteMissionShifts = scopedShifts.filter(
    (s) => !s.isPrepWindow && s.category !== 'online' && validIso(s.date),
  );
  const nonPrepShifts = scopedShifts.filter(
    (s) => !s.isPrepWindow && validIso(s.date),
  );
  const anyDatedShifts = scopedShifts.filter((s) => validIso(s.date));

  const targetShifts =
    onSiteMissionShifts.length > 0
      ? onSiteMissionShifts
      : nonPrepShifts.length > 0
        ? nonPrepShifts
        : anyDatedShifts;

  const fallbackTodayLaos = new Date(nowMs + 7 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  let lastScheduleDate = fallbackTodayLaos;
  let latestEndTime = '17:00';

  if (targetShifts.length > 0) {
    let maxDate = '';
    for (const s of targetShifts) {
      if (s.date > maxDate) {
        maxDate = s.date;
      }
    }
    if (maxDate) {
      lastScheduleDate = maxDate;
      const lastDayShifts = targetShifts.filter((s) => s.date === maxDate);
      let maxMinutes = -1;
      let maxTimeStr = '';
      for (const s of lastDayShifts) {
        const endMatch = (s.timeRange || '').match(/(\d{1,2}):(\d{2})\s*$/);
        const startMatch = !endMatch
          ? (s.startTime || '').match(/^(\d{1,2}):(\d{2})/)
          : null;
        const match = endMatch || startMatch;
        if (match) {
          const h = Math.min(23, Math.max(0, Number(match[1])));
          const m = Math.min(59, Math.max(0, Number(match[2])));
          const total = h * 60 + m;
          if (total >= maxMinutes) {
            maxMinutes = total;
            maxTimeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
          }
        }
      }
      if (maxTimeStr) {
        latestEndTime = maxTimeStr;
      }
    }
  }

  const lastShiftEndTimestamp = new Date(
    `${lastScheduleDate}T${latestEndTime}:00+07:00`,
  ).getTime();

  // Standard timeline: Verification & approval open 1 week (+7 days) after the last scheduled day
  const releaseDate = addDaysToIsoDate(lastScheduleDate, 7);
  const releaseTimestamp = new Date(`${releaseDate}T00:00:00+07:00`).getTime();
  const lastScheduleDateLabel = formatDateWithYear(lastScheduleDate, lang);
  const releaseDateLabel = formatDateWithYear(releaseDate, lang);
  const verificationOpen = nowMs >= releaseTimestamp;

  return {
    projectEnded: nowMs >= lastShiftEndTimestamp,
    verificationOpen,
    lastScheduleDate,
    lastScheduleDateLabel,
    releaseDate,
    releaseDateLabel,
    releaseTimestamp,
  };
}

function normalizeDedupPhone(phone?: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('856') && digits.length >= 10) {
    digits = `0${digits.slice(3)}`;
  }
  if (digits.length < 7 || /^0+$/.test(digits) || digits === '0200000000') {
    return null;
  }
  return digits;
}

export function stableCertificateId(
  fullName: string,
  yearOrPeriod?: number | string,
): string {
  let year = 2027;
  if (typeof yearOrPeriod === 'number' && yearOrPeriod >= 2020) {
    year = yearOrPeriod;
  } else if (typeof yearOrPeriod === 'string') {
    const yrMatch = yearOrPeriod.match(/\b(20\d{2})\b/);
    if (yrMatch) year = Number(yrMatch[1]);
  }
  const normalized = normalizeCertificateNameKey(fullName);
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code = (((hash >>> 0) % 9000) + 1000).toString();
  return `BTG-${year}-${code}`;
}

export function inferProjectPeriodLabel(
  completedDates: string[],
  fallbackYear?: number,
): string {
  const validDates = completedDates
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  if (validDates.length === 0) {
    return fallbackYear ? `January ${fallbackYear}` : 'January 2027';
  }
  const first = validDates[0];
  const last = validDates[validDates.length - 1];
  const [fy, fm] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  const firstMonth = EN_MONTHS_LONG[Math.max(0, Math.min(11, fm - 1))];
  const lastMonth = EN_MONTHS_LONG[Math.max(0, Math.min(11, lm - 1))];
  if (fy === ly && fm === lm) {
    return `${firstMonth} ${fy}`;
  }
  if (fy === ly) {
    return `${firstMonth} – ${lastMonth} ${fy}`;
  }
  return `${firstMonth} ${fy} – ${lastMonth} ${ly}`;
}

export function getCertificateTypeLabel(
  type: CertificateType,
  lang: 'en' | 'lo' = 'en',
): string {
  if (lang === 'lo') {
    switch (type) {
      case 'volunteer_leader':
        return 'ຜູ້ນຳອາສາສະໝັກ';
      case 'fundraising':
        return 'ລະດົມທຶນ ແລະ ບໍລິຈາກ';
      case 'donation':
        return 'ຜູ້ບໍລິຈາກ';
      case 'volunteer':
      default:
        return 'ອາສາສະໝັກ';
    }
  }
  switch (type) {
    case 'volunteer_leader':
      return 'Volunteer Leader';
    case 'fundraising':
      return 'Fundraising & Donations';
    case 'donation':
      return 'Generous Donation';
    case 'volunteer':
    default:
      return 'Volunteer';
  }
}

export function getCertificateCitationParts(
  type: CertificateType,
  periodLabel: string,
): { prefix: string; brand: string; suffix: string } {
  const period = periodLabel.trim() || 'January 2027';
  switch (type) {
    case 'donation':
      return {
        prefix: 'For your generous donation to ',
        brand: 'Bridge the Gap in Laos',
        suffix: ` in ${period}. Today we would like to thank you for your kindness and generosity.`,
      };
    case 'fundraising':
      return {
        prefix: 'For your excellent fundraising activity and generous donations to ',
        brand: 'Bridge the Gap in Laos',
        suffix: ` in ${period}. Today we would like to thank you for your kindness and collaboration.`,
      };
    case 'volunteer_leader':
      return {
        prefix: 'For your excellent and generous contribution to ',
        brand: 'Bridge the Gap in Laos',
        suffix: ` as a volunteer Leader in ${period}. Today, we would like to thank you for your kindness and collaboration.`,
      };
    case 'volunteer':
    default:
      return {
        prefix: 'For your excellent and generous contribution to ',
        brand: 'Bridge the Gap in Laos',
        suffix: ` as a volunteer in ${period}. Today, we would like to thank you for your kindness and collaboration.`,
      };
  }
}

export function aggregateVolunteerCertificates(
  shifts: ShiftSlot[],
  verificationRecords: CertificateVerificationRecord[] = [],
  yearFilter?: number | 'all',
  notifications: ShiftNotification[] = [],
): VolunteerCertificateSummary[] {
  const verificationByKey = new Map<string, CertificateVerificationRecord>();
  for (const rec of verificationRecords) {
    const normalizedKey = normalizeCertificateNameKey(rec.fullName || rec.key);
    if (normalizedKey) {
      verificationByKey.set(normalizedKey, rec);
    }
    const rawKey = normalizeCertificateNameKey(rec.key);
    if (rawKey && !verificationByKey.has(rawKey)) {
      verificationByKey.set(rawKey, rec);
    }
  }

  const todayLaos = new Date(Date.now() + 7 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const map = new Map<
    string,
    {
      fullName: string;
      completedCount: number;
      pendingLeaderVerifyCount: number;
      onsiteCompletedCount: number;
      onlineCompletedCount: number;
      totalJoinedCount: number;
      noShowCount: number;
      pendingCancelCount: number;
      canceledShiftIds: Set<string>;
      activeShiftIds: Set<string>;
      remainingScheduledCount: number;
      hasUnassignedLeaderShift: boolean;
      participationSet: Set<ParticipationMode>;
      roleSet: Set<VolunteerRole>;
      languages: SpokenLanguages;
      completedDates: Set<string>;
      allDates: Set<string>;
      completedActivities: Set<string>;
      phones: Set<string>;
      emails: Set<string>;
      source: 'shift' | 'manual';
    }
  >();

  const phoneToKey = new Map<string, string>();
  const emailToKey = new Map<string, string>();
  const nicknameToKey = new Map<string, string>();

  const scopedShifts =
    yearFilter && yearFilter !== 'all'
      ? shifts.filter((s) => getShiftYear(s) === yearFilter)
      : shifts;

  for (const shift of scopedShifts) {
    const shiftHasNoLeader =
      !shift.isPrepWindow &&
      (!Array.isArray(shift.leaders) || shift.leaders.length === 0);

    for (const p of shift.participants) {
      if (getParticipantApprovalStatus(p) !== 'approved') continue;
      const cleanName = p.name.trim().replace(/\s+/g, ' ');
      if (!cleanName) continue;
      const nameKey = normalizeCertificateNameKey(cleanName);
      const normPhone = normalizeDedupPhone(p.phone);
      const normEmail = p.email ? p.email.trim().toLowerCase() : '';
      const normNick = p.nickname ? normalizeCertificateNameKey(p.nickname) : '';

      let canonicalKey = nameKey;
      if (!map.has(canonicalKey)) {
        if (normPhone && phoneToKey.has(normPhone)) {
          canonicalKey = phoneToKey.get(normPhone)!;
        } else if (normEmail && emailToKey.has(normEmail)) {
          canonicalKey = emailToKey.get(normEmail)!;
        }
      }

      let entry = map.get(canonicalKey);
      if (!entry) {
        entry = {
          fullName: cleanName,
          completedCount: 0,
          pendingLeaderVerifyCount: 0,
          onsiteCompletedCount: 0,
          onlineCompletedCount: 0,
          totalJoinedCount: 0,
          noShowCount: 0,
          pendingCancelCount: 0,
          canceledShiftIds: new Set<string>(),
          activeShiftIds: new Set<string>(),
          remainingScheduledCount: 0,
          hasUnassignedLeaderShift: false,
          participationSet: new Set<ParticipationMode>(),
          roleSet: new Set<VolunteerRole>(),
          languages: p.languages,
          completedDates: new Set<string>(),
          allDates: new Set<string>(),
          completedActivities: new Set<string>(),
          phones: new Set<string>(),
          emails: new Set<string>(),
          source: 'shift',
        };
        map.set(canonicalKey, entry);
      } else if (
        cleanName.length > entry.fullName.length &&
        !verificationByKey.has(canonicalKey)
      ) {
        entry.fullName = cleanName;
      }

      if (normPhone && !phoneToKey.has(normPhone)) {
        phoneToKey.set(normPhone, canonicalKey);
      }
      if (normEmail && !emailToKey.has(normEmail)) {
        emailToKey.set(normEmail, canonicalKey);
      }
      if (normNick && !nicknameToKey.has(normNick)) {
        nicknameToKey.set(normNick, canonicalKey);
      }

      const mode = getParticipantMode(p, shift);
      entry.totalJoinedCount += 1;
      entry.activeShiftIds.add(shift.id);
      if (shiftHasNoLeader) {
        entry.hasUnassignedLeaderShift = true;
      }
      entry.participationSet.add(mode);
      entry.roleSet.add(p.role);
      entry.allDates.add(shift.date);
      if (p.languages === 'LA+EN') {
        entry.languages = 'LA+EN';
      }
      if (p.phone && p.phone.trim()) {
        entry.phones.add(p.phone.trim());
      }
      if (p.email && p.email.trim()) {
        entry.emails.add(p.email.trim());
      }

      const isNoShow = p.status === 'Not show up' || shift.status === 'Not show up';
      const isPendingCancel = p.cancelRequest?.status === 'pending_approval';
      const isParticipantCompleted =
        !isNoShow &&
        (p.status === 'Complete' ||
          (shift.status === 'Complete' && p.status !== 'Not show up'));

      if (isNoShow) {
        entry.noShowCount += 1;
      } else if (isPendingCancel) {
        entry.pendingCancelCount += 1;
      }

      if (isParticipantCompleted) {
        entry.completedCount += 1;
        if (mode === 'online') {
          entry.onlineCompletedCount += 1;
        } else {
          entry.onsiteCompletedCount += 1;
        }
        entry.completedDates.add(shift.date);
        shift.activities.forEach((act) => entry.completedActivities.add(act));
      } else {
        if (p.completionConfirm?.status === 'volunteer_confirmed') {
          entry.pendingLeaderVerifyCount += 1;
        }
        if (
          !isNoShow &&
          !isPendingCancel &&
          !shift.isPrepWindow &&
          p.status === 'Pending' &&
          shift.date >= todayLaos
        ) {
          entry.remainingScheduledCount += 1;
        }
      }
    }
  }

  // Factor historical canceled shifts from notifications into Total Shifts & Cancel / No-show
  for (const n of notifications) {
    if (n.action !== 'canceled' && n.action !== 'cancel_approved') continue;
    if (yearFilter && yearFilter !== 'all') {
      const yrMatch = (n.shiftDate || '').match(/^(\d{4})-/);
      if (yrMatch && Number(yrMatch[1]) !== yearFilter) continue;
    }
    const nPhone = normalizeDedupPhone(n.volunteerPhone);
    const nNameKey = normalizeCertificateNameKey(n.volunteerName || '');
    let matchedKey: string | undefined;
    if (nNameKey && map.has(nNameKey)) {
      matchedKey = nNameKey;
    } else if (nPhone && phoneToKey.has(nPhone)) {
      matchedKey = phoneToKey.get(nPhone);
    } else if (nNameKey && nicknameToKey.has(nNameKey)) {
      matchedKey = nicknameToKey.get(nNameKey);
    }
    if (!matchedKey) continue;
    const entry = map.get(matchedKey);
    if (!entry) continue;
    // Ignore if they later re-joined the same shift
    if (n.shiftId && !entry.activeShiftIds.has(n.shiftId)) {
      entry.canceledShiftIds.add(n.shiftId);
    }
  }

  for (const rec of verificationRecords) {
    if (yearFilter && yearFilter !== 'all') {
      const recYearMatch = (rec.periodLabel || '').match(/\b(20\d{2})\b/);
      if (recYearMatch && Number(recYearMatch[1]) !== yearFilter) continue;
    }
    const cleanRecName = rec.fullName.trim().replace(/\s+/g, ' ');
    const key = normalizeCertificateNameKey(cleanRecName || rec.key);
    if (!key) continue;
    if (!map.has(key)) {
      map.set(key, {
        fullName: cleanRecName || rec.fullName,
        completedCount: rec.verified ? 1 : 0,
        pendingLeaderVerifyCount: 0,
        onsiteCompletedCount: 0,
        onlineCompletedCount: 0,
        totalJoinedCount: 0,
        noShowCount: 0,
        pendingCancelCount: 0,
        canceledShiftIds: new Set<string>(),
        activeShiftIds: new Set<string>(),
        remainingScheduledCount: 0,
        hasUnassignedLeaderShift: false,
        participationSet: new Set<ParticipationMode>(),
        roleSet: new Set<VolunteerRole>(
          rec.certificateType === 'volunteer_leader'
            ? ['Volunteer Lead']
            : ['Volunteer'],
        ),
        languages: 'LA+EN',
        completedDates: new Set<string>(),
        allDates: new Set<string>(),
        completedActivities: new Set<string>(),
        phones: new Set<string>(),
        emails: new Set<string>(),
        source: 'manual',
      });
    }
  }

  return Array.from(map.entries())
    .map(([key, entry]) => {
      const rec =
        verificationByKey.get(key) ||
        verificationByKey.get(normalizeCertificateNameKey(entry.fullName));
      const completedDates = Array.from(entry.completedDates).sort();
      const roles = Array.from(entry.roleSet);
      const defaultType: CertificateType = roles.some(
        (r) => r === 'Volunteer Lead' || r === 'Admin',
      )
        ? 'volunteer_leader'
        : roles.includes('Fundraising')
          ? 'fundraising'
          : roles.includes('Donation')
            ? 'donation'
            : 'volunteer';
      const certificateType = rec?.certificateType || defaultType;
      const periodLabel = rec?.periodLabel?.trim() || 'January 2027';
      const isDonorOrFundraiser =
        certificateType === 'donation' || certificateType === 'fundraising';
      const eligible =
        entry.fullName.trim().length >= 2 &&
        (entry.completedCount >= 1 ||
          Boolean(
            rec?.verified && (entry.source === 'manual' || isDonorOrFundraiser),
          ));
      const verified = Boolean(rec?.verified && eligible);
      const leaderVerified = Boolean(rec?.leaderVerified || verified);
      const canceledCount = entry.canceledShiftIds.size;
      const cancelOrNoShowCount =
        canceledCount + entry.noShowCount + entry.pendingCancelCount;
      const totalShiftsCount = entry.totalJoinedCount + canceledCount;

      return {
        key,
        fullName: rec?.fullName || entry.fullName,
        completedCount: entry.completedCount,
        pendingLeaderVerifyCount: entry.pendingLeaderVerifyCount,
        onsiteCompletedCount: entry.onsiteCompletedCount,
        onlineCompletedCount: entry.onlineCompletedCount,
        totalJoinedCount: totalShiftsCount,
        cancelOrNoShowCount,
        canceledCount,
        noShowCount: entry.noShowCount,
        remainingScheduledCount: entry.remainingScheduledCount,
        hasUnassignedLeaderShift: entry.hasUnassignedLeaderShift,
        participationTypes: Array.from(entry.participationSet),
        roles,
        languages: entry.languages,
        eligible,
        certificateId: stableCertificateId(
          rec?.fullName || entry.fullName,
          periodLabel,
        ),
        completedDates,
        completedActivities: Array.from(entry.completedActivities),
        certificateType,
        periodLabel,
        verified,
        verifiedBy: rec?.verifiedBy,
        verifiedAt: rec?.verifiedAt,
        verificationNote: rec?.note,
        leaderVerified,
        leaderVerifiedBy: rec?.leaderVerifiedBy,
        leaderVerifiedAt: rec?.leaderVerifiedAt,
        leaderVerificationNote: rec?.leaderVerificationNote,
        earlyRequest: Boolean(rec?.earlyRequest),
        earlyRequestedAt: rec?.earlyRequestedAt,
        earlyRequestedBy: rec?.earlyRequestedBy,
        earlyRequestNote: rec?.earlyRequestNote,
        approvedCompletedCount: rec?.approvedCompletedCount,
        approvedShiftDates: rec?.approvedShiftDates,
        source: rec?.source || entry.source,
        phones: Array.from(entry.phones),
        emails: Array.from(entry.emails),
      };
    })
    .sort((a, b) => {
      if (Boolean(a.earlyRequest && !a.verified) !== Boolean(b.earlyRequest && !b.verified)) {
        return a.earlyRequest && !a.verified ? -1 : 1;
      }
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
      if (a.leaderVerified !== b.leaderVerified) return a.leaderVerified ? -1 : 1;
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      if (b.completedCount !== a.completedCount) {
        return b.completedCount - a.completedCount;
      }
      return a.fullName.localeCompare(b.fullName);
    });
}

// --- Phone, Email, & Duplicate Screening Helpers ---

export function maskPhoneNumber(phone: string, revealFull: boolean): string {
  if (!phone) return '';
  if (revealFull) return phone;
  const digits = phone.replace(/\s+/g, '');
  if (digits.length <= 6) return '••• ••••';
  const prefix = digits.slice(0, 3);
  const suffix = digits.slice(-4);
  return `${prefix} •••• ${suffix}`;
}

export function maskEmailAddress(email?: string): string {
  if (!email) return '';
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 1) return trimmed ? '***' : '';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  return `${local[0]}***@${domain}`;
}

export function normalizePhoneKey(phone?: string): string {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('856') && digits.length >= 10) {
    digits = `0${digits.slice(3)}`;
  }
  return digits;
}

export function isMaskedContactValue(value?: string): boolean {
  return Boolean(value && (value.includes('•') || value.includes('*')));
}

export function isViewerInSameShift(
  shift: Pick<ShiftSlot, 'leaders' | 'participants'>,
  viewer?: Pick<VolunteerUser, 'id' | 'fullName' | 'nickname' | 'phone'> | null,
): boolean {
  if (!viewer) return false;
  const viewerNameNorm = viewer.fullName.trim().toLowerCase();
  const viewerNickNorm = (viewer.nickname || '').trim().toLowerCase();
  const viewerPhoneKey = normalizePhoneKey(viewer.phone);

  if (
    Array.isArray(shift.leaders) &&
    shift.leaders.some((leader) => {
      const l = String(leader || '').trim().toLowerCase();
      if (!l) return false;
      return (
        (viewerNameNorm && l === viewerNameNorm) ||
        (viewerNickNorm && l === viewerNickNorm)
      );
    })
  ) {
    return true;
  }

  return (shift.participants || []).some((p) => {
    if (p.volunteerId && p.volunteerId === viewer.id) return true;
    const pPhoneKey = normalizePhoneKey(p.phone);
    if (viewerPhoneKey.length >= 7 && pPhoneKey === viewerPhoneKey) return true;
    if (
      p.phone &&
      isMaskedContactValue(p.phone) &&
      viewerNameNorm &&
      p.name.trim().toLowerCase() === viewerNameNorm
    ) {
      const pTail = p.phone.replace(/\D/g, '').slice(-4);
      const vTail = viewerPhoneKey.slice(-4);
      if (!pTail || !vTail || pTail === vTail) return true;
    }
    return false;
  });
}

/**
 * Daily confirmation window opens at 22:00 Asia/Vientiane (UTC+7) on the shift date.
 */
export function isShiftAtOrAfterDailyConfirmWindow(
  shift: Pick<ShiftSlot, 'date'> & Partial<Pick<ShiftSlot, 'category'>>,
  nowMs: number = Date.now(),
): boolean {
  if (shift.category === 'online') return true;
  const dateStr = (shift.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const thresholdMs = Date.parse(`${dateStr}T22:00:00+07:00`);
  if (!Number.isFinite(thresholdMs)) return false;
  return nowMs >= thresholdMs;
}

export const CANONICAL_ONLINE_TASKS: ShiftSlot[] = [
  {
    id: 'online-task-facebook-content',
    date: ONLINE_TASK_FLEXIBLE_DATE,
    cohortYear: 2027,
    programCycle: 'online-tasks',
    timeRange: ONLINE_TASK_DEFAULT_SCHEDULE,
    startTime: '09:00',
    period: 'Morning',
    category: 'online',
    activities: ['Facebook Post & Content'],
    activitiesLo: 'ໂພສ Facebook ແລະ ເນື້ອຫາປະຊາສຳພັນ',
    leaders: [],
    minVolunteers: 1,
    maxVolunteers: 5,
    participants: [],
    activityIdeas: [],
    status: 'Pending',
    notes: 'Captions, bilingual EN/LA updates, and event reminders.',
    notesLo: 'ຂຽນແຄັບຊັ່ນ, ອັບເດດຂ່າວສານສອງພາສາ (ລາວ/ອັງກິດ) ແລະ ແຈ້ງເຕືອນກິດຈະກຳ.',
  },
  {
    id: 'online-task-artwork-design',
    date: ONLINE_TASK_FLEXIBLE_DATE,
    cohortYear: 2027,
    programCycle: 'online-tasks',
    timeRange: ONLINE_TASK_DEFAULT_SCHEDULE,
    startTime: '09:00',
    period: 'Morning',
    category: 'online',
    activities: ['Artwork Design'],
    activitiesLo: 'ອອກແບບສື່ ແລະ ກຣາຟິກ (Artwork Design)',
    leaders: [],
    minVolunteers: 1,
    maxVolunteers: 5,
    participants: [],
    activityIdeas: [],
    status: 'Pending',
    notes: 'Posters, social graphics, story templates, and certificate assets.',
    notesLo: 'ໂປສເຕີ, ຮູບພາບສື່ອອນລາຍ, ແມ່ແບບ Story ແລະ ອົງປະກອບໃບຢັ້ງຢືນ.',
  },
  {
    id: 'online-task-reminders-verification',
    date: ONLINE_TASK_FLEXIBLE_DATE,
    cohortYear: 2027,
    programCycle: 'online-tasks',
    timeRange: ONLINE_TASK_DEFAULT_SCHEDULE,
    startTime: '09:00',
    period: 'Morning',
    category: 'online',
    activities: ['Pre-Mission Volunteer Reminders & Shift Verification'],
    activitiesLo: 'ແຈ້ງເຕືອນອາສາ ແລະ ກວດສອບຕາຕະລາງກ່ອນລົງພື້ນທີ່',
    leaders: [],
    minVolunteers: 1,
    maxVolunteers: 5,
    participants: [],
    activityIdeas: [],
    status: 'Pending',
    notes: 'WhatsApp reminders & confirmation tracking.',
    notesLo: 'ແຈ້ງເຕືອນຜ່ານ WhatsApp ແລະ ຕິດຕາມການຢືນຢັນຮອບອາສາ.',
  },
  {
    id: 'online-task-registration-media-recap',
    date: ONLINE_TASK_FLEXIBLE_DATE,
    cohortYear: 2027,
    programCycle: 'online-tasks',
    timeRange: ONLINE_TASK_DEFAULT_SCHEDULE,
    startTime: '09:00',
    period: 'Morning',
    category: 'online',
    activities: ['Remote Registration Data & Media Recap'],
    activitiesLo: 'ບັນທຶກຂໍ້ມູນການລົງທະບຽນ ແລະ ສະຫຼຸບສື່ອອນລາຍ',
    leaders: [],
    minVolunteers: 1,
    maxVolunteers: 5,
    participants: [],
    activityIdeas: [],
    status: 'Pending',
    notes: 'Checking digital records & post-day recaps.',
    notesLo: 'ກວດສອບຂໍ້ມູນດິຈິຕອນ ແລະ ສະຫຼຸບພາບລວມກິດຈະກຳປະຈຳວັນ.',
  },
];

const LEGACY_ONLINE_SHIFT_IDS = new Set([
  'online-prep-posters',
  'online-2027-01-08-coordination',
  'online-2027-01-10-data',
]);

const CANONICAL_ONLINE_TASK_IDS = new Set(
  CANONICAL_ONLINE_TASKS.map((t) => t.id),
);

function resolveCanonicalOnlineTaskId(shift: ShiftSlot): string | null {
  if (CANONICAL_ONLINE_TASK_IDS.has(shift.id)) return shift.id;
  if (shift.id === 'online-prep-posters') return 'online-task-artwork-design';
  if (shift.id === 'online-2027-01-08-coordination') {
    return 'online-task-reminders-verification';
  }
  if (shift.id === 'online-2027-01-10-data') {
    return 'online-task-registration-media-recap';
  }

  const hay = `${shift.activities.join(' ')} ${shift.activitiesLo || ''} ${shift.notes || ''}`.toLowerCase();
  if (
    hay.includes('pre-mission volunteer reminders') ||
    hay.includes('sheet verification') ||
    hay.includes('shift verification')
  ) {
    return 'online-task-reminders-verification';
  }
  if (
    hay.includes('remote registration data') ||
    hay.includes('media recap')
  ) {
    return 'online-task-registration-media-recap';
  }
  if (
    hay.includes('bilingual hospital posters') ||
    hay.includes('artwork design') ||
    hay.includes('story cards')
  ) {
    return 'online-task-artwork-design';
  }
  if (
    hay.includes('facebook post') ||
    hay.includes('post & content')
  ) {
    return 'online-task-facebook-content';
  }
  return null;
}

export function isLegacyOrDuplicateOnlineShift(shift: ShiftSlot): boolean {
  if (LEGACY_ONLINE_SHIFT_IDS.has(shift.id)) return true;
  if (CANONICAL_ONLINE_TASK_IDS.has(shift.id)) return false;

  const joined = shift.activities.join(' ').trim();
  const hasOnlinePrefix = /^online\s*:/i.test(joined);
  const canonicalMatch = resolveCanonicalOnlineTaskId(shift);

  // Any date-locked On-Site row that is actually an Online task duplicate
  if (shift.category !== 'online' && (hasOnlinePrefix || canonicalMatch)) {
    return true;
  }
  // Any non-canonical online row duplicating one of the 4 canonical tasks
  if (shift.category === 'online' && canonicalMatch) {
    return true;
  }
  return false;
}

function mergeParticipantsUnique(
  base: ShiftParticipant[],
  incoming: ShiftParticipant[],
): ShiftParticipant[] {
  const out = [...base];
  for (const p of incoming) {
    const pPhone = (p.phone || '').replace(/\D/g, '');
    const pName = (p.name || '').trim().toLowerCase();
    const exists = out.some((existing) => {
      if (p.volunteerId && existing.volunteerId && p.volunteerId === existing.volunteerId) {
        return true;
      }
      if (p.accountKey && existing.accountKey && p.accountKey === existing.accountKey) {
        return true;
      }
      const exPhone = (existing.phone || '').replace(/\D/g, '');
      if (pPhone.length >= 7 && exPhone.length >= 7 && pPhone === exPhone) {
        return true;
      }
      if (pName && (existing.name || '').trim().toLowerCase() === pName) {
        return true;
      }
      return false;
    });
    if (!exists) {
      out.push({
        ...p,
        participationMode:
          p.participationMode === 'core_team' ? 'core_team' : 'online',
      });
    }
  }
  return out;
}

function mergeLeadersUnique(base: string[], incoming: string[]): string[] {
  const seen = new Set(base.map((l) => l.trim().toLowerCase()));
  const out = [...base];
  for (const leader of incoming) {
    const clean = leader.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Idempotently migrates legacy date-locked online shifts and any duplicate online rows
 * from the On-Site schedule into the 4 canonical task-based Online Volunteer Tasks,
 * preserving all participants (e.g., Mimie, Jay), leaders, and ideas.
 */
export function migrateOnlineTasksSchedule(
  shifts: ShiftSlot[],
  options?: { ensureAllCanonical?: boolean },
): {
  shifts: ShiftSlot[];
  changed: boolean;
  upsertedShifts: ShiftSlot[];
  deletedShiftIds: string[];
} {
  const hasLegacy = shifts.some((s) => isLegacyOrDuplicateOnlineShift(s));
  const hasAnyOnline = shifts.some((s) => s.category === 'online');
  const shouldEnsureCanonical = Boolean(
    options?.ensureAllCanonical || hasLegacy || !hasAnyOnline,
  );

  if (!hasLegacy && !shouldEnsureCanonical) {
    return {
      shifts,
      changed: false,
      upsertedShifts: [],
      deletedShiftIds: [],
    };
  }

  const canonicalMap = new Map<string, ShiftSlot>();
  const existingById = new Map(shifts.map((s) => [s.id, s]));

  for (const template of CANONICAL_ONLINE_TASKS) {
    const existing = existingById.get(template.id);
    if (existing) {
      canonicalMap.set(template.id, {
        ...existing,
        category: 'online',
        participants: [...(existing.participants || [])],
        leaders: [...(existing.leaders || [])],
        activityIdeas: [...(existing.activityIdeas || [])],
      });
    } else if (shouldEnsureCanonical) {
      canonicalMap.set(template.id, {
        ...template,
        activities: [...template.activities],
        leaders: [],
        participants: [],
        activityIdeas: [],
      });
    }
  }

  const keptShifts: ShiftSlot[] = [];
  const deletedShiftIds: string[] = [];
  const touchedCanonicalIds = new Set<string>();
  let changed = false;

  for (const template of CANONICAL_ONLINE_TASKS) {
    if (!existingById.has(template.id) && canonicalMap.has(template.id)) {
      touchedCanonicalIds.add(template.id);
      changed = true;
    }
  }

  for (const shift of shifts) {
    if (CANONICAL_ONLINE_TASK_IDS.has(shift.id)) {
      continue; // Will be emitted from canonicalMap below
    }

    if (isLegacyOrDuplicateOnlineShift(shift)) {
      const targetId = resolveCanonicalOnlineTaskId(shift);
      if (targetId) {
        let target = canonicalMap.get(targetId);
        if (!target) {
          const tpl = CANONICAL_ONLINE_TASKS.find((t) => t.id === targetId);
          if (tpl) {
            target = {
              ...tpl,
              activities: [...tpl.activities],
              leaders: [],
              participants: [],
              activityIdeas: [],
            };
            canonicalMap.set(targetId, target);
          }
        }
        if (target) {
          target.participants = mergeParticipantsUnique(
            target.participants,
            shift.participants || [],
          );
          target.leaders = mergeLeadersUnique(
            target.leaders,
            shift.leaders || [],
          );
          const existingIdeaIds = new Set(target.activityIdeas.map((i) => i.id));
          for (const idea of shift.activityIdeas || []) {
            if (!existingIdeaIds.has(idea.id)) {
              target.activityIdeas.push(idea);
              existingIdeaIds.add(idea.id);
            }
          }
          if (target.status === 'Pending' && shift.status === 'Complete') {
            target.status = 'Complete';
          }
          touchedCanonicalIds.add(targetId);
        }
        deletedShiftIds.push(shift.id);
        changed = true;
        continue;
      }

      // Custom Online:-prefixed row mistakenly placed on On-Site schedule: move to online task board
      const cleanedActivities = shift.activities.map((a) =>
        a.replace(/^online\s*:\s*/i, '').trim(),
      );
      const cleanedActivitiesLo = (shift.activitiesLo || '')
        .replace(/^ອອນລາຍ\s*:\s*/i, '')
        .trim();
      const converted: ShiftSlot = {
        ...shift,
        category: 'online',
        date: ONLINE_TASK_FLEXIBLE_DATE,
        timeRange: ONLINE_TASK_DEFAULT_SCHEDULE,
        programCycle: 'online-tasks',
        activities: cleanedActivities.filter(Boolean),
        activitiesLo: cleanedActivitiesLo,
        participants: (shift.participants || []).map((p) => ({
          ...p,
          participationMode:
            p.participationMode === 'core_team' ? 'core_team' : 'online',
        })),
      };
      keptShifts.push(converted);
      touchedCanonicalIds.add(converted.id);
      changed = true;
      continue;
    }

    keptShifts.push(shift);
  }

  const finalShifts = [
    ...keptShifts,
    ...CANONICAL_ONLINE_TASKS.map((t) => canonicalMap.get(t.id)).filter(
      (s): s is ShiftSlot => Boolean(s),
    ),
  ];

  const upsertedShifts = finalShifts.filter((s) =>
    touchedCanonicalIds.has(s.id),
  );

  return {
    shifts: finalShifts,
    changed,
    upsertedShifts,
    deletedShiftIds,
  };
}

export function screenDuplicateParticipantsClient(
  input: {
    fullName?: string;
    nickname?: string;
    phone?: string;
    email?: string;
  },
  shifts: ShiftSlot[],
  registeredUsers: VolunteerUser[] = [],
): DuplicateMatchCandidate[] {
  const qName = (input.fullName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  const qNick = (input.nickname || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  const qPhone = normalizePhoneKey(input.phone);
  const qEmail = (input.email || '').trim().toLowerCase();

  if (
    qName.length < 2 &&
    qNick.length < 2 &&
    qPhone.length < 7 &&
    qEmail.length < 3
  ) {
    return [];
  }

  const byKey = new Map<
    string,
    DuplicateMatchCandidate & { yearsSet: Set<number>; shiftsCount: number }
  >();

  const mergeReasons = (
    reasons: DuplicateMatchReason[],
    fullName?: string,
    nickname?: string,
    phone?: string,
    email?: string,
  ): DuplicateMatchReason[] => {
    const out = new Set<DuplicateMatchReason>(reasons);
    const nName = (fullName || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const nNick = (nickname || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const nPhone = normalizePhoneKey(phone);
    const nEmail = (email || '').trim().toLowerCase();
    if (qName.length >= 2 && nName && nName === qName) out.add('fullName');
    if (qNick.length >= 2 && nNick && nNick === qNick) out.add('nickname');
    if (qPhone.length >= 7 && nPhone && nPhone === qPhone) out.add('phone');
    if (qEmail.length >= 3 && nEmail && nEmail === qEmail) out.add('email');
    return Array.from(out);
  };

  for (const u of registeredUsers) {
    const reasons = mergeReasons([], u.fullName, u.nickname, u.phone, u.email);
    if (reasons.length === 0) continue;
    const key = `user:${u.id}`;
    byKey.set(key, {
      userId: u.id,
      fullName: u.fullName,
      nickname: u.nickname,
      phone: u.phone,
      email: u.email,
      phoneMasked: maskPhoneNumber(u.phone, false),
      emailMasked: maskEmailAddress(u.email),
      preferredRole: u.preferredRole,
      languages: u.languages,
      participationMode: u.participationMode,
      reasons,
      source: 'registered_user',
      yearsSet: new Set<number>(),
      shiftsCount: 0,
    });
  }

  for (const s of shifts) {
    const yr = getShiftYear(s);
    for (const p of s.participants) {
      const reasons = mergeReasons([], p.name, p.nickname, p.phone, p.email);
      if (reasons.length === 0) continue;
      const existingById = p.volunteerId
        ? byKey.get(`user:${p.volunteerId}`)
        : undefined;
      const key = existingById
        ? `user:${p.volunteerId}`
        : `part:${normalizeCertificateNameKey(p.name)}:${normalizePhoneKey(p.phone)}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.reasons = Array.from(
          new Set([...existing.reasons, ...reasons]),
        );
        existing.yearsSet.add(yr);
        existing.shiftsCount += 1;
        if (!existing.nickname && p.nickname) existing.nickname = p.nickname;
      } else {
        byKey.set(key, {
          userId: p.volunteerId,
          fullName: p.name,
          nickname: p.nickname,
          phone: p.phone,
          email: p.email,
          phoneMasked: maskPhoneNumber(p.phone, false),
          emailMasked: maskEmailAddress(p.email),
          preferredRole: p.role,
          languages: p.languages,
          participationMode: p.participationMode,
          reasons,
          source: p.volunteerId ? 'registered_user' : 'schedule_participant',
          yearsSet: new Set<number>([yr]),
          shiftsCount: 1,
        });
      }
    }
  }

  return Array.from(byKey.values()).map(
    ({ yearsSet, shiftsCount, ...rest }) => ({
      ...rest,
      cohortYears: Array.from(yearsSet).sort((a, b) => a - b),
      totalShifts: shiftsCount,
    }),
  );
}

export function isRegisteredVolunteerLeaderRole(
  role?: VolunteerRole | string | null,
): boolean {
  const norm = String(role || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return norm === 'volunteer lead' || norm === 'volunteer leader';
}

export function normalizeLeaderPhoneLookupKey(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('856020') || digits.startsWith('856030')) {
    return `0${digits.slice(4)}`;
  }
  if (digits.startsWith('85620') || digits.startsWith('85630')) {
    return `0${digits.slice(3)}`;
  }
  if ((digits.startsWith('20') || digits.startsWith('30')) && digits.length >= 9 && digits.length <= 10) {
    return `0${digits}`;
  }
  return digits;
}

export function dedupeLeaderContactsByPhone(
  leaders: LeaderContact[] = [],
): LeaderContact[] {
  const seen = new Map<string, LeaderContact>();
  for (const lead of leaders) {
    if (!lead || !String(lead.name || '').trim()) continue;
    const pKey = normalizeLeaderPhoneLookupKey(lead.phone);
    const key =
      pKey.length >= 7
        ? `ph:${pKey}`
        : `name:${String(lead.name).trim().toLowerCase()}`;
    if (!seen.has(key)) {
      seen.set(key, {
        ...lead,
        name: String(lead.name).trim(),
        nickname: lead.nickname?.trim() || undefined,
        phone: String(lead.phone || '').trim(),
        languages:
          lead.languages === 'LA' || lead.languages === 'EN' || lead.languages === 'LA+EN'
            ? lead.languages
            : 'LA+EN',
        roleTitleEn: 'Volunteer Lead',
        roleTitleLo: lead.roleTitleLo || 'ຜູ້ນຳອາສາສະໝັກ',
      });
    }
  }
  return Array.from(seen.values());
}

export function formatWhatsAppNumber(phone: string): string {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('856020') || digits.startsWith('856030')) {
    return `856${digits.slice(4)}`;
  }
  if (digits.startsWith('020') || digits.startsWith('030')) {
    return `856${digits.slice(1)}`;
  }
  if (digits.startsWith('856')) return digits;
  if ((digits.startsWith('20') || digits.startsWith('30')) && digits.length >= 9 && digits.length <= 10) {
    return `856${digits}`;
  }
  return digits;
}

export function buildEmergencyLeadWhatsAppLink(
  shift: ShiftSlot,
  volunteerName?: string,
  lang: UILanguage = 'en',
  directoryLeaders?: Array<{ name: string; nickname?: string; phone: string; roleTitleEn: string; roleTitleLo: string; languages: 'LA' | 'EN' | 'LA+EN' }>,
): string {
  const primaryLead = shift.leaders[0]?.trim() || '';
  const leadPhone =
    (primaryLead ? getLeaderPhone(primaryLead, directoryLeaders) : '') ||
    '02098007890';
  const contactName =
    primaryLead || (lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin');
  const waNum = formatWhatsAppNumber(leadPhone);
  const activitiesText = getShiftActivitiesText(shift, lang);
  const formattedDate = formatDateWithYear(shift.date, lang);
  const msgText =
    lang === 'lo'
      ? `[Bridge the Gap ມະໂຫສົດ · ແຈ້ງຫາຄົນປ່ຽນຮອບດ່ວນ]\n` +
        `ສະບາຍດີ ${contactName}, ${volunteerName || 'ອາສາສະໝັກ'} ມີເຫດຈຳເປັນດ່ວນ ບໍ່ສາມາດມາຮ່ວມຮອບທີ່ປິດຮັບການປ່ຽນແປງ (<72 ຊົ່ວໂມງ) ໄດ້:\n` +
        `ວັນທີ: ${formattedDate} (${shift.timeRange})\n` +
        `ກິດຈະກຳ: ${activitiesText}\n` +
        `ພວກເຮົາກຳລັງແຈ້ງໃນກຸ່ມ WhatsApp ເພື່ອຫາອາສາທ່ານອື່ນມາແທນທັນທີ.`
      : `[BtG Mahosot Urgent Replacement]\n` +
        `Hi ${contactName}, ${volunteerName || 'a volunteer'} has an emergency and cannot attend the locked shift (<72h):\n` +
        `Date: ${formattedDate} (${shift.timeRange})\n` +
        `Activity: ${activitiesText}\n` +
        `We are also posting in the main WhatsApp group to find a replacement immediately.`;
  return `https://wa.me/${waNum}?text=${encodeURIComponent(msgText)}`;
}

export function buildShiftConfirmationWhatsAppLink(
  volunteerName: string,
  phone: string,
  shifts: ShiftSlot[],
  lang: UILanguage = 'en',
): string {
  const summary =
    shifts.length > 0
      ? shifts
          .map(
            (s) =>
              `• ${formatDateWithYear(s.date, lang)} (${s.timeRange}): ${getShiftActivitiesText(s, lang)}`,
          )
          .join('\n')
      : lang === 'lo'
        ? 'ຍັງບໍ່ທັນໄດ້ເລືອກຮອບອາສາເທື່ອ.'
        : 'No upcoming shifts selected yet.';
  const coordinatorWa = formatWhatsAppNumber('02098007890');
  const msgText =
    lang === 'lo'
      ? `[Bridge the Gap ໃນລາວ — ຢືນຢັນການລົງທະບຽນອາສາ ໂຮງໝໍມະໂຫສົດ]\n` +
        `ຊື່: ${volunteerName}\n` +
        `ເບີໂທ: ${phone}\n` +
        `ຮອບອາສາທີ່ເລືອກ:\n${summary}\n\n` +
        `ໝາຍເຫດ: ກະລຸນາມາກ່ອນໂມງເລີ່ມ 15 ນາທີ ທີ່ຕຶກໃໝ່, ຊັ້ນ 4, ໂຊນ A.`
      : `[BtG Laos — Mahosot Volunteer Confirmation]\n` +
        `Name: ${volunteerName}\n` +
        `Phone: ${phone}\n` +
        `Upcoming Shifts:\n${summary}\n\n` +
        `Reminder: Arrive 15 mins early at New Building, 4F, Zone A.`;
  return `https://wa.me/${coordinatorWa}?text=${encodeURIComponent(msgText)}`;
}

export function buildShiftLeadAndAdminWhatsAppLinks(
  shift: Pick<
    ShiftSlot,
    'date' | 'timeRange' | 'activities' | 'activitiesLo' | 'leaders'
  >,
  volunteerName: string,
  action: 'joined' | 'canceled',
  pendingAdminApproval = false,
  lang: UILanguage = 'en',
  directoryLeaders?: Array<{ name: string; nickname?: string; phone: string; roleTitleEn: string; roleTitleLo: string; languages: 'LA' | 'EN' | 'LA+EN' }>,
): {
  adminLink: { name: string; phone: string; url: string };
  leadLinks: Array<{ name: string; phone: string; url: string }>;
} {
  const activitiesText = getShiftActivitiesText(
    { activities: shift.activities, activitiesLo: shift.activitiesLo || '' },
    lang,
  );
  const formattedShiftDate = formatDateWithYear(shift.date, lang);
  const msgText =
    lang === 'lo'
      ? `[ແຈ້ງເຕືອນຮອບອາສາ — Bridge the Gap ມະໂຫສົດ]\n` +
        `ສະຖານະ: ${
          action === 'joined'
            ? pendingAdminApproval
              ? 'ຂໍເຂົ້າຮ່ວມຮອບ (ຄົນທີ 6+ ລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ)'
              : 'ລົງຊື່ເຂົ້າຮ່ວມຮອບແລ້ວ'
            : 'ຍົກເລີກການເຂົ້າຮ່ວມຮອບ'
        }\n` +
        `ອາສາສະໝັກ: ${volunteerName}\n` +
        `ວັນທີ: ${formattedShiftDate} (${shift.timeRange})\n` +
        `ກິດຈະກຳ: ${activitiesText}\n` +
        `ຜູ້ນຳຮອບອາສາ: ${shift.leaders.join(', ') || 'ຜູ້ດູແລລະບົບ'}`
      : `[BtG Mahosot Shift Alert]\n` +
        `Status: ${
          action === 'joined'
            ? pendingAdminApproval
              ? 'JOIN REQUEST (6th+ Pending Admin Approval)'
              : 'JOINED SHIFT'
            : 'CANCELED SHIFT'
        }\n` +
        `Volunteer: ${volunteerName}\n` +
        `Date: ${formattedShiftDate} (${shift.timeRange})\n` +
        `Activity: ${activitiesText}\n` +
        `Shift Lead(s): ${shift.leaders.join(', ') || 'Admin'}`;

  const encodedMsg = encodeURIComponent(msgText);

  const adminPhone = '02098007890';
  const adminWa = formatWhatsAppNumber(adminPhone);
  const adminLink = {
    name: lang === 'lo' ? 'ຜູ້ດູແລລະບົບ' : 'Admin',
    phone: adminPhone,
    url: `https://wa.me/${adminWa}?text=${encodedMsg}`,
  };

  const seenPhones = new Set<string>([adminPhone.replace(/\D/g, '')]);
  const leadLinks: Array<{ name: string; phone: string; url: string }> = [];

  for (const lead of shift.leaders) {
    const phone = getLeaderPhone(lead, directoryLeaders);
    const digits = phone.replace(/\D/g, '');
    if (!digits || seenPhones.has(digits)) continue;
    seenPhones.add(digits);
    leadLinks.push({
      name: lead,
      phone,
      url: `https://wa.me/${formatWhatsAppNumber(phone)}?text=${encodedMsg}`,
    });
  }

  return { adminLink, leadLinks };
}

export function getCertificateSectionLink(): string {
  if (typeof window === 'undefined') {
    return 'https://mailokhamsay.github.io/BTGinLaos/?tab=account&section=my-certificate#certificate';
  }
  const url = new URL(window.location.href);
  url.search = '?tab=account&section=my-certificate';
  url.hash = 'certificate';
  return url.toString();
}

export interface CertificateApprovedWhatsAppPayload {
  volunteerName: string;
  recipientPhone: string;
  hasRecipientPhone: boolean;
  senderAdminName: string;
  senderAdminPhone: string;
  certificateUrl: string;
  message: string;
  whatsappUrl: string;
}

export function buildCertificateApprovedWhatsAppPayload(params: {
  volunteerName: string;
  volunteerPhone?: string;
  adminName?: string;
  adminPhone?: string;
  certificateUrl?: string;
}): CertificateApprovedWhatsAppPayload {
  const cleanName = params.volunteerName.trim() || 'Volunteer';
  const certificateUrl = params.certificateUrl || getCertificateSectionLink();
  const recipientPhone = (params.volunteerPhone || '').trim();
  const recipientDigits = recipientPhone.replace(/\D/g, '');
  const hasRecipientPhone = recipientDigits.length >= 7;

  const senderAdminName = (params.adminName || 'Admin').trim();
  const senderAdminPhone = (params.adminPhone || '02098007890').trim();

  const message =
    `Dear ${cleanName},\n` +
    `On behalf of the Bridge the Gap in Laos team, I really appreciate the effort you have contributed to the project. Thanks a lot!\n\n` +
    `As a big thank you, we made a certificate for you; please click here to see and download: ${certificateUrl}\n\n` +
    `(ຕ່າງໜ້າໂຄງການ BTG ພວກເຮົາຂໍຂອບໃຈສຳລັບຜົນສຳເລັດທີ່ໄດ້ຈາກການປະກອບສວ່ນຂອງທ່ານ ແລະ ພວກເຮົາຄົງບໍ່ມີຫຍັງມອບໃຫ້ນອກຈາກຄຳຂອບໃຈ ແລະ ໃບຢັ້ງຢືນການເປັນອາສາສະໝັກຂອງທ່ານ ທີ່ຊ່ວຍເຮັດໃຫ້ໂຄງການນີ້ປະສົບຜົນສຳເລັດຢ່າງຈົບງາມ. ທ່ານສາມາດເບິ່ງ ແລະ ດາວໂຫຼດໄດ້ທີ່ລິ້ງຂ້າງເທິງ.)`;

  const encoded = encodeURIComponent(message);
  const whatsappUrl = hasRecipientPhone
    ? `https://wa.me/${formatWhatsAppNumber(recipientPhone)}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;

  return {
    volunteerName: cleanName,
    recipientPhone,
    hasRecipientPhone,
    senderAdminName,
    senderAdminPhone,
    certificateUrl,
    message,
    whatsappUrl,
  };
}

export const BTG_PUBLIC_APP_URL = 'https://mailokhamsay.github.io/BTGinLaos/';

export function normalizeWhatsAppPhoneForInvite(
  phone?: string | null,
): string | null {
  let digits = (phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('856020') || digits.startsWith('856030')) {
    digits = `856${digits.slice(4)}`;
  } else if (digits.startsWith('020') || digits.startsWith('030')) {
    digits = `856${digits.slice(1)}`;
  } else if (
    (digits.startsWith('20') || digits.startsWith('30')) &&
    digits.length >= 9 &&
    digits.length <= 10
  ) {
    digits = `856${digits}`;
  }
  if (digits.startsWith('85620') && digits.length < 11) {
    return null;
  }
  if (digits.length < 9 || digits.length > 15) {
    return null;
  }
  return digits;
}

export interface VolunteerLeaderOnboardingWhatsAppPayload {
  waNumber: string | null;
  validPhone: boolean;
  hasAccessCode: boolean;
  canChat: boolean;
  message: string;
  whatsappUrl: string | null;
  disabledReasonEn?: string;
  disabledReasonLo?: string;
}

export function buildVolunteerLeaderOnboardingWhatsAppPayload(params: {
  phone?: string | null;
  accessCode?: string | null;
}): VolunteerLeaderOnboardingWhatsAppPayload {
  const waNumber = normalizeWhatsAppPhoneForInvite(params.phone);
  const validPhone = Boolean(waNumber);
  const cleanCode = (params.accessCode || '').trim();
  const hasAccessCode = cleanCode.length > 0;

  const message = hasAccessCode
    ? `Thank you for being part of us as a Volunteer Leader for Bridge the Gap in Laos (Jan 2027)! Your account is ready, so please register with Individual Access Code: ${cleanCode} at ${BTG_PUBLIC_APP_URL}`
    : '';

  if (!validPhone) {
    return {
      waNumber: null,
      validPhone: false,
      hasAccessCode,
      canChat: false,
      message,
      whatsappUrl: null,
      disabledReasonEn:
        'Missing or invalid phone number. Edit this leader to enter a valid WhatsApp phone number (e.g. 02098007890).',
      disabledReasonLo:
        'ບໍ່ມີເບີໂທ ຫຼື ເບີໂທບໍ່ຖືກຕ້ອງ. ກະລຸນາແກ້ໄຂເພື່ອໃສ່ເບີ WhatsApp ທີ່ຖືກຕ້ອງ (ຕົວຢ່າງ: 02098007890).',
    };
  }

  if (!hasAccessCode) {
    return {
      waNumber,
      validPhone: true,
      hasAccessCode: false,
      canChat: false,
      message,
      whatsappUrl: null,
      disabledReasonEn:
        'Access Code not stored for this legacy entry. Click Edit and re-save an Individual Access Code to send the WhatsApp invite.',
      disabledReasonLo:
        'ບໍ່ມີລະຫັດສ່ວນບຸກຄົນທີ່ບັນທຶກໄວ້ສຳລັບລາຍການເກົ່ານີ້. ກົດ ແກ້ໄຂ ແລະ ບັນທຶກລະຫັດໃໝ່ເພື່ອສົ່ງຂໍ້ຄວາມ WhatsApp.',
    };
  }

  return {
    waNumber,
    validPhone: true,
    hasAccessCode: true,
    canChat: true,
    message,
    whatsappUrl: `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`,
  };
}

export function getShiftCapacityState(shift: ShiftSlot): {
  count: number;
  regularCount: number;
  unlimitedCount: number;
  leaderCount: number;
  minLeaders: number;
  needsLeader: boolean;
  coreTeamCount: number;
  pendingApprovalCount: number;
  totalActiveCount: number;
  standardLimit: number;
  needsAdminApproval: boolean;
  hasLead: boolean;
  tagKey: 'full' | 'approvalRequired' | 'neededLead' | 'needed';
} {
  const standardLimit =
    shift.category === 'registration' && shift.maxVolunteers > 0
      ? shift.maxVolunteers
      : Math.max(
          MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
          shift.maxVolunteers || MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
        );
  const activeParticipants = shift.participants.filter(
    (p) => getParticipantApprovalStatus(p) === 'approved',
  );
  const pendingApprovalCount = shift.participants.filter(
    (p) => getParticipantApprovalStatus(p) === 'pending_admin',
  ).length;
  const regularCount = activeParticipants.filter(
    (p) => !isExemptFromShiftLimit(p),
  ).length;
  const unlimitedCount = activeParticipants.filter((p) =>
    isExemptFromShiftLimit(p),
  ).length;
  const activeLeaderParticipants = activeParticipants.filter(
    (p) => p.role === 'Volunteer Lead' || p.role === 'Admin',
  );
  const coreTeamCount = activeParticipants.filter(
    (p) =>
      p.participationMode === 'core_team' &&
      p.role !== 'Volunteer Lead' &&
      p.role !== 'Admin',
  ).length;
  const leaderKeys = new Set<string>();
  for (const p of activeLeaderParticipants) {
    const key = (p.name || p.nickname || p.id).trim().toLowerCase();
    if (key) leaderKeys.add(key);
  }
  for (const rawLeader of shift.leaders || []) {
    const trimmed = String(rawLeader || '').trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    const alreadyCounted = activeLeaderParticipants.some(
      (p) =>
        p.name?.trim().toLowerCase() === lower ||
        (p.nickname && p.nickname.trim().toLowerCase() === lower),
    );
    if (!alreadyCounted) {
      leaderKeys.add(lower);
    }
  }
  const leaderCount = leaderKeys.size;
  const minLeaders = MIN_LEADERS_PER_SHIFT;
  const needsLeader = leaderCount < minLeaders;
  const totalActiveCount = activeParticipants.length;
  const needsAdminApproval = regularCount >= standardLimit;
  const hasLead = leaderCount > 0;

  let tagKey: 'full' | 'approvalRequired' | 'neededLead' | 'needed' = 'needed';
  if (needsAdminApproval) {
    tagKey = 'approvalRequired';
  } else if (!hasLead) {
    tagKey = 'neededLead';
  }

  return {
    count: regularCount,
    regularCount,
    unlimitedCount,
    leaderCount,
    minLeaders,
    needsLeader,
    coreTeamCount,
    pendingApprovalCount,
    totalActiveCount,
    standardLimit,
    needsAdminApproval,
    hasLead,
    tagKey,
  };
}

export function getNotificationBadgeMeta(
  n: Pick<ShiftNotification, 'action' | 'pendingAdminApproval'>,
  lang: UILanguage = 'en',
): { label: string; badgeClass: string } {
  if (lang === 'lo') {
    switch (n.action) {
      case 'canceled':
        return { label: 'ຍົກເລີກແລ້ວ', badgeClass: 'bg-rose-100 text-rose-800' };
      case 'cancel_requested':
        return { label: 'ຂໍຍົກເລີກ', badgeClass: 'bg-amber-100 text-amber-900' };
      case 'cancel_approved':
        return {
          label: 'ອະນຸມັດຍົກເລີກ',
          badgeClass: 'bg-rose-100 text-rose-800',
        };
      case 'cancel_declined':
        return {
          label: 'ປະຕິເສດການຍົກເລີກ',
          badgeClass: 'bg-indigo-100 text-indigo-800',
        };
      case 'joined':
        return n.pendingAdminApproval
          ? {
              label: 'ຄົນທີ 6+ ລໍຖ້າອະນຸມັດ',
              badgeClass: 'bg-amber-100 text-amber-900',
            }
          : {
              label: 'ເຂົ້າຮ່ວມຮອບ',
              badgeClass: 'bg-emerald-100 text-emerald-800',
            };
      case 'admin_approved':
        return {
          label: 'ອະນຸມັດແລ້ວ',
          badgeClass: 'bg-emerald-100 text-emerald-800',
        };
      case 'admin_declined':
        return {
          label: 'ຖືກປະຕິເສດ',
          badgeClass: 'bg-rose-100 text-rose-800',
        };
      case 'shift_updated':
        return {
          label: 'ແກ້ໄຂຮອບອາສາ',
          badgeClass: 'bg-sky-100 text-sky-900',
        };
      case 'shift_deleted':
        return {
          label: 'ລຶບຮອບອາສາ',
          badgeClass: 'bg-rose-100 text-rose-800',
        };
      case 'shift_status_changed':
        return {
          label: 'ປ່ຽນສະຖານະ',
          badgeClass: 'bg-indigo-100 text-indigo-800',
        };
      case 'participant_added':
        return {
          label: 'ເພີ່ມເຂົ້າຮອບ',
          badgeClass: 'bg-emerald-100 text-emerald-800',
        };
      case 'participant_updated':
        return {
          label: 'ປັບປຸງຂໍ້ມູນ',
          badgeClass: 'bg-sky-100 text-sky-900',
        };
      case 'participant_removed':
        return {
          label: 'ນຳອອກຈາກຮອບ',
          badgeClass: 'bg-rose-100 text-rose-800',
        };
      case 'certificate_verified':
        return {
          label: 'ອະນຸມັດໃບຢັ້ງຢືນ',
          badgeClass: 'bg-emerald-100 text-emerald-800',
        };
      case 'certificate_revoked':
        return {
          label: 'ຍົກເລີກການອະນຸມັດ',
          badgeClass: 'bg-amber-100 text-amber-900',
        };
      case 'completion_confirmed':
        return {
          label: 'ອາສາຢືນຢັນສຳເລັດຮອບ',
          badgeClass: 'bg-sky-100 text-sky-900',
        };
      case 'completion_verified':
        return {
          label: 'ຜູ້ນຳຢືນຢັນສຳເລັດແລ້ວ',
          badgeClass: 'bg-emerald-100 text-emerald-800',
        };
      case 'completion_declined':
        return {
          label: 'ສົ່ງກັບສະຖານະຮອບ',
          badgeClass: 'bg-amber-100 text-amber-900',
        };
      case 'certificate_early_requested':
        return {
          label: 'ຂໍໃບຢັ້ງຢືນກ່ອນກຳນົດ',
          badgeClass: 'bg-amber-100 text-amber-900',
        };
      case 'certificate_leader_verified':
        return {
          label: 'ຜູ້ນຳກວດສອບໃບຢັ້ງຢືນແລ້ວ',
          badgeClass: 'bg-sky-100 text-sky-900',
        };
      case 'daily_completion_reminder':
        return {
          label: 'ເຕືອນ 22:00 ຢືນຢັນສຳເລັດ',
          badgeClass: 'bg-orange-100 text-[#C2410C]',
        };
      case 'lead_daily_confirm_reminder':
        return {
          label: 'ກວດສອບປະຈຳວັນ 22:00',
          badgeClass: 'bg-sky-100 text-sky-900',
        };
      case 'lead_post_project_verify_reminder':
        return {
          label: 'ກວດສອບຫຼັງຈົບ 1 ອາທິດ',
          badgeClass: 'bg-sky-100 text-sky-900',
        };
      case 'admin_post_project_approve_reminder':
        return {
          label: 'Admin ອະນຸມັດໃບຢັ້ງຢືນ',
          badgeClass: 'bg-emerald-100 text-emerald-800',
        };
      case 'idea_added':
        return {
          label: 'ແນວຄວາມຄິດໃໝ່',
          badgeClass: 'bg-violet-100 text-violet-800',
        };
      case 'admin_security_alert':
        return {
          label: 'ແຈ້ງເຕືອນຄວາມປອດໄພ',
          badgeClass: 'bg-rose-100 text-rose-800',
        };
      default:
        return { label: 'ອັບເດດ', badgeClass: 'bg-slate-100 text-slate-800' };
    }
  }

  switch (n.action) {
    case 'canceled':
      return { label: 'Canceled', badgeClass: 'bg-rose-100 text-rose-800' };
    case 'cancel_requested':
      return {
        label: 'Cancel Pending Approval',
        badgeClass: 'bg-amber-100 text-amber-900',
      };
    case 'cancel_approved':
      return {
        label: 'Cancel Approved',
        badgeClass: 'bg-rose-100 text-rose-800',
      };
    case 'cancel_declined':
      return {
        label: 'Cancel Declined',
        badgeClass: 'bg-indigo-100 text-indigo-800',
      };
    case 'joined':
      return n.pendingAdminApproval
        ? {
            label: '6+ Pending Admin',
            badgeClass: 'bg-amber-100 text-amber-900',
          }
        : {
            label: 'Joined',
            badgeClass: 'bg-emerald-100 text-emerald-800',
          };
    case 'admin_approved':
      return {
        label: 'Admin Approved',
        badgeClass: 'bg-emerald-100 text-emerald-800',
      };
    case 'admin_declined':
      return { label: 'Declined', badgeClass: 'bg-rose-100 text-rose-800' };
    case 'shift_updated':
      return { label: 'Shift Updated', badgeClass: 'bg-sky-100 text-sky-900' };
    case 'shift_deleted':
      return {
        label: 'Shift Removed',
        badgeClass: 'bg-rose-100 text-rose-800',
      };
    case 'shift_status_changed':
      return {
        label: 'Status Updated',
        badgeClass: 'bg-indigo-100 text-indigo-800',
      };
    case 'participant_added':
      return {
        label: 'Added to Shift',
        badgeClass: 'bg-emerald-100 text-emerald-800',
      };
    case 'participant_updated':
      return { label: 'Slot Updated', badgeClass: 'bg-sky-100 text-sky-900' };
    case 'participant_removed':
      return {
        label: 'Removed from Shift',
        badgeClass: 'bg-rose-100 text-rose-800',
      };
    case 'certificate_early_requested':
      return {
        label: 'Early Cert Request',
        badgeClass: 'bg-amber-100 text-amber-900',
      };
    case 'certificate_leader_verified':
      return {
        label: 'Leader Verified Cert',
        badgeClass: 'bg-sky-100 text-sky-900',
      };
    case 'certificate_verified':
      return {
        label: 'Certificate Approved',
        badgeClass: 'bg-emerald-100 text-emerald-800',
      };
    case 'certificate_revoked':
      return {
        label: 'Certificate Reset',
        badgeClass: 'bg-amber-100 text-amber-900',
      };
    case 'completion_confirmed':
      return {
        label: 'Confirmed Completed',
        badgeClass: 'bg-sky-100 text-sky-900',
      };
    case 'completion_verified':
      return {
        label: 'Lead Verified Completed',
        badgeClass: 'bg-emerald-100 text-emerald-800',
      };
    case 'completion_declined':
      return {
        label: 'Completion Returned',
        badgeClass: 'bg-amber-100 text-amber-900',
      };
    case 'daily_completion_reminder':
      return {
        label: '22:00 Shift Reminder',
        badgeClass: 'bg-orange-100 text-[#C2410C]',
      };
    case 'lead_daily_confirm_reminder':
      return {
        label: '22:00 Daily Confirm',
        badgeClass: 'bg-sky-100 text-sky-900',
      };
    case 'lead_post_project_verify_reminder':
      return {
        label: '1-Week Verify Open',
        badgeClass: 'bg-sky-100 text-sky-900',
      };
    case 'admin_post_project_approve_reminder':
      return {
        label: '1-Week Admin Approval',
        badgeClass: 'bg-emerald-100 text-emerald-800',
      };
    case 'idea_added':
      return {
        label: 'Activity Idea',
        badgeClass: 'bg-violet-100 text-violet-800',
      };
    case 'admin_security_alert':
      return {
        label: 'Security Alert',
        badgeClass: 'bg-rose-100 text-rose-800',
      };
    default:
      return { label: 'Update', badgeClass: 'bg-slate-100 text-slate-800' };
  }
}

// --- Schedule CSV Export (Excel-ready UTF-8 BOM) ---

function escapeCsvCell(value: string): string {
  const s = String(value ?? '');
  if (
    s.includes('"') ||
    s.includes(',') ||
    s.includes('\n') ||
    s.includes('\r')
  ) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportVolunteerScheduleCsv(
  shifts: ShiftSlot[],
  lang: UILanguage,
  directoryLeaders: LeaderContact[] = [],
  filenameTag = 'all',
): void {
  const headers =
    lang === 'lo'
      ? [
          'ວັນທີ (YYYY-MM-DD)',
          'ປີ',
          'ຮອບໂຄງການ',
          'ເວລາ',
          'ຊ່ວງເວລາ',
          'ປະເພດ',
          'ກິດຈະກຳ / ໜ້າວຽກ',
          'ຜູ້ນຳຮອບອາສາ',
          'ອາສາສະໝັກ (ຊື່ຫຼິ້ນ)',
          'ພາສາ',
          'ໜ້າທີ່',
          'ຮູບແບບ',
          'ສະຖານະຮອບ',
          'ຈຳນວນ (ປົກກະຕິ/ຈຳກັດ)',
          'ໝາຍເຫດ',
        ]
      : [
          'Date',
          'Year',
          'Program Cycle',
          'Time',
          'Period',
          'Category',
          'Activities',
          'Shift Leader(s)',
          'Volunteers (Display Name)',
          'Languages',
          'Role',
          'Mode',
          'Shift Status',
          'Capacity',
          'Notes',
        ];

  const rows: string[][] = [headers];

  for (const shift of shifts) {
    const cap = getShiftCapacityState(shift);
    const yr = String(getShiftYear(shift));
    const formattedDate = formatDateWithYear(shift.date, lang);
    const cycleLabel = formatCycleLabel(getShiftCycleKey(shift), lang);
    const activitiesText = getShiftActivitiesText(shift, lang);
    const leadersText =
      shift.leaders
        .map((l) => resolveLeaderDisplayName(l, directoryLeaders))
        .join(', ') || '-';
    const catLabel =
      lang === 'lo'
        ? shift.category === 'registration'
          ? 'ມື້ລົງທະບຽນ'
          : shift.category === 'online'
            ? 'ອອນລາຍ'
            : 'ກິດຈະກຳ'
        : shift.category === 'registration'
          ? 'Registration Day'
          : shift.category === 'online'
            ? 'Online Task'
            : 'Activity';
    const notesText = getShiftNotesText(shift, lang) || '';
    const capacityStr = `${cap.regularCount}/${cap.standardLimit}`;
    const statusStr = getStatusLabel(shift.status, lang);
    const periodStr = getPeriodLabel(shift.period, lang);

    if (shift.participants.length === 0) {
      rows.push([
        formattedDate,
        yr,
        cycleLabel,
        shift.timeRange,
        periodStr,
        catLabel,
        activitiesText,
        leadersText,
        '-',
        '-',
        '-',
        '-',
        statusStr,
        capacityStr,
        notesText,
      ]);
    } else {
      for (const p of sortShiftParticipants(shift.participants)) {
        const isPending = getParticipantApprovalStatus(p) === 'pending_admin';
        rows.push([
          formattedDate,
          yr,
          cycleLabel,
          shift.timeRange,
          periodStr,
          catLabel,
          activitiesText,
          leadersText,
          getDisplayName(p),
          getSpokenLangLabel(p.languages, lang),
          isPending
            ? lang === 'lo'
              ? 'ລໍຖ້າຜູ້ດູແລລະບົບອະນຸມັດ'
              : 'Pending Admin Approval'
            : getRoleLabel(p.role, lang),
          getModeLabel(getParticipantMode(p, shift), lang),
          statusStr,
          capacityStr,
          notesText,
        ]);
      }
    }
  }

  const csvBody = rows
    .map((r) => r.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');
  const blob = new Blob([`\uFEFF${csvBody}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeTag = filenameTag.replace(/[^a-zA-Z0-9_-]+/g, '-');
  link.href = url;
  link.download = `BtG-Mahosot-Schedule-${safeTag}-${lang}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function computeVolunteerAttendanceSummary(
  target: {
    userId?: string;
    accountKey?: string;
    fullName?: string;
    nickname?: string;
    phone?: string;
    email?: string;
  },
  shifts: ShiftSlot[],
  notifications: ShiftNotification[] = [],
): VolunteerAttendanceSummary {
  const targetId = (target.userId || '').trim();
  const targetAccountKey = (target.accountKey || '').trim();
  const targetPhoneRaw = (target.phone || '').trim();
  const targetPhoneUnmasked =
    targetPhoneRaw && !isMaskedContactValue(targetPhoneRaw)
      ? normalizePhoneKey(targetPhoneRaw)
      : '';
  const targetPhoneTail = targetPhoneRaw.replace(/\D/g, '').slice(-4);
  const targetEmailUnmasked =
    target.email && !isMaskedContactValue(target.email)
      ? target.email.trim().toLowerCase()
      : '';
  const targetNameKeys = new Set<string>();
  const addNameKey = (raw?: string) => {
    const clean = normalizeCertificateNameKey(raw || '');
    if (clean) targetNameKeys.add(clean);
  };
  addNameKey(target.fullName);
  addNameKey(target.nickname);

  const matchesParticipant = (p: ShiftParticipant): boolean => {
    if (targetId && p.volunteerId && p.volunteerId === targetId) return true;
    if (targetAccountKey && p.accountKey && p.accountKey === targetAccountKey) {
      return true;
    }
    const pPhoneRaw = (p.phone || '').trim();
    const pPhoneUnmasked =
      pPhoneRaw && !isMaskedContactValue(pPhoneRaw)
        ? normalizePhoneKey(pPhoneRaw)
        : '';
    if (
      targetPhoneUnmasked.length >= 7 &&
      pPhoneUnmasked.length >= 7 &&
      pPhoneUnmasked === targetPhoneUnmasked
    ) {
      return true;
    }
    const pEmail = (p.email || '').trim().toLowerCase();
    if (
      targetEmailUnmasked &&
      pEmail &&
      !isMaskedContactValue(pEmail) &&
      pEmail === targetEmailUnmasked
    ) {
      return true;
    }
    const pNameKey = normalizeCertificateNameKey(p.name || '');
    const pNickKey = normalizeCertificateNameKey(p.nickname || '');
    if (
      (pNameKey && targetNameKeys.has(pNameKey)) ||
      (pNickKey && targetNameKeys.has(pNickKey))
    ) {
      const pTail = pPhoneRaw.replace(/\D/g, '').slice(-4);
      if (
        !targetPhoneTail ||
        targetPhoneTail.length < 4 ||
        !pTail ||
        pTail.length < 4 ||
        pTail === targetPhoneTail
      ) {
        return true;
      }
    }
    return false;
  };

  let totalJoined = 0;
  let completed = 0;
  let noShow = 0;
  let pendingCancel = 0;
  const activeShiftIds = new Set<string>();

  for (const shift of shifts) {
    for (const p of shift.participants) {
      if (getParticipantApprovalStatus(p) !== 'approved') continue;
      if (!matchesParticipant(p)) continue;
      totalJoined += 1;
      activeShiftIds.add(shift.id);

      const isNoShow =
        p.status === 'Not show up' || shift.status === 'Not show up';
      const isPendingCancel = p.cancelRequest?.status === 'pending_approval';
      const isCompleted =
        !isNoShow &&
        (p.status === 'Complete' ||
          (shift.status === 'Complete' && p.status !== 'Not show up'));

      if (isNoShow) {
        noShow += 1;
      } else if (isPendingCancel) {
        pendingCancel += 1;
      }
      if (isCompleted) {
        completed += 1;
      }
    }
  }

  const canceledShiftIds = new Set<string>();
  for (const n of notifications) {
    if (n.action !== 'canceled' && n.action !== 'cancel_approved') continue;
    const nPhoneRaw = (n.volunteerPhone || '').trim();
    const nPhoneUnmasked =
      nPhoneRaw && !isMaskedContactValue(nPhoneRaw)
        ? normalizePhoneKey(nPhoneRaw)
        : '';
    const nNameKey = normalizeCertificateNameKey(n.volunteerName || '');
    const matchesNotif =
      (targetPhoneUnmasked.length >= 7 &&
        nPhoneUnmasked.length >= 7 &&
        nPhoneUnmasked === targetPhoneUnmasked) ||
      (nNameKey && targetNameKeys.has(nNameKey));
    if (!matchesNotif) continue;
    if (n.shiftId && !activeShiftIds.has(n.shiftId)) {
      canceledShiftIds.add(n.shiftId);
    }
  }

  const totalShifts = totalJoined + canceledShiftIds.size;
  const cancelOrNoShow = canceledShiftIds.size + noShow + pendingCancel;
  const completionRate =
    totalShifts > 0 ? Math.round((completed / totalShifts) * 100) : 0;

  return {
    totalShifts,
    completed,
    cancelOrNoShow,
    completionRate,
  };
}

export { WHATSAPP_GROUP_INVITE_URL };

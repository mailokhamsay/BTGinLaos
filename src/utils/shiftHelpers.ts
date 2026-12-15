import type {
  CertificateType,
  CertificateVerificationRecord,
  ParticipantApprovalStatus,
  ParticipationMode,
  ShiftNotification,
  ShiftParticipant,
  ShiftSlot,
  SpokenLanguages,
  VolunteerCertificateSummary,
  VolunteerRole,
} from '../types/volunteer.ts';
import { getLeaderPhone, WHATSAPP_GROUP_INVITE_URL } from '../data/initialSchedule.ts';

export const LOCK_HOURS = 72;
export const LOCK_MS = LOCK_HOURS * 60 * 60 * 1000;
export const WEEK_LOCK_HOURS = 168; // 7 days before shift start
export const WEEK_LOCK_MS = WEEK_LOCK_HOURS * 60 * 60 * 1000;
export const MIN_STANDARD_VOLUNTEERS_PER_SHIFT = 5;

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

export function getShiftStartTimestamp(shift: Pick<ShiftSlot, 'date' | 'startTime'>): number {
  const [year, month, day] = shift.date.split('-').map(Number);
  const [hour, minute] = (shift.startTime || '09:30').split(':').map(Number);
  // Treat schedule local times in Laos (UTC+7) cleanly
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+07:00`;
  return new Date(iso).getTime();
}

export function isShiftWithin72Hours(shift: Pick<ShiftSlot, 'date' | 'startTime'>, nowMs = Date.now()): boolean {
  const shiftStart = getShiftStartTimestamp(shift);
  return shiftStart - nowMs < LOCK_MS;
}

export function isShiftWithinOneWeek(shift: Pick<ShiftSlot, 'date' | 'startTime'>, nowMs = Date.now()): boolean {
  const shiftStart = getShiftStartTimestamp(shift);
  return shiftStart - nowMs < WEEK_LOCK_MS;
}

export function getHoursUntilShift(shift: Pick<ShiftSlot, 'date' | 'startTime'>, nowMs = Date.now()): number {
  const diff = getShiftStartTimestamp(shift) - nowMs;
  return Math.round(diff / (60 * 60 * 1000));
}

export function isLeadOrAdminRole(role?: VolunteerRole | string | null): boolean {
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
  subject?: { nickname?: string | null; fullName?: string | null; name?: string | null } | null,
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
  if (!clean) return 'Mailo';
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

export interface ProjectCertificateReleaseStatus {
  projectEnded: boolean;
  releaseDate: string;
  releaseDateLabel: string;
  releaseTimestamp: number;
}

export function getProjectCertificateReleaseStatus(
  shifts: Array<Pick<ShiftSlot, 'date' | 'timeRange' | 'isPrepWindow'>> = [],
  nowMs = Date.now(),
): ProjectCertificateReleaseStatus {
  const missionShifts = shifts.filter(
    (s) => !s.isPrepWindow && /^\d{4}-\d{2}-\d{2}$/.test(s.date),
  );
  let releaseDate = '2027-01-29';
  let latestEndTime = '15:30';

  if (missionShifts.length > 0) {
    let maxDate = '';
    for (const s of missionShifts) {
      if (s.date > maxDate) {
        maxDate = s.date;
      }
    }
    if (maxDate) {
      releaseDate = maxDate;
      const lastDayShifts = missionShifts.filter((s) => s.date === maxDate);
      let maxMinutes = 15 * 60 + 30;
      let maxTimeStr = '15:30';
      for (const s of lastDayShifts) {
        const match = (s.timeRange || '').match(/(\d{1,2}):(\d{2})\s*$/);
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
      latestEndTime = maxTimeStr;
    }
  }

  const releaseTimestamp = new Date(
    `${releaseDate}T${latestEndTime}:00+07:00`,
  ).getTime();

  const parsedDate = new Date(`${releaseDate}T12:00:00Z`);
  const releaseDateLabel = Number.isNaN(parsedDate.getTime())
    ? releaseDate
    : parsedDate.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });

  return {
    projectEnded: nowMs >= releaseTimestamp,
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

export function stableCertificateId(fullName: string): string {
  const normalized = normalizeCertificateNameKey(fullName);
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code = ((hash >>> 0) % 9000 + 1000).toString();
  return `BTG-2027-${code}`;
}

export function inferProjectPeriodLabel(completedDates: string[]): string {
  if (completedDates.length === 0) return 'January 2027';
  const hasJan2027 = completedDates.some((d) => d.startsWith('2027-01'));
  const hasDec2026 = completedDates.some((d) => d.startsWith('2026-12'));
  if (hasJan2027 && hasDec2026) return 'December 2026 – January 2027';
  if (hasDec2026 && !hasJan2027) return 'December 2026';
  if (hasJan2027) return 'January 2027';
  const first = new Date(`${completedDates[0]}T00:00:00`);
  if (!Number.isNaN(first.getTime())) {
    return first.toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
  }
  return 'January 2027';
}

export function getCertificateTypeLabel(
  type: CertificateType,
  lang: 'en' | 'lo' = 'en',
): string {
  if (lang === 'lo') {
    switch (type) {
      case 'volunteer_leader':
        return 'ຜູ້ນຳອາສາສະໝັກ (Volunteer Leader)';
      case 'fundraising':
        return 'ລະດົມທຶນ ແລະ ບໍລິຈາກ (Fundraising)';
      case 'donation':
        return 'ຜູ້ບໍລິຈາກ (Donation)';
      case 'volunteer':
      default:
        return 'ອາສາສະໝັກ (Volunteer)';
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

  const map = new Map<
    string,
    {
      fullName: string;
      completedCount: number;
      onsiteCompletedCount: number;
      onlineCompletedCount: number;
      totalJoinedCount: number;
      participationSet: Set<ParticipationMode>;
      roleSet: Set<VolunteerRole>;
      languages: SpokenLanguages;
      completedDates: Set<string>;
      completedActivities: Set<string>;
      phones: Set<string>;
      emails: Set<string>;
      source: 'shift' | 'manual';
    }
  >();

  // Track phone & email -> canonical entry key to prevent duplicate certificates for the same person
  const phoneToKey = new Map<string, string>();
  const emailToKey = new Map<string, string>();

  for (const shift of shifts) {
    for (const p of shift.participants) {
      if (getParticipantApprovalStatus(p) !== 'approved') continue;
      const cleanName = p.name.trim().replace(/\s+/g, ' ');
      if (!cleanName) continue;
      const nameKey = normalizeCertificateNameKey(cleanName);
      const normPhone = normalizeDedupPhone(p.phone);
      const normEmail = p.email ? p.email.trim().toLowerCase() : '';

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
          onsiteCompletedCount: 0,
          onlineCompletedCount: 0,
          totalJoinedCount: 0,
          participationSet: new Set<ParticipationMode>(),
          roleSet: new Set<VolunteerRole>(),
          languages: p.languages,
          completedDates: new Set<string>(),
          completedActivities: new Set<string>(),
          phones: new Set<string>(),
          emails: new Set<string>(),
          source: 'shift',
        };
        map.set(canonicalKey, entry);
      } else if (cleanName.length > entry.fullName.length && !verificationByKey.has(canonicalKey)) {
        entry.fullName = cleanName;
      }

      if (normPhone && !phoneToKey.has(normPhone)) {
        phoneToKey.set(normPhone, canonicalKey);
      }
      if (normEmail && !emailToKey.has(normEmail)) {
        emailToKey.set(normEmail, canonicalKey);
      }

      const mode = getParticipantMode(p, shift);
      entry.totalJoinedCount += 1;
      entry.participationSet.add(mode);
      entry.roleSet.add(p.role);
      if (p.languages === 'LA+EN') {
        entry.languages = 'LA+EN';
      }
      if (p.phone && p.phone.trim()) {
        entry.phones.add(p.phone.trim());
      }
      if (p.email && p.email.trim()) {
        entry.emails.add(p.email.trim());
      }

      const isParticipantCompleted =
        p.status === 'Complete' ||
        (shift.status === 'Complete' && p.status !== 'Not show up');

      if (isParticipantCompleted) {
        entry.completedCount += 1;
        if (mode === 'online') {
          entry.onlineCompletedCount += 1;
        } else {
          entry.onsiteCompletedCount += 1;
        }
        entry.completedDates.add(shift.date);
        shift.activities.forEach((act) => entry.completedActivities.add(act));
      }
    }
  }

  // Merge manual records (e.g., Donors, Fundraisers, Past 2025 Leaders/Volunteers) — max 1 entry per person
  for (const rec of verificationRecords) {
    const cleanRecName = rec.fullName.trim().replace(/\s+/g, ' ');
    const key = normalizeCertificateNameKey(cleanRecName || rec.key);
    if (!key) continue;
    if (!map.has(key)) {
      map.set(key, {
        fullName: cleanRecName || rec.fullName,
        completedCount: rec.verified ? 1 : 0,
        onsiteCompletedCount: 0,
        onlineCompletedCount: 0,
        totalJoinedCount: 0,
        participationSet: new Set<ParticipationMode>(),
        roleSet: new Set<VolunteerRole>(
          rec.certificateType === 'volunteer_leader'
            ? ['Volunteer Lead']
            : ['Volunteer'],
        ),
        languages: 'LA+EN',
        completedDates: new Set<string>(),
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
      const periodLabel =
        rec?.periodLabel?.trim() || inferProjectPeriodLabel(completedDates);
      const isDonorOrFundraiser =
        certificateType === 'donation' || certificateType === 'fundraising';
      const eligible =
        entry.fullName.trim().length >= 2 &&
        (entry.completedCount >= 1 ||
          Boolean(rec?.verified && (entry.source === 'manual' || isDonorOrFundraiser)));
      const verified = Boolean(rec?.verified && eligible);

      return {
        key,
        fullName: rec?.fullName || entry.fullName,
        completedCount: entry.completedCount,
        onsiteCompletedCount: entry.onsiteCompletedCount,
        onlineCompletedCount: entry.onlineCompletedCount,
        totalJoinedCount: entry.totalJoinedCount,
        participationTypes: Array.from(entry.participationSet),
        roles,
        languages: entry.languages,
        eligible,
        certificateId: stableCertificateId(rec?.fullName || entry.fullName),
        completedDates,
        completedActivities: Array.from(entry.completedActivities),
        certificateType,
        periodLabel,
        verified,
        verifiedBy: rec?.verifiedBy,
        verifiedAt: rec?.verifiedAt,
        verificationNote: rec?.note,
        source: rec?.source || entry.source,
        phones: Array.from(entry.phones),
        emails: Array.from(entry.emails),
      };
    })
    .sort((a, b) => {
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      if (b.completedCount !== a.completedCount) {
        return b.completedCount - a.completedCount;
      }
      return a.fullName.localeCompare(b.fullName);
    });
}

export function maskPhoneNumber(phone: string, revealFull: boolean): string {
  if (!phone) return '';
  if (revealFull) return phone;
  const digits = phone.replace(/\s+/g, '');
  if (digits.length <= 6) return '••• ••••';
  const prefix = digits.slice(0, 3);
  const suffix = digits.slice(-4);
  return `${prefix} •••• ${suffix}`;
}

export function formatWhatsAppNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('020') || digits.startsWith('030')) {
    return `856${digits.slice(1)}`;
  }
  if (digits.startsWith('856')) return digits;
  return `856${digits}`;
}

export function buildEmergencyLeadWhatsAppLink(shift: ShiftSlot, volunteerName?: string): string {
  const primaryLead = shift.leaders[0] || 'Mailo';
  const leadPhone = getLeaderPhone(primaryLead);
  const waNum = formatWhatsAppNumber(leadPhone);
  const msg = encodeURIComponent(
    `[BtG Mahosot Urgent Replacement / ແຈ້ງຫາຄົນປ່ຽນກະດ່ວນ]\n` +
      `Hi ${primaryLead}, ${volunteerName || 'a volunteer'} has an emergency and cannot make the locked shift (<72h):\n` +
      `Date: ${shift.date} (${shift.timeRange})\n` +
      `Activity: ${shift.activities.join(', ')}\n` +
      `We are also posting in the main WhatsApp group to find a replacement immediately.`,
  );
  return `https://wa.me/${waNum}?text=${msg}`;
}

export function buildShiftConfirmationWhatsAppLink(
  volunteerName: string,
  phone: string,
  shifts: ShiftSlot[],
): string {
  const summary =
    shifts.length > 0
      ? shifts.map((s) => `• ${s.date} (${s.timeRange}): ${s.activities.join(', ')}`).join('\n')
      : 'No upcoming shifts selected yet.';
  const coordinatorWa = formatWhatsAppNumber('02098007890');
  const msg = encodeURIComponent(
    `[BtG Laos — Mahosot Volunteer Confirmation / ຢືນຢັນການລົງທະບຽນອາສາ]\n` +
      `Name / ຊື່: ${volunteerName}\n` +
      `Phone / ເບີໂທ: ${phone}\n` +
      `Upcoming Shifts / ກະອາສາທີ່ເລືອກ:\n${summary}\n\n` +
      `Reminder: Arrive 15 mins early at New Building, 4F, Zone A.`,
  );
  return `https://wa.me/${coordinatorWa}?text=${msg}`;
}

export function buildShiftLeadAndAdminWhatsAppLinks(
  shift: Pick<ShiftSlot, 'date' | 'timeRange' | 'activities' | 'leaders'>,
  volunteerName: string,
  action: 'joined' | 'canceled',
  pendingAdminApproval = false,
): {
  adminLink: { name: string; phone: string; url: string };
  leadLinks: Array<{ name: string; phone: string; url: string }>;
} {
  const actionLabel =
    action === 'joined'
      ? pendingAdminApproval
        ? 'JOIN REQUEST (6th+ Pending Admin Approval)'
        : 'JOINED SHIFT'
      : 'CANCELED SHIFT';
  const actionLabelLo =
    action === 'joined'
      ? pendingAdminApproval
        ? 'ຂໍເຂົ້າຮ່ວມກະ (ເກີນ 5 ຄົນ ລໍຖ້າ Admin ອະນຸມັດ)'
        : 'ລົງຊື່ເຂົ້າຮ່ວມກະແລ້ວ'
      : 'ຍົກເລີກການເຂົ້າຮ່ວມກະ';

  const msgText =
    `[BtG Mahosot Shift Alert / ແຈ້ງເຕືອນກະອາສາ]\n` +
    `Status: ${actionLabel} (${actionLabelLo})\n` +
    `Volunteer / ອາສາ: ${volunteerName}\n` +
    `Date / ວັນທີ: ${shift.date} (${shift.timeRange})\n` +
    `Activity / ໜ້າວຽກ: ${shift.activities.join(', ')}\n` +
    `Shift Lead(s): ${shift.leaders.join(', ') || 'Admin'}`;
  const encodedMsg = encodeURIComponent(msgText);

  const adminPhone = '02098007890';
  const adminWa = formatWhatsAppNumber(adminPhone);
  const adminLink = {
    name: 'Admin (Mailo)',
    phone: adminPhone,
    url: `https://wa.me/${adminWa}?text=${encodedMsg}`,
  };

  const seenPhones = new Set<string>([adminPhone.replace(/\D/g, '')]);
  const leadLinks: Array<{ name: string; phone: string; url: string }> = [];

  for (const lead of shift.leaders) {
    const phone = getLeaderPhone(lead);
    const digits = phone.replace(/\D/g, '');
    if (seenPhones.has(digits)) continue;
    seenPhones.add(digits);
    leadLinks.push({
      name: lead,
      phone,
      url: `https://wa.me/${formatWhatsAppNumber(phone)}?text=${encodedMsg}`,
    });
  }

  return { adminLink, leadLinks };
}

export function getShiftCapacityState(shift: ShiftSlot): {
  count: number;
  regularCount: number;
  unlimitedCount: number;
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
  const totalActiveCount = activeParticipants.length;
  const needsAdminApproval = regularCount >= standardLimit;
  const hasLead =
    shift.leaders.length > 0 ||
    activeParticipants.some(
      (p) => p.role === 'Volunteer Lead' || p.role === 'Admin',
    );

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
): { label: string; badgeClass: string } {
  switch (n.action) {
    case 'canceled':
      return { label: 'Canceled', badgeClass: 'bg-rose-100 text-rose-800' };
    case 'cancel_requested':
      return { label: 'Cancel Pending Approval', badgeClass: 'bg-amber-100 text-amber-900' };
    case 'cancel_approved':
      return { label: 'Cancel Approved', badgeClass: 'bg-rose-100 text-rose-800' };
    case 'cancel_declined':
      return { label: 'Cancel Declined', badgeClass: 'bg-indigo-100 text-indigo-800' };
    case 'joined':
      return n.pendingAdminApproval
        ? { label: '6+ Pending Admin', badgeClass: 'bg-amber-100 text-amber-900' }
        : { label: 'Joined', badgeClass: 'bg-emerald-100 text-emerald-800' };
    case 'admin_approved':
      return { label: 'Admin Approved', badgeClass: 'bg-emerald-100 text-emerald-800' };
    case 'admin_declined':
      return { label: 'Declined', badgeClass: 'bg-rose-100 text-rose-800' };
    case 'shift_updated':
      return { label: 'Shift Updated', badgeClass: 'bg-sky-100 text-sky-900' };
    case 'shift_deleted':
      return { label: 'Shift Removed', badgeClass: 'bg-rose-100 text-rose-800' };
    case 'shift_status_changed':
      return { label: 'Status Updated', badgeClass: 'bg-indigo-100 text-indigo-800' };
    case 'participant_added':
      return { label: 'Added to Shift', badgeClass: 'bg-emerald-100 text-emerald-800' };
    case 'participant_updated':
      return { label: 'Slot Updated', badgeClass: 'bg-sky-100 text-sky-900' };
    case 'participant_removed':
      return { label: 'Removed from Shift', badgeClass: 'bg-rose-100 text-rose-800' };
    case 'certificate_verified':
      return { label: 'Certificate Verified', badgeClass: 'bg-emerald-100 text-emerald-800' };
    case 'certificate_revoked':
      return { label: 'Certificate Reset', badgeClass: 'bg-amber-100 text-amber-900' };
    case 'idea_added':
      return { label: 'Activity Idea', badgeClass: 'bg-violet-100 text-violet-800' };
    case 'admin_security_alert':
      return { label: 'Security Alert', badgeClass: 'bg-rose-100 text-rose-800' };
    default:
      return { label: 'Update', badgeClass: 'bg-slate-100 text-slate-800' };
  }
}

export { WHATSAPP_GROUP_INVITE_URL };

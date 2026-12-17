import type {
  CertificateVerificationRecord,
  ShiftNotification,
  ShiftNotificationAction,
  ShiftParticipant,
  ShiftSlot,
} from '../types/volunteer.ts';

/**
 * Actions where every volunteer on the SAME shift should be notified when
 * a teammate joins, cancels, requests cancellation, reschedules, updates, or adds an idea.
 */
export const TEAMMATE_BROADCAST_ACTIONS = new Set<ShiftNotificationAction>([
  'joined',
  'canceled',
  'cancel_requested',
  'cancel_approved',
  'cancel_declined',
  'participant_added',
  'participant_updated',
  'participant_removed',
  'shift_updated',
  'shift_status_changed',
  'shift_deleted',
  'idea_added',
]);

export interface VientianeClock {
  dateStr: string; // YYYY-MM-DD in Asia/Vientiane
  hour: number; // 0..23
  minute: number; // 0..59
}

export function getVientianeClock(now: Date = new Date()): VientianeClock {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Vientiane',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const get = (type: string) =>
      parts.find((p) => p.type === type)?.value || '';
    const year = get('year');
    const month = get('month');
    const day = get('day');
    const rawHour = Number(get('hour'));
    const minute = Number(get('minute'));
    if (year && month && day && Number.isFinite(rawHour)) {
      return {
        dateStr: `${year}-${month}-${day}`,
        hour: rawHour === 24 ? 0 : rawHour,
        minute: Number.isFinite(minute) ? minute : 0,
      };
    }
  } catch {
    // Fallback to fixed UTC+7 (Laos has no DST)
  }

  const shifted = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return {
    dateStr: shifted.toISOString().slice(0, 10),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

function parseYmdUtcDayNumber(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 86400000);
}

export function diffYmdDays(fromYmd: string, toYmd: string): number | null {
  const a = parseYmdUtcDayNumber(fromYmd);
  const b = parseYmdUtcDayNumber(toYmd);
  if (a === null || b === null) return null;
  return b - a;
}

export function addYmdDays(ymd: string, days: number): string {
  const base = parseYmdUtcDayNumber(ymd);
  if (base === null) return ymd;
  const d = new Date((base + days) * 86400000);
  return d.toISOString().slice(0, 10);
}

function normalizeNameKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function participantDedupKey(p: ShiftParticipant): string {
  const digits = (p.phone || '').replace(/\D/g, '');
  if (p.volunteerId) return p.volunteerId;
  if (digits.length >= 7) return digits;
  return normalizeNameKey(p.name) || p.id;
}

function isApprovedParticipant(p: ShiftParticipant): boolean {
  return (p.approvalStatus || 'approved') === 'approved';
}

function getCohortYearFromShift(shift: ShiftSlot): number {
  if (typeof shift.cohortYear === 'number' && Number.isFinite(shift.cohortYear)) {
    return shift.cohortYear;
  }
  const m = /^(\d{4})-/.exec(shift.date || '');
  return m ? Number(m[1]) : new Date().getFullYear();
}

export interface ProjectScheduleWindowInfo {
  lastScheduleDate: string | null;
  verifyStartDate: string | null; // +3 days after lastScheduleDate
  verifyEndDate: string | null; // +5 days after lastScheduleDate
  cohortYear: number | null;
}

export function getLatestProjectScheduleWindow(
  shifts: ShiftSlot[],
): ProjectScheduleWindowInfo {
  const realShifts = shifts.filter(
    (s) => !s.isPrepWindow && /^\d{4}-\d{2}-\d{2}$/.test(s.date || ''),
  );
  if (realShifts.length === 0) {
    return {
      lastScheduleDate: null,
      verifyStartDate: null,
      verifyEndDate: null,
      cohortYear: null,
    };
  }
  const latest = realShifts.reduce((max, s) =>
    s.date > max.date ? s : max,
  );
  return {
    lastScheduleDate: latest.date,
    verifyStartDate: addYmdDays(latest.date, 3),
    verifyEndDate: addYmdDays(latest.date, 5),
    cohortYear: getCohortYearFromShift(latest),
  };
}

export interface EvaluateAutoNotificationsParams {
  shifts: ShiftSlot[];
  existingNotifications: ShiftNotification[];
  certificateRecords: CertificateVerificationRecord[];
  resolveTargets: (participants: ShiftParticipant[]) => {
    targetUserIds: string[];
    targetUserPhones: string[];
    targetUserNames: string[];
  };
  normalizeLeader: (raw: string) => string;
  now?: Date;
}

/**
 * Generates deterministic, deduplicated automatic notifications:
 * 1. Daily 22:00 (Asia/Vientiane) reminder to volunteers who joined a shift that day to click "Completed".
 * 2. 3–5 days after the last day of the project schedule: reminder to Volunteer Leads to verify
 *    volunteers as Completed or Not Show Up.
 * 3. 3–5 days after project end: reminder to Admin to approve Leader-verified certificates.
 */
export function evaluateAutomatedNotifications(
  params: EvaluateAutoNotificationsParams,
): ShiftNotification[] {
  const {
    shifts,
    existingNotifications,
    certificateRecords,
    resolveTargets,
    normalizeLeader,
    now = new Date(),
  } = params;

  const clock = getVientianeClock(now);
  const existingIds = new Set(existingNotifications.map((n) => n.id));
  const created: ShiftNotification[] = [];
  const nowIso = now.toISOString();

  // 1) Daily 22:00 Lao-time completion reminder for volunteers on today's (or recent unconfirmed) shifts
  for (const shift of shifts) {
    if (shift.isPrepWindow) continue;
    const daysElapsed = diffYmdDays(shift.date, clock.dateStr);
    if (daysElapsed === null || daysElapsed < 0 || daysElapsed > 14) continue;
    if (daysElapsed === 0 && clock.hour < 22) continue;

    for (const p of shift.participants) {
      if (!isApprovedParticipant(p)) continue;
      if (p.status === 'Complete' || p.status === 'Not show up') continue;
      if (
        p.completionConfirm?.status === 'volunteer_confirmed' ||
        p.completionConfirm?.status === 'leader_verified'
      ) {
        continue;
      }

      const notifId = `auto-2200-${shift.id}-${participantDedupKey(p)}`;
      if (existingIds.has(notifId)) continue;
      existingIds.add(notifId);

      const targets = resolveTargets([p]);
      const displayName = p.nickname?.trim() || p.name;

      created.push({
        id: notifId,
        action: 'daily_completion_reminder',
        shiftId: shift.id,
        shiftDate: shift.date,
        shiftTimeRange: shift.timeRange,
        shiftActivities: [...shift.activities],
        shiftLeaders: shift.leaders
          .map((l) => normalizeLeader(l))
          .filter(Boolean),
        volunteerName: displayName,
        volunteerPhone: p.phone,
        volunteerRole: p.role,
        participationMode: p.participationMode,
        summary: `22:00 Shift Reminder: Hi ${displayName}, please open your Profile and click "Completed" for your ${shift.date} (${shift.timeRange}) shift so your Volunteer Lead can verify it.`,
        actorName: 'Auto Schedule Reminder (22:00)',
        targetUserIds: targets.targetUserIds,
        targetUserPhones: targets.targetUserPhones,
        targetUserNames: targets.targetUserNames,
        targetTab: 'account',
        readByUserIds: [],
        createdAt: nowIso,
      });
    }
  }

  // Group non-prep shifts by project cohort year to detect each project's last day on schedule
  const shiftsByCohort = new Map<number, ShiftSlot[]>();
  for (const shift of shifts) {
    if (shift.isPrepWindow) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(shift.date || '')) continue;
    const yr = getCohortYearFromShift(shift);
    const list = shiftsByCohort.get(yr) || [];
    list.push(shift);
    shiftsByCohort.set(yr, list);
  }

  const verifiedCertKeys = new Set(
    certificateRecords
      .filter((r) => r.verified)
      .map((r) => normalizeNameKey(r.fullName || r.key)),
  );

  // 2 & 3) 3–5 days after project end (last scheduled day):
  //    - Notify Volunteer Leads to verify Completed / Not Show Up
  //    - Notify Admin to approve Leader-verified certificates
  for (const [cohortYear, cohortShifts] of shiftsByCohort.entries()) {
    let lastDate = '';
    for (const s of cohortShifts) {
      if (s.date > lastDate) lastDate = s.date;
    }
    if (!lastDate) continue;

    const daysAfterEnd = diffYmdDays(lastDate, clock.dateStr);
    if (daysAfterEnd === null || daysAfterEnd < 3 || daysAfterEnd > 14) {
      continue;
    }

    // Fire at Day +3 (start of 3–5 day window) and Day +5 (final reminder if still pending)
    const milestones: Array<'day3' | 'day5'> =
      daysAfterEnd >= 5 ? ['day3', 'day5'] : ['day3'];

    let totalPendingLeadChecks = 0;
    const leaderVerifiedPendingAdminNames = new Set<string>();

    for (const s of cohortShifts) {
      const pendingParticipants: ShiftParticipant[] = [];
      for (const p of s.participants) {
        if (!isApprovedParticipant(p)) continue;
        if (p.status === 'Complete') {
          const k = normalizeNameKey(p.name);
          if (k && !verifiedCertKeys.has(k)) {
            leaderVerifiedPendingAdminNames.add(p.name.trim());
          }
        } else if (p.status !== 'Not show up') {
          pendingParticipants.push(p);
        }
      }

      if (pendingParticipants.length > 0) {
        totalPendingLeadChecks += pendingParticipants.length;
        const activeMilestone = milestones[milestones.length - 1];
        const leadNotifId = `auto-lead-verify-${cohortYear}-${activeMilestone}-${s.id}`;
        if (!existingIds.has(leadNotifId)) {
          existingIds.add(leadNotifId);
          const namesPreview = pendingParticipants
            .slice(0, 4)
            .map((p) => p.nickname?.trim() || p.name)
            .join(', ');
          const extra =
            pendingParticipants.length > 4
              ? ` +${pendingParticipants.length - 4} more`
              : '';
          const dayLabel =
            activeMilestone === 'day5'
              ? 'Day 5 Final Check'
              : `Day ${Math.min(daysAfterEnd, 5)} Post-Project Check`;

          const coLeadNote =
            s.leaders.length > 1
              ? ' (Any 1 Volunteer Lead on this shift can verify — no second Lead confirmation needed)'
              : '';

          created.push({
            id: leadNotifId,
            action: 'lead_post_project_verify_reminder',
            shiftId: s.id,
            shiftDate: s.date,
            shiftTimeRange: s.timeRange,
            shiftActivities: [...s.activities],
            shiftLeaders: s.leaders
              .map((l) => normalizeLeader(l))
              .filter(Boolean),
            volunteerName: `${namesPreview}${extra}`,
            volunteerPhone: '—',
            volunteerRole: 'Volunteer Lead',
            summary: `${dayLabel} (${daysAfterEnd}d after project end ${lastDate}): Please verify ${pendingParticipants.length} volunteer(s) (${namesPreview}${extra}) as Completed or Not Show Up so Admin can approve certificates.${coLeadNote}`,
            actorName: 'Auto Post-Project Workflow (3–5d)',
            targetUserIds: [],
            targetUserPhones: [],
            targetUserNames: [],
            targetTab: 'account',
            readByUserIds: [],
            createdAt: nowIso,
          });
        }
      }
    }

    if (
      leaderVerifiedPendingAdminNames.size > 0 ||
      totalPendingLeadChecks > 0
    ) {
      const activeMilestone = milestones[milestones.length - 1];
      const adminNotifId = `auto-admin-approve-${cohortYear}-${activeMilestone}`;
      if (!existingIds.has(adminNotifId)) {
        existingIds.add(adminNotifId);
        const readyCount = leaderVerifiedPendingAdminNames.size;
        const dayLabel =
          activeMilestone === 'day5'
            ? 'Day 5 Post-Project Summary'
            : `Day ${Math.min(daysAfterEnd, 5)} Post-Project Approval`;

        created.push({
          id: adminNotifId,
          action: 'admin_post_project_approve_reminder',
          shiftId: `cohort-${cohortYear}`,
          shiftDate: lastDate,
          shiftTimeRange: `Cohort ${cohortYear}`,
          shiftActivities: ['End-of-Project Certificate Approval'],
          shiftLeaders: ['Mailo'],
          volunteerName: `Cohort ${cohortYear}`,
          volunteerPhone: '—',
          volunteerRole: 'Admin',
          summary:
            readyCount > 0
              ? `${dayLabel} (${daysAfterEnd}d after ${lastDate}): ${readyCount} Leader-verified volunteer(s) are ready for your Admin certificate approval${totalPendingLeadChecks > 0 ? ` (${totalPendingLeadChecks} shift slot(s) still awaiting Volunteer Lead check)` : ''}.`
              : `${dayLabel} (${daysAfterEnd}d after ${lastDate}): Volunteer Leads have been reminded to verify ${totalPendingLeadChecks} remaining shift slot(s) before your final Admin certificate approval.`,
          actorName: 'Auto Post-Project Workflow (3–5d)',
          targetUserIds: [],
          targetUserPhones: [],
          targetUserNames: [],
          targetTab: 'account',
          readByUserIds: [],
          createdAt: nowIso,
        });
      }
    }
  }

  return created;
}

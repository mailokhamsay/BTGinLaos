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
  verifyStartDate: string | null; // +7 days (1 week) after lastScheduleDate
  verifyEndDate: string | null; // +10 days follow-up after lastScheduleDate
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
    verifyStartDate: addYmdDays(latest.date, 7),
    verifyEndDate: addYmdDays(latest.date, 10),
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
 * 1. Daily ~22:00 (Asia/Vientiane):
 *    a) Notify volunteers who have NOT yet clicked "Completed" for their shift.
 *    b) Notify the shift's Volunteer Leader and Admin so they can confirm daily attendance,
 *       follow up, or confirm manually if a volunteer forgets to click (with direct Admin
 *       fallback when a shift has no assigned Volunteer Leader).
 * 2. 1 week (+7 days) after the last scheduled day of the project:
 *    - Notify Volunteer Leaders (or Admin if no Leader assigned) to verify records & attendance.
 *    - Notify Admin to give final Certificate approval.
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

  // 1) Daily ~22:00 Lao-time confirmation reminders (Volunteers + Shift Volunteer Leader & Admin)
  for (const shift of shifts) {
    if (shift.isPrepWindow) continue;
    const daysElapsed = diffYmdDays(shift.date, clock.dateStr);
    if (daysElapsed === null || daysElapsed < 0 || daysElapsed > 14) continue;
    if (daysElapsed === 0 && clock.hour < 22) continue;

    const normalizedShiftLeaders = shift.leaders
      .map((l) => normalizeLeader(l))
      .filter(Boolean);
    const hasAssignedLead = normalizedShiftLeaders.length > 0;

    const forgotToClickParticipants: ShiftParticipant[] = [];
    const awaitingDailyLeaderConfirm: ShiftParticipant[] = [];

    for (const p of shift.participants) {
      if (!isApprovedParticipant(p)) continue;
      if (p.status === 'Complete' || p.status === 'Not show up') continue;

      const volConfirmed =
        p.completionConfirm?.status === 'volunteer_confirmed' ||
        p.completionConfirm?.status === 'leader_verified';

      awaitingDailyLeaderConfirm.push(p);

      if (!volConfirmed) {
        forgotToClickParticipants.push(p);

        const notifId = `auto-2200-${shift.id}-${participantDedupKey(p)}`;
        if (!existingIds.has(notifId)) {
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
            shiftLeaders: normalizedShiftLeaders,
            volunteerName: displayName,
            volunteerPhone: p.phone,
            volunteerRole: p.role,
            participationMode: p.participationMode,
            summary: `22:00 Shift Reminder: Hi ${displayName}, please open your Profile and click "Completed" for your ${shift.date} (${shift.timeRange}) shift so ${hasAssignedLead ? 'your Volunteer Leader' : 'Admin'} can confirm your attendance.`,
            actorName: 'Daily Attendance Check (22:00)',
            targetUserIds: targets.targetUserIds,
            targetUserPhones: targets.targetUserPhones,
            targetUserNames: targets.targetUserNames,
            targetTab: 'account',
            readByUserIds: [],
            createdAt: nowIso,
          });
        }
      }
    }

    // 1b) Daily 22:00 reminder to Shift's Volunteer Leader AND Admin
    if (awaitingDailyLeaderConfirm.length > 0) {
      const leadDailyId = `auto-2200-lead-${shift.id}`;
      if (!existingIds.has(leadDailyId)) {
        existingIds.add(leadDailyId);
        const namesPreview = awaitingDailyLeaderConfirm
          .slice(0, 4)
          .map((p) => p.nickname?.trim() || p.name)
          .join(', ');
        const extra =
          awaitingDailyLeaderConfirm.length > 4
            ? ` +${awaitingDailyLeaderConfirm.length - 4} more`
            : '';
        const forgotNote =
          forgotToClickParticipants.length > 0
            ? ` (${forgotToClickParticipants.length} haven't clicked "Completed" yet — follow up or confirm manually)`
            : ' (all clicked "Completed" — ready to confirm)';

        created.push({
          id: leadDailyId,
          action: 'lead_daily_confirm_reminder',
          shiftId: shift.id,
          shiftDate: shift.date,
          shiftTimeRange: shift.timeRange,
          shiftActivities: [...shift.activities],
          shiftLeaders: normalizedShiftLeaders,
          volunteerName: `${namesPreview}${extra}`,
          volunteerPhone: '—',
          volunteerRole: hasAssignedLead ? 'Volunteer Lead' : 'Admin',
          summary: hasAssignedLead
            ? `22:00 Daily Attendance Confirmation (${shift.date} ${shift.timeRange}): Confirm attendance for ${awaitingDailyLeaderConfirm.length} volunteer(s): ${namesPreview}${extra}${forgotNote}.`
            : `22:00 Daily Attendance (No Leader Assigned — Admin Direct Confirm) (${shift.date} ${shift.timeRange}): Confirm attendance directly for ${awaitingDailyLeaderConfirm.length} volunteer(s): ${namesPreview}${extra}${forgotNote}.`,
          actorName: 'Daily Attendance Check (22:00)',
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
  const leaderVerifiedCertKeys = new Set(
    certificateRecords
      .filter((r) => r.leaderVerified)
      .map((r) => normalizeNameKey(r.fullName || r.key)),
  );

  // 2 & 3) 1 week (+7 days) after project end (last scheduled day):
  //    - Notify Volunteer Leads (or Admin if shift has no Leader) to verify attendance & records
  //    - Notify Admin to give final Certificate approval
  for (const [cohortYear, cohortShifts] of shiftsByCohort.entries()) {
    let lastDate = '';
    for (const s of cohortShifts) {
      if (s.date > lastDate) lastDate = s.date;
    }
    if (!lastDate) continue;

    const daysAfterEnd = diffYmdDays(lastDate, clock.dateStr);
    if (daysAfterEnd === null || daysAfterEnd < 7 || daysAfterEnd > 21) {
      continue;
    }

    // Fire at Day +7 (1 week after project end — standard verification opens) and Day +10 follow-up
    const milestones: Array<'week1' | 'day10'> =
      daysAfterEnd >= 10 ? ['week1', 'day10'] : ['week1'];

    let totalPendingLeadChecks = 0;
    const leaderVerifiedPendingAdminNames = new Set<string>();

    for (const s of cohortShifts) {
      const pendingParticipants: ShiftParticipant[] = [];
      const awaitingStep1VerifyParticipants: ShiftParticipant[] = [];
      const shiftLeadersNorm = s.leaders
        .map((l) => normalizeLeader(l))
        .filter(Boolean);
      const hasAssignedLead = shiftLeadersNorm.length > 0;

      for (const p of s.participants) {
        if (!isApprovedParticipant(p)) continue;
        if (p.status === 'Complete') {
          const k = normalizeNameKey(p.name);
          if (k && !verifiedCertKeys.has(k)) {
            if (leaderVerifiedCertKeys.has(k) || !hasAssignedLead) {
              leaderVerifiedPendingAdminNames.add(p.name.trim());
            }
            if (!leaderVerifiedCertKeys.has(k)) {
              awaitingStep1VerifyParticipants.push(p);
            }
          }
        } else if (p.status !== 'Not show up') {
          pendingParticipants.push(p);
        }
      }

      const verifyCandidates =
        pendingParticipants.length > 0
          ? pendingParticipants
          : awaitingStep1VerifyParticipants;

      if (verifyCandidates.length > 0) {
        totalPendingLeadChecks += verifyCandidates.length;
        const activeMilestone = milestones[milestones.length - 1];
        const leadNotifId = `auto-lead-verify-${cohortYear}-${activeMilestone}-${s.id}`;
        if (!existingIds.has(leadNotifId)) {
          existingIds.add(leadNotifId);
          const namesPreview = verifyCandidates
            .slice(0, 4)
            .map((p) => p.nickname?.trim() || p.name)
            .join(', ');
          const extra =
            verifyCandidates.length > 4
              ? ` +${verifyCandidates.length - 4} more`
              : '';
          const dayLabel =
            activeMilestone === 'day10'
              ? 'Post-Project Follow-up'
              : '1-Week Post-Project Verification Open';

          const actionDetail =
            pendingParticipants.length > 0
              ? hasAssignedLead
                ? `${dayLabel} (1 week after ${lastDate}): Please confirm attendance & verify records for ${pendingParticipants.length} volunteer(s) (${namesPreview}${extra}) so Admin can approve certificates.`
                : `${dayLabel} — Admin Direct Verify (No Leader assigned): Please verify ${pendingParticipants.length} volunteer(s) (${namesPreview}${extra}) and approve certificates directly.`
              : hasAssignedLead
                ? `${dayLabel} (1 week after ${lastDate}): Attendance is complete — please verify records (Step 1) for ${awaitingStep1VerifyParticipants.length} volunteer(s) (${namesPreview}${extra}) so Admin can give final Certificate approval.`
                : `${dayLabel} — Admin Direct Verify (No Leader assigned): Attendance is complete for ${awaitingStep1VerifyParticipants.length} volunteer(s) (${namesPreview}${extra}) — ready for direct Admin Certificate approval.`;

          created.push({
            id: leadNotifId,
            action: 'lead_post_project_verify_reminder',
            shiftId: s.id,
            shiftDate: s.date,
            shiftTimeRange: s.timeRange,
            shiftActivities: [...s.activities],
            shiftLeaders: shiftLeadersNorm,
            volunteerName: `${namesPreview}${extra}`,
            volunteerPhone: '—',
            volunteerRole: hasAssignedLead ? 'Volunteer Lead' : 'Admin',
            summary: actionDetail,
            actorName: 'Post-Project Verification (1 Week)',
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
          activeMilestone === 'day10'
            ? 'Post-Project Certificate Follow-up'
            : '1-Week Post-Project Approval Open';

        created.push({
          id: adminNotifId,
          action: 'admin_post_project_approve_reminder',
          shiftId: `cohort-${cohortYear}`,
          shiftDate: lastDate,
          shiftTimeRange: `Cohort ${cohortYear}`,
          shiftActivities: ['End-of-Project Certificate Approval'],
          shiftLeaders: [],
          volunteerName: `Cohort ${cohortYear}`,
          volunteerPhone: '—',
          volunteerRole: 'Admin',
          summary:
            readyCount > 0
              ? `${dayLabel} (1 week after ${lastDate}): ${readyCount} verified volunteer record(s) are ready for final Admin Certificate approval${totalPendingLeadChecks > 0 ? ` (${totalPendingLeadChecks} shift slot(s) still awaiting verification)` : ''}.`
              : `${dayLabel} (1 week after ${lastDate}): Certificate verification is now open (${totalPendingLeadChecks} remaining shift slot(s) to verify before final Admin approval).`,
          actorName: 'Post-Project Verification (1 Week)',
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

export type UILanguage = 'en' | 'lo';

export type SpokenLanguages = 'LA' | 'EN' | 'LA+EN';

export type VolunteerRole =
  | 'Volunteer Lead'
  | 'Volunteer'
  | 'Registration/Translation'
  | 'Donation'
  | 'Fundraising'
  | 'Admin';

export type ShiftStatus = 'Pending' | 'Complete' | 'Not show up';

export type ParticipationMode = 'onsite' | 'online' | 'core_team';

export type ShiftCategory = 'activity' | 'registration' | 'online';

export type TimePeriod = 'Morning' | 'Afternoon' | 'Evening';

export type RegistrationDeskType =
  | 'Registration Desk'
  | 'Computer Desk'
  | 'Discharge Desk'
  | 'Nurses Desk Support'
  | 'Exam Room Translation';

export interface VolunteerUser {
  id: string;
  fullName: string;
  nickname?: string;
  phone: string; // e.g., 020 22054619
  email?: string;
  avatarId?: string;
  languages: SpokenLanguages;
  preferredRole: VolunteerRole;
  participationMode?: ParticipationMode;
  isMainAdmin?: boolean;
  googleAuthVerified?: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface VolunteerLeadGrant {
  id: string;
  fullName: string;
  phone: string;
  languages?: SpokenLanguages;
  accessCode?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
  registeredUserId?: string;
}

export type DuplicateMatchReason = 'fullName' | 'nickname' | 'phone' | 'email';

export interface DuplicateMatchCandidate {
  userId?: string;
  fullName: string;
  nickname?: string;
  phone?: string;
  email?: string;
  phoneMasked: string;
  emailMasked?: string;
  preferredRole?: VolunteerRole;
  languages?: SpokenLanguages;
  participationMode?: ParticipationMode;
  reasons: DuplicateMatchReason[];
  source: 'registered_user' | 'schedule_participant';
  cohortYears?: number[];
  totalShifts?: number;
}

export interface DuplicateCheckResult {
  hasMatches: boolean;
  matches: DuplicateMatchCandidate[];
}

export type ParticipantApprovalStatus = 'approved' | 'pending_admin' | 'rejected';

export interface CancelRequestInfo {
  status: 'pending_approval';
  reason: string;
  coverVolunteer: string;
  requestedAt: string;
}

export type CompletionConfirmStatus =
  | 'volunteer_confirmed'
  | 'leader_verified'
  | 'leader_declined';

export interface ShiftCompletionConfirmation {
  status: CompletionConfirmStatus;
  confirmedAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  note?: string;
}

export interface ShiftParticipant {
  id: string;
  volunteerId?: string;
  accountKey?: string;
  name: string;
  nickname?: string;
  phone: string;
  email?: string;
  languages: SpokenLanguages;
  role: VolunteerRole;
  participationMode?: ParticipationMode;
  status: ShiftStatus;
  desk?: RegistrationDeskType;
  joinedAt: string;
  approvalStatus?: ParticipantApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  cancelRequest?: CancelRequestInfo;
  completionConfirm?: ShiftCompletionConfirmation;
}

export interface ActivityIdea {
  id: string;
  text: string;
  authorName: string;
  createdAt: string;
}

export interface ShiftSlot {
  id: string;
  date: string; // YYYY-MM-DD (full ISO date with 4-digit year)
  cohortYear?: number; // Explicit 4-digit cohort year (e.g. 2026, 2027, 2028)
  programCycle?: string; // Explicit cycle key (e.g. "2027-01", "prep-2026")
  timeRange: string; // e.g., "09:30 - 11:30"
  startTime: string; // HH:mm
  period: TimePeriod;
  category: ShiftCategory;
  activities: string[];
  activitiesLo: string;
  leaders: string[]; // Normalized leader names
  minVolunteers: number;
  maxVolunteers: number;
  participants: ShiftParticipant[];
  activityIdeas: ActivityIdea[];
  status: ShiftStatus;
  notes?: string;
  notesLo?: string;
  roleLabel?: string;
  roleLabelLo?: string;
  deskType?: RegistrationDeskType;
  isPrepWindow?: boolean;
}

export type CertificateType =
  | 'volunteer'
  | 'volunteer_leader'
  | 'fundraising'
  | 'donation';

export interface CertificateVerificationRecord {
  key: string; // normalized lowercase fullName
  fullName: string;
  certificateType: CertificateType;
  periodLabel: string; // e.g., "January 2027", "January 2025"
  verified: boolean; // Step 2: Admin final approval
  verifiedBy?: string;
  verifiedAt?: string;
  note?: string;
  source?: 'shift' | 'manual';
  // Step 1: Volunteer Leader record verification (or Admin fallback if no leader assigned)
  leaderVerified?: boolean;
  leaderVerifiedBy?: string;
  leaderVerifiedAt?: string;
  leaderVerificationNote?: string;
  // Early certificate request (eligible when volunteer has no remaining scheduled shifts)
  earlyRequest?: boolean;
  earlyRequestedAt?: string;
  earlyRequestedBy?: string;
  earlyRequestNote?: string;
  // Snapshot frozen at Admin approval time (early-request volunteers may still join future shifts,
  // but their certificate only counts and displays shifts verified & approved at approval time)
  approvedCompletedCount?: number;
  approvedShiftDates?: string[];
}

export interface VolunteerCertificateSummary {
  key: string;
  fullName: string;
  completedCount: number;
  pendingLeaderVerifyCount?: number;
  onsiteCompletedCount: number;
  onlineCompletedCount: number;
  totalJoinedCount: number;
  cancelOrNoShowCount: number;
  canceledCount?: number;
  noShowCount?: number;
  remainingScheduledCount: number;
  hasUnassignedLeaderShift?: boolean;
  participationTypes: ParticipationMode[];
  roles: VolunteerRole[];
  languages: SpokenLanguages;
  eligible: boolean;
  certificateId: string;
  completedDates: string[];
  completedActivities: string[];
  certificateType: CertificateType;
  periodLabel: string;
  verified: boolean;
  verifiedBy?: string;
  verifiedAt?: string;
  verificationNote?: string;
  leaderVerified: boolean;
  leaderVerifiedBy?: string;
  leaderVerifiedAt?: string;
  leaderVerificationNote?: string;
  earlyRequest?: boolean;
  earlyRequestedAt?: string;
  earlyRequestedBy?: string;
  earlyRequestNote?: string;
  approvedCompletedCount?: number;
  approvedShiftDates?: string[];
  source: 'shift' | 'manual';
  phones?: string[];
  emails?: string[];
}

export interface LeaderContact {
  name: string;
  nickname?: string;
  roleTitleEn: string;
  roleTitleLo: string;
  phone: string;
  languages: SpokenLanguages;
}

export interface AppsScriptConfig {
  webAppUrl: string;
  spreadsheetId: string;
  sheetMode: 'preview' | 'apps_script' | 'google_oauth';
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export type ShiftNotificationAction =
  | 'joined'
  | 'canceled'
  | 'cancel_requested'
  | 'cancel_approved'
  | 'cancel_declined'
  | 'admin_approved'
  | 'admin_declined'
  | 'shift_updated'
  | 'shift_deleted'
  | 'shift_status_changed'
  | 'participant_added'
  | 'participant_updated'
  | 'participant_removed'
  | 'certificate_early_requested'
  | 'certificate_leader_verified'
  | 'certificate_verified'
  | 'certificate_revoked'
  | 'completion_confirmed'
  | 'completion_verified'
  | 'completion_declined'
  | 'daily_completion_reminder'
  | 'lead_daily_confirm_reminder'
  | 'lead_post_project_verify_reminder'
  | 'admin_post_project_approve_reminder'
  | 'idea_added'
  | 'admin_security_alert';

export interface ShiftNotification {
  id: string;
  action: ShiftNotificationAction;
  shiftId: string;
  shiftDate: string;
  shiftTimeRange: string;
  shiftActivities: string[];
  shiftLeaders: string[];
  volunteerName: string;
  volunteerPhone: string;
  volunteerRole: VolunteerRole;
  participationMode?: ParticipationMode;
  pendingAdminApproval?: boolean;
  summary?: string;
  actorName?: string;
  actorRole?: VolunteerRole;
  targetUserIds?: string[];
  targetUserPhones?: string[];
  targetUserNames?: string[];
  targetTab?: 'schedule' | 'account';
  readByUserIds: string[];
  createdAt: string;
}

export type AccountFocusSection =
  | 'my-certificate'
  | 'my-shifts'
  | 'completion-verify'
  | 'cancel-requests'
  | 'pending-approvals'
  | 'certificates'
  | 'profile';

export interface AccountFocusTarget {
  section: AccountFocusSection;
  shiftId?: string;
  volunteerName?: string;
  openCertificateModal?: boolean;
  ts: number;
}

export interface PeerProfileTarget {
  userId?: string;
  accountKey?: string;
  fullName?: string;
  nickname?: string;
  phone?: string;
  email?: string;
  role?: VolunteerRole;
  languages?: SpokenLanguages;
  participationMode?: ParticipationMode;
  avatarId?: string;
  shiftId?: string;
}

export interface VolunteerAttendanceSummary {
  totalShifts: number;
  completed: number;
  cancelOrNoShow: number;
  completionRate: number;
}

export interface PublicPeerProfile {
  userId?: string;
  fullName: string;
  nickname?: string;
  avatarId?: string;
  preferredRole: VolunteerRole;
  participationMode: ParticipationMode;
  languages: SpokenLanguages;
  phoneDisplay: string;
  emailDisplay?: string;
  contactUnmasked: boolean;
  isSelf: boolean;
  attendance: VolunteerAttendanceSummary;
}

export const COMMUNITY_CHAT_MAX_LENGTH = 400;
export const COMMUNITY_CHAT_PAGE_SIZE = 50;

export interface CommunityChatMessage {
  id: string;
  authorId: string;
  authorAccountKey?: string;
  authorNickname: string;
  authorAvatarId?: string;
  authorRole: VolunteerRole;
  text: string;
  createdAt: string;
}



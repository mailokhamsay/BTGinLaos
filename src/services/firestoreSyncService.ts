import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type FieldValue,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isFirebaseReady,
  OperationType,
} from '../firebase.ts';
import {
  COMMUNITY_CHAT_MAX_LENGTH,
  COMMUNITY_CHAT_PAGE_SIZE,
  type ActivityIdea,
  type CertificateVerificationRecord,
  type CommunityChatMessage,
  type LeaderContact,
  type ParticipationMode,
  type ShiftParticipant,
  type ShiftSlot,
  type SpokenLanguages,
  type VolunteerRole,
  type VolunteerUser,
} from '../types/volunteer.ts';
import type { GuidelineSection } from '../data/guidelinesData.ts';
import type { SupportDirectoryState } from './apiService.ts';
import {
  dedupeLeaderContactsByPhone,
  isMaskedContactValue,
  isRegisteredVolunteerLeaderRole,
  isViewerInSameShift,
  maskEmailAddress,
  maskPhoneNumber,
  migrateOnlineTasksSchedule,
  ONLINE_TASK_DEFAULT_SCHEDULE,
  ONLINE_TASK_FLEXIBLE_DATE,
} from '../utils/shiftHelpers.ts';
import {
  computeEmailIndexKey,
  computePhoneAccountKey,
  hashPasswordPortable,
  normalizePhoneDisplay,
  normalizePhoneKey,
  verifyPasswordPortable,
} from '../utils/phoneAuth.ts';
import {
  HOSPITAL_CONTACT,
  normalizeLeaderName,
  WHATSAPP_GROUP_INVITE_URL,
} from '../data/initialSchedule.ts';

const ADMIN_EMAIL = 'mailokhamsay@gmail.com';

let cachedCloudShifts: ShiftSlot[] = [];
let hasSyncedCloudShifts = false;
let cloudShiftsCount = 0;
let cachedCloudGuidelines: GuidelineSection[] | null = null;
let cachedCloudDirectory: SupportDirectoryState | null = null;
let cachedCloudPublicLeaders: LeaderContact[] = [];
let hasSyncedCloudPublicLeaders = false;
let cachedCloudCertificates: CertificateVerificationRecord[] = [];
let hasSyncedCloudCertificates = false;
let activeCloudActorPhone: string | null = null;

export function setActiveCloudActorPhone(phone: string | null | undefined): void {
  const cleaned = typeof phone === 'string' ? phone.trim() : '';
  activeCloudActorPhone = cleaned || null;
}

export function getActiveCloudActorPhone(): string | null {
  return activeCloudActorPhone;
}

function updateCachedCloudShift(updated: ShiftSlot): void {
  const idx = cachedCloudShifts.findIndex((s) => s.id === updated.id);
  if (idx >= 0) {
    cachedCloudShifts = cachedCloudShifts.map((s, i) => (i === idx ? updated : s));
  }
}

export function hasLiveCloudSchedule(): boolean {
  return hasSyncedCloudShifts && cloudShiftsCount > 0;
}

export function getCachedCloudShifts(): ShiftSlot[] {
  return cachedCloudShifts;
}

export function getCachedCloudGuidelines(): GuidelineSection[] | null {
  return cachedCloudGuidelines;
}

export function getCachedCloudDirectory(): SupportDirectoryState | null {
  return cachedCloudDirectory;
}

export function getCachedCloudCertificates(): CertificateVerificationRecord[] {
  return cachedCloudCertificates;
}

export function hasLiveCloudCertificates(): boolean {
  return hasSyncedCloudCertificates && cachedCloudCertificates.length > 0;
}

export function isFirebaseSignedIn(): boolean {
  return Boolean(auth?.currentUser && auth.currentUser.emailVerified);
}

export function isFirebaseAdminUser(): boolean {
  const user = auth?.currentUser;
  if (!user || !user.emailVerified) return false;
  return (user.email || '').toLowerCase() === ADMIN_EMAIL;
}

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function sortShifts(shifts: ShiftSlot[]): ShiftSlot[] {
  return [...shifts].sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    const timeDiff = (a.startTime || '').localeCompare(b.startTime || '');
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });
}

const VALID_ACCOUNT_KEY_RE = /^ph_[a-f0-9]{40}$/;

function sanitizeParticipantsForPublicCloud(
  participants: ShiftParticipant[],
): ShiftParticipant[] {
  return participants.slice(0, 50).map((p) => {
    const maskedPhone = p.phone
      ? p.phone.includes('*') || p.phone.includes('•')
        ? p.phone
        : maskPhoneNumber(p.phone, false)
      : '';
    const maskedEmail = p.email
      ? p.email.includes('*')
        ? p.email
        : maskEmailAddress(p.email)
      : undefined;
    const validAccountKey =
      typeof p.accountKey === 'string' && VALID_ACCOUNT_KEY_RE.test(p.accountKey)
        ? p.accountKey
        : undefined;
    return stripUndefinedDeep({
      ...p,
      id: String(p.id || sanitizeFirestoreId(p.name || 'part', 'p')).slice(0, 128),
      accountKey: validAccountKey,
      name: String(p.name || 'Volunteer').slice(0, 120),
      nickname: p.nickname ? String(p.nickname).slice(0, 80) : undefined,
      phone: maskedPhone.slice(0, 40),
      email: maskedEmail ? maskedEmail.slice(0, 160) : undefined,
      joinedAt: p.joinedAt || new Date().toISOString(),
    });
  });
}

async function attachAccountKeysToParticipants(
  participants: ShiftParticipant[],
): Promise<ShiftParticipant[]> {
  return Promise.all(
    participants.map(async (p) => {
      if (
        typeof p.accountKey === 'string' &&
        VALID_ACCOUNT_KEY_RE.test(p.accountKey)
      ) {
        return p;
      }
      if (p.phone && !isMaskedContactValue(p.phone)) {
        const key = await computePhoneAccountKey(p.phone);
        if (key && VALID_ACCOUNT_KEY_RE.test(key)) {
          return { ...p, accountKey: key };
        }
      }
      return p;
    }),
  );
}

function sanitizeIdeasForCloud(ideas: ActivityIdea[]): ActivityIdea[] {
  return ideas.slice(0, 50).map((idea) =>
    stripUndefinedDeep({
      id: String(idea.id || `idea_${Date.now()}`).slice(0, 128),
      text: String(idea.text || '').slice(0, 300),
      authorName: String(idea.authorName || 'Volunteer').slice(0, 120),
      createdAt: idea.createdAt || new Date().toISOString(),
    }),
  );
}

function buildShiftDocPayload(
  shift: ShiftSlot,
  existingCreatedAt?: Timestamp | FieldValue | null,
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeFirestoreId(shift.id, 'shift');
  const minVol = Math.max(0, Math.min(50, Math.round(Number(shift.minVolunteers) || 0)));
  const maxVol = Math.max(
    1,
    Math.min(50, Math.round(Number(shift.maxVolunteers) || Math.max(1, minVol))),
  );
  const status =
    shift.status === 'Complete' || shift.status === 'Not show up'
      ? shift.status
      : 'Pending';
  const period =
    shift.period === 'Afternoon' || shift.period === 'Evening'
      ? shift.period
      : 'Morning';
  const category =
    shift.category === 'registration' || shift.category === 'online'
      ? shift.category
      : 'activity';

  const payload: Record<string, unknown> = {
    id: docId,
    date: String(
      shift.date ||
        (category === 'online' ? ONLINE_TASK_FLEXIBLE_DATE : '2027-01-10'),
    ).slice(0, 32),
    timeRange: String(
      shift.timeRange ||
        (category === 'online'
          ? ONLINE_TASK_DEFAULT_SCHEDULE
          : '09:30 - 11:30'),
    ).slice(0, 64),
    startTime: String(
      shift.startTime || (category === 'online' ? '09:00' : '09:30'),
    ).slice(0, 16),
    period,
    category,
    activities: (Array.isArray(shift.activities) ? shift.activities : [])
      .slice(0, 25)
      .map((a) => String(a).slice(0, 160)),
    activitiesLo: String(shift.activitiesLo || '').slice(0, 500),
    leaders: (Array.isArray(shift.leaders) ? shift.leaders : [])
      .slice(0, 20)
      .map((l) => String(l).slice(0, 120)),
    minVolunteers: minVol,
    maxVolunteers: maxVol,
    participants: sanitizeParticipantsForPublicCloud(
      Array.isArray(shift.participants) ? shift.participants : [],
    ),
    activityIdeas: sanitizeIdeasForCloud(
      Array.isArray(shift.activityIdeas) ? shift.activityIdeas : [],
    ),
    status,
    freshLeaderResetV1: true,
    createdAt: existingCreatedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (
    typeof shift.cohortYear === 'number' &&
    Number.isInteger(shift.cohortYear) &&
    shift.cohortYear >= 2020 &&
    shift.cohortYear <= 2100
  ) {
    payload.cohortYear = shift.cohortYear;
  }
  if (shift.programCycle) {
    payload.programCycle = String(shift.programCycle).slice(0, 64);
  }
  if (shift.notes) {
    payload.notes = String(shift.notes).slice(0, 500);
  }
  if (shift.notesLo) {
    payload.notesLo = String(shift.notesLo).slice(0, 500);
  }
  if (shift.roleLabel) {
    payload.roleLabel = String(shift.roleLabel).slice(0, 120);
  }
  if (shift.roleLabelLo) {
    payload.roleLabelLo = String(shift.roleLabelLo).slice(0, 120);
  }
  if (shift.deskType) {
    payload.deskType = String(shift.deskType).slice(0, 64);
  }
  if (typeof shift.isPrepWindow === 'boolean') {
    payload.isPrepWindow = shift.isPrepWindow;
  }

  return { docId, payload };
}

function docToShiftSlot(data: Record<string, unknown>, docId: string): ShiftSlot {
  return {
    id: typeof data.id === 'string' ? data.id : docId,
    date: typeof data.date === 'string' ? data.date : '2027-01-10',
    cohortYear: typeof data.cohortYear === 'number' ? data.cohortYear : undefined,
    programCycle:
      typeof data.programCycle === 'string' ? data.programCycle : undefined,
    timeRange: typeof data.timeRange === 'string' ? data.timeRange : '09:30 - 11:30',
    startTime: typeof data.startTime === 'string' ? data.startTime : '09:30',
    period:
      data.period === 'Afternoon' || data.period === 'Evening'
        ? data.period
        : 'Morning',
    category:
      data.category === 'registration' || data.category === 'online'
        ? data.category
        : 'activity',
    activities: Array.isArray(data.activities)
      ? data.activities.map((a) => String(a))
      : [],
    activitiesLo: typeof data.activitiesLo === 'string' ? data.activitiesLo : '',
    leaders:
      data.freshLeaderResetV1 === true && Array.isArray(data.leaders)
        ? data.leaders.map((l) => String(l))
        : [],
    minVolunteers:
      typeof data.minVolunteers === 'number' ? data.minVolunteers : 2,
    maxVolunteers:
      typeof data.maxVolunteers === 'number' ? data.maxVolunteers : 8,
    participants: Array.isArray(data.participants)
      ? data.freshLeaderResetV1 === true
        ? (data.participants as ShiftParticipant[])
        : (data.participants as ShiftParticipant[]).filter(
            (p) => p.role !== 'Volunteer Lead',
          )
      : [],
    activityIdeas: Array.isArray(data.activityIdeas)
      ? (data.activityIdeas as ActivityIdea[])
      : [],
    status:
      data.status === 'Complete' || data.status === 'Not show up'
        ? data.status
        : 'Pending',
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    notesLo: typeof data.notesLo === 'string' ? data.notesLo : undefined,
    roleLabel: typeof data.roleLabel === 'string' ? data.roleLabel : undefined,
    roleLabelLo:
      typeof data.roleLabelLo === 'string' ? data.roleLabelLo : undefined,
    deskType:
      typeof data.deskType === 'string'
        ? (data.deskType as ShiftSlot['deskType'])
        : undefined,
    isPrepWindow:
      typeof data.isPrepWindow === 'boolean' ? data.isPrepWindow : undefined,
  };
}

function docToCertificateRecord(
  data: Record<string, unknown>,
): CertificateVerificationRecord {
  return {
    key: String(data.key || ''),
    fullName: String(data.fullName || ''),
    certificateType:
      data.certificateType === 'volunteer_leader' ||
      data.certificateType === 'fundraising' ||
      data.certificateType === 'donation'
        ? data.certificateType
        : 'volunteer',
    periodLabel: String(data.periodLabel || 'January 2027'),
    verified: Boolean(data.verified),
    verifiedBy:
      typeof data.verifiedBy === 'string' ? data.verifiedBy : undefined,
    verifiedAt:
      typeof data.verifiedAt === 'string' ? data.verifiedAt : undefined,
    note: typeof data.note === 'string' ? data.note : undefined,
    source: data.source === 'manual' ? 'manual' : 'shift',
    leaderVerified:
      typeof data.leaderVerified === 'boolean' ? data.leaderVerified : undefined,
    leaderVerifiedBy:
      typeof data.leaderVerifiedBy === 'string'
        ? data.leaderVerifiedBy
        : undefined,
    leaderVerifiedAt:
      typeof data.leaderVerifiedAt === 'string'
        ? data.leaderVerifiedAt
        : undefined,
    leaderVerificationNote:
      typeof data.leaderVerificationNote === 'string'
        ? data.leaderVerificationNote
        : undefined,
    earlyRequest:
      typeof data.earlyRequest === 'boolean' ? data.earlyRequest : undefined,
    earlyRequestedAt:
      typeof data.earlyRequestedAt === 'string'
        ? data.earlyRequestedAt
        : undefined,
    earlyRequestedBy:
      typeof data.earlyRequestedBy === 'string'
        ? data.earlyRequestedBy
        : undefined,
    earlyRequestNote:
      typeof data.earlyRequestNote === 'string'
        ? data.earlyRequestNote
        : undefined,
    approvedCompletedCount:
      typeof data.approvedCompletedCount === 'number' &&
      Number.isFinite(data.approvedCompletedCount)
        ? data.approvedCompletedCount
        : undefined,
    approvedShiftDates: Array.isArray(data.approvedShiftDates)
      ? data.approvedShiftDates.map(String).slice(0, 100)
      : undefined,
  };
}

export interface LiveCloudCallbacks {
  onShiftsChange: (shifts: ShiftSlot[], hasCloudData: boolean) => void;
  onGuidelinesChange: (sections: GuidelineSection[]) => void;
  onDirectoryChange: (directory: SupportDirectoryState) => void;
  onCertificatesChange: (records: CertificateVerificationRecord[]) => void;
}

const PUBLIC_SHIFT_STATUSES = ['Pending', 'Complete', 'Not show up'] as const;
const PUBLIC_CERT_TYPES = [
  'volunteer',
  'volunteer_leader',
  'fundraising',
  'donation',
] as const;

function buildPublicShiftsQuery() {
  return query(
    collection(db!, 'shifts'),
    where('status', 'in', [...PUBLIC_SHIFT_STATUSES]),
    limit(250),
  );
}

function buildPublicCertificatesQuery() {
  return query(
    collection(db!, 'certificates'),
    where('certificateType', 'in', [...PUBLIC_CERT_TYPES]),
    limit(250),
  );
}

export function subscribeLiveCloudState(
  callbacks: LiveCloudCallbacks,
): () => void {
  if (!isFirebaseReady() || !db) {
    return () => {};
  }

  const shiftsQuery = buildPublicShiftsQuery();
  const unsubShifts = onSnapshot(
    shiftsQuery,
    (snapshot) => {
      const list = sortShifts(
        snapshot.docs.map((d) =>
          docToShiftSlot(d.data() as Record<string, unknown>, d.id),
        ),
      );
      hasSyncedCloudShifts = true;
      cloudShiftsCount = list.length;
      cachedCloudShifts = list;
      callbacks.onShiftsChange(list, list.length > 0);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'shifts');
      } catch {
        // Logged via handleFirestoreError
      }
    },
  );

  const unsubGuidelines = onSnapshot(
    doc(db, 'appConfig', 'guidelines'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as { sections?: GuidelineSection[] };
        if (Array.isArray(data.sections) && data.sections.length > 0) {
          cachedCloudGuidelines = data.sections;
          callbacks.onGuidelinesChange(data.sections);
        }
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'appConfig/guidelines');
      } catch {
        // Logged via handleFirestoreError
      }
    },
  );

  function buildPublicLeadersQuery() {
    return query(
      collection(db!, 'publicLeaders'),
      where('roleTitleEn', '==', 'Volunteer Lead'),
      limit(40),
    );
  }

  function docToPublicLeader(data: Record<string, unknown>): LeaderContact | null {
    const name = String(data.name || '').trim();
    const phone = String(data.phone || '').trim();
    if (!name) return null;
    const rawLang = data.languages;
    const languages: SpokenLanguages =
      rawLang === 'LA' || rawLang === 'EN' || rawLang === 'LA+EN'
        ? rawLang
        : 'LA+EN';
    return {
      name,
      nickname:
        typeof data.nickname === 'string' && data.nickname.trim()
          ? data.nickname.trim()
          : undefined,
      roleTitleEn: 'Volunteer Lead',
      roleTitleLo: String(data.roleTitleLo || 'ຜູ້ນຳອາສາສະໝັກ'),
      phone,
      languages,
    };
  }

  const emitCombinedDirectory = () => {
    const base: SupportDirectoryState = cachedCloudDirectory || {
      leaders: [],
      hospitalContact: HOSPITAL_CONTACT,
      whatsappInviteUrl: WHATSAPP_GROUP_INVITE_URL,
    };
    const merged: SupportDirectoryState = {
      ...base,
      leaders: hasSyncedCloudPublicLeaders
        ? dedupeLeaderContactsByPhone(cachedCloudPublicLeaders)
        : dedupeLeaderContactsByPhone(base.leaders || []),
    };
    cachedCloudDirectory = merged;
    callbacks.onDirectoryChange(merged);
  };

  const unsubDirectory = onSnapshot(
    doc(db, 'appConfig', 'directory'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        if (Array.isArray(data.leaders) && data.hospitalContact) {
          const dir: SupportDirectoryState = {
            leaders: hasSyncedCloudPublicLeaders
              ? dedupeLeaderContactsByPhone(cachedCloudPublicLeaders)
              : data.freshLeaderResetV1 === true
                ? dedupeLeaderContactsByPhone(
                    data.leaders as SupportDirectoryState['leaders'],
                  )
                : [],
            hospitalContact:
              data.hospitalContact as SupportDirectoryState['hospitalContact'],
            whatsappInviteUrl:
              typeof data.whatsappInviteUrl === 'string'
                ? data.whatsappInviteUrl
                : '',
            hospitalMapUrl:
              typeof data.hospitalMapUrl === 'string'
                ? data.hospitalMapUrl
                : undefined,
            googleMapsUrl:
              typeof data.googleMapsUrl === 'string'
                ? data.googleMapsUrl
                : undefined,
            driveDocsUrl:
              typeof data.driveDocsUrl === 'string'
                ? data.driveDocsUrl
                : undefined,
            registrationBriefs: Array.isArray(data.registrationBriefs)
              ? (data.registrationBriefs as SupportDirectoryState['registrationBriefs'])
              : undefined,
          };
          cachedCloudDirectory = dir;
          callbacks.onDirectoryChange(dir);
        }
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'appConfig/directory');
      } catch {
        // Logged via handleFirestoreError
      }
    },
  );

  const unsubPublicLeaders = onSnapshot(
    buildPublicLeadersQuery(),
    (snapshot) => {
      const leaders = dedupeLeaderContactsByPhone(
        snapshot.docs
          .map((d) => docToPublicLeader(d.data() as Record<string, unknown>))
          .filter((item): item is LeaderContact => Boolean(item)),
      ).sort((a, b) => a.name.localeCompare(b.name));
      hasSyncedCloudPublicLeaders = true;
      cachedCloudPublicLeaders = leaders;
      emitCombinedDirectory();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'publicLeaders');
      } catch {
        // Logged via handleFirestoreError
      }
    },
  );

  const certsQuery = buildPublicCertificatesQuery();
  const unsubCerts = onSnapshot(
    certsQuery,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        docToCertificateRecord(d.data() as Record<string, unknown>),
      );
      hasSyncedCloudCertificates = true;
      cachedCloudCertificates = list;
      callbacks.onCertificatesChange(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'certificates');
      } catch {
        // Logged via handleFirestoreError
      }
    },
  );

  return () => {
    unsubShifts();
    unsubGuidelines();
    unsubDirectory();
    unsubPublicLeaders();
    unsubCerts();
  };
}

export async function fetchLiveCloudSnapshot(): Promise<{
  shifts: ShiftSlot[];
  hasCloudShifts: boolean;
  guidelines?: GuidelineSection[];
  directory?: SupportDirectoryState;
  certificateRecords?: CertificateVerificationRecord[];
} | null> {
  if (!isFirebaseReady() || !db) return null;

  try {
    const publicLeadersQuery = query(
      collection(db, 'publicLeaders'),
      where('roleTitleEn', '==', 'Volunteer Lead'),
      limit(40),
    );
    const [shiftsSnap, guidelinesSnap, directorySnap, certsSnap, publicLeadersSnap] =
      await Promise.all([
        getDocs(buildPublicShiftsQuery()),
        getDoc(doc(db, 'appConfig', 'guidelines')),
        getDoc(doc(db, 'appConfig', 'directory')),
        getDocs(buildPublicCertificatesQuery()),
        getDocs(publicLeadersQuery).catch(() => null),
      ]);

    const shifts = sortShifts(
      shiftsSnap.docs.map((d) =>
        docToShiftSlot(d.data() as Record<string, unknown>, d.id),
      ),
    );
    hasSyncedCloudShifts = true;
    cloudShiftsCount = shifts.length;
    cachedCloudShifts = shifts;

    let guidelines: GuidelineSection[] | undefined;
    if (guidelinesSnap.exists()) {
      const data = guidelinesSnap.data() as { sections?: GuidelineSection[] };
      if (Array.isArray(data.sections) && data.sections.length > 0) {
        guidelines = data.sections;
        cachedCloudGuidelines = guidelines;
      }
    }

    if (publicLeadersSnap) {
      const parsedPublicLeaders: LeaderContact[] = [];
      for (const d of publicLeadersSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        const name = String(data.name || '').trim();
        if (!name) continue;
        const rawLang = data.languages;
        parsedPublicLeaders.push({
          name,
          nickname:
            typeof data.nickname === 'string' && data.nickname.trim()
              ? data.nickname.trim()
              : undefined,
          roleTitleEn: 'Volunteer Lead',
          roleTitleLo: String(data.roleTitleLo || 'ຜູ້ນຳອາສາສະໝັກ'),
          phone: String(data.phone || '').trim(),
          languages:
            rawLang === 'LA' || rawLang === 'EN' || rawLang === 'LA+EN'
              ? rawLang
              : 'LA+EN',
        });
      }
      hasSyncedCloudPublicLeaders = true;
      cachedCloudPublicLeaders = dedupeLeaderContactsByPhone(
        parsedPublicLeaders,
      ).sort((a, b) => a.name.localeCompare(b.name));
    }

    let directory: SupportDirectoryState | undefined;
    if (directorySnap.exists()) {
      const data = directorySnap.data() as Record<string, unknown>;
      if (Array.isArray(data.leaders) && data.hospitalContact) {
        directory = {
          leaders: hasSyncedCloudPublicLeaders
            ? dedupeLeaderContactsByPhone(cachedCloudPublicLeaders)
            : data.freshLeaderResetV1 === true
              ? dedupeLeaderContactsByPhone(
                  data.leaders as SupportDirectoryState['leaders'],
                )
              : [],
          hospitalContact:
            data.hospitalContact as SupportDirectoryState['hospitalContact'],
          whatsappInviteUrl:
            typeof data.whatsappInviteUrl === 'string'
              ? data.whatsappInviteUrl
              : '',
          hospitalMapUrl:
            typeof data.hospitalMapUrl === 'string'
              ? data.hospitalMapUrl
              : undefined,
          googleMapsUrl:
            typeof data.googleMapsUrl === 'string'
              ? data.googleMapsUrl
              : undefined,
          driveDocsUrl:
            typeof data.driveDocsUrl === 'string'
              ? data.driveDocsUrl
              : undefined,
          registrationBriefs: Array.isArray(data.registrationBriefs)
            ? (data.registrationBriefs as SupportDirectoryState['registrationBriefs'])
            : undefined,
        };
        cachedCloudDirectory = directory;
      }
    } else if (hasSyncedCloudPublicLeaders) {
      directory = {
        leaders: dedupeLeaderContactsByPhone(cachedCloudPublicLeaders),
        hospitalContact: HOSPITAL_CONTACT,
        whatsappInviteUrl: WHATSAPP_GROUP_INVITE_URL,
      };
      cachedCloudDirectory = directory;
    }

    const certificateRecords = certsSnap.docs.map((d) =>
      docToCertificateRecord(d.data() as Record<string, unknown>),
    );
    hasSyncedCloudCertificates = true;
    cachedCloudCertificates = certificateRecords;

    return {
      shifts,
      hasCloudShifts: shifts.length > 0,
      guidelines,
      directory,
      certificateRecords:
        certificateRecords.length > 0 ? certificateRecords : undefined,
    };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, 'shifts');
    } catch {
      return null;
    }
  }
}

async function resolveActorAccountKey(
  actorPhoneOverride?: string | null,
): Promise<string> {
  const phone = actorPhoneOverride?.trim() || activeCloudActorPhone || '';
  if (!phone) return '';
  return computePhoneAccountKey(phone);
}

/**
 * Atomically merges a newly joined volunteer into Firestore `/shifts/{shiftId}`
 * so concurrent joins across browsers never overwrite each other and the shift
 * record is confirmed saved BEFORE any notification is created.
 */
export async function joinCloudShiftParticipant(
  shift: ShiftSlot,
  newParticipant: ShiftParticipant,
  actorUser?: Pick<VolunteerUser, 'phone'> | null,
): Promise<{ saved: boolean; shift: ShiftSlot }> {
  if (!isFirebaseReady() || !db) {
    return { saved: false, shift };
  }

  const isAdmin = isFirebaseAdminUser();
  const isFbSignedIn = isFirebaseSignedIn();
  const actorAccountKey = await resolveActorAccountKey(actorUser?.phone);

  if (!isFbSignedIn && !actorAccountKey) {
    return { saved: false, shift };
  }

  const docId = sanitizeFirestoreId(shift.id, 'shift');
  const shiftRef = doc(db, 'shifts', docId);

  try {
    const existingSnap = await getDocFromServer(shiftRef).catch(() =>
      getDoc(shiftRef),
    );
    const existingData = existingSnap.exists()
      ? (existingSnap.data() as Record<string, unknown>)
      : null;

    if (!existingData) {
      if (isAdmin) {
        const { payload } = buildShiftDocPayload(shift, null);
        await setDoc(shiftRef, payload);
        updateCachedCloudShift(shift);
        return { saved: true, shift };
      }
      // Shift does not exist in Firestore yet (local-only schedule)
      return { saved: false, shift };
    }

    const existingShift = docToShiftSlot(existingData, docId);
    const existingParticipants = Array.isArray(existingShift.participants)
      ? existingShift.participants
      : [];

    const newPhoneKey = normalizePhoneKey(newParticipant.phone);
    const alreadyInCloud = existingParticipants.some(
      (p) =>
        (newParticipant.volunteerId &&
          p.volunteerId === newParticipant.volunteerId) ||
        p.id === newParticipant.id ||
        (newPhoneKey.length >= 7 &&
          normalizePhoneKey(p.phone) === newPhoneKey),
    );

    const participantWithKey = (
      await attachAccountKeysToParticipants([newParticipant])
    )[0];
    const sanitizedNew = sanitizeParticipantsForPublicCloud([
      participantWithKey,
    ])[0];
    const mergedCloudParticipants = alreadyInCloud
      ? sanitizeParticipantsForPublicCloud(existingParticipants)
      : sanitizeParticipantsForPublicCloud([
          ...existingParticipants,
          sanitizedNew,
        ]);

    const mergedDisplayParticipants = alreadyInCloud
      ? existingParticipants.map((p) =>
          (newParticipant.volunteerId &&
            p.volunteerId === newParticipant.volunteerId) ||
          p.id === newParticipant.id
            ? { ...p, ...participantWithKey }
            : p,
        )
      : [...existingParticipants, participantWithKey];

    const mergedShift: ShiftSlot = {
      ...existingShift,
      leaders:
        shift.leaders.length > existingShift.leaders.length
          ? shift.leaders
          : existingShift.leaders,
      participants: mergedDisplayParticipants,
    };

    if (isAdmin) {
      const { payload } = buildShiftDocPayload(
        mergedShift,
        (existingData.createdAt as Timestamp | undefined) ?? null,
      );
      await setDoc(shiftRef, payload);
      updateCachedCloudShift({
        ...mergedShift,
        participants: mergedCloudParticipants,
      });
      return { saved: true, shift: mergedShift };
    }

    const updatePayload: Record<string, unknown> = {
      participants: mergedCloudParticipants,
      activityIdeas: sanitizeIdeasForCloud(
        Array.isArray(existingShift.activityIdeas)
          ? existingShift.activityIdeas
          : [],
      ),
      updatedAt: serverTimestamp(),
    };
    if (actorAccountKey) {
      updatePayload.lastActorAccountKey = actorAccountKey;
    }

    await updateDoc(shiftRef, updatePayload);
    updateCachedCloudShift({
      ...mergedShift,
      participants: mergedCloudParticipants,
    });
    return { saved: true, shift: mergedShift };
  } catch (error) {
    console.error(`[CloudShift] Failed to save join for shifts/${docId}:`, error);
    handleFirestoreError(error, OperationType.WRITE, `shifts/${docId}`);
  }
}

export async function upsertCloudShift(
  shift: ShiftSlot,
  baselineShiftsToSeedIfEmpty?: ShiftSlot[],
  actorUser?: Pick<VolunteerUser, 'phone'> | null,
): Promise<boolean> {
  if (!isFirebaseReady() || !db) return false;

  const isAdmin = isFirebaseAdminUser();
  const isFbSignedIn = isFirebaseSignedIn();
  const actorAccountKey = await resolveActorAccountKey(actorUser?.phone);

  if (!isFbSignedIn && !actorAccountKey) return false;

  const docId = sanitizeFirestoreId(shift.id, 'shift');
  const shiftRef = doc(db, 'shifts', docId);

  try {
    // If cloud schedule is empty and an Admin is making the first shift edit/add,
    // publish the full schedule + this shift together so all public users stay in sync.
    if (
      cloudShiftsCount === 0 &&
      isAdmin &&
      baselineShiftsToSeedIfEmpty &&
      baselineShiftsToSeedIfEmpty.length > 0
    ) {
      const merged = new Map<string, ShiftSlot>();
      for (const item of baselineShiftsToSeedIfEmpty) {
        merged.set(sanitizeFirestoreId(item.id, 'shift'), item);
      }
      merged.set(docId, shift);
      await publishShiftsBatchToCloud(Array.from(merged.values()));
      return true;
    }

    const existingSnap = await getDocFromServer(shiftRef).catch(() =>
      getDoc(shiftRef),
    );
    const existingData = existingSnap.exists()
      ? (existingSnap.data() as Record<string, unknown>)
      : null;

    if (existingData && !isAdmin) {
      // Verified volunteer / leader: targeted update of participants & activityIdeas only
      const participantsWithKeys = await attachAccountKeysToParticipants(
        Array.isArray(shift.participants) ? shift.participants : [],
      );
      const sanitizedParticipants = sanitizeParticipantsForPublicCloud(
        participantsWithKeys,
      );
      const sanitizedIdeas = sanitizeIdeasForCloud(
        Array.isArray(shift.activityIdeas) ? shift.activityIdeas : [],
      );
      const updatePayload: Record<string, unknown> = {
        participants: sanitizedParticipants,
        activityIdeas: sanitizedIdeas,
        updatedAt: serverTimestamp(),
      };
      if (actorAccountKey) {
        updatePayload.lastActorAccountKey = actorAccountKey;
      }
      await updateDoc(shiftRef, updatePayload);
      updateCachedCloudShift({
        ...shift,
        participants: sanitizedParticipants,
        activityIdeas: sanitizedIdeas,
      });
      return true;
    }

    if (!isAdmin) {
      return false;
    }

    const participantsWithKeys = await attachAccountKeysToParticipants(
      Array.isArray(shift.participants) ? shift.participants : [],
    );
    const shiftWithKeys: ShiftSlot = {
      ...shift,
      participants: participantsWithKeys,
    };
    const { payload } = buildShiftDocPayload(
      shiftWithKeys,
      (existingData?.createdAt as Timestamp | undefined) ?? null,
    );
    await setDoc(shiftRef, payload);
    updateCachedCloudShift(shiftWithKeys);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shifts/${docId}`);
  }
}

export async function publishShiftsBatchToCloud(
  shifts: ShiftSlot[],
): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return false;

  try {
    const existingSnap = await getDocs(buildPublicShiftsQuery());
    const existingCreatedMap = new Map<string, Timestamp>();
    existingSnap.docs.forEach((d) => {
      const createdAt = (d.data() as Record<string, unknown>).createdAt as
        | Timestamp
        | undefined;
      if (createdAt) existingCreatedMap.set(d.id, createdAt);
    });

    const chunkSize = 400;
    for (let i = 0; i < shifts.length; i += chunkSize) {
      const chunk = shifts.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const s of chunk) {
        const docId = sanitizeFirestoreId(s.id, 'shift');
        const { payload } = buildShiftDocPayload(
          s,
          existingCreatedMap.get(docId) ?? null,
        );
        batch.set(doc(db, 'shifts', docId), payload);
      }
      await batch.commit();
    }
    cloudShiftsCount = Math.max(cloudShiftsCount, shifts.length);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'shifts');
  }
}

export async function deleteCloudShift(shiftId: string): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return false;
  const docId = sanitizeFirestoreId(shiftId, 'shift');
  try {
    await deleteDoc(doc(db, 'shifts', docId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `shifts/${docId}`);
  }
}

export async function deleteCloudShiftsBatch(
  shiftIds: string[],
): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser() || shiftIds.length === 0) {
    return false;
  }
  try {
    const batch = writeBatch(db);
    for (const rawId of shiftIds) {
      const docId = sanitizeFirestoreId(rawId, 'shift');
      batch.delete(doc(db, 'shifts', docId));
    }
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'shifts');
  }
}

let cloudOnlineMigrationInFlight = false;

/**
 * Idempotently migrates legacy date-locked online rows (and any duplicate Online rows
 * on the On-Site schedule) in Firestore into the 4 canonical task-based Online Volunteer Tasks,
 * preserving all participants (e.g., Mimie, Jay), leaders, and ideas.
 * Only executes when a verified Cloud Admin is signed in.
 */
export async function migrateCloudOnlineTasksIfNeeded(
  cloudShifts: ShiftSlot[],
): Promise<boolean> {
  if (
    cloudOnlineMigrationInFlight ||
    !isFirebaseReady() ||
    !db ||
    cloudShifts.length === 0
  ) {
    return false;
  }
  const migration = migrateOnlineTasksSchedule(cloudShifts);
  if (!migration.changed) {
    return false;
  }
  if (!(await isVerifiedCloudAdmin())) {
    return false;
  }

  cloudOnlineMigrationInFlight = true;
  try {
    const batch = writeBatch(db);
    for (const shift of migration.upsertedShifts) {
      const participantsWithKeys = await attachAccountKeysToParticipants(
        Array.isArray(shift.participants) ? shift.participants : [],
      );
      const docId = sanitizeFirestoreId(shift.id, 'shift');
      const existingSnap = await getDoc(doc(db, 'shifts', docId));
      const existingCreatedAt = existingSnap.exists()
        ? ((existingSnap.data() as Record<string, unknown>)
            .createdAt as Timestamp | undefined)
        : undefined;
      const { payload } = buildShiftDocPayload(
        { ...shift, participants: participantsWithKeys },
        existingCreatedAt,
      );
      batch.set(doc(db, 'shifts', docId), payload);
    }
    for (const rawId of migration.deletedShiftIds) {
      const docId = sanitizeFirestoreId(rawId, 'shift');
      batch.delete(doc(db, 'shifts', docId));
    }
    await batch.commit();
    return true;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, 'shifts');
    } catch {
      // Logged via handleFirestoreError
    }
    return false;
  } finally {
    cloudOnlineMigrationInFlight = false;
  }
}

export async function saveCloudGuidelines(
  sections: GuidelineSection[],
): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return false;
  try {
    await setDoc(doc(db, 'appConfig', 'guidelines'), {
      type: 'guidelines',
      sections: stripUndefinedDeep(sections.slice(0, 30)),
      updatedBy: String(auth?.currentUser?.email || 'Admin').slice(0, 128),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/guidelines');
  }
}

export async function saveCloudDirectory(
  directory: SupportDirectoryState,
): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return false;
  try {
    const payload: Record<string, unknown> = {
      type: 'directory',
      leaders: stripUndefinedDeep((directory.leaders || []).slice(0, 40)),
      hospitalContact: stripUndefinedDeep(directory.hospitalContact),
      whatsappInviteUrl: String(directory.whatsappInviteUrl || '').slice(0, 500),
      freshLeaderResetV1: true,
      updatedBy: String(auth?.currentUser?.email || 'Admin').slice(0, 128),
      updatedAt: serverTimestamp(),
    };
    if (directory.hospitalMapUrl) {
      payload.hospitalMapUrl = String(directory.hospitalMapUrl).slice(0, 500);
    }
    if (directory.googleMapsUrl) {
      payload.googleMapsUrl = String(directory.googleMapsUrl).slice(0, 500);
    }
    if (directory.driveDocsUrl) {
      payload.driveDocsUrl = String(directory.driveDocsUrl).slice(0, 500);
    }
    if (Array.isArray(directory.registrationBriefs)) {
      payload.registrationBriefs = stripUndefinedDeep(
        directory.registrationBriefs.slice(0, 20),
      );
    }
    await setDoc(doc(db, 'appConfig', 'directory'), payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/directory');
  }
}

export async function saveCloudCertificateRecord(
  record: CertificateVerificationRecord,
): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return false;
  const certId = sanitizeFirestoreId(record.key || record.fullName, 'cert');
  try {
    const payload: Record<string, unknown> = {
      key: String(record.key).slice(0, 128),
      fullName: String(record.fullName).slice(0, 120),
      certificateType: record.certificateType,
      periodLabel: String(record.periodLabel || 'January 2027').slice(0, 80),
      verified: Boolean(record.verified),
      source: record.source === 'manual' ? 'manual' : 'shift',
      updatedAt: serverTimestamp(),
    };
    if (record.verifiedBy) {
      payload.verifiedBy = String(record.verifiedBy).slice(0, 120);
    }
    if (record.verifiedAt) {
      payload.verifiedAt = String(record.verifiedAt).slice(0, 64);
    }
    if (record.note) {
      payload.note = String(record.note).slice(0, 300);
    }
    if (typeof record.leaderVerified === 'boolean') {
      payload.leaderVerified = record.leaderVerified;
    }
    if (record.leaderVerifiedBy) {
      payload.leaderVerifiedBy = String(record.leaderVerifiedBy).slice(0, 120);
    }
    if (record.leaderVerifiedAt) {
      payload.leaderVerifiedAt = String(record.leaderVerifiedAt).slice(0, 64);
    }
    if (record.leaderVerificationNote) {
      payload.leaderVerificationNote = String(
        record.leaderVerificationNote,
      ).slice(0, 300);
    }
    if (typeof record.earlyRequest === 'boolean') {
      payload.earlyRequest = record.earlyRequest;
    }
    if (record.earlyRequestedAt) {
      payload.earlyRequestedAt = String(record.earlyRequestedAt).slice(0, 64);
    }
    if (record.earlyRequestedBy) {
      payload.earlyRequestedBy = String(record.earlyRequestedBy).slice(0, 120);
    }
    if (record.earlyRequestNote) {
      payload.earlyRequestNote = String(record.earlyRequestNote).slice(0, 300);
    }
    if (
      typeof record.approvedCompletedCount === 'number' &&
      Number.isFinite(record.approvedCompletedCount)
    ) {
      payload.approvedCompletedCount = Math.max(
        0,
        Math.min(500, Math.round(record.approvedCompletedCount)),
      );
    }
    if (Array.isArray(record.approvedShiftDates)) {
      payload.approvedShiftDates = record.approvedShiftDates
        .map((d) => String(d).slice(0, 32))
        .slice(0, 100);
    }
    await setDoc(doc(db, 'certificates', certId), payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `certificates/${certId}`);
  }
}

export async function syncVolunteerProfileToCloud(
  user: VolunteerUser,
): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseSignedIn() || !auth?.currentUser) {
    return false;
  }
  const uid = auth.currentUser.uid;
  const userRef = doc(db, 'users', uid);
  try {
    const existingSnap = await getDoc(userRef);
    const isAdmin = isFirebaseAdminUser();
    const safeRole =
      !isAdmin &&
      (user.preferredRole === 'Admin' || user.preferredRole === 'Volunteer Lead')
        ? 'Volunteer'
        : user.preferredRole;
    const mode =
      user.participationMode === 'online' ||
      user.participationMode === 'core_team'
        ? user.participationMode
        : 'onsite';

    if (existingSnap.exists()) {
      const existingRole = (existingSnap.data() as Record<string, unknown>)
        .preferredRole;
      const updatePayload: Record<string, unknown> = {
        fullName: String(user.fullName || auth.currentUser.displayName || 'Volunteer').slice(0, 120),
        phone: String(user.phone || '').slice(0, 40),
        languages: user.languages || 'LA+EN',
        participationMode: mode,
        updatedAt: serverTimestamp(),
      };
      if (user.nickname) {
        updatePayload.nickname = String(user.nickname).slice(0, 80);
      }
      if (user.email || auth.currentUser.email) {
        updatePayload.email = String(
          user.email || auth.currentUser.email || '',
        ).slice(0, 160);
      }
      if (typeof user.avatarId === 'string') {
        updatePayload.avatarId = user.avatarId.trim().slice(0, 40);
      }
      if (isAdmin && safeRole !== existingRole) {
        updatePayload.preferredRole = safeRole;
      }
      await updateDoc(userRef, updatePayload);
      return true;
    }

    const createPayload: Record<string, unknown> = {
      uid,
      fullName: String(user.fullName || auth.currentUser.displayName || 'Volunteer').slice(0, 120),
      phone: String(user.phone || '').slice(0, 40),
      languages: user.languages || 'LA+EN',
      preferredRole: safeRole,
      participationMode: mode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.nickname) {
      createPayload.nickname = String(user.nickname).slice(0, 80);
    }
    if (user.email || auth.currentUser.email) {
      createPayload.email = String(
        user.email || auth.currentUser.email || '',
      ).slice(0, 160);
    }
    if (user.avatarId) {
      createPayload.avatarId = String(user.avatarId).trim().slice(0, 40);
    }
    await setDoc(userRef, createPayload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export type CloudCascadeDeleteTarget = {
  id?: string;
  fullName?: string;
  nickname?: string;
  phone?: string;
  email?: string;
};

async function isVerifiedCloudAdmin(): Promise<boolean> {
  if (!isFirebaseReady() || !db || !auth?.currentUser?.emailVerified) {
    return false;
  }
  if (isFirebaseAdminUser()) return true;
  try {
    const grantSnap = await getDoc(doc(db, 'admins', auth.currentUser.uid));
    return grantSnap.exists();
  } catch {
    return false;
  }
}

export interface CloudCascadeDeleteResult {
  deletedCount: number;
  cloudPurged: boolean;
  skippedReason?: 'firebase_not_configured' | 'admin_google_auth_required';
}

export async function deleteCloudUsersCascade(
  targets: CloudCascadeDeleteTarget[],
  options?: { deleteAllNonAdmin?: boolean },
): Promise<CloudCascadeDeleteResult> {
  if (!isFirebaseReady() || !db) {
    return {
      deletedCount: 0,
      cloudPurged: false,
      skippedReason: 'firebase_not_configured',
    };
  }
  if (!(await isVerifiedCloudAdmin())) {
    return {
      deletedCount: 0,
      cloudPurged: false,
      skippedReason: 'admin_google_auth_required',
    };
  }

  const deleteAllNonAdmin = Boolean(options?.deleteAllNonAdmin);
  if (!deleteAllNonAdmin && targets.length === 0) {
    return { deletedCount: 0, cloudPurged: true };
  }

  const currentUid = auth!.currentUser!.uid;
  const adminPhoneKey = '02098007890';
  const adminNameKeys = new Set<string>();
  const addAdminName = (raw?: string | null) => {
    if (!raw) return;
    const lower = raw.trim().toLowerCase();
    if (lower) adminNameKeys.add(lower);
    const norm = normalizeLeaderName(raw).trim().toLowerCase();
    if (norm) adminNameKeys.add(norm);
  };
  addAdminName(auth?.currentUser?.displayName);

  const targetIds = new Set<string>();
  const targetPhoneKeys = new Set<string>();
  const targetAccountKeys = new Set<string>();
  const targetEmails = new Set<string>();
  const targetEmailKeys = new Set<string>();
  const targetNameKeys = new Set<string>();
  const targetNameToPhoneTail = new Map<string, string>();

  for (const t of targets) {
    if (t.id && t.id !== currentUid) targetIds.add(t.id);
    const pKey = normalizePhoneKey(t.phone || '');
    if (pKey.length >= 7 && pKey !== adminPhoneKey) {
      targetPhoneKeys.add(pKey);
      const accKey = await computePhoneAccountKey(pKey);
      if (accKey) targetAccountKeys.add(accKey);
    }
    const em = (t.email || '').trim().toLowerCase();
    if (em && em !== ADMIN_EMAIL) {
      targetEmails.add(em);
      const emKey = await computeEmailIndexKey(em);
      if (emKey) targetEmailKeys.add(emKey);
    }
    const fullLower = (t.fullName || '').trim().toLowerCase();
    if (fullLower && !adminNameKeys.has(fullLower)) {
      targetNameKeys.add(fullLower);
      if (pKey.length >= 4) {
        targetNameToPhoneTail.set(fullLower, pKey.slice(-4));
      }
    }
    const fullNorm = normalizeLeaderName(t.fullName || '').trim().toLowerCase();
    if (fullNorm && !adminNameKeys.has(fullNorm)) {
      targetNameKeys.add(fullNorm);
    }
    const nickLower = (t.nickname || '').trim().toLowerCase();
    if (nickLower && !adminNameKeys.has(nickLower)) {
      targetNameKeys.add(nickLower);
    }
    const nickNorm = normalizeLeaderName(t.nickname || '').trim().toLowerCase();
    if (nickNorm && !adminNameKeys.has(nickNorm)) {
      targetNameKeys.add(nickNorm);
    }
  }

  let totalDeleted = 0;
  const chunkSize = 400;

  try {
    // 1. Delete matching Firebase-linked /users profiles
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
    const userDocsToDelete = usersSnap.docs.filter((d) => {
      if (d.id === currentUid) return false;
      const data = d.data() as Record<string, unknown>;
      const email = String(data.email || '').trim().toLowerCase();
      if (email === ADMIN_EMAIL) return false;
      if (deleteAllNonAdmin) return true;
      const pKey = normalizePhoneKey(String(data.phone || ''));
      const fullLower = String(data.fullName || '').trim().toLowerCase();
      return Boolean(
        targetIds.has(d.id) ||
          (pKey.length >= 7 && targetPhoneKeys.has(pKey)) ||
          (email && targetEmails.has(email)) ||
          (fullLower && targetNameKeys.has(fullLower)),
      );
    });
    for (let i = 0; i < userDocsToDelete.length; i += chunkSize) {
      const chunk = userDocsToDelete.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const docSnap of chunk) {
        batch.delete(doc(db, 'users', docSnap.id));
      }
      await batch.commit();
      totalDeleted += chunk.length;
    }

    // 2. Delete matching /volunteerAccounts & /volunteerAccountEmails
    const accountsSnap = await getDocs(
      query(collection(db, 'volunteerAccounts'), limit(500)),
    );
    const accountDocsToDelete = accountsSnap.docs.filter((d) => {
      const data = d.data() as Record<string, unknown>;
      const email = String(data.email || '').trim().toLowerCase();
      const phoneNorm = normalizePhoneKey(
        String(data.phoneNormalized || data.phone || ''),
      );
      if (email === ADMIN_EMAIL || phoneNorm === adminPhoneKey) return false;
      if (deleteAllNonAdmin) return true;
      const accId = String(data.id || '');
      const fullLower = String(data.fullName || '').trim().toLowerCase();
      return Boolean(
        targetAccountKeys.has(d.id) ||
          (accId && targetIds.has(accId)) ||
          (phoneNorm.length >= 7 && targetPhoneKeys.has(phoneNorm)) ||
          (email && targetEmails.has(email)) ||
          (fullLower && targetNameKeys.has(fullLower)),
      );
    });
    for (const docSnap of accountDocsToDelete) {
      const data = docSnap.data() as Record<string, unknown>;
      const em = String(data.email || '').trim().toLowerCase();
      if (em && em !== ADMIN_EMAIL) {
        const emKey = await computeEmailIndexKey(em);
        if (emKey) targetEmailKeys.add(emKey);
      }
      const pNorm = normalizePhoneKey(
        String(data.phoneNormalized || data.phone || ''),
      );
      if (pNorm.length >= 7 && pNorm !== adminPhoneKey) {
        targetPhoneKeys.add(pNorm);
      }
      targetAccountKeys.add(docSnap.id);
      cachedAccountByKey.delete(docSnap.id);
    }
    for (let i = 0; i < accountDocsToDelete.length; i += chunkSize) {
      const chunk = accountDocsToDelete.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const docSnap of chunk) {
        batch.delete(doc(db, 'volunteerAccounts', docSnap.id));
      }
      await batch.commit();
      totalDeleted += chunk.length;
    }

    if (deleteAllNonAdmin) {
      const emailIdxSnap = await getDocs(
        query(collection(db, 'volunteerAccountEmails'), limit(500)),
      );
      for (let i = 0; i < emailIdxSnap.docs.length; i += chunkSize) {
        const chunk = emailIdxSnap.docs.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const docSnap of chunk) {
          batch.delete(doc(db, 'volunteerAccountEmails', docSnap.id));
        }
        await batch.commit();
      }
      cachedAdminAccounts = [];
      cachedAdminAccountsAt = 0;
      cachedAccountByKey.clear();
    } else {
      // Directly delete any computed targetAccountKeys even if not in the first 500 query snapshot
      const deletedDocIds = new Set(accountDocsToDelete.map((d) => d.id));
      for (const accKey of targetAccountKeys) {
        if (!deletedDocIds.has(accKey)) {
          try {
            await deleteDoc(doc(db, 'volunteerAccounts', accKey));
          } catch {
            // Ignore missing account doc
          }
        }
        try {
          await deleteDoc(doc(db, 'publicLeaders', accKey));
        } catch {
          // Ignore missing publicLeader doc
        }
        try {
          await deleteDoc(doc(db, 'leadGrants', accKey));
        } catch {
          // Ignore missing leadGrant doc
        }
      }
      for (const emailKey of targetEmailKeys) {
        try {
          await deleteDoc(doc(db, 'volunteerAccountEmails', emailKey));
        } catch {
          // Ignore missing email lookup index doc
        }
      }
      // Also sweep any email index entries pointing to the deleted accountKeys
      // (covers email changes, variant casing, or pre-existing orphaned index docs)
      try {
        const emailIdxSnap = await getDocs(
          query(collection(db, 'volunteerAccountEmails'), limit(500)),
        );
        const orphanEmailDocs = emailIdxSnap.docs.filter((d) => {
          const idxAccKey = String(
            (d.data() as Record<string, unknown>).accountKey || '',
          );
          return (
            targetEmailKeys.has(d.id) ||
            (idxAccKey && targetAccountKeys.has(idxAccKey))
          );
        });
        for (let i = 0; i < orphanEmailDocs.length; i += chunkSize) {
          const chunk = orphanEmailDocs.slice(i, i + chunkSize);
          const batch = writeBatch(db);
          for (const docSnap of chunk) {
            batch.delete(doc(db, 'volunteerAccountEmails', docSnap.id));
          }
          await batch.commit();
        }
      } catch (err) {
        console.warn('[CloudCascade] Non-fatal email index sweep error:', err);
      }
      cachedAdminAccounts = cachedAdminAccounts.filter((acc) => {
        const pKey = normalizePhoneKey(acc.phone || '');
        const em = (acc.email || '').trim().toLowerCase();
        if (targetIds.has(acc.id)) return false;
        if (pKey.length >= 7 && targetPhoneKeys.has(pKey)) return false;
        if (em && targetEmails.has(em)) return false;
        return true;
      });
      cachedAdminAccountsAt = 0;
      for (const accKey of targetAccountKeys) {
        cachedAccountByKey.delete(accKey);
      }
      cachedCloudPublicLeaders = cachedCloudPublicLeaders.filter((l) => {
        const lPhone = normalizePhoneKey(l.phone || '');
        if (lPhone.length >= 7 && targetPhoneKeys.has(lPhone)) return false;
        return true;
      });
    }

    // 3. Delete matching /leadGrants
    try {
      const grantsSnap = await getDocs(
        query(collection(db, 'leadGrants'), limit(500)),
      );
      const grantDocsToDelete = grantsSnap.docs.filter((d) => {
        if (deleteAllNonAdmin) return true;
        const data = d.data() as Record<string, unknown>;
        const pNorm = normalizePhoneKey(String(data.phoneNormalized || ''));
        const gName = String(data.fullName || '').trim().toLowerCase();
        const gNorm = normalizeLeaderName(String(data.fullName || ''))
          .trim()
          .toLowerCase();
        return Boolean(
          targetAccountKeys.has(d.id) ||
            (pNorm.length >= 7 && targetPhoneKeys.has(pNorm)) ||
            (gName && targetNameKeys.has(gName)) ||
            (gNorm && targetNameKeys.has(gNorm)),
        );
      });
      for (let i = 0; i < grantDocsToDelete.length; i += chunkSize) {
        const chunk = grantDocsToDelete.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const docSnap of chunk) {
          batch.delete(doc(db, 'leadGrants', docSnap.id));
        }
        await batch.commit();
      }
    } catch (err) {
      console.warn('[CloudCascade] Non-fatal leadGrants cleanup error:', err);
    }

    // 3b. Delete matching /publicLeaders docs (Direct Contact to Volunteer Leaders)
    try {
      const publicLeadersSnap = await getDocs(
        query(
          collection(db, 'publicLeaders'),
          where('roleTitleEn', '==', 'Volunteer Lead'),
          limit(40),
        ),
      );
      const publicDocsToDelete = publicLeadersSnap.docs.filter((d) => {
        if (deleteAllNonAdmin) return true;
        const data = d.data() as Record<string, unknown>;
        const pNorm = normalizePhoneKey(String(data.phoneNormalized || data.phone || ''));
        const lName = String(data.name || '').trim().toLowerCase();
        const lNorm = normalizeLeaderName(String(data.name || ''))
          .trim()
          .toLowerCase();
        return Boolean(
          targetAccountKeys.has(d.id) ||
            (pNorm.length >= 7 && targetPhoneKeys.has(pNorm)) ||
            (lName && targetNameKeys.has(lName)) ||
            (lNorm && targetNameKeys.has(lNorm)),
        );
      });
      for (let i = 0; i < publicDocsToDelete.length; i += chunkSize) {
        const chunk = publicDocsToDelete.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const docSnap of chunk) {
          batch.delete(doc(db, 'publicLeaders', docSnap.id));
        }
        await batch.commit();
      }
    } catch (err) {
      console.warn('[CloudCascade] Non-fatal publicLeaders cleanup error:', err);
    }

    // 4. Clean /appConfig/directory (Direct Contact to Volunteer Leaders)
    const deletedDirLeaderNames = new Set<string>();
    try {
      const dirRef = doc(db, 'appConfig', 'directory');
      const dirSnap = await getDoc(dirRef);
      if (dirSnap.exists()) {
        const dirData = dirSnap.data() as Record<string, unknown>;
        const currentLeaders = Array.isArray(dirData.leaders)
          ? (dirData.leaders as SupportDirectoryState['leaders'])
          : [];
        const nextLeaders = currentLeaders.filter((leader) => {
          const lPhone = normalizePhoneKey(leader.phone || '');
          const lName = (leader.name || '').trim().toLowerCase();
          const lNorm = normalizeLeaderName(leader.name || '')
            .trim()
            .toLowerCase();
          const shouldRemove =
            deleteAllNonAdmin ||
            (lPhone.length >= 7 && targetPhoneKeys.has(lPhone)) ||
            (lName && targetNameKeys.has(lName)) ||
            (lNorm && targetNameKeys.has(lNorm));
          if (shouldRemove) {
            if (lName && !adminNameKeys.has(lName)) {
              deletedDirLeaderNames.add(lName);
            }
            if (lNorm && !adminNameKeys.has(lNorm)) {
              deletedDirLeaderNames.add(lNorm);
            }
          }
          return !shouldRemove;
        });
        if (nextLeaders.length !== currentLeaders.length) {
          const updatedDir: SupportDirectoryState = {
            leaders: nextLeaders,
            hospitalContact:
              (dirData.hospitalContact as SupportDirectoryState['hospitalContact']) ||
              cachedCloudDirectory?.hospitalContact || {
                organization: 'Bridge the Gap in Laos',
                location: 'Children Hospital, Vientiane',
                phone: '',
                hours: '',
              },
            whatsappInviteUrl: String(dirData.whatsappInviteUrl || ''),
            hospitalMapUrl:
              typeof dirData.hospitalMapUrl === 'string'
                ? dirData.hospitalMapUrl
                : undefined,
            googleMapsUrl:
              typeof dirData.googleMapsUrl === 'string'
                ? dirData.googleMapsUrl
                : undefined,
            driveDocsUrl:
              typeof dirData.driveDocsUrl === 'string'
                ? dirData.driveDocsUrl
                : undefined,
            registrationBriefs: Array.isArray(dirData.registrationBriefs)
              ? (dirData.registrationBriefs as SupportDirectoryState['registrationBriefs'])
              : undefined,
          };
          await saveCloudDirectory(updatedDir);
          cachedCloudDirectory = updatedDir;
        }
      }
    } catch (err) {
      console.warn('[CloudCascade] Non-fatal directory cleanup error:', err);
    }

    // 5. Remove deleted users from every Cloud /shifts document (participants + leaders)
    try {
      const shiftsSnap = await getDocs(buildPublicShiftsQuery());
      for (const docSnap of shiftsSnap.docs) {
        const data = docSnap.data() as Record<string, unknown>;
        const shift = docToShiftSlot(data, docSnap.id);

        const nextParticipants = shift.participants.filter((p) => {
          const pEmail = (p.email || '').trim().toLowerCase();
          const pName = (p.name || '').trim().toLowerCase();
          const pPhoneUnmasked = !isMaskedContactValue(p.phone)
            ? normalizePhoneKey(p.phone || '')
            : '';
          const isAdminParticipant =
            p.volunteerId === currentUid ||
            pEmail === ADMIN_EMAIL ||
            pPhoneUnmasked === adminPhoneKey ||
            (pName && adminNameKeys.has(pName));
          if (isAdminParticipant) return true;
          if (deleteAllNonAdmin) return false;

          if (p.volunteerId && targetIds.has(p.volunteerId)) return false;
          if (p.accountKey && targetAccountKeys.has(p.accountKey)) return false;
          if (pPhoneUnmasked.length >= 7 && targetPhoneKeys.has(pPhoneUnmasked)) {
            return false;
          }
          if (pEmail && !pEmail.includes('*') && targetEmails.has(pEmail)) {
            return false;
          }
          if (pName && targetNameKeys.has(pName)) {
            const expectedTail = targetNameToPhoneTail.get(pName);
            const pTail = String(p.phone || '').replace(/\D/g, '').slice(-4);
            if (!expectedTail || !pTail || expectedTail === pTail) {
              return false;
            }
          }
          return true;
        });

        const nextLeaders = (shift.leaders || []).filter((leaderName) => {
          const rawLower = (leaderName || '').trim().toLowerCase();
          const normLower = normalizeLeaderName(leaderName || '')
            .trim()
            .toLowerCase();
          if (
            (rawLower && adminNameKeys.has(rawLower)) ||
            (normLower && adminNameKeys.has(normLower))
          ) {
            return true;
          }
          if (deleteAllNonAdmin) return false;
          if (
            (rawLower &&
              (targetNameKeys.has(rawLower) ||
                deletedDirLeaderNames.has(rawLower))) ||
            (normLower &&
              (targetNameKeys.has(normLower) ||
                deletedDirLeaderNames.has(normLower)))
          ) {
            return false;
          }
          return true;
        });

        if (
          nextParticipants.length !== shift.participants.length ||
          nextLeaders.length !== (shift.leaders || []).length
        ) {
          const updatedShift: ShiftSlot = {
            ...shift,
            participants: nextParticipants,
            leaders: nextLeaders,
          };
          const { payload } = buildShiftDocPayload(
            updatedShift,
            (data.createdAt as Timestamp | undefined) ?? null,
          );
          await setDoc(doc(db, 'shifts', docSnap.id), payload);
          updateCachedCloudShift(updatedShift);
        }
      }
    } catch (err) {
      console.warn('[CloudCascade] Non-fatal shifts cleanup error:', err);
    }

    // 6. Delete matching /certificates records
    try {
      const certsSnap = await getDocs(buildPublicCertificatesQuery());
      const certsToDelete = certsSnap.docs.filter((d) => {
        const data = d.data() as Record<string, unknown>;
        const fullLower = String(data.fullName || '').trim().toLowerCase();
        const fullNorm = normalizeLeaderName(String(data.fullName || ''))
          .trim()
          .toLowerCase();
        const keyLower = String(data.key || d.id || '').trim().toLowerCase();
        const isAdminCert =
          (fullLower && adminNameKeys.has(fullLower)) ||
          keyLower.includes(adminPhoneKey);
        if (isAdminCert) return false;
        if (deleteAllNonAdmin) return true;
        if (
          (fullLower && targetNameKeys.has(fullLower)) ||
          (fullNorm && targetNameKeys.has(fullNorm))
        ) {
          return true;
        }
        for (const pKey of targetPhoneKeys) {
          if (pKey.length >= 7 && keyLower.includes(pKey)) return true;
        }
        return false;
      });
      for (let i = 0; i < certsToDelete.length; i += chunkSize) {
        const chunk = certsToDelete.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const docSnap of chunk) {
          batch.delete(doc(db, 'certificates', docSnap.id));
        }
        await batch.commit();
      }
      if (certsToDelete.length > 0) {
        const deletedIds = new Set(certsToDelete.map((d) => d.id));
        cachedCloudCertificates = cachedCloudCertificates.filter(
          (rec) => !deletedIds.has(sanitizeFirestoreId(rec.key || rec.fullName, 'cert')),
        );
      }
    } catch (err) {
      console.warn('[CloudCascade] Non-fatal certificates cleanup error:', err);
    }

    return {
      deletedCount: totalDeleted,
      cloudPurged: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'users');
  }
}

export async function deleteAllCloudUsers(): Promise<CloudCascadeDeleteResult> {
  return deleteCloudUsersCascade([], { deleteAllNonAdmin: true });
}

export type CloudAuthErrorCode =
  | 'connection'
  | 'already_exists'
  | 'permission'
  | 'invalid_input';

export class CloudAuthError extends Error {
  code: CloudAuthErrorCode;

  constructor(message: string, code: CloudAuthErrorCode) {
    super(message);
    this.name = 'CloudAuthError';
    this.code = code;
  }
}

function classifyCloudError(error: unknown): CloudAuthErrorCode {
  if (error instanceof CloudAuthError) return error.code;
  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const rawMsg = (
    error instanceof Error ? error.message : String(error || '')
  ).toLowerCase();
  if (
    rawCode.includes('permission-denied') ||
    rawMsg.includes('missing or insufficient permissions') ||
    rawMsg.includes('permission-denied')
  ) {
    return 'permission';
  }
  return 'connection';
}

function docToVolunteerUser(data: Record<string, unknown>): VolunteerUser {
  const createdAtRaw = data.createdAt as
    | { toDate?: () => Date }
    | string
    | undefined;
  const createdAt =
    typeof createdAtRaw === 'string'
      ? createdAtRaw
      : createdAtRaw && typeof createdAtRaw.toDate === 'function'
        ? createdAtRaw.toDate().toISOString()
        : new Date().toISOString();

  const role =
    data.preferredRole === 'Volunteer Lead' ||
    data.preferredRole === 'Registration/Translation' ||
    data.preferredRole === 'Donation' ||
    data.preferredRole === 'Fundraising' ||
    data.preferredRole === 'Admin'
      ? data.preferredRole
      : 'Volunteer';
  const mode =
    data.participationMode === 'online' || data.participationMode === 'core_team'
      ? data.participationMode
      : 'onsite';
  const lang =
    data.languages === 'LA+EN' || data.languages === 'EN' ? data.languages : 'LA';

  return {
    id: String(data.id || ''),
    fullName: String(data.fullName || 'Volunteer'),
    nickname: typeof data.nickname === 'string' && data.nickname ? data.nickname : undefined,
    phone: String(data.phone || ''),
    email: typeof data.email === 'string' && data.email ? data.email : undefined,
    avatarId: typeof data.avatarId === 'string' && data.avatarId ? data.avatarId : undefined,
    languages: lang,
    preferredRole: role,
    participationMode: mode,
    isMainAdmin:
      (typeof data.email === 'string' &&
        data.email.trim().toLowerCase() === ADMIN_EMAIL) ||
      String(data.phoneNormalized || '') === '02098007890'
        ? true
        : undefined,
    createdAt,
    lastLoginAt:
      typeof data.lastLoginAt === 'string' && data.lastLoginAt
        ? data.lastLoginAt
        : undefined,
  };
}

export async function registerCloudVolunteerAccount(
  user: VolunteerUser,
  passwordHash: string,
): Promise<{ saved: boolean; accountKey: string }> {
  if (!isFirebaseReady() || !db) {
    throw new CloudAuthError(
      'Unable to connect to the cloud database right now. Please check your internet connection and try again.',
      'connection',
    );
  }

  const phoneNormalized = normalizePhoneKey(user.phone);
  const accountKey = await computePhoneAccountKey(user.phone);
  if (phoneNormalized.length < 7 || !accountKey) {
    throw new CloudAuthError(
      'Please enter a valid Lao phone / WhatsApp number (at least 7 digits).',
      'invalid_input',
    );
  }

  const accountRef = doc(db, 'volunteerAccounts', accountKey);

  try {
    const existingSnap = await getDocFromServer(accountRef);
    if (existingSnap.exists()) {
      throw new CloudAuthError(
        'An account with this phone number already exists. Please sign in.',
        'already_exists',
      );
    }

    const mode =
      user.participationMode === 'online' || user.participationMode === 'core_team'
        ? user.participationMode
        : 'onsite';
    const lang =
      user.languages === 'LA+EN' || user.languages === 'EN' ? user.languages : 'LA';
    const safeId = sanitizeFirestoreId(user.id || `vol_${Date.now()}`, 'vol');

    const payload: Record<string, unknown> = {
      id: safeId,
      accountKey,
      fullName: String(user.fullName || 'Volunteer').trim().slice(0, 120),
      phone: normalizePhoneDisplay(user.phone).slice(0, 40),
      phoneNormalized,
      languages: lang,
      preferredRole: user.preferredRole || 'Volunteer',
      participationMode: mode,
      passwordHash: String(passwordHash).slice(0, 256),
      lastLoginAt: user.lastLoginAt || new Date().toISOString(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.nickname && user.nickname.trim()) {
      payload.nickname = user.nickname.trim().slice(0, 80);
    }
    if (user.email && user.email.trim()) {
      payload.email = user.email.trim().slice(0, 160);
    }
    if (user.avatarId && user.avatarId.trim()) {
      payload.avatarId = user.avatarId.trim().slice(0, 40);
    }

    await setDoc(accountRef, payload);

    // Sync public Direct Contact card if this registered account is a Volunteer Leader
    await syncCloudPublicLeaderForUser(user).catch(() => undefined);

    // Also index hashed email -> accountKey for cross-browser email login (PII-free)
    if (user.email && user.email.trim().includes('@')) {
      const emailKey = await computeEmailIndexKey(user.email);
      if (emailKey) {
        await setDoc(doc(db, 'volunteerAccountEmails', emailKey), {
          emailKey,
          accountKey,
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          console.warn('[CloudAuth] Email index write skipped:', err);
        });
      }
    }

    return { saved: true, accountKey };
  } catch (error) {
    if (error instanceof CloudAuthError) throw error;
    const code = classifyCloudError(error);
    console.error('[CloudAuth] Failed to register account in Firestore:', error);
    if (code === 'permission') {
      throw new CloudAuthError(
        'Cloud account registration was rejected by security rules. Volunteer Leader or Admin roles require Admin authorization first.',
        'permission',
      );
    }
    throw new CloudAuthError(
      'Unable to connect to the cloud database to save your account. Please check your internet connection and try again.',
      'connection',
    );
  }
}

export type CloudLoginVerificationResult =
  | { status: 'ok'; user: VolunteerUser; accountKey: string }
  | { status: 'not_found' }
  | { status: 'invalid_password' };

export async function verifyCloudVolunteerLogin(
  identifier: string,
  password: string,
): Promise<CloudLoginVerificationResult> {
  if (!isFirebaseReady() || !db) {
    throw new CloudAuthError(
      'Unable to connect to the cloud database to verify your login. Please check your internet connection and try again.',
      'connection',
    );
  }

  const trimmed = String(identifier || '').trim();
  if (!trimmed) return { status: 'not_found' };

  try {
    let accountKey = '';
    if (trimmed.includes('@')) {
      const emailKey = await computeEmailIndexKey(trimmed);
      if (!emailKey) return { status: 'not_found' };
      const idxSnap = await getDocFromServer(
        doc(db, 'volunteerAccountEmails', emailKey),
      );
      if (!idxSnap.exists()) return { status: 'not_found' };
      accountKey = String(
        (idxSnap.data() as Record<string, unknown>).accountKey || '',
      );
      if (!accountKey) return { status: 'not_found' };
    } else {
      accountKey = await computePhoneAccountKey(trimmed);
      if (!accountKey) return { status: 'not_found' };
    }

    const accountRef = doc(db, 'volunteerAccounts', accountKey);
    const snap = await getDocFromServer(accountRef);
    if (!snap.exists()) {
      return { status: 'not_found' };
    }

    const data = snap.data() as Record<string, unknown>;
    const storedHash =
      typeof data.passwordHash === 'string' ? data.passwordHash : '';
    const passwordMatches = await verifyPasswordPortable(password, storedHash);
    if (!passwordMatches) {
      return { status: 'invalid_password' };
    }

    const nowIso = new Date().toISOString();
    void updateDoc(accountRef, {
      lastLoginAt: nowIso,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);

    const user = docToVolunteerUser({ ...data, lastLoginAt: nowIso });
    return { status: 'ok', user, accountKey };
  } catch (error) {
    if (error instanceof CloudAuthError) throw error;
    console.error('[CloudAuth] Failed to verify login against Firestore:', error);
    throw new CloudAuthError(
      'Unable to connect to the cloud database to sign in. Please check your internet connection and try again.',
      'connection',
    );
  }
}

export async function syncCloudPublicLeaderForUser(
  user: VolunteerUser,
  previousPhone?: string,
): Promise<boolean> {
  if (!isFirebaseReady() || !db) return false;
  const phoneNormalized = normalizePhoneKey(user.phone);
  const accountKey = await computePhoneAccountKey(user.phone);
  const prevAccountKey = previousPhone
    ? await computePhoneAccountKey(previousPhone)
    : '';

  if (prevAccountKey && prevAccountKey !== accountKey) {
    await deleteDoc(doc(db, 'publicLeaders', prevAccountKey)).catch(() => undefined);
  }

  if (phoneNormalized.length < 7 || !accountKey) return false;

  const leaderRef = doc(db, 'publicLeaders', accountKey);
  try {
    if (isRegisteredVolunteerLeaderRole(user.preferredRole)) {
      const lang: SpokenLanguages =
        user.languages === 'LA' || user.languages === 'EN' || user.languages === 'LA+EN'
          ? user.languages
          : 'LA+EN';
      const payload: Record<string, unknown> = {
        accountKey,
        name: String(user.fullName || 'Volunteer Leader').trim().slice(0, 120),
        phone: normalizePhoneDisplay(user.phone).slice(0, 40),
        phoneNormalized,
        languages: lang,
        roleTitleEn: 'Volunteer Lead',
        roleTitleLo: 'ຜູ້ນຳອາສາສະໝັກ',
        updatedAt: serverTimestamp(),
      };
      if (user.nickname && user.nickname.trim()) {
        payload.nickname = user.nickname.trim().slice(0, 80);
      }
      await setDoc(leaderRef, payload);
      return true;
    }

    await deleteDoc(leaderRef).catch(() => undefined);
    return true;
  } catch (error) {
    console.warn('[CloudLeaders] Non-fatal public leader sync error:', error);
    return false;
  }
}

export async function reconcileCloudPublicLeadersFromAccounts(
  accounts: VolunteerUser[],
): Promise<LeaderContact[]> {
  const dedupedLeaders = new Map<
    string,
    { user: VolunteerUser; contact: LeaderContact; ts: string }
  >();
  for (const user of accounts) {
    if (!isRegisteredVolunteerLeaderRole(user.preferredRole)) continue;
    const cleanName = String(user.fullName || '').trim();
    if (!cleanName) continue;
    const pNorm = normalizePhoneKey(user.phone);
    const dedupeKey = pNorm.length >= 7 ? `ph:${pNorm}` : `id:${user.id}`;
    const ts = user.lastLoginAt || user.createdAt || '';
    const existing = dedupedLeaders.get(dedupeKey);
    if (!existing || ts >= existing.ts) {
      dedupedLeaders.set(dedupeKey, {
        user,
        ts,
        contact: {
          name: cleanName,
          nickname: user.nickname?.trim() || undefined,
          roleTitleEn: 'Volunteer Lead',
          roleTitleLo: 'ຜູ້ນຳອາສາສະໝັກ',
          phone: normalizePhoneDisplay(user.phone),
          languages:
            user.languages === 'LA' || user.languages === 'EN' || user.languages === 'LA+EN'
              ? user.languages
              : 'LA+EN',
        },
      });
    }
  }

  const nextContacts = Array.from(dedupedLeaders.values())
    .map((e) => e.contact)
    .sort((a, b) => a.name.localeCompare(b.name));

  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) {
    return nextContacts;
  }

  try {
    const desiredByKey = new Map<string, VolunteerUser>();
    for (const entry of dedupedLeaders.values()) {
      const key = await computePhoneAccountKey(entry.user.phone);
      if (key) desiredByKey.set(key, entry.user);
    }

    const existingSnap = await getDocs(
      query(
        collection(db, 'publicLeaders'),
        where('roleTitleEn', '==', 'Volunteer Lead'),
        limit(40),
      ),
    ).catch(() => null);

    const existingDocs = new Map<string, Record<string, unknown>>();
    if (existingSnap) {
      for (const d of existingSnap.docs) {
        existingDocs.set(d.id, d.data() as Record<string, unknown>);
      }
    }

    const batch = writeBatch(db);
    let mutationCount = 0;

    for (const [key, user] of desiredByKey.entries()) {
      const prev = existingDocs.get(key);
      const nextName = String(user.fullName || '').trim().slice(0, 120);
      const nextNick = user.nickname?.trim().slice(0, 80) || '';
      const nextPhone = normalizePhoneDisplay(user.phone).slice(0, 40);
      const nextNorm = normalizePhoneKey(user.phone);
      const nextLang: SpokenLanguages =
        user.languages === 'LA' || user.languages === 'EN' || user.languages === 'LA+EN'
          ? user.languages
          : 'LA+EN';
      const unchanged =
        prev &&
        String(prev.name || '') === nextName &&
        String(prev.nickname || '') === nextNick &&
        String(prev.phone || '') === nextPhone &&
        String(prev.languages || '') === nextLang;
      if (!unchanged) {
        const payload: Record<string, unknown> = {
          accountKey: key,
          name: nextName,
          phone: nextPhone,
          phoneNormalized: nextNorm,
          languages: nextLang,
          roleTitleEn: 'Volunteer Lead',
          roleTitleLo: 'ຜູ້ນຳອາສາສະໝັກ',
          updatedAt: serverTimestamp(),
        };
        if (nextNick) {
          payload.nickname = nextNick;
        }
        batch.set(doc(db, 'publicLeaders', key), payload);
        mutationCount += 1;
      }
    }

    for (const existingKey of existingDocs.keys()) {
      if (!desiredByKey.has(existingKey)) {
        batch.delete(doc(db, 'publicLeaders', existingKey));
        mutationCount += 1;
      }
    }

    if (mutationCount > 0) {
      await batch.commit();
    }

    // Keep /appConfig/directory.leaders aligned with registered Volunteer Leaders too
    if (cachedCloudDirectory) {
      const before = JSON.stringify(cachedCloudDirectory.leaders || []);
      const after = JSON.stringify(nextContacts);
      if (before !== after) {
        const updatedDir: SupportDirectoryState = {
          ...cachedCloudDirectory,
          leaders: nextContacts,
        };
        await saveCloudDirectory(updatedDir).catch(() => undefined);
        cachedCloudDirectory = updatedDir;
      }
    }
  } catch (error) {
    console.warn('[CloudLeaders] Non-fatal reconciliation error:', error);
  }

  return nextContacts;
}

export async function upsertCloudVolunteerAccount(
  user: VolunteerUser,
  newPasswordHash?: string,
  previousPhone?: string,
): Promise<boolean> {
  if (!isFirebaseReady() || !db) return false;
  const phoneNormalized = normalizePhoneKey(user.phone);
  const accountKey = await computePhoneAccountKey(user.phone);
  if (phoneNormalized.length < 7 || !accountKey) return false;

  const accountRef = doc(db, 'volunteerAccounts', accountKey);
  try {
    const existingSnap = await getDocFromServer(accountRef);
    const mode =
      user.participationMode === 'online' || user.participationMode === 'core_team'
        ? user.participationMode
        : 'onsite';
    const lang =
      user.languages === 'LA+EN' || user.languages === 'EN' ? user.languages : 'LA';

    if (existingSnap.exists()) {
      const patch: Record<string, unknown> = {
        fullName: String(user.fullName || 'Volunteer').trim().slice(0, 120),
        phone: normalizePhoneDisplay(user.phone).slice(0, 40),
        languages: lang,
        participationMode: mode,
        lastLoginAt: user.lastLoginAt || new Date().toISOString(),
        updatedAt: serverTimestamp(),
      };
      if (user.nickname !== undefined) {
        patch.nickname = String(user.nickname || '').trim().slice(0, 80);
      }
      if (user.email !== undefined) {
        patch.email = String(user.email || '').trim().slice(0, 160);
      }
      if (user.avatarId !== undefined) {
        patch.avatarId = String(user.avatarId || '').trim().slice(0, 40);
      }
      if (newPasswordHash) {
        patch.passwordHash = String(newPasswordHash).slice(0, 256);
      }
      if (user.preferredRole && (isFirebaseAdminUser() || user.preferredRole !== 'Admin')) {
        patch.preferredRole = user.preferredRole;
      }
      await updateDoc(accountRef, patch);
      await syncCloudPublicLeaderForUser(user, previousPhone).catch(() => undefined);
      return true;
    }

    if (!newPasswordHash) {
      await syncCloudPublicLeaderForUser(user, previousPhone).catch(() => undefined);
      return false;
    }

    await registerCloudVolunteerAccount(user, newPasswordHash);
    if (previousPhone && normalizePhoneKey(previousPhone) !== phoneNormalized) {
      await syncCloudPublicLeaderForUser(user, previousPhone).catch(() => undefined);
    }
    return true;
  } catch (error) {
    console.warn('[CloudAuth] Non-fatal cloud profile sync error:', error);
    return false;
  }
}

export async function adminUpdateCloudUserRole(
  user: VolunteerUser,
  nextRole: VolunteerUser['preferredRole'],
): Promise<boolean> {
  if (!isFirebaseReady() || !db) return false;
  const phoneNormalized = normalizePhoneKey(user.phone || '');
  const accountKey = await computePhoneAccountKey(user.phone || '');
  if (phoneNormalized.length < 7 || !accountKey) return false;

  const updatedUser: VolunteerUser = {
    ...user,
    preferredRole: nextRole,
  };

  try {
    const accountRef = doc(db, 'volunteerAccounts', accountKey);
    const snap = await getDocFromServer(accountRef);
    if (snap.exists()) {
      await updateDoc(accountRef, {
        preferredRole: nextRole,
        updatedAt: serverTimestamp(),
      });
    }
    cachedAccountByKey.set(accountKey, updatedUser);
    cachedAdminAccounts = cachedAdminAccounts.map((acc) =>
      acc.id === updatedUser.id ||
      normalizePhoneKey(acc.phone || '') === phoneNormalized
        ? updatedUser
        : acc,
    );
    cachedAdminAccountsAt = 0;

    // Immediately add or remove user from Direct Contact to Volunteer Leaders (/publicLeaders)
    await syncCloudPublicLeaderForUser(updatedUser).catch(() => undefined);

    // Keep /appConfig/directory.leaders aligned if Admin has write access
    if (cachedCloudDirectory && (await isVerifiedCloudAdmin())) {
      const currentLeaders = cachedCloudDirectory.leaders || [];
      const filtered = currentLeaders.filter(
        (l) => normalizePhoneKey(l.phone || '') !== phoneNormalized,
      );
      if (isRegisteredVolunteerLeaderRole(nextRole) && updatedUser.fullName.trim()) {
        filtered.push({
          name: updatedUser.fullName.trim(),
          nickname: updatedUser.nickname?.trim() || undefined,
          roleTitleEn: 'Volunteer Lead',
          roleTitleLo: 'ຜູ້ນຳອາສາສະໝັກ',
          phone: normalizePhoneDisplay(updatedUser.phone),
          languages:
            updatedUser.languages === 'LA' ||
            updatedUser.languages === 'EN' ||
            updatedUser.languages === 'LA+EN'
              ? updatedUser.languages
              : 'LA+EN',
        });
      }
      const nextLeaders = dedupeLeaderContactsByPhone(filtered);
      const updatedDir: SupportDirectoryState = {
        ...cachedCloudDirectory,
        leaders: nextLeaders,
      };
      await saveCloudDirectory(updatedDir).catch(() => undefined);
      cachedCloudDirectory = updatedDir;
    }

    // Keep Firestore /shifts participants & leaders aligned so Role & Volunteer Info re-sort live across devices
    if (await isVerifiedCloudAdmin()) {
      try {
        const shiftsSnap = await getDocs(buildPublicShiftsQuery());
      const emailLower = (updatedUser.email || '').trim().toLowerCase();
      const nameLower = updatedUser.fullName.trim().toLowerCase();
      const nickLower = (updatedUser.nickname || '').trim().toLowerCase();
      const isNowExempt = nextRole === 'Volunteer Lead' || nextRole === 'Admin';
      const wasLead = user.preferredRole === 'Volunteer Lead';

      for (const docSnap of shiftsSnap.docs) {
        const data = docSnap.data() as Record<string, unknown>;
        const shift = docToShiftSlot(data, docSnap.id);

        let modified = false;
        let userInShift = false;
        const nextParticipants = shift.participants.map((p) => {
          const matches =
            (p.volunteerId && p.volunteerId === updatedUser.id) ||
            (phoneNormalized.length >= 7 &&
              normalizePhoneKey(p.phone || '') === phoneNormalized) ||
            (emailLower &&
              (p.email || '').trim().toLowerCase() === emailLower);
          if (!matches) return p;
          userInShift = true;
          const nextApproval =
            isNowExempt && p.approvalStatus === 'pending_admin'
              ? 'approved'
              : p.approvalStatus;
          if (p.role !== nextRole || p.approvalStatus !== nextApproval) {
            modified = true;
            return { ...p, role: nextRole, approvalStatus: nextApproval };
          }
          return p;
        });

        let nextLeaders = shift.leaders || [];
        if (userInShift && nextRole === 'Volunteer Lead') {
          const exists = nextLeaders.some((l) => {
            const lower = l.trim().toLowerCase();
            return lower === nameLower || (nickLower && lower === nickLower);
          });
          if (!exists && updatedUser.fullName.trim()) {
            nextLeaders = [...nextLeaders, updatedUser.fullName.trim()];
            modified = true;
          }
        } else if (wasLead && nextRole !== 'Volunteer Lead') {
          const filteredLeaders = nextLeaders.filter((l) => {
            const lower = l.trim().toLowerCase();
            return lower !== nameLower && (!nickLower || lower !== nickLower);
          });
          if (filteredLeaders.length !== nextLeaders.length) {
            nextLeaders = filteredLeaders;
            modified = true;
          }
        }

        if (modified) {
          const updatedShift: ShiftSlot = {
            ...shift,
            leaders: nextLeaders,
            participants: nextParticipants,
          };
          const { payload } = buildShiftDocPayload(
            updatedShift,
            (data.createdAt as Timestamp | undefined) ?? null,
          );
          await setDoc(doc(db, 'shifts', docSnap.id), payload);
          updateCachedCloudShift(updatedShift);
        }
      }
      } catch (shiftErr) {
        console.warn('[CloudAuth] Non-fatal shift role propagation warning:', shiftErr);
      }
    }

    return true;
  } catch (error) {
    console.warn('[CloudAuth] Non-fatal admin role update error:', error);
    return false;
  }
}

export async function fetchCloudVolunteerAccountByPhone(
  phone: string,
): Promise<{
  reachable: boolean;
  exists: boolean;
  user: VolunteerUser | null;
}> {
  if (!isFirebaseReady() || !db) {
    return { reachable: false, exists: false, user: null };
  }
  const accountKey = await computePhoneAccountKey(phone);
  if (!accountKey) {
    return { reachable: false, exists: false, user: null };
  }
  try {
    const snap = await getDocFromServer(
      doc(db, 'volunteerAccounts', accountKey),
    );
    if (!snap.exists()) {
      cachedAccountByKey.delete(accountKey);
      return { reachable: true, exists: false, user: null };
    }
    const user = docToVolunteerUser(snap.data() as Record<string, unknown>);
    cachedAccountByKey.set(accountKey, user);
    return { reachable: true, exists: true, user };
  } catch {
    return { reachable: false, exists: false, user: null };
  }
}

/**
 * Lightweight single-doc realtime subscription to the signed-in user's own
 * `/volunteerAccounts/{accountKey}` document. Delivers immediate role upgrades
 * and instant auto-logout when an Admin deletes the account from any device.
 */
export function subscribeMyCloudAccount(
  phone: string,
  handlers: {
    onUpdate: (user: VolunteerUser) => void;
    onDeleted: () => void;
  },
): () => void {
  if (!isFirebaseReady() || !db) return () => undefined;
  let cancelled = false;
  let unsubSnap: (() => void) | null = null;
  let sawExisting = false;

  void computePhoneAccountKey(phone).then((accountKey) => {
    if (cancelled || !accountKey || !db) return;
    const accountRef = doc(db, 'volunteerAccounts', accountKey);
    unsubSnap = onSnapshot(
      accountRef,
      { includeMetadataChanges: true },
      (snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          sawExisting = true;
          const user = docToVolunteerUser(snap.data() as Record<string, unknown>);
          cachedAccountByKey.set(accountKey, user);
          handlers.onUpdate(user);
        } else if (!snap.metadata.fromCache && sawExisting) {
          cachedAccountByKey.delete(accountKey);
          handlers.onDeleted();
        }
      },
      () => {
        // Ignore transient offline errors
      },
    );
  });

  return () => {
    cancelled = true;
    if (unsubSnap) unsubSnap();
  };
}

export async function checkCloudVolunteerPhoneExists(
  phone: string,
): Promise<{ exists: boolean; fullName?: string; nickname?: string }> {
  if (!isFirebaseReady() || !db) return { exists: false };
  const accountKey = await computePhoneAccountKey(phone);
  if (!accountKey) return { exists: false };
  try {
    const snap = await getDocFromServer(
      doc(db, 'volunteerAccounts', accountKey),
    );
    if (!snap.exists()) return { exists: false };
    const data = snap.data() as Record<string, unknown>;
    return {
      exists: true,
      fullName: typeof data.fullName === 'string' ? data.fullName : undefined,
      nickname: typeof data.nickname === 'string' ? data.nickname : undefined,
    };
  } catch {
    return { exists: false };
  }
}

/**
 * Server-authoritative duplicate check against active Cloud Firestore
 * `/volunteerAccounts` (by normalized phone key and hashed email index).
 * Never consults localStorage, shift rosters, notifications, or deleted history.
 * Ignores orphaned email index docs whose target account no longer exists.
 */
export async function findCloudActiveDuplicateAccounts(input: {
  phone?: string;
  email?: string;
  excludeUserId?: string;
}): Promise<{
  reachable: boolean;
  checkedPhone: boolean;
  checkedEmail: boolean;
  accounts: Array<{
    user: VolunteerUser;
    accountKey: string;
    reasons: Array<'phone' | 'email'>;
  }>;
}> {
  if (!isFirebaseReady() || !db) {
    return {
      reachable: false,
      checkedPhone: false,
      checkedEmail: false,
      accounts: [],
    };
  }

  const normalizedPhone = input.phone ? normalizePhoneKey(input.phone) : '';
  const normalizedEmail = String(input.email || '').trim().toLowerCase();
  const shouldCheckPhone = normalizedPhone.length >= 7;
  const shouldCheckEmail =
    normalizedEmail.length >= 4 && normalizedEmail.includes('@');

  if (!shouldCheckPhone && !shouldCheckEmail) {
    return {
      reachable: true,
      checkedPhone: false,
      checkedEmail: false,
      accounts: [],
    };
  }

  const matchedByKey = new Map<
    string,
    { user: VolunteerUser; accountKey: string; reasons: Set<'phone' | 'email'> }
  >();
  let anyReachable = false;

  if (shouldCheckPhone) {
    const phoneKey = await computePhoneAccountKey(normalizedPhone);
    if (phoneKey) {
      try {
        const snap = await getDocFromServer(
          doc(db, 'volunteerAccounts', phoneKey),
        );
        anyReachable = true;
        if (snap.exists()) {
          const user = docToVolunteerUser(snap.data() as Record<string, unknown>);
          if (!input.excludeUserId || user.id !== input.excludeUserId) {
            const entry = matchedByKey.get(phoneKey) || {
              user,
              accountKey: phoneKey,
              reasons: new Set<'phone' | 'email'>(),
            };
            entry.reasons.add('phone');
            matchedByKey.set(phoneKey, entry);
          }
          cachedAccountByKey.set(phoneKey, user);
        } else {
          cachedAccountByKey.delete(phoneKey);
        }
      } catch {
        // Network unavailable for phone check
      }
    }
  }

  if (shouldCheckEmail) {
    const emailKey = await computeEmailIndexKey(normalizedEmail);
    if (emailKey) {
      try {
        const idxSnap = await getDocFromServer(
          doc(db, 'volunteerAccountEmails', emailKey),
        );
        anyReachable = true;
        if (idxSnap.exists()) {
          const targetAccKey = String(
            (idxSnap.data() as Record<string, unknown>).accountKey || '',
          );
          if (targetAccKey && VALID_ACCOUNT_KEY_RE.test(targetAccKey)) {
            const accSnap = await getDocFromServer(
              doc(db, 'volunteerAccounts', targetAccKey),
            );
            if (accSnap.exists()) {
              const user = docToVolunteerUser(
                accSnap.data() as Record<string, unknown>,
              );
              const storedEmail = (user.email || '').trim().toLowerCase();
              if (
                (!storedEmail || storedEmail === normalizedEmail) &&
                (!input.excludeUserId || user.id !== input.excludeUserId)
              ) {
                const entry = matchedByKey.get(targetAccKey) || {
                  user,
                  accountKey: targetAccKey,
                  reasons: new Set<'phone' | 'email'>(),
                };
                entry.reasons.add('email');
                matchedByKey.set(targetAccKey, entry);
              }
              cachedAccountByKey.set(targetAccKey, user);
            } else {
              // Orphaned email index pointing to an already-deleted account — ignore
              cachedAccountByKey.delete(targetAccKey);
            }
          }
        }
      } catch {
        // Network unavailable for email check
      }
    }
  }

  return {
    reachable: anyReachable,
    checkedPhone: shouldCheckPhone,
    checkedEmail: shouldCheckEmail,
    accounts: Array.from(matchedByKey.values()).map((entry) => ({
      user: entry.user,
      accountKey: entry.accountKey,
      reasons: Array.from(entry.reasons),
    })),
  };
}

/**
 * Verifies ownership and merges updated registration details into an existing
 * active Cloud Firestore `/volunteerAccounts` document (for static-host merge recovery).
 */
export async function verifyAndMergeCloudVolunteerAccount(input: {
  phone?: string;
  email?: string;
  targetUserId?: string;
  fullName?: string;
  nickname?: string;
  avatarId?: string;
  languages?: SpokenLanguages;
  preferredRole?: VolunteerRole;
  participationMode?: ParticipationMode;
  verificationPassword?: string;
  newPasswordHash?: string;
}): Promise<{ user: VolunteerUser; passwordHash: string } | null> {
  if (!isFirebaseReady() || !db) return null;

  let accountKey = '';
  if (input.phone && normalizePhoneKey(input.phone).length >= 7) {
    accountKey = await computePhoneAccountKey(input.phone);
  }
  if (!accountKey && input.email && input.email.trim().includes('@')) {
    const emailKey = await computeEmailIndexKey(input.email);
    if (emailKey) {
      const idxSnap = await getDocFromServer(
        doc(db, 'volunteerAccountEmails', emailKey),
      ).catch(() => null);
      if (idxSnap?.exists()) {
        accountKey = String(
          (idxSnap.data() as Record<string, unknown>).accountKey || '',
        );
      }
    }
  }
  if (!accountKey || !VALID_ACCOUNT_KEY_RE.test(accountKey)) {
    return null;
  }

  const accountRef = doc(db, 'volunteerAccounts', accountKey);
  const snap = await getDocFromServer(accountRef);
  if (!snap.exists()) {
    return null;
  }

  const data = snap.data() as Record<string, unknown>;
  if (
    input.targetUserId &&
    typeof data.id === 'string' &&
    data.id &&
    data.id !== input.targetUserId
  ) {
    return null;
  }

  const storedHash =
    typeof data.passwordHash === 'string' ? data.passwordHash : '';
  const callerIsCloudAdmin = await isVerifiedCloudAdmin();
  let verified = callerIsCloudAdmin;
  if (!verified && input.verificationPassword && storedHash) {
    verified = await verifyPasswordPortable(
      input.verificationPassword,
      storedHash,
    );
  }
  if (!verified) {
    throw new CloudAuthError(
      'Incorrect password for this existing account. Please verify your password and try again.',
      'permission',
    );
  }

  const existingUser = docToVolunteerUser(data);
  const nowIso = new Date().toISOString();
  const nextPasswordHash = input.newPasswordHash || storedHash;
  const nextRole: VolunteerRole =
    input.preferredRole &&
    existingUser.preferredRole !== 'Admin' &&
    (input.preferredRole === 'Volunteer' ||
      input.preferredRole === 'Registration/Translation' ||
      input.preferredRole === 'Donation' ||
      input.preferredRole === 'Fundraising')
      ? input.preferredRole
      : existingUser.preferredRole;

  const updatedUser: VolunteerUser = {
    ...existingUser,
    fullName:
      input.fullName && input.fullName.trim().length >= 2
        ? input.fullName.trim().slice(0, 120)
        : existingUser.fullName,
    nickname:
      input.nickname && input.nickname.trim()
        ? input.nickname.trim().slice(0, 80)
        : existingUser.nickname,
    email:
      input.email && input.email.trim()
        ? input.email.trim().slice(0, 160)
        : existingUser.email,
    avatarId:
      input.avatarId && input.avatarId.trim()
        ? input.avatarId.trim().slice(0, 40)
        : existingUser.avatarId,
    languages:
      input.languages === 'LA' ||
      input.languages === 'EN' ||
      input.languages === 'LA+EN'
        ? input.languages
        : existingUser.languages,
    preferredRole: nextRole,
    participationMode:
      input.participationMode === 'onsite' ||
      input.participationMode === 'online' ||
      input.participationMode === 'core_team'
        ? input.participationMode
        : existingUser.participationMode,
    lastLoginAt: nowIso,
  };

  const patch: Record<string, unknown> = {
    fullName: updatedUser.fullName,
    languages: updatedUser.languages,
    preferredRole: updatedUser.preferredRole,
    participationMode: updatedUser.participationMode,
    passwordHash: nextPasswordHash,
    lastLoginAt: nowIso,
    updatedAt: serverTimestamp(),
  };
  if (updatedUser.nickname) patch.nickname = updatedUser.nickname;
  if (updatedUser.email) patch.email = updatedUser.email;
  if (updatedUser.avatarId) patch.avatarId = updatedUser.avatarId;

  await updateDoc(accountRef, patch);
  cachedAccountByKey.set(accountKey, updatedUser);

  if (updatedUser.email && updatedUser.email.includes('@')) {
    const emailKey = await computeEmailIndexKey(updatedUser.email);
    if (emailKey) {
      await setDoc(doc(db, 'volunteerAccountEmails', emailKey), {
        emailKey,
        accountKey,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  }

  await syncCloudPublicLeaderForUser(updatedUser).catch(() => undefined);

  return { user: updatedUser, passwordHash: nextPasswordHash };
}

let cachedAdminAccounts: VolunteerUser[] = [];
let cachedAdminAccountsAt = 0;
const cachedAccountByKey = new Map<string, VolunteerUser | null>();

export async function listCloudVolunteerAccounts(): Promise<VolunteerUser[]> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'volunteerAccounts'), limit(500)),
    );
    const list = snap.docs.map((d) =>
      docToVolunteerUser(d.data() as Record<string, unknown>),
    );
    cachedAdminAccounts = list;
    cachedAdminAccountsAt = Date.now();
    for (const acc of list) {
      const key = await computePhoneAccountKey(acc.phone);
      if (key) cachedAccountByKey.set(key, acc);
    }
    return list;
  } catch (error) {
    console.warn('[CloudAuth] Failed to list cloud volunteer accounts:', error);
    return [];
  }
}

async function fetchCloudVolunteerAccountByKey(
  accountKey: string,
): Promise<VolunteerUser | null> {
  if (!isFirebaseReady() || !db || !VALID_ACCOUNT_KEY_RE.test(accountKey)) {
    return null;
  }
  if (cachedAccountByKey.has(accountKey)) {
    return cachedAccountByKey.get(accountKey) || null;
  }
  try {
    const snap = await getDoc(doc(db, 'volunteerAccounts', accountKey));
    if (!snap.exists()) {
      cachedAccountByKey.set(accountKey, null);
      return null;
    }
    const user = docToVolunteerUser(snap.data() as Record<string, unknown>);
    cachedAccountByKey.set(accountKey, user);
    return user;
  } catch {
    return null;
  }
}

/**
 * Unmasks participant phone & email from authorized Cloud Firestore `/volunteerAccounts`
 * according to the viewer's role:
 * - Admin: full unmasked phone & email for ALL volunteers across ALL shifts.
 * - Volunteer Leader: full unmasked phone & email ONLY for volunteers in the same shift (or self).
 * - Regular Volunteer / Guest: full unmasked phone & email ONLY for self.
 */
export async function enrichShiftsWithAuthorizedContacts(
  shifts: ShiftSlot[],
  viewer?: VolunteerUser | null,
  localUsers: VolunteerUser[] = [],
): Promise<ShiftSlot[]> {
  if (!shifts.length || !viewer) return shifts;

  const isAdminViewer = viewer.preferredRole === 'Admin';
  const isLeaderViewer = viewer.preferredRole === 'Volunteer Lead';
  const viewerPhoneKey = normalizePhoneKey(viewer.phone);
  const viewerNameNorm = viewer.fullName.trim().toLowerCase();

  // Gather authorized contact lookup pool
  const contactPool: VolunteerUser[] = [];
  const seenUserIds = new Set<string>();
  const addUserToPool = (u?: VolunteerUser | null) => {
    if (!u || !u.id || seenUserIds.has(u.id)) return;
    seenUserIds.add(u.id);
    contactPool.push(u);
  };

  addUserToPool(viewer);
  for (const lu of localUsers) addUserToPool(lu);

  if (isAdminViewer && isFirebaseReady() && isFirebaseAdminUser()) {
    const needsAdminFetch =
      cachedAdminAccounts.length === 0 ||
      Date.now() - cachedAdminAccountsAt > 60_000;
    const accounts = needsAdminFetch
      ? await listCloudVolunteerAccounts()
      : cachedAdminAccounts;
    for (const acc of accounts) addUserToPool(acc);
  }

  // For Volunteer Leaders, resolve accountKey lookups ONLY for shifts they are on
  const leaderResolvedByKey = new Map<string, VolunteerUser>();
  if (isLeaderViewer && isFirebaseReady()) {
    const keysToFetch = new Set<string>();
    for (const shift of shifts) {
      if (!isViewerInSameShift(shift, viewer)) continue;
      for (const p of shift.participants) {
        if (
          p.accountKey &&
          VALID_ACCOUNT_KEY_RE.test(p.accountKey) &&
          (isMaskedContactValue(p.phone) ||
            !p.email ||
            isMaskedContactValue(p.email))
        ) {
          keysToFetch.add(p.accountKey);
        }
      }
    }
    if (keysToFetch.size > 0) {
      await Promise.all(
        Array.from(keysToFetch).map(async (key) => {
          const acc = await fetchCloudVolunteerAccountByKey(key);
          if (acc) {
            leaderResolvedByKey.set(key, acc);
            addUserToPool(acc);
          }
        }),
      );
    }
  }

  const byId = new Map<string, VolunteerUser>();
  const byPhoneKey = new Map<string, VolunteerUser>();
  for (const u of contactPool) {
    byId.set(u.id, u);
    const pk = normalizePhoneKey(u.phone);
    if (pk.length >= 7) byPhoneKey.set(pk, u);
  }

  const findAccountForParticipant = (
    p: ShiftParticipant,
  ): VolunteerUser | undefined => {
    if (p.accountKey && leaderResolvedByKey.has(p.accountKey)) {
      return leaderResolvedByKey.get(p.accountKey);
    }
    if (p.volunteerId && byId.has(p.volunteerId)) {
      return byId.get(p.volunteerId);
    }
    if (p.phone && !isMaskedContactValue(p.phone)) {
      const pk = normalizePhoneKey(p.phone);
      if (pk.length >= 7 && byPhoneKey.has(pk)) {
        return byPhoneKey.get(pk);
      }
    }
    const pNameNorm = p.name.trim().toLowerCase();
    const pTail = (p.phone || '').replace(/\D/g, '').slice(-4);
    if (pNameNorm) {
      const exactWithTail = contactPool.find(
        (u) =>
          u.fullName.trim().toLowerCase() === pNameNorm &&
          (!pTail || normalizePhoneKey(u.phone).slice(-4) === pTail),
      );
      if (exactWithTail) return exactWithTail;
      const exactByName = contactPool.find(
        (u) => u.fullName.trim().toLowerCase() === pNameNorm,
      );
      if (exactByName) return exactByName;
    }
    return undefined;
  };

  return shifts.map((shift) => {
    const isSameShiftLead =
      isLeaderViewer && isViewerInSameShift(shift, viewer);

    return {
      ...shift,
      participants: shift.participants.map((p) => {
        const pNameNorm = p.name.trim().toLowerCase();
        const pTail = (p.phone || '').replace(/\D/g, '').slice(-4);
        const isSelf =
          (p.volunteerId && p.volunteerId === viewer.id) ||
          (!isMaskedContactValue(p.phone) &&
            viewerPhoneKey.length >= 7 &&
            normalizePhoneKey(p.phone) === viewerPhoneKey) ||
          (isMaskedContactValue(p.phone) &&
            viewerNameNorm &&
            pNameNorm === viewerNameNorm &&
            (!pTail || viewerPhoneKey.slice(-4) === pTail));

        const revealFull = Boolean(isAdminViewer || isSameShiftLead || isSelf);
        if (!revealFull) {
          return {
            ...p,
            phone: maskPhoneNumber(p.phone, false),
            email: undefined,
          };
        }

        const matched = isSelf ? viewer : findAccountForParticipant(p);
        const nextPhone =
          !isMaskedContactValue(p.phone) && p.phone
            ? p.phone
            : matched?.phone || p.phone;
        const nextEmail =
          p.email && !isMaskedContactValue(p.email)
            ? p.email
            : matched?.email || (isMaskedContactValue(p.email) ? undefined : p.email);

        return {
          ...p,
          phone: nextPhone,
          email: nextEmail,
        };
      }),
    };
  });
}

export async function saveCloudLeadGrant(input: {
  fullName: string;
  phone: string;
  accessCode: string;
}): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return false;
  const phoneNormalized = normalizePhoneKey(input.phone);
  const accountKey = await computePhoneAccountKey(input.phone);
  if (phoneNormalized.length < 7 || !accountKey) return false;
  try {
    const accessCodeHash = await hashPasswordPortable(input.accessCode.trim());
    const grantRef = doc(db, 'leadGrants', accountKey);
    const existing = await getDoc(grantRef);
    await setDoc(grantRef, {
      accountKey,
      fullName: input.fullName.trim().slice(0, 120),
      phoneNormalized,
      accessCodeHash,
      createdBy: String(auth?.currentUser?.email || 'Admin').slice(0, 128),
      createdAt: existing.exists()
        ? (existing.data() as Record<string, unknown>).createdAt ||
          serverTimestamp()
        : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    console.warn('[CloudAuth] Failed to save cloud lead grant:', error);
    return false;
  }
}

export async function deleteCloudLeadGrant(phone: string): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return false;
  const accountKey = await computePhoneAccountKey(phone);
  if (!accountKey) return false;
  try {
    await deleteDoc(doc(db, 'leadGrants', accountKey));
    return true;
  } catch {
    return false;
  }
}

export async function verifyCloudLeadGrant(
  fullName: string,
  phone: string,
  accessCode?: string,
): Promise<boolean> {
  if (!isFirebaseReady() || !db || !accessCode?.trim()) return false;
  const accountKey = await computePhoneAccountKey(phone);
  if (!accountKey) return false;
  try {
    const snap = await getDocFromServer(doc(db, 'leadGrants', accountKey));
    if (!snap.exists()) return false;
    const data = snap.data() as Record<string, unknown>;
    const grantName = String(data.fullName || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
    const inputName = fullName.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!grantName || grantName !== inputName) return false;
    const hash = String(data.accessCodeHash || '');
    return await verifyPasswordPortable(accessCode.trim(), hash);
  } catch {
    return false;
  }
}

export async function publishAllStateToCloud(params: {
  shifts: ShiftSlot[];
  guidelines?: GuidelineSection[];
  directory?: SupportDirectoryState;
  certificateRecords?: CertificateVerificationRecord[];
}): Promise<boolean> {
  if (!isFirebaseReady() || !db || !isFirebaseAdminUser()) return false;
  await publishShiftsBatchToCloud(params.shifts);
  if (params.guidelines && params.guidelines.length > 0) {
    await saveCloudGuidelines(params.guidelines);
  }
  if (params.directory) {
    await saveCloudDirectory(params.directory);
  }
  if (params.certificateRecords && params.certificateRecords.length > 0) {
    for (const rec of params.certificateRecords) {
      await saveCloudCertificateRecord(rec);
    }
  }
  return true;
}

const VALID_CHAT_ROLES: ReadonlySet<VolunteerRole> = new Set<VolunteerRole>([
  'Volunteer Lead',
  'Volunteer',
  'Registration/Translation',
  'Donation',
  'Fundraising',
  'Admin',
]);

export function resolveChatAuthorNickname(user: {
  nickname?: string | null;
  fullName?: string | null;
}): string {
  const nick = (user.nickname || '').trim();
  if (nick) return nick.slice(0, 80);
  const full = (user.fullName || '').trim();
  if (full) {
    const firstWord = full.split(/\s+/)[0] || full;
    return firstWord.slice(0, 80);
  }
  return 'Volunteer';
}

function docToCommunityChatMessage(
  snap: QueryDocumentSnapshot<DocumentData>,
): CommunityChatMessage | null {
  const raw = snap.data() as Record<string, unknown>;
  const text = typeof raw.text === 'string' ? raw.text.trim() : '';
  if (!text) return null;
  const rawRole = String(raw.authorRole || 'Volunteer') as VolunteerRole;
  const authorRole: VolunteerRole = VALID_CHAT_ROLES.has(rawRole)
    ? rawRole
    : 'Volunteer';
  const createdRaw = raw.createdAt as
    | { toDate?: () => Date }
    | string
    | undefined;
  const createdAt =
    createdRaw && typeof createdRaw === 'object' && typeof createdRaw.toDate === 'function'
      ? createdRaw.toDate().toISOString()
      : typeof createdRaw === 'string' && createdRaw
        ? createdRaw
        : new Date().toISOString();

  const accountKey =
    typeof raw.authorAccountKey === 'string' &&
    VALID_ACCOUNT_KEY_RE.test(raw.authorAccountKey)
      ? raw.authorAccountKey
      : undefined;

  return stripUndefinedDeep({
    id: String(raw.id || snap.id).slice(0, 128),
    authorId: String(raw.authorId || 'unknown').slice(0, 128),
    authorAccountKey: accountKey,
    authorNickname: String(raw.authorNickname || 'Volunteer').slice(0, 80),
    authorAvatarId:
      typeof raw.authorAvatarId === 'string' && raw.authorAvatarId.trim()
        ? raw.authorAvatarId.trim().slice(0, 40)
        : undefined,
    authorRole,
    text: text.slice(0, COMMUNITY_CHAT_MAX_LENGTH),
    createdAt,
  });
}

export type CloudChatCursor = QueryDocumentSnapshot<DocumentData>;

function buildCommunityChatQuery(
  boundedLimit: number,
  afterCursor?: CloudChatCursor | null,
) {
  const epoch = Timestamp.fromMillis(0);
  if (afterCursor) {
    return query(
      collection(db!, 'communityChat'),
      where('createdAt', '>', epoch),
      orderBy('createdAt', 'desc'),
      startAfter(afterCursor),
      limit(boundedLimit),
    );
  }
  return query(
    collection(db!, 'communityChat'),
    where('createdAt', '>', epoch),
    orderBy('createdAt', 'desc'),
    limit(boundedLimit),
  );
}

export async function fetchLatestCloudCommunityChat(
  pageSize = COMMUNITY_CHAT_PAGE_SIZE,
): Promise<{
  messages: CommunityChatMessage[];
  oldestCursor: CloudChatCursor | null;
  hasMore: boolean;
}> {
  if (!isFirebaseReady() || !db) {
    throw new Error('Cloud chat is unavailable.');
  }
  const boundedLimit = Math.max(1, Math.min(50, Math.floor(pageSize)));
  const chatPath = 'communityChat';
  try {
    const snapshot = await getDocs(buildCommunityChatQuery(boundedLimit));
    const descList = snapshot.docs
      .map(docToCommunityChatMessage)
      .filter((m): m is CommunityChatMessage => Boolean(m));
    const oldestCursor =
      snapshot.docs.length > 0
        ? snapshot.docs[snapshot.docs.length - 1]
        : null;
    return {
      messages: descList.reverse(),
      oldestCursor,
      hasMore: snapshot.docs.length >= boundedLimit,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chatPath);
  }
}

export function subscribeCloudCommunityChat(
  callbacks: {
    onMessages: (payload: {
      messages: CommunityChatMessage[];
      oldestCursor: CloudChatCursor | null;
      hasMore: boolean;
    }) => void;
    onError?: (error: unknown) => void;
  },
  pageSize = COMMUNITY_CHAT_PAGE_SIZE,
): () => void {
  if (!isFirebaseReady() || !db) return () => {};
  const boundedLimit = Math.max(1, Math.min(50, Math.floor(pageSize)));
  const chatPath = 'communityChat';
  const q = buildCommunityChatQuery(boundedLimit);

  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const descList = snapshot.docs
        .map(docToCommunityChatMessage)
        .filter((m): m is CommunityChatMessage => Boolean(m));
      const oldestCursor =
        snapshot.docs.length > 0
          ? snapshot.docs[snapshot.docs.length - 1]
          : null;
      callbacks.onMessages({
        messages: descList.reverse(),
        oldestCursor,
        hasMore: snapshot.docs.length >= boundedLimit,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, chatPath);
      } catch (wrapped) {
        callbacks.onError?.(wrapped);
      }
    },
  );

  return unsubscribe;
}

export async function fetchOlderCloudCommunityChat(
  afterCursor: CloudChatCursor,
  pageSize = COMMUNITY_CHAT_PAGE_SIZE,
): Promise<{
  messages: CommunityChatMessage[];
  nextCursor: CloudChatCursor | null;
  hasMore: boolean;
}> {
  if (!isFirebaseReady() || !db) {
    return { messages: [], nextCursor: null, hasMore: false };
  }
  const boundedLimit = Math.max(1, Math.min(50, Math.floor(pageSize)));
  const chatPath = 'communityChat';
  try {
    const snapshot = await getDocs(
      buildCommunityChatQuery(boundedLimit, afterCursor),
    );
    const descList = snapshot.docs
      .map(docToCommunityChatMessage)
      .filter((m): m is CommunityChatMessage => Boolean(m));
    const nextCursor =
      snapshot.docs.length > 0
        ? snapshot.docs[snapshot.docs.length - 1]
        : null;
    return {
      messages: descList.reverse(),
      nextCursor,
      hasMore: snapshot.docs.length >= boundedLimit,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chatPath);
  }
}

export async function createCloudCommunityChatMessage(params: {
  id?: string;
  user: VolunteerUser;
  text: string;
}): Promise<CommunityChatMessage> {
  if (!isFirebaseReady() || !db) {
    throw new Error('Cloud chat sync is unavailable.');
  }
  const cleanText = params.text.trim();
  if (!cleanText || cleanText.length > COMMUNITY_CHAT_MAX_LENGTH) {
    throw new Error(
      `Message must be between 1 and ${COMMUNITY_CHAT_MAX_LENGTH} characters.`,
    );
  }

  const rawId =
    params.id?.trim() ||
    `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const docId = sanitizeFirestoreId(rawId, 'chat');
  const authorId = sanitizeFirestoreId(params.user.id || 'vol', 'vol');
  const authorAccountKey = params.user.phone
    ? await computePhoneAccountKey(params.user.phone)
    : undefined;
  const authorNickname = resolveChatAuthorNickname(params.user);
  const authorAvatarId = params.user.avatarId?.trim()
    ? params.user.avatarId.trim().slice(0, 40)
    : undefined;
  const authorRole: VolunteerRole = VALID_CHAT_ROLES.has(
    params.user.preferredRole,
  )
    ? params.user.preferredRole
    : 'Volunteer';

  const payload: Record<string, unknown> = {
    ...stripUndefinedDeep({
      id: docId,
      authorId,
      authorAccountKey:
        authorAccountKey && VALID_ACCOUNT_KEY_RE.test(authorAccountKey)
          ? authorAccountKey
          : undefined,
      authorNickname,
      authorAvatarId,
      authorRole,
      text: cleanText.slice(0, COMMUNITY_CHAT_MAX_LENGTH),
    }),
    createdAt: serverTimestamp(),
  };

  const docPath = `communityChat/${docId}`;
  try {
    await setDoc(doc(db, 'communityChat', docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  return stripUndefinedDeep({
    id: docId,
    authorId,
    authorAccountKey:
      authorAccountKey && VALID_ACCOUNT_KEY_RE.test(authorAccountKey)
        ? authorAccountKey
        : undefined,
    authorNickname,
    authorAvatarId,
    authorRole,
    text: cleanText.slice(0, COMMUNITY_CHAT_MAX_LENGTH),
    createdAt: new Date().toISOString(),
  });
}

export async function deleteCloudCommunityChatMessage(
  messageId: string,
): Promise<boolean> {
  if (!isFirebaseReady() || !db) return false;
  const docId = sanitizeFirestoreId(messageId, 'chat');
  const docPath = `communityChat/${docId}`;
  try {
    await deleteDoc(doc(db, 'communityChat', docId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}


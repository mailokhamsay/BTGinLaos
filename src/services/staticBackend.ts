import {
  GUIDELINE_SECTIONS,
  type GuidelineSection,
  type TaskBrief,
} from '../data/guidelinesData.ts';
import {
  buildInitialSchedule,
  HOSPITAL_CONTACT,
  normalizeLeaderName,
  WHATSAPP_GROUP_INVITE_URL,
} from '../data/initialSchedule.ts';
import {
  normalizePhoneDisplay,
  normalizePhoneKey,
} from '../utils/phoneAuth.ts';
import {
  COMMUNITY_CHAT_MAX_LENGTH,
  COMMUNITY_CHAT_PAGE_SIZE,
  type CertificateType,
  type CertificateVerificationRecord,
  type CommunityChatMessage,
  type DuplicateCheckResult,
  type DuplicateMatchCandidate,
  type DuplicateMatchReason,
  type LeaderContact,
  type ParticipationMode,
  type PeerProfileTarget,
  type PublicPeerProfile,
  type RegistrationDeskType,
  type ShiftCategory,
  type ShiftNotification,
  type ShiftNotificationAction,
  type ShiftParticipant,
  type ShiftSlot,
  type ShiftStatus,
  type SpokenLanguages,
  type TimePeriod,
  type VolunteerRole,
  type VolunteerLeadGrant,
  type VolunteerUser,
} from '../types/volunteer.ts';
import {
  computeVolunteerAttendanceSummary,
  getParticipantApprovalStatus,
  getProjectCertificateReleaseStatus,
  getShiftCapacityState,
  getShiftYear,
  isExemptFromShiftLimit,
  isIsoDateString,
  isLeadOrAdminRole,
  isMaskedContactValue,
  isShiftWithin72Hours,
  isShiftWithinOneWeek,
  isViewerInSameShift,
  maskEmailAddress,
  maskPhoneNumber,
  migrateOnlineTasksSchedule,
  MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
  normalizeCertificateNameKey,
  ONLINE_TASK_DEFAULT_SCHEDULE,
  ONLINE_TASK_FLEXIBLE_DATE,
} from '../utils/shiftHelpers.ts';
import {
  evaluateAutomatedNotifications,
  TEAMMATE_BROADCAST_ACTIONS,
} from '../utils/autoNotifications.ts';

const STATIC_STORE_KEY = 'btg_mahosot_static_store_v1';
const STATIC_SESSION_KEY = 'btg_mahosot_static_session_v1';
const ADMIN_EMAIL = 'mailokhamsay@gmail.com';

export interface StaticSupportDirectoryState {
  leaders: LeaderContact[];
  hospitalContact: {
    nameEn: string;
    nameLo: string;
    phone: string;
  };
  whatsappInviteUrl: string;
  hospitalMapUrl?: string;
  googleMapsUrl?: string;
  driveDocsUrl?: string;
  registrationBriefs?: TaskBrief[];
}

interface StoredStaticUser extends VolunteerUser {
  passwordHash: string;
}

interface StoredStaticLeadGrant {
  id: string;
  fullName: string;
  phone: string;
  languages?: SpokenLanguages;
  codeHash: string;
  accessCode?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

interface StaticStoreState {
  users: StoredStaticUser[];
  schedule: ShiftSlot[];
  guidelines: GuidelineSection[];
  directory: StaticSupportDirectoryState;
  certificateApprovals: CertificateVerificationRecord[];
  notifications: ShiftNotification[];
  chatMessages?: CommunityChatMessage[];
  volunteerLeadGrants?: StoredStaticLeadGrant[];
  migratedLeadGrantsToDirectory?: boolean;
  freshLeaderResetV1?: boolean;
  migratedOnlineTasksBoardV1?: boolean;
  claimedLeadCodeHash: string | null;
  claimedResetCodeHash: string | null;
  adminMismatchAttempts?: Record<string, number>;
}

const ADMIN_CODE_SHA256 =
  '3df1f5590f355470abe3da3ade88e1ca9bc2b24c24de1ebcf347a9ae2edfedd8';
const MAIN_ADMIN_CODE_SHA256 =
  'f8b0aca191af133e22752630bfd41e105049723d9ea053af32e16dc25287e8b3';

class StaticApiError extends Error {
  code?: string;
  needsLeadSetup?: boolean;

  constructor(
    message: string,
    options?: { code?: string; needsLeadSetup?: boolean },
  ) {
    super(message);
    this.code = options?.code;
    this.needsLeadSetup = options?.needsLeadSetup;
  }
}

function makeId(prefix = ''): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}${Math.random().toString(36).slice(2, 10)}`;
}

function normalizePhone(raw: string): string {
  return normalizePhoneDisplay(raw);
}

function phoneLookupKey(raw: string): string {
  return normalizePhoneKey(raw);
}

function normalizeNameKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function sha256FallbackHex(ascii: string): string {
  const bytes = new TextEncoder().encode(ascii);
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << (24 - (i % 4) * 8));
  }
  const bitLen = bytes.length * 8;
  words[bytes.length >> 2] =
    (words[bytes.length >> 2] || 0) | (0x80 << (24 - (bytes.length % 4) * 8));
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 4;
  while (words.length < paddedLen) words.push(0);
  words[paddedLen - 1] = bitLen;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ];
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < words.length; i += 16) {
    const W = words.slice(i, i + 16);
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
      const s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256FallbackHex(input);
}

async function verifyAdminAccessCode(
  inputCode?: string,
): Promise<'main_admin' | 'admin' | null> {
  if (typeof inputCode !== 'string' || !inputCode.trim()) return null;
  const hash = await sha256Hex(inputCode.trim());
  if (hash === MAIN_ADMIN_CODE_SHA256) return 'main_admin';
  if (hash === ADMIN_CODE_SHA256) return 'admin';
  return null;
}

function isMainAdminUser(user?: StoredStaticUser | null): boolean {
  if (!user) return false;
  return Boolean(
    user.isMainAdmin ||
      user.email?.toLowerCase() === ADMIN_EMAIL ||
      phoneLookupKey(user.phone) === '02098007890',
  );
}

async function hashSecret(secret: string): Promise<string> {
  const salt = makeId();
  const digest = await sha256Hex(`${salt}:${secret}`);
  return `${salt}:${digest}`;
}

async function verifySecret(secret: string, stored: string): Promise<boolean> {
  const idx = stored.indexOf(':');
  if (idx === -1) return false;
  const salt = stored.slice(0, idx);
  const expected = stored.slice(idx + 1);
  const actual = await sha256Hex(`${salt}:${secret}`);
  return actual === expected;
}

function createInitialState(): StaticStoreState {
  return {
    users: [],
    schedule: buildInitialSchedule(),
    guidelines: JSON.parse(JSON.stringify(GUIDELINE_SECTIONS)) as GuidelineSection[],
    directory: {
      leaders: [] as LeaderContact[],
      hospitalContact: { ...HOSPITAL_CONTACT },
      whatsappInviteUrl: WHATSAPP_GROUP_INVITE_URL,
    },
    certificateApprovals: [],
    notifications: [],
    volunteerLeadGrants: [],
    migratedLeadGrantsToDirectory: true,
    freshLeaderResetV1: true,
    migratedOnlineTasksBoardV1: true,
    claimedLeadCodeHash: null,
    claimedResetCodeHash: null,
    adminMismatchAttempts: {},
  };
}

function loadStore(): StaticStoreState {
  const fallback = createInitialState();
  try {
    const raw = window.localStorage.getItem(STATIC_STORE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StaticStoreState>;
    const loadedSchedule =
      Array.isArray(parsed.schedule) && parsed.schedule.length > 0
        ? parsed.schedule
        : fallback.schedule;
    const legacyRegIds = new Set([
      'reg-2027-01-10-regdesk',
      'reg-2027-01-10-compdesk',
      'reg-2027-01-10-discharged',
      'reg-2027-01-10-nurses',
      'reg-2027-01-10-exam',
    ]);
    const hasUpdatedReg = loadedSchedule.some(
      (s) => s.id === 'reg-2027-01-10-briefing',
    );
    const baseSchedule = hasUpdatedReg
      ? loadedSchedule
      : [
          ...loadedSchedule.filter(
            (s) =>
              !legacyRegIds.has(s.id) ||
              (Array.isArray(s.participants) && s.participants.length > 0),
          ),
          ...fallback.schedule.filter(
            (s) => s.category === 'registration' && s.date === '2027-01-10',
          ),
        ];

    const schedule = baseSchedule
      .map((s) =>
        s.category === 'activity' &&
        s.period === 'Morning' &&
        (s.timeRange === '08:30 - 11:30' || s.startTime === '08:30')
          ? { ...s, timeRange: '09:30 - 11:30', startTime: '09:30' }
          : s,
      )
      .sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
      );

    const loadedStore: StaticStoreState = {
      users: Array.isArray(parsed.users) ? parsed.users : fallback.users,
      schedule,
      guidelines:
        Array.isArray(parsed.guidelines) && parsed.guidelines.length > 0
          ? parsed.guidelines
          : fallback.guidelines,
      directory:
        parsed.directory && typeof parsed.directory === 'object'
          ? parsed.directory
          : fallback.directory,
      certificateApprovals: Array.isArray(parsed.certificateApprovals)
        ? parsed.certificateApprovals
        : [],
      notifications: Array.isArray(parsed.notifications)
        ? parsed.notifications.slice(0, 300)
        : [],
      volunteerLeadGrants: Array.isArray(parsed.volunteerLeadGrants)
        ? parsed.volunteerLeadGrants.filter(
            (g): g is StoredStaticLeadGrant =>
              Boolean(g && g.id && g.fullName && g.phone && g.codeHash),
          )
        : [],
      migratedLeadGrantsToDirectory: Boolean(parsed.migratedLeadGrantsToDirectory),
      freshLeaderResetV1: Boolean(parsed.freshLeaderResetV1),
      migratedOnlineTasksBoardV1: Boolean(parsed.migratedOnlineTasksBoardV1),
      claimedLeadCodeHash:
        typeof parsed.claimedLeadCodeHash === 'string'
          ? parsed.claimedLeadCodeHash
          : null,
      claimedResetCodeHash:
        typeof parsed.claimedResetCodeHash === 'string'
          ? parsed.claimedResetCodeHash
          : null,
      adminMismatchAttempts:
        parsed.adminMismatchAttempts &&
        typeof parsed.adminMismatchAttempts === 'object'
          ? parsed.adminMismatchAttempts
          : {},
    };

    if (!loadedStore.freshLeaderResetV1) {
      // Fresh Start: wipe all pre-existing Volunteer Leader accounts, saved leader sessions,
      // grants, directory cards, shift leader assignments, and leader certificate records.
      const removedLeadIds = new Set(
        loadedStore.users
          .filter((u) => u.preferredRole === 'Volunteer Lead')
          .map((u) => u.id),
      );
      loadedStore.users = loadedStore.users.filter(
        (u) => u.preferredRole !== 'Volunteer Lead',
      );
      loadedStore.volunteerLeadGrants = [];
      loadedStore.directory = {
        ...loadedStore.directory,
        leaders: [],
      };
      loadedStore.claimedLeadCodeHash = null;
      loadedStore.schedule = loadedStore.schedule.map((s) => ({
        ...s,
        leaders: [],
        participants: Array.isArray(s.participants)
          ? s.participants.filter((p) => p.role !== 'Volunteer Lead')
          : [],
      }));
      loadedStore.certificateApprovals = loadedStore.certificateApprovals.filter(
        (rec) => rec.certificateType !== 'volunteer_leader',
      );
      loadedStore.notifications = loadedStore.notifications.filter(
        (n) =>
          n.volunteerRole !== 'Volunteer Lead' &&
          n.actorRole !== 'Volunteer Lead',
      );
      if (removedLeadIds.size > 0) {
        try {
          const savedToken = window.localStorage.getItem(STATIC_SESSION_KEY) || '';
          if (savedToken.startsWith('static:')) {
            const rawSession = savedToken.slice('static:'.length).split(':')[0];
            if (removedLeadIds.has(rawSession)) {
              window.localStorage.removeItem(STATIC_SESSION_KEY);
            }
          }
        } catch {
          // ignore storage errors
        }
      }
      loadedStore.freshLeaderResetV1 = true;
      loadedStore.migratedLeadGrantsToDirectory = true;
      saveStore(loadedStore);
    } else {
      const syncedBefore = JSON.stringify(loadedStore.directory.leaders || []);
      if (loadedStore.users.length > 0 && (loadedStore.directory.leaders || []).length === 0) {
        rebuildDirectoryLeadersFromUsers(loadedStore);
      } else {
        // Deduplicate existing directory leaders by normalized phone without wiping cloud-hydrated leaders
        loadedStore.directory.leaders = dedupeStaticLeaderContacts(
          loadedStore.directory.leaders || [],
        );
      }
      loadedStore.migratedLeadGrantsToDirectory = true;
      if (JSON.stringify(loadedStore.directory.leaders || []) !== syncedBefore) {
        saveStore(loadedStore);
      }
    }

    const onlineMigration = migrateOnlineTasksSchedule(loadedStore.schedule, {
      ensureAllCanonical: !loadedStore.migratedOnlineTasksBoardV1,
    });
    if (onlineMigration.changed || !loadedStore.migratedOnlineTasksBoardV1) {
      loadedStore.schedule = onlineMigration.shifts;
      loadedStore.migratedOnlineTasksBoardV1 = true;
      saveStore(loadedStore);
    }

    return loadedStore;
  } catch {
    return fallback;
  }
}

function saveStore(store: StaticStoreState): void {
  try {
    window.localStorage.setItem(STATIC_STORE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

function getStoredSessionMeta(
  tokenOverride?: string | null,
): { userId: string; isGoogleMainAdminSession: boolean } | null {
  try {
    const token =
      tokenOverride || window.localStorage.getItem(STATIC_SESSION_KEY) || '';
    if (token.startsWith('static-google:')) {
      const userId = token.slice('static-google:'.length);
      return userId ? { userId, isGoogleMainAdminSession: true } : null;
    }
    if (token.startsWith('static:')) {
      const userId = token.slice('static:'.length);
      return userId ? { userId, isGoogleMainAdminSession: false } : null;
    }
    return null;
  } catch {
    return null;
  }
}

function getStoredSessionUserId(tokenOverride?: string | null): string | null {
  return getStoredSessionMeta(tokenOverride)?.userId || null;
}

function saveStaticSessionToken(
  userId: string | null,
  isGoogleMainAdminSession = false,
): string | null {
  if (!userId) {
    try {
      window.localStorage.removeItem(STATIC_SESSION_KEY);
    } catch {
      // ignore
    }
    return null;
  }
  const token = isGoogleMainAdminSession
    ? `static-google:${userId}`
    : `static:${userId}`;
  try {
    window.localStorage.setItem(STATIC_SESSION_KEY, token);
  } catch {
    // ignore
  }
  return token;
}

function sanitizeUser(
  user: StoredStaticUser,
  googleAuthVerified = false,
): VolunteerUser {
  const { passwordHash: _ignored, ...safe } = user;
  return {
    ...safe,
    ...(googleAuthVerified ? { googleAuthVerified: true } : {}),
  };
}

function normalizeSpokenLanguages(raw: unknown): SpokenLanguages {
  return raw === 'LA' || raw === 'EN' || raw === 'LA+EN' ? raw : 'LA+EN';
}

function sanitizeLeadGrant(
  store: StaticStoreState,
  grant: StoredStaticLeadGrant,
): VolunteerLeadGrant {
  const pKey = phoneLookupKey(grant.phone);
  const registered = store.users.find((u) => phoneLookupKey(u.phone) === pKey);
  return {
    id: grant.id,
    fullName: grant.fullName,
    phone: grant.phone,
    languages: normalizeSpokenLanguages(grant.languages || registered?.languages),
    accessCode: grant.accessCode,
    createdBy: grant.createdBy,
    createdAt: grant.createdAt,
    updatedAt: grant.updatedAt,
    registeredUserId: registered?.id,
  };
}

function isRegisteredVolunteerLeaderRole(role?: string | null): boolean {
  const norm = String(role || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return norm === 'volunteer lead' || norm === 'volunteer leader';
}

function dedupeStaticLeaderContacts(leaders: LeaderContact[]): LeaderContact[] {
  const seen = new Map<string, LeaderContact>();
  for (const lead of leaders) {
    if (!lead || !String(lead.name || '').trim()) continue;
    const cleanPhone = normalizePhone(lead.phone || '');
    const pKey = phoneLookupKey(cleanPhone);
    const key = pKey.length >= 7 ? `ph:${pKey}` : `name:${lead.name.trim().toLowerCase()}`;
    if (!seen.has(key)) {
      seen.set(key, {
        ...lead,
        name: lead.name.trim(),
        nickname: lead.nickname?.trim() || undefined,
        phone: cleanPhone,
        languages: normalizeSpokenLanguages(lead.languages),
        roleTitleEn: 'Volunteer Lead',
        roleTitleLo: lead.roleTitleLo || 'ຜູ້ນຳອາສາສະໝັກ',
      });
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function rebuildDirectoryLeadersFromUsers(
  store: StaticStoreState,
): LeaderContact[] {
  const dedupedByPhone = new Map<
    string,
    { contact: LeaderContact; ts: string }
  >();

  for (const user of store.users || []) {
    if (!isRegisteredVolunteerLeaderRole(user.preferredRole)) continue;
    const cleanName = String(user.fullName || '').trim();
    if (!cleanName) continue;
    const cleanPhone = normalizePhone(user.phone || '');
    const pKey = phoneLookupKey(cleanPhone);
    const dedupeKey = pKey.length >= 7 ? `ph:${pKey}` : `id:${user.id}`;
    const ts = user.lastLoginAt || user.createdAt || '';
    const existing = dedupedByPhone.get(dedupeKey);
    if (!existing || ts >= existing.ts) {
      dedupedByPhone.set(dedupeKey, {
        ts,
        contact: {
          name: cleanName,
          nickname: user.nickname?.trim() || undefined,
          roleTitleEn: 'Volunteer Lead',
          roleTitleLo: 'ຜູ້ນຳອາສາສະໝັກ',
          phone: cleanPhone,
          languages: normalizeSpokenLanguages(user.languages),
        },
      });
    }
  }

  const nextLeaders = Array.from(dedupedByPhone.values())
    .map((entry) => entry.contact)
    .sort((a, b) => a.name.localeCompare(b.name));

  store.directory.leaders = nextLeaders;
  return nextLeaders;
}

function upsertUserIntoDirectoryLeaders(
  store: StaticStoreState,
  user: StoredStaticUser,
  previousPhone?: string,
  previousFullName?: string,
): LeaderContact[] {
  const cleanPhone = normalizePhone(user.phone || '');
  const pKey = phoneLookupKey(cleanPhone);
  const prevPKey = previousPhone ? phoneLookupKey(previousPhone) : '';
  const prevNameLower = (previousFullName || '').trim().toLowerCase();
  const curNameLower = (user.fullName || '').trim().toLowerCase();

  const filtered = (store.directory.leaders || []).filter((leader) => {
    const lKey = phoneLookupKey(leader.phone || '');
    const lName = (leader.name || '').trim().toLowerCase();
    if (pKey.length >= 7 && lKey === pKey) return false;
    if (prevPKey.length >= 7 && lKey === prevPKey) return false;
    if (prevNameLower && lName === prevNameLower && (!lKey || lKey === prevPKey || lKey === pKey)) {
      return false;
    }
    if (curNameLower && lName === curNameLower && lKey === pKey) return false;
    return true;
  });

  if (isRegisteredVolunteerLeaderRole(user.preferredRole) && user.fullName.trim()) {
    filtered.push({
      name: user.fullName.trim(),
      nickname: user.nickname?.trim() || undefined,
      roleTitleEn: 'Volunteer Lead',
      roleTitleLo: 'ຜູ້ນຳອາສາສະໝັກ',
      phone: cleanPhone,
      languages: normalizeSpokenLanguages(user.languages),
    });
  }

  store.directory.leaders = dedupeStaticLeaderContacts(filtered);
  return store.directory.leaders;
}

function syncLeadGrantToDirectory(
  store: StaticStoreState,
  entry: {
    fullName: string;
    nickname?: string;
    phone: string;
    languages?: SpokenLanguages;
    previousFullName?: string;
    previousPhone?: string;
  },
): boolean {
  const cleanPhone = normalizePhone(entry.phone);
  const pKey = phoneLookupKey(cleanPhone);
  const prevPKey = entry.previousPhone ? phoneLookupKey(entry.previousPhone) : '';
  const grants = store.volunteerLeadGrants || [];
  const grant = grants.find(
    (g) =>
      (pKey.length >= 7 && phoneLookupKey(g.phone) === pKey) ||
      (prevPKey.length >= 7 && phoneLookupKey(g.phone) === prevPKey),
  );
  if (grant) {
    if (entry.fullName.trim().length >= 2) {
      grant.fullName = entry.fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
    }
    if (pKey.length >= 7) {
      grant.phone = cleanPhone;
    }
    if (entry.languages) {
      grant.languages = normalizeSpokenLanguages(entry.languages);
    }
  }
  return true;
}

function removeLeadGrantFromDirectory(
  store: StaticStoreState,
  _grant: { fullName: string; phone: string },
): boolean {
  rebuildDirectoryLeadersFromUsers(store);
  return true;
}

function findLeadGrantForApplicant(
  store: StaticStoreState,
  fullName: string,
  phone: string,
): StoredStaticLeadGrant | undefined {
  const nameKey = normalizeNameKey(fullName);
  const pKey = phoneLookupKey(phone);
  if (!nameKey || pKey.length < 7) return undefined;
  return (store.volunteerLeadGrants || []).find(
    (g) => normalizeNameKey(g.fullName) === nameKey && phoneLookupKey(g.phone) === pKey,
  );
}

async function verifyIndividualLeadGrant(
  store: StaticStoreState,
  fullName: string,
  phone: string,
  inputCode?: string,
): Promise<StoredStaticLeadGrant | null> {
  if (typeof inputCode !== 'string' || !inputCode.trim()) return null;
  const grant = findLeadGrantForApplicant(store, fullName, phone);
  if (!grant) return null;
  return (await verifySecret(inputCode.trim(), grant.codeHash)) ? grant : null;
}

function getCurrentUserFromStore(
  store: StaticStoreState,
  tokenOverride?: string | null,
): StoredStaticUser | null {
  const userId = getStoredSessionUserId(tokenOverride);
  if (!userId) return null;
  return store.users.find((u) => u.id === userId) || null;
}

function requireAuthUser(
  store: StaticStoreState,
  tokenOverride?: string | null,
): StoredStaticUser {
  const user = getCurrentUserFromStore(store, tokenOverride);
  if (!user) {
    throw new StaticApiError('Authentication required. Please sign in.');
  }
  return user;
}

function requireLeadOrAdminUser(
  store: StaticStoreState,
  tokenOverride?: string | null,
): StoredStaticUser {
  const user = requireAuthUser(store, tokenOverride);
  if (!isLeadOrAdminRole(user.preferredRole)) {
    throw new StaticApiError(
      'Admin or Volunteer Lead permissions required for this action.',
    );
  }
  return user;
}

function requireAdminUser(
  store: StaticStoreState,
  tokenOverride?: string | null,
): StoredStaticUser {
  const user = requireAuthUser(store, tokenOverride);
  if (user.preferredRole !== 'Admin') {
    throw new StaticApiError('Admin permissions required for this action.');
  }
  return user;
}

function isViewerInSameShiftStatic(
  shift: ShiftSlot,
  viewer?: StoredStaticUser | null,
): boolean {
  if (!viewer) return false;
  const viewerNameNorm = viewer.fullName.trim().toLowerCase();
  const viewerNickNorm = (viewer.nickname || '').trim().toLowerCase();
  const viewerPhoneKey = phoneLookupKey(viewer.phone);

  if (
    shift.leaders.some((leader) => {
      const l = leader.trim().toLowerCase();
      return (
        (viewerNameNorm && l === viewerNameNorm) ||
        (viewerNickNorm && l === viewerNickNorm)
      );
    })
  ) {
    return true;
  }

  return shift.participants.some((p) => {
    if (p.volunteerId && p.volunteerId === viewer.id) return true;
    const pPhoneKey = phoneLookupKey(p.phone);
    if (viewerPhoneKey.length >= 7 && pPhoneKey === viewerPhoneKey) return true;
    if (
      p.phone &&
      (p.phone.includes('•') || p.phone.includes('*')) &&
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

function sanitizeScheduleForViewer(
  shifts: ShiftSlot[],
  viewer?: StoredStaticUser | null,
): ShiftSlot[] {
  const isAdminViewer = viewer?.preferredRole === 'Admin';
  const isVolunteerLeadViewer = viewer?.preferredRole === 'Volunteer Lead';
  const viewerPhoneKey = viewer ? phoneLookupKey(viewer.phone) : '';

  return shifts.map((shift) => {
    const isSameShiftLead =
      isVolunteerLeadViewer && isViewerInSameShiftStatic(shift, viewer);

    return {
      ...shift,
      participants: shift.participants.map((p) => {
        const isSelf =
          Boolean(viewer) &&
          ((p.volunteerId && p.volunteerId === viewer!.id) ||
            (viewerPhoneKey.length >= 7 &&
              phoneLookupKey(p.phone) === viewerPhoneKey));
        const revealFull = Boolean(isAdminViewer || isSameShiftLead || isSelf);
        return {
          ...p,
          phone: maskPhoneNumber(p.phone, revealFull),
          email: revealFull ? p.email : undefined,
        };
      }),
    };
  });
}

function collectParticipantTargets(
  store: StaticStoreState,
  participants: ShiftParticipant[],
): {
  targetUserIds: string[];
  targetUserPhones: string[];
  targetUserNames: string[];
} {
  const userIds = new Set<string>();
  const userPhones = new Set<string>();
  const userNames = new Set<string>();

  for (const p of participants) {
    if (p.volunteerId) userIds.add(p.volunteerId);
    const pKey = phoneLookupKey(p.phone);
    if (pKey.length >= 7) {
      userPhones.add(pKey);
      const matched = store.users.find((u) => phoneLookupKey(u.phone) === pKey);
      if (matched) userIds.add(matched.id);
    }
    const cleanLower = p.name.trim().toLowerCase();
    if (cleanLower) {
      userNames.add(cleanLower);
      for (const u of store.users) {
        if (u.fullName.trim().toLowerCase() === cleanLower) {
          userIds.add(u.id);
        }
      }
    }
  }

  return {
    targetUserIds: Array.from(userIds),
    targetUserPhones: Array.from(userPhones),
    targetUserNames: Array.from(userNames),
  };
}

function cascadeRemoveUsersFromStaticStore(
  store: StaticStoreState,
  targets: Array<{
    id?: string;
    fullName?: string;
    nickname?: string;
    phone?: string;
    email?: string;
  }>,
  keptAdmin: StoredStaticUser,
  wipeAllNonAdmin: boolean,
): void {
  const adminId = keptAdmin.id;
  const adminPhoneKey = phoneLookupKey(keptAdmin.phone || '');
  const adminEmailLower = (keptAdmin.email || '').trim().toLowerCase();
  const adminNameKeys = new Set<string>();
  const addNameVariants = (set: Set<string>, raw?: string) => {
    if (!raw || typeof raw !== 'string') return;
    const trimmed = raw.trim().toLowerCase();
    if (trimmed) set.add(trimmed);
    const normLead = normalizeLeaderName(raw).trim().toLowerCase();
    if (normLead) set.add(normLead);
  };
  addNameVariants(adminNameKeys, keptAdmin.fullName);
  addNameVariants(adminNameKeys, keptAdmin.nickname);

  const targetIds = new Set<string>();
  const targetPhoneKeys = new Set<string>();
  const targetEmails = new Set<string>();
  const targetNameKeys = new Set<string>();
  const targetNameToPhoneTail = new Map<string, string>();

  for (const t of targets) {
    if (t.id && t.id !== adminId) targetIds.add(t.id);
    const pKey = phoneLookupKey(t.phone || '');
    if (pKey.length >= 7 && pKey !== adminPhoneKey) {
      targetPhoneKeys.add(pKey);
    }
    const em = (t.email || '').trim().toLowerCase();
    if (em && em !== adminEmailLower && em !== ADMIN_EMAIL) {
      targetEmails.add(em);
    }
    const fullLower = (t.fullName || '').trim().toLowerCase();
    if (fullLower && !adminNameKeys.has(fullLower)) {
      targetNameKeys.add(fullLower);
      if (pKey.length >= 4) {
        targetNameToPhoneTail.set(fullLower, pKey.slice(-4));
      }
    }
    const leadNorm = normalizeLeaderName(t.fullName || '').trim().toLowerCase();
    if (leadNorm && !adminNameKeys.has(leadNorm)) {
      targetNameKeys.add(leadNorm);
    }
    const nickLower = (t.nickname || '').trim().toLowerCase();
    if (nickLower && !adminNameKeys.has(nickLower)) {
      targetNameKeys.add(nickLower);
    }
    const nickLeadNorm = normalizeLeaderName(t.nickname || '')
      .trim()
      .toLowerCase();
    if (nickLeadNorm && !adminNameKeys.has(nickLeadNorm)) {
      targetNameKeys.add(nickLeadNorm);
    }
  }

  const isProtectedAdminParticipant = (p: ShiftParticipant): boolean => {
    if (p.volunteerId && p.volunteerId === adminId) return true;
    const pKey = !String(p.phone || '').includes('•')
      ? phoneLookupKey(p.phone || '')
      : '';
    if (adminPhoneKey.length >= 7 && pKey === adminPhoneKey) return true;
    const pEmail = (p.email || '').trim().toLowerCase();
    if (pEmail && (pEmail === adminEmailLower || pEmail === ADMIN_EMAIL)) {
      return true;
    }
    const pName = (p.name || '').trim().toLowerCase();
    if (pName && adminNameKeys.has(pName)) return true;
    return false;
  };

  const matchesTargetParticipant = (p: ShiftParticipant): boolean => {
    if (isProtectedAdminParticipant(p)) return false;
    if (wipeAllNonAdmin) return true;
    if (p.volunteerId && targetIds.has(p.volunteerId)) return true;
    const rawPhone = String(p.phone || '');
    if (!rawPhone.includes('•')) {
      const pKey = phoneLookupKey(rawPhone);
      if (pKey.length >= 7 && targetPhoneKeys.has(pKey)) return true;
    }
    const pEmail = (p.email || '').trim().toLowerCase();
    if (pEmail && !pEmail.includes('*') && targetEmails.has(pEmail)) {
      return true;
    }
    const pName = (p.name || '').trim().toLowerCase();
    if (pName && targetNameKeys.has(pName)) {
      const expectedTail = targetNameToPhoneTail.get(pName);
      const pTail = rawPhone.replace(/\D/g, '').slice(-4);
      if (!expectedTail || !pTail || expectedTail === pTail) {
        return true;
      }
    }
    return false;
  };

  const deletedDirLeaderNames = new Set<string>();
  for (const leader of store.directory.leaders || []) {
    const lPhoneKey = phoneLookupKey(leader.phone || '');
    const lNameLower = (leader.name || '').trim().toLowerCase();
    const lLeadNorm = normalizeLeaderName(leader.name || '')
      .trim()
      .toLowerCase();
    if (
      wipeAllNonAdmin ||
      (lPhoneKey.length >= 7 && targetPhoneKeys.has(lPhoneKey)) ||
      (lNameLower && targetNameKeys.has(lNameLower)) ||
      (lLeadNorm && targetNameKeys.has(lLeadNorm))
    ) {
      if (lNameLower && !adminNameKeys.has(lNameLower)) {
        deletedDirLeaderNames.add(lNameLower);
      }
      if (lLeadNorm && !adminNameKeys.has(lLeadNorm)) {
        deletedDirLeaderNames.add(lLeadNorm);
      }
    }
  }

  const matchesTargetLeaderName = (leaderName: string): boolean => {
    const rawLower = (leaderName || '').trim().toLowerCase();
    const normLower = normalizeLeaderName(leaderName || '')
      .trim()
      .toLowerCase();
    if (
      (rawLower && adminNameKeys.has(rawLower)) ||
      (normLower && adminNameKeys.has(normLower))
    ) {
      return false;
    }
    if (wipeAllNonAdmin) return true;
    return Boolean(
      (rawLower &&
        (targetNameKeys.has(rawLower) ||
          deletedDirLeaderNames.has(rawLower))) ||
        (normLower &&
          (targetNameKeys.has(normLower) ||
            deletedDirLeaderNames.has(normLower))),
    );
  };

  // 1. Shifts (participants + leaders)
  store.schedule = (store.schedule || []).map((shift) => {
    const nextParticipants = shift.participants.filter(
      (p) => !matchesTargetParticipant(p),
    );
    const nextLeaders = (shift.leaders || []).filter(
      (l) => !matchesTargetLeaderName(l),
    );
    if (
      nextParticipants.length === shift.participants.length &&
      nextLeaders.length === (shift.leaders || []).length
    ) {
      return shift;
    }
    return {
      ...shift,
      participants: nextParticipants,
      leaders: nextLeaders,
    };
  });

  // 2. Volunteer Leader grants
  store.volunteerLeadGrants = (store.volunteerLeadGrants || []).filter((g) => {
    if (wipeAllNonAdmin) return false;
    const gPhoneKey = phoneLookupKey(g.phone || '');
    const gNameLower = (g.fullName || '').trim().toLowerCase();
    const gLeadNorm = normalizeLeaderName(g.fullName || '')
      .trim()
      .toLowerCase();
    if (gPhoneKey.length >= 7 && targetPhoneKeys.has(gPhoneKey)) return false;
    if (gNameLower && targetNameKeys.has(gNameLower)) return false;
    if (gLeadNorm && targetNameKeys.has(gLeadNorm)) return false;
    return true;
  });

  // 3. Direct Contact to Volunteer Leaders
  store.directory = {
    ...store.directory,
    leaders: (store.directory.leaders || []).filter((leader) => {
      if (wipeAllNonAdmin) return false;
      const lPhoneKey = phoneLookupKey(leader.phone || '');
      const lNameLower = (leader.name || '').trim().toLowerCase();
      const lLeadNorm = normalizeLeaderName(leader.name || '')
        .trim()
        .toLowerCase();
      if (lPhoneKey.length >= 7 && targetPhoneKeys.has(lPhoneKey)) return false;
      if (lNameLower && targetNameKeys.has(lNameLower)) return false;
      if (lLeadNorm && targetNameKeys.has(lLeadNorm)) return false;
      return true;
    }),
  };

  // 4. Certificate & Verification records
  store.certificateApprovals = (store.certificateApprovals || []).filter(
    (rec) => {
      const recNameLower = (rec.fullName || '').trim().toLowerCase();
      const recLeadNorm = normalizeLeaderName(rec.fullName || '')
        .trim()
        .toLowerCase();
      const recKeyLower = (rec.key || '').trim().toLowerCase();
      const isAdminCert =
        (recNameLower && adminNameKeys.has(recNameLower)) ||
        (adminPhoneKey.length >= 7 && recKeyLower.includes(adminPhoneKey));
      if (isAdminCert) return true;
      if (wipeAllNonAdmin) return false;
      if (
        (recNameLower && targetNameKeys.has(recNameLower)) ||
        (recLeadNorm && targetNameKeys.has(recLeadNorm))
      ) {
        return false;
      }
      for (const pKey of targetPhoneKeys) {
        if (pKey.length >= 7 && recKeyLower.includes(pKey)) return false;
      }
      return true;
    },
  );

  // 5. Notifications
  store.notifications = (store.notifications || [])
    .filter((n) => {
      const nPhoneKey = phoneLookupKey(n.volunteerPhone || '');
      const nNameLower = (n.volunteerName || '').trim().toLowerCase();
      const isAdminOwnNotif =
        (adminPhoneKey.length >= 7 && nPhoneKey === adminPhoneKey) ||
        (nNameLower && adminNameKeys.has(nNameLower)) ||
        n.action === 'admin_security_alert';
      if (wipeAllNonAdmin) return isAdminOwnNotif;
      if (nPhoneKey.length >= 7 && targetPhoneKeys.has(nPhoneKey)) return false;
      if (nNameLower && targetNameKeys.has(nNameLower)) return false;
      if (
        Array.isArray(n.targetUserIds) &&
        n.targetUserIds.length > 0 &&
        n.targetUserIds.every((uid) => targetIds.has(uid))
      ) {
        return false;
      }
      return true;
    })
    .map((n) => ({
      ...n,
      shiftLeaders: (n.shiftLeaders || []).filter(
        (l) => !matchesTargetLeaderName(l),
      ),
      targetUserIds: n.targetUserIds?.filter((uid) => !targetIds.has(uid)),
      targetUserPhones: n.targetUserPhones?.filter(
        (p) => !targetPhoneKeys.has(p),
      ),
      targetUserNames: n.targetUserNames?.filter(
        (nm) => !targetNameKeys.has(nm.trim().toLowerCase()),
      ),
      readByUserIds: (n.readByUserIds || []).filter(
        (uid) => !targetIds.has(uid),
      ),
    }));
}

const DEDUP_SHIFT_ACTIONS = new Set<ShiftNotificationAction>([
  'joined',
  'canceled',
  'cancel_requested',
  'completion_confirmed',
  'completion_verified',
]);
const DEDUP_WINDOW_MS = 10 * 60 * 1000;

function getNotificationDedupKey(n: {
  action: ShiftNotificationAction;
  shiftId: string;
  volunteerPhone?: string;
  volunteerName?: string;
  targetUserIds?: string[];
  actorName?: string;
}): string {
  const phoneKey = n.volunteerPhone ? phoneLookupKey(n.volunteerPhone) : '';
  const identity =
    phoneKey.length >= 7
      ? `ph:${phoneKey}`
      : (n.targetUserIds && n.targetUserIds[0]) ||
        `nm:${(n.volunteerName || n.actorName || '').trim().toLowerCase()}`;
  return `${n.action}::${n.shiftId}::${identity}`;
}

function recordShiftNotification(
  store: StaticStoreState,
  action: ShiftNotificationAction,
  shift: ShiftSlot,
  participant: ShiftParticipant,
  pendingAdminApproval = false,
  options?: {
    summary?: string;
    actor?: StoredStaticUser | null;
    targetParticipants?: ShiftParticipant[];
    targetTab?: 'schedule' | 'account';
    markReadForActor?: boolean;
    notifyShiftTeammates?: boolean;
  },
): ShiftNotification {
  const baseTargets = options?.targetParticipants ?? [participant];
  const combinedTargets =
    TEAMMATE_BROADCAST_ACTIONS.has(action) &&
    options?.notifyShiftTeammates !== false
      ? [...baseTargets, ...shift.participants]
      : baseTargets;
  const targets = collectParticipantTargets(store, combinedTargets);
  const readByUserIds =
    options?.markReadForActor && options.actor ? [options.actor.id] : [];

  const displayName = participant.nickname?.trim() || participant.name;
  const nowMs = Date.now();
  const dedupKey = getNotificationDedupKey({
    action,
    shiftId: shift.id,
    volunteerPhone: participant.phone,
    volunteerName: displayName,
    targetUserIds: participant.volunteerId ? [participant.volunteerId] : targets.targetUserIds,
  });

  if (DEDUP_SHIFT_ACTIONS.has(action)) {
    const existingDup = store.notifications.find((n) => {
      if (n.action !== action || n.shiftId !== shift.id) return false;
      const ageMs = Math.abs(nowMs - new Date(n.createdAt).getTime());
      if (Number.isFinite(ageMs) && ageMs > DEDUP_WINDOW_MS) return false;
      return getNotificationDedupKey(n) === dedupKey;
    });
    if (existingDup) {
      return existingDup;
    }
  }

  const notif: ShiftNotification = {
    id: makeId('notif-'),
    action,
    shiftId: shift.id,
    shiftDate: shift.date,
    shiftTimeRange: shift.timeRange,
    shiftActivities: [...shift.activities],
    shiftLeaders: shift.leaders.map((l) => normalizeLeaderName(l)).filter(Boolean),
    volunteerName: displayName,
    volunteerPhone: participant.phone,
    volunteerRole: participant.role,
    participationMode: participant.participationMode,
    pendingAdminApproval: action === 'joined' ? pendingAdminApproval : undefined,
    summary: options?.summary,
    actorName: options?.actor
      ? options.actor.nickname?.trim() || options.actor.fullName
      : undefined,
    actorRole: options?.actor?.preferredRole,
    targetUserIds: targets.targetUserIds,
    targetUserPhones: targets.targetUserPhones,
    targetUserNames: targets.targetUserNames,
    targetTab: options?.targetTab,
    readByUserIds,
    createdAt: new Date(nowMs).toISOString(),
  };
  store.notifications = [notif, ...store.notifications].slice(0, 300);
  return notif;
}

function recordCustomNotification(
  store: StaticStoreState,
  params: {
    action: ShiftNotificationAction;
    shift?: Pick<
      ShiftSlot,
      'id' | 'date' | 'timeRange' | 'activities' | 'leaders' | 'participants'
    >;
    volunteerName: string;
    volunteerPhone?: string;
    volunteerRole?: VolunteerRole;
    summary: string;
    actor?: StoredStaticUser | null;
    targetParticipants?: ShiftParticipant[];
    targetTab?: 'schedule' | 'account';
    shiftLeaders?: string[];
    markReadForActor?: boolean;
  },
): ShiftNotification {
  const effectiveParticipants =
    params.targetParticipants ??
    (params.shift && TEAMMATE_BROADCAST_ACTIONS.has(params.action)
      ? params.shift.participants
      : undefined);
  const targets = effectiveParticipants
    ? collectParticipantTargets(store, effectiveParticipants)
    : {
        targetUserIds: store.users
          .filter(
            (u) =>
              u.fullName.trim().toLowerCase() ===
              params.volunteerName.trim().toLowerCase(),
          )
          .map((u) => u.id),
        targetUserPhones:
          params.volunteerPhone && phoneLookupKey(params.volunteerPhone).length >= 7
            ? [phoneLookupKey(params.volunteerPhone)]
            : [],
        targetUserNames: params.volunteerName.trim()
          ? [params.volunteerName.trim().toLowerCase()]
          : [],
      };
  const readByUserIds =
    params.markReadForActor && params.actor ? [params.actor.id] : [];

  const resolvedLeaders =
    params.shiftLeaders && params.shiftLeaders.length > 0
      ? params.shiftLeaders.map((l) => normalizeLeaderName(l)).filter(Boolean)
      : params.shift?.leaders
        ? params.shift.leaders.map((l) => normalizeLeaderName(l)).filter(Boolean)
        : [];

  const notif: ShiftNotification = {
    id: makeId('notif-'),
    action: params.action,
    shiftId: params.shift?.id || 'general',
    shiftDate: params.shift?.date || new Date().toISOString().slice(0, 10),
    shiftTimeRange: params.shift?.timeRange || 'Project Certificate',
    shiftActivities: params.shift?.activities
      ? [...params.shift.activities]
      : ['Certificate & Volunteer Record'],
    shiftLeaders: resolvedLeaders,
    volunteerName: params.volunteerName,
    volunteerPhone: params.volunteerPhone || '—',
    volunteerRole: params.volunteerRole || 'Volunteer',
    summary: params.summary,
    actorName: params.actor?.fullName,
    actorRole: params.actor?.preferredRole,
    targetUserIds: targets.targetUserIds,
    targetUserPhones: targets.targetUserPhones,
    targetUserNames: targets.targetUserNames,
    targetTab: params.targetTab,
    readByUserIds,
    createdAt: new Date().toISOString(),
  };
  store.notifications = [notif, ...store.notifications].slice(0, 300);
  return notif;
}

function syncAutomatedNotifications(store: StaticStoreState): boolean {
  const generated = evaluateAutomatedNotifications({
    shifts: store.schedule,
    existingNotifications: store.notifications,
    certificateRecords: store.certificateApprovals || [],
    resolveTargets: (participants) =>
      collectParticipantTargets(store, participants),
    normalizeLeader: normalizeLeaderName,
  });
  if (generated.length > 0) {
    store.notifications = [...generated, ...store.notifications].slice(0, 300);
    return true;
  }
  return false;
}

function isUserTargetedByNotification(
  store: StaticStoreState,
  user: StoredStaticUser,
  notif: ShiftNotification,
): boolean {
  if (notif.action === 'admin_security_alert') {
    return isMainAdminUser(user);
  }
  if (notif.action === 'admin_post_project_approve_reminder') {
    return user.preferredRole === 'Admin';
  }
  const userPhoneKey = phoneLookupKey(user.phone);
  const userNameLower = user.fullName.trim().toLowerCase();
  const isDirect =
    Boolean(notif.targetUserIds?.includes(user.id)) ||
    (userPhoneKey.length >= 7 &&
      Boolean(notif.targetUserPhones?.includes(userPhoneKey))) ||
    (Boolean(userNameLower) &&
      Boolean(notif.targetUserNames?.includes(userNameLower))) ||
    (userPhoneKey.length >= 7 &&
      phoneLookupKey(notif.volunteerPhone) === userPhoneKey) ||
    (Boolean(userNameLower) &&
      notif.volunteerName.trim().toLowerCase() === userNameLower);

  if (notif.action === 'daily_completion_reminder') {
    return isDirect;
  }
  if (user.preferredRole === 'Admin') return true;

  if (user.preferredRole === 'Volunteer Lead') {
    const userNorm = normalizeLeaderName(user.fullName).toLowerCase();
    const userFirst = user.fullName.trim().split(/\s+/)[0]?.toLowerCase() || '';
    const isAssigned = notif.shiftLeaders.some((leaderName) => {
      const leadLower = normalizeLeaderName(leaderName).toLowerCase();
      if (leadLower === userNorm || (userFirst && leadLower === userFirst)) {
        return true;
      }
      const dir = store.directory.leaders.find(
        (l) => l.name.toLowerCase() === leadLower,
      );
      return Boolean(
        dir && userPhoneKey.length >= 7 && phoneLookupKey(dir.phone) === userPhoneKey,
      );
    });
    if (
      notif.action === 'lead_post_project_verify_reminder' ||
      notif.action === 'lead_daily_confirm_reminder'
    ) {
      return isAssigned;
    }
    return isAssigned || isDirect;
  }
  if (
    notif.action === 'lead_post_project_verify_reminder' ||
    notif.action === 'lead_daily_confirm_reminder'
  ) {
    return false;
  }
  return isDirect;
}

function getNotificationsForViewer(
  store: StaticStoreState,
  user: StoredStaticUser,
): { notifications: ShiftNotification[]; unreadCount: number } {
  const rawVisible = store.notifications.filter((n) =>
    isUserTargetedByNotification(store, user, n),
  );
  // Collapse any legacy duplicate join/cancel notifications within the same 10-min window
  const seenRecent = new Map<string, number>();
  const visible: ShiftNotification[] = [];
  for (const n of rawVisible) {
    if (DEDUP_SHIFT_ACTIONS.has(n.action)) {
      const key = getNotificationDedupKey(n);
      const ts = new Date(n.createdAt).getTime();
      const prevTs = seenRecent.get(key);
      if (
        prevTs !== undefined &&
        Number.isFinite(ts) &&
        Math.abs(prevTs - ts) <= DEDUP_WINDOW_MS
      ) {
        continue;
      }
      if (Number.isFinite(ts)) {
        seenRecent.set(key, ts);
      }
    }
    visible.push(n);
  }
  const unreadCount = visible.filter(
    (n) => !n.readByUserIds.includes(user.id),
  ).length;
  return { notifications: visible, unreadCount };
}

export const staticBackend = {
  hydrateFromCloud(payload: {
    shifts?: ShiftSlot[];
    guidelines?: GuidelineSection[];
    directory?: StaticSupportDirectoryState;
    certificateRecords?: CertificateVerificationRecord[];
  }): void {
    const store = loadStore();
    let changed = false;
    if (payload.shifts && payload.shifts.length > 0) {
      const prevByShiftId = new Map(store.schedule.map((s) => [s.id, s]));
      const usersById = new Map(store.users.map((u) => [u.id, u]));
      const isMasked = (val?: string) =>
        Boolean(val && (val.includes('•') || val.includes('*')));

      store.schedule = payload.shifts.map((incomingShift) => {
        const cloned = structuredClone(incomingShift);
        const prevShift = prevByShiftId.get(cloned.id);
        cloned.participants = cloned.participants.map((p) => {
          let resolvedPhone = p.phone;
          let resolvedEmail = p.email;

          if (isMasked(resolvedPhone) || isMasked(resolvedEmail) || !resolvedEmail) {
            const matchedPrev = prevShift?.participants.find(
              (prevP) =>
                prevP.id === p.id ||
                (p.volunteerId && prevP.volunteerId === p.volunteerId) ||
                (prevP.name.trim().toLowerCase() === p.name.trim().toLowerCase() &&
                  (!p.phone ||
                    prevP.phone.replace(/\D/g, '').slice(-4) ===
                      p.phone.replace(/\D/g, '').slice(-4))),
            );
            const matchedUser =
              (p.volunteerId ? usersById.get(p.volunteerId) : undefined) ||
              store.users.find(
                (u) =>
                  u.fullName.trim().toLowerCase() === p.name.trim().toLowerCase() &&
                  (!p.phone ||
                    u.phone.replace(/\D/g, '').slice(-4) ===
                      p.phone.replace(/\D/g, '').slice(-4)),
              );

            if (isMasked(resolvedPhone)) {
              if (matchedUser?.phone && !isMasked(matchedUser.phone)) {
                resolvedPhone = matchedUser.phone;
              } else if (matchedPrev?.phone && !isMasked(matchedPrev.phone)) {
                resolvedPhone = matchedPrev.phone;
              }
            }
            if (!resolvedEmail || isMasked(resolvedEmail)) {
              if (matchedUser?.email && !isMasked(matchedUser.email)) {
                resolvedEmail = matchedUser.email;
              } else if (matchedPrev?.email && !isMasked(matchedPrev.email)) {
                resolvedEmail = matchedPrev.email;
              }
            }
          }

          return {
            ...p,
            phone: resolvedPhone,
            email: resolvedEmail,
          };
        });
        return cloned;
      });
      changed = true;
    }
    if (payload.guidelines && payload.guidelines.length > 0) {
      store.guidelines = structuredClone(payload.guidelines);
      changed = true;
    }
    if (payload.directory) {
      store.directory = {
        ...store.directory,
        ...structuredClone(payload.directory),
        leaders: dedupeStaticLeaderContacts(payload.directory.leaders || []),
      };
      changed = true;
    }
    if (payload.certificateRecords && payload.certificateRecords.length > 0) {
      store.certificateApprovals = structuredClone(payload.certificateRecords);
      changed = true;
    }
    if (changed) {
      saveStore(store);
    }
  },

  signInWithGoogleUser(googleUser: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
    emailVerified?: boolean;
  }): { token: string; user: VolunteerUser } {
    const store = loadStore();
    const cleanEmail = (googleUser.email || '').trim().toLowerCase();
    const isAdminEmail =
      Boolean(googleUser.emailVerified) && cleanEmail === ADMIN_EMAIL;

    if (!isAdminEmail) {
      throw new Error(
        `Google Sign-In is reserved for the Main Admin account (${ADMIN_EMAIL}) only. Volunteers should register or log in with phone and password.`,
      );
    }

    let existing = store.users.find(
      (u) =>
        u.id === googleUser.uid ||
        (cleanEmail && (u.email || '').trim().toLowerCase() === cleanEmail),
    );

    const nowIso = new Date().toISOString();
    if (!existing) {
      existing = {
        id: googleUser.uid,
        fullName: (googleUser.displayName || '').trim() || 'Mailo (Admin)',
        phone: '020 5555 0000',
        email: cleanEmail,
        languages: 'LA+EN',
        preferredRole: 'Admin',
        participationMode: 'onsite',
        isMainAdmin: true,
        createdAt: nowIso,
        lastLoginAt: nowIso,
        passwordHash: '',
      };
      store.users.push(existing);
    } else {
      existing.lastLoginAt = nowIso;
      if (cleanEmail && !existing.email) existing.email = cleanEmail;
      existing.preferredRole = 'Admin';
      existing.isMainAdmin = true;
    }

    upsertUserIntoDirectoryLeaders(store, existing);
    saveStore(store);
    const token = saveStaticSessionToken(existing.id, true) || `static-google:${existing.id}`;
    return { token, user: sanitizeUser(existing, true) };
  },

  getLeadStatus() {
    return {
      leadCodeConfigured: true,
      hasEnvLeadCode: true,
      adminEmail: ADMIN_EMAIL,
    };
  },

  getCurrentSession(tokenOverride?: string | null): VolunteerUser | null {
    const store = loadStore();
    const meta = getStoredSessionMeta(tokenOverride);
    if (!meta) return null;
    const user = store.users.find((u) => u.id === meta.userId) || null;
    if (!user) return null;
    const googleVerified =
      meta.isGoogleMainAdminSession &&
      user.preferredRole === 'Admin' &&
      (user.email || '').trim().toLowerCase() === ADMIN_EMAIL;
    return sanitizeUser(user, googleVerified);
  },

  logoutSession(): void {
    saveStaticSessionToken(null);
  },

  async claimLeadCode(
    accessCode: string,
    tokenOverride?: string | null,
  ): Promise<{
    ok: boolean;
    user?: VolunteerUser;
    directory?: StaticSupportDirectoryState;
  }> {
    const store = loadStore();
    const matched = await verifyAdminAccessCode(accessCode);
    if (!matched) {
      throw new StaticApiError('Valid Coordinator / Admin Access Code is required.');
    }
    const user = getCurrentUserFromStore(store, tokenOverride);
    if (user) {
      user.preferredRole = 'Admin';
      if (matched === 'main_admin') {
        user.isMainAdmin = true;
      }
      upsertUserIntoDirectoryLeaders(store, user);
      saveStore(store);
      return { ok: true, user: sanitizeUser(user), directory: store.directory };
    }
    return { ok: true };
  },

  getSchedule(tokenOverride?: string | null): {
    shifts: ShiftSlot[];
    directory: StaticSupportDirectoryState;
    guidelines: GuidelineSection[];
    certificateRecords: CertificateVerificationRecord[];
  } {
    const store = loadStore();
    const viewer = getCurrentUserFromStore(store, tokenOverride);
    return {
      shifts: sanitizeScheduleForViewer(store.schedule, viewer),
      directory: store.directory,
      guidelines: store.guidelines,
      certificateRecords: store.certificateApprovals,
    };
  },

  checkDuplicateVolunteer(
    input: {
      fullName?: string;
      nickname?: string;
      phone?: string;
      email?: string;
      excludeUserId?: string;
    },
    tokenOverride?: string | null,
  ): DuplicateCheckResult {
    const store = loadStore();
    const viewer = getCurrentUserFromStore(store, tokenOverride);
    const viewerIsPrivileged = Boolean(
      viewer && isLeadOrAdminRole(viewer.preferredRole),
    );
    const normText = (v?: string) =>
      String(v || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    const queryFull = normText(input.fullName);
    const queryNick = normText(input.nickname);
    const queryPhone = input.phone ? phoneLookupKey(input.phone) : '';
    const queryEmail = normText(input.email);

    if (
      queryFull.length < 2 &&
      queryNick.length < 2 &&
      queryPhone.length < 7 &&
      queryEmail.length < 4
    ) {
      return { hasMatches: false, matches: [] };
    }

    const getStats = (
      userId?: string,
      pName?: string,
      pPhone?: string,
      pEmail?: string,
    ) => {
      const years = new Set<number>();
      let totalShifts = 0;
      const nName = normText(pName);
      const nPhone = pPhone ? phoneLookupKey(pPhone) : '';
      const nEmail = normText(pEmail);
      for (const s of store.schedule) {
        const matched = s.participants.some((p) => {
          if (userId && p.volunteerId === userId) return true;
          if (nPhone && p.phone && phoneLookupKey(p.phone) === nPhone) return true;
          if (nEmail && p.email && normText(p.email) === nEmail) return true;
          if (nName && normText(p.name) === nName) return true;
          return false;
        });
        if (matched) {
          totalShifts += 1;
          years.add(getShiftYear(s));
        }
      }
      return {
        totalShifts,
        cohortYears: Array.from(years).sort((a, b) => a - b),
      };
    };

    const matches: DuplicateMatchCandidate[] = [];
    const seenKeys = new Set<string>();

    for (const user of store.users) {
      if (input.excludeUserId && user.id === input.excludeUserId) continue;
      const reasons: DuplicateMatchReason[] = [];
      const uFull = normText(user.fullName);
      const uNick = normText(user.nickname);
      const uPhone = phoneLookupKey(user.phone);
      const uEmail = normText(user.email);

      if (queryPhone.length >= 7 && uPhone && queryPhone === uPhone) {
        reasons.push('phone');
      }
      if (queryEmail.length >= 4 && uEmail && queryEmail === uEmail) {
        reasons.push('email');
      }
      if (
        queryFull.length >= 2 &&
        uFull &&
        (queryFull === uFull ||
          (queryFull.length >= 5 &&
            (uFull.includes(queryFull) || queryFull.includes(uFull))))
      ) {
        reasons.push('fullName');
      }
      if (
        queryNick.length >= 2 &&
        ((uNick && queryNick === uNick) || (uFull && queryNick === uFull))
      ) {
        reasons.push('nickname');
      }

      if (reasons.length > 0) {
        seenKeys.add(`user:${user.id}`);
        const stats = getStats(user.id, user.fullName, user.phone, user.email);
        matches.push({
          source: 'registered_user',
          userId: user.id,
          fullName: user.fullName,
          nickname: user.nickname,
          phoneMasked: maskPhoneNumber(user.phone, false),
          emailMasked: user.email ? maskEmailAddress(user.email) : undefined,
          phone: viewerIsPrivileged ? user.phone : undefined,
          email: viewerIsPrivileged ? user.email : undefined,
          languages: user.languages,
          preferredRole: user.preferredRole,
          participationMode: user.participationMode,
          reasons,
          totalShifts: stats.totalShifts,
          cohortYears: stats.cohortYears,
        });
      }
    }

    // Only match against active registered user accounts in store.users.
    // Never trigger duplicate-account warnings against shift rosters, notifications, or deleted history.
    matches.sort((a, b) => b.reasons.length - a.reasons.length);

    return {
      hasMatches: matches.length > 0,
      matches: matches.slice(0, 8),
    };
  },

  async mergeVolunteerProfile(
    input: {
      targetUserId: string;
      fullName?: string;
      nickname?: string;
      phone?: string;
      email?: string;
      avatarId?: string;
      languages?: SpokenLanguages;
      preferredRole?: VolunteerRole;
      participationMode?: ParticipationMode;
      verificationPassword?: string;
      resetCode?: string;
      newPassword?: string;
      leadAccessCode?: string;
    },
    tokenOverride?: string | null,
  ): Promise<{
    token?: string;
    user: VolunteerUser;
    directory?: StaticSupportDirectoryState;
    merged: boolean;
    selfSignedIn: boolean;
  }> {
    const store = loadStore();
    const target = store.users.find((u) => u.id === input.targetUserId);
    if (!target) {
      throw new StaticApiError('Existing volunteer profile not found.');
    }

    const viewer = getCurrentUserFromStore(store, tokenOverride);
    const callerIsAdminOrLead = Boolean(
      viewer && isLeadOrAdminRole(viewer.preferredRole),
    );
    const callerIsSelf = Boolean(viewer && viewer.id === target.id);
    let verified = callerIsAdminOrLead || callerIsSelf;

    if (!verified) {
      if (
        typeof input.verificationPassword === 'string' &&
        input.verificationPassword.length > 0 &&
        target.passwordHash &&
        (await verifySecret(input.verificationPassword, target.passwordHash))
      ) {
        verified = true;
      } else if (
        typeof input.resetCode === 'string' &&
        input.resetCode.trim().length >= 4
      ) {
        if (isLeadOrAdminRole(target.preferredRole)) {
          const adminMatch = await verifyAdminAccessCode(input.resetCode);
          const storedMatch =
            store.claimedLeadCodeHash &&
            (await verifySecret(input.resetCode.trim(), store.claimedLeadCodeHash));
          const individualGrant =
            findLeadGrantForApplicant(store, target.fullName, target.phone) ||
            (store.volunteerLeadGrants || []).find(
              (g) => phoneLookupKey(g.phone) === phoneLookupKey(target.phone),
            );
          verified =
            target.preferredRole === 'Admin'
              ? Boolean(
                  adminMatch === 'admin' ||
                    (adminMatch === 'main_admin' && isMainAdminUser(target)),
                )
              : individualGrant
                ? await verifySecret(input.resetCode.trim(), individualGrant.codeHash)
                : Boolean(adminMatch || storedMatch);
        } else if (store.claimedResetCodeHash) {
          verified = await verifySecret(
            input.resetCode.trim(),
            store.claimedResetCodeHash,
          );
        } else {
          verified = input.resetCode.trim().toUpperCase() === 'BTG2027';
        }
      }
    }

    if (!verified) {
      throw new StaticApiError(
        'Please enter your existing account password or the team reset code to merge into this existing profile.',
      );
    }

    const oldPhoneKey = phoneLookupKey(target.phone);
    const oldName = target.fullName;

    if (typeof input.fullName === 'string' && input.fullName.trim().length >= 2) {
      target.fullName = input.fullName.trim().slice(0, 100);
    }
    if (typeof input.nickname === 'string' && input.nickname.trim().length > 0) {
      target.nickname = input.nickname.trim().replace(/\s+/g, ' ').slice(0, 60);
    }
    if (typeof input.phone === 'string' && phoneLookupKey(input.phone).length >= 7) {
      const nextPhoneKey = phoneLookupKey(input.phone);
      const conflict = store.users.find(
        (u) => u.id !== target.id && phoneLookupKey(u.phone) === nextPhoneKey,
      );
      if (conflict) {
        throw new StaticApiError(
          'Another account already uses that phone number.',
        );
      }
      target.phone = normalizePhone(input.phone);
    }
    if (typeof input.email === 'string' && input.email.trim().length > 0) {
      target.email = input.email.trim().slice(0, 120);
    }
    if (typeof input.avatarId === 'string') {
      const cleanAvatar = input.avatarId.trim().slice(0, 40);
      if (cleanAvatar && /^[a-z0-9-]+$/.test(cleanAvatar)) {
        target.avatarId = cleanAvatar;
      } else if (cleanAvatar === '') {
        target.avatarId = undefined;
      }
    }
    if (
      input.languages === 'LA' ||
      input.languages === 'EN' ||
      input.languages === 'LA+EN'
    ) {
      target.languages = input.languages;
    }
    if (
      input.participationMode === 'onsite' ||
      input.participationMode === 'online' ||
      input.participationMode === 'core_team'
    ) {
      if (
        input.participationMode !== 'core_team' ||
        isLeadOrAdminRole(target.preferredRole) ||
        callerIsAdminOrLead
      ) {
        target.participationMode = input.participationMode;
      }
    }
    if (input.preferredRole) {
      if (
        input.preferredRole === 'Volunteer' ||
        input.preferredRole === 'Registration/Translation' ||
        input.preferredRole === 'Donation' ||
        input.preferredRole === 'Fundraising'
      ) {
        if (!isLeadOrAdminRole(target.preferredRole) || callerIsAdminOrLead) {
          target.preferredRole = input.preferredRole;
        }
      } else if (
        input.preferredRole === 'Volunteer Lead' &&
        (callerIsAdminOrLead ||
          Boolean(
            await verifyIndividualLeadGrant(
              store,
              target.fullName,
              target.phone,
              input.leadAccessCode,
            ),
          ))
      ) {
        target.preferredRole = 'Volunteer Lead';
      } else if (
        input.preferredRole === 'Admin' &&
        (callerIsAdminOrLead ||
          (target.participationMode === 'core_team' &&
            Boolean(await verifyAdminAccessCode(input.leadAccessCode))))
      ) {
        target.preferredRole = 'Admin';
      }
    }
    if (typeof input.newPassword === 'string' && input.newPassword.length >= 4) {
      target.passwordHash = await hashSecret(input.newPassword);
    }
    target.lastLoginAt = new Date().toISOString();

    for (const shift of store.schedule) {
      for (const p of shift.participants) {
        const matchesParticipant =
          p.volunteerId === target.id ||
          (p.phone && phoneLookupKey(p.phone) === oldPhoneKey) ||
          p.name.trim().toLowerCase() === oldName.trim().toLowerCase();
        if (matchesParticipant) {
          p.volunteerId = target.id;
          p.name = target.fullName;
          p.nickname = target.nickname;
          p.phone = target.phone;
          p.email = target.email;
          p.languages = target.languages;
        }
      }
    }

    if (isRegisteredVolunteerLeaderRole(target.preferredRole)) {
      syncLeadGrantToDirectory(store, {
        fullName: target.fullName,
        nickname: target.nickname,
        phone: target.phone,
        languages: target.languages,
      });
    }
    upsertUserIntoDirectoryLeaders(store, target);

    saveStore(store);
    if (!viewer || callerIsSelf) {
      const token = saveStaticSessionToken(target.id) || `static:${target.id}`;
      return {
        token,
        user: sanitizeUser(target),
        directory: store.directory,
        merged: true,
        selfSignedIn: true,
      };
    }
    return {
      user: sanitizeUser(target),
      directory: store.directory,
      merged: true,
      selfSignedIn: false,
    };
  },

  async registerVolunteer(input: {
    fullName: string;
    nickname?: string;
    phone: string;
    password: string;
    email?: string;
    avatarId?: string;
    languages: SpokenLanguages;
    preferredRole: VolunteerRole;
    participationMode?: ParticipationMode;
    leadAccessCode?: string;
  }): Promise<{
    token: string;
    user: VolunteerUser;
    directory?: StaticSupportDirectoryState;
  }> {
    const store = loadStore();
    const {
      fullName,
      nickname,
      phone,
      password,
      email,
      avatarId,
      languages,
      preferredRole,
      participationMode,
      leadAccessCode,
    } = input;

    if (
      typeof fullName !== 'string' ||
      fullName.trim().length < 2 ||
      typeof phone !== 'string' ||
      phoneLookupKey(phone).length < 7 ||
      typeof password !== 'string' ||
      password.length < 4
    ) {
      throw new StaticApiError(
        'Full name, valid Lao phone/WhatsApp number, and password (min 4 characters) are required.',
      );
    }

    const pKey = phoneLookupKey(phone);
    if (store.users.some((u) => phoneLookupKey(u.phone) === pKey)) {
      throw new StaticApiError(
        'An account with this phone number already exists. Please sign in.',
      );
    }

    let assignedRole: VolunteerRole =
      preferredRole === 'Registration/Translation' ||
      preferredRole === 'Donation' ||
      preferredRole === 'Fundraising'
        ? preferredRole
        : 'Volunteer';
    let isMainAdmin = false;

    if (preferredRole === 'Admin') {
      const adminMatch = await verifyAdminAccessCode(leadAccessCode);
      const isCoreTeam = participationMode === 'core_team';
      if (isCoreTeam && adminMatch) {
        assignedRole = 'Admin';
        isMainAdmin =
          adminMatch === 'main_admin' ||
          (typeof email === 'string' &&
            email.trim().toLowerCase() === ADMIN_EMAIL) ||
          pKey === '02098007890';
        if (store.adminMismatchAttempts) {
          delete store.adminMismatchAttempts[pKey];
        }
      } else {
        const attempts = store.adminMismatchAttempts || {};
        const nextCount = (attempts[pKey] || 0) + 1;
        attempts[pKey] = nextCount;
        store.adminMismatchAttempts = attempts;

        if (nextCount % 3 === 0) {
          const mainAdminIds = store.users
            .filter((u) => isMainAdminUser(u))
            .map((u) => u.id);
          const notif = recordCustomNotification(store, {
            action: 'admin_security_alert',
            volunteerName: fullName.trim(),
            volunteerPhone: normalizePhone(phone),
            volunteerRole: 'Admin',
            summary: `Security Alert (${nextCount} failed Admin attempts): "${fullName.trim()}" (${normalizePhone(phone)}${email?.trim() ? `, ${email.trim()}` : ''}) did not match Admin requirements (Role: ${preferredRole}, Mode: ${participationMode || 'onsite'}).`,
            targetTab: 'account',
          });
          notif.targetUserIds = Array.from(
            new Set([...(notif.targetUserIds || []), ...mainAdminIds]),
          );
          notif.targetUserPhones = Array.from(
            new Set([...(notif.targetUserPhones || []), '02098007890']),
          );
          notif.targetUserNames = Array.from(
            new Set([...(notif.targetUserNames || []), 'mailo', 'mailo khamsay']),
          );
          saveStore(store);
          throw new StaticApiError(
            '3 mismatched Admin registration attempts detected. Main Admin (Mailo) has been notified.',
          );
        }

        saveStore(store);
        throw new StaticApiError(
          `Admin registration requires matching Preferred Role (Admin), Participation Mode (BTG Core Team), and the valid Coordinator / Admin Access Code (Attempt ${nextCount % 3}/3).`,
        );
      }
    } else if (preferredRole === 'Volunteer Lead') {
      const matchedGrant = await verifyIndividualLeadGrant(
        store,
        fullName,
        phone,
        leadAccessCode,
      );
      if (matchedGrant) {
        assignedRole = 'Volunteer Lead';
      } else {
        throw new StaticApiError(
          'Volunteer Leader registration requires an Admin to create your individual access code first. Your Full Name, Phone Number, Role (Volunteer Lead), and Coordinator / Admin Access Code must all match.',
        );
      }
    }

    const validLang: SpokenLanguages =
      languages === 'LA+EN' || languages === 'EN' ? languages : 'LA';
    const validMode: ParticipationMode =
      participationMode === 'online' || participationMode === 'core_team'
        ? participationMode
        : 'onsite';
    const cleanNickname =
      typeof nickname === 'string' && nickname.trim()
        ? nickname.trim().replace(/\s+/g, ' ').slice(0, 60)
        : undefined;
    const cleanAvatarId =
      typeof avatarId === 'string' && /^[a-z0-9-]{1,40}$/.test(avatarId.trim())
        ? avatarId.trim()
        : undefined;
    const nowIso = new Date().toISOString();
    const user: StoredStaticUser = {
      id: makeId('vol-'),
      fullName: fullName.trim().slice(0, 100),
      nickname: cleanNickname,
      phone: normalizePhone(phone),
      email:
        typeof email === 'string' && email.trim()
          ? email.trim().slice(0, 120)
          : undefined,
      avatarId: cleanAvatarId,
      languages: validLang,
      preferredRole: assignedRole,
      participationMode: validMode,
      isMainAdmin: isMainAdmin || undefined,
      createdAt: nowIso,
      lastLoginAt: nowIso,
      passwordHash: await hashSecret(password),
    };

    store.users.push(user);
    if (isRegisteredVolunteerLeaderRole(user.preferredRole)) {
      syncLeadGrantToDirectory(store, {
        fullName: user.fullName,
        nickname: user.nickname,
        phone: user.phone,
        languages: user.languages,
      });
    }
    upsertUserIntoDirectoryLeaders(store, user);
    saveStore(store);
    const token = saveStaticSessionToken(user.id) || `static:${user.id}`;
    return { token, user: sanitizeUser(user), directory: store.directory };
  },

  async loginVolunteer(input: {
    phone: string;
    password: string;
  }): Promise<{ token: string; user: VolunteerUser }> {
    const store = loadStore();
    const identifier = (input.phone || '').trim();
    if (!identifier || typeof input.password !== 'string') {
      throw new StaticApiError('Phone number (or email) and password are required.');
    }

    let user: StoredStaticUser | undefined;
    if (identifier.includes('@')) {
      const targetEmail = identifier.toLowerCase();
      user = store.users.find((u) => u.email?.toLowerCase() === targetEmail);
    } else {
      const pKey = phoneLookupKey(identifier);
      user = store.users.find((u) => phoneLookupKey(u.phone) === pKey);
    }

    if (
      !user ||
      !user.passwordHash ||
      !(await verifySecret(input.password, user.passwordHash))
    ) {
      throw new StaticApiError('Invalid phone number or password.');
    }

    user.lastLoginAt = new Date().toISOString();
    saveStore(store);
    const token = saveStaticSessionToken(user.id) || `static:${user.id}`;
    return { token, user: sanitizeUser(user) };
  },

  /**
   * Remembers the active cloud-verified user session locally in this browser
   * (localStorage is used ONLY for session persistence, never as master user DB).
   */
  hydrateCloudSession(
    cloudUser: VolunteerUser,
    passwordHash?: string,
  ): {
    token: string;
    user: VolunteerUser;
    directory?: StaticSupportDirectoryState;
  } {
    const store = loadStore();
    const pKey = phoneLookupKey(cloudUser.phone);
    const nowIso = new Date().toISOString();
    const existing = store.users.find(
      (u) => u.id === cloudUser.id || (pKey.length >= 7 && phoneLookupKey(u.phone) === pKey),
    );
    let target: StoredStaticUser;
    if (existing) {
      existing.fullName = cloudUser.fullName;
      existing.nickname = cloudUser.nickname;
      existing.phone = normalizePhone(cloudUser.phone);
      existing.email = cloudUser.email;
      existing.avatarId = cloudUser.avatarId;
      existing.languages = cloudUser.languages;
      existing.preferredRole = cloudUser.preferredRole;
      existing.participationMode = cloudUser.participationMode;
      existing.isMainAdmin = cloudUser.isMainAdmin;
      existing.lastLoginAt = nowIso;
      if (passwordHash) {
        existing.passwordHash = passwordHash;
      }
      target = existing;
    } else {
      target = {
        ...cloudUser,
        id: cloudUser.id || makeId('vol-'),
        phone: normalizePhone(cloudUser.phone),
        createdAt: cloudUser.createdAt || nowIso,
        lastLoginAt: nowIso,
        passwordHash: passwordHash || '',
      };
      store.users.push(target);
    }
    upsertUserIntoDirectoryLeaders(store, target);
    saveStore(store);
    const token = saveStaticSessionToken(target.id) || `static:${target.id}`;
    return { token, user: sanitizeUser(target), directory: store.directory };
  },

  getResetCodeStatus(): { resetCodeConfigured: boolean; hasEnvResetCode: boolean } {
    return {
      resetCodeConfigured: true,
      hasEnvResetCode: false,
    };
  },

  async verifyTeamResetCode(resetCode: string): Promise<boolean> {
    if (typeof resetCode !== 'string' || !resetCode.trim()) return false;
    const store = loadStore();
    if (store.claimedResetCodeHash) {
      return verifySecret(resetCode.trim(), store.claimedResetCodeHash);
    }
    return resetCode.trim().toUpperCase() === 'BTG2027';
  },

  async verifyPrivilegedResetCode(
    user: Pick<VolunteerUser, 'fullName' | 'phone' | 'email' | 'preferredRole'>,
    resetCode: string,
  ): Promise<boolean> {
    if (typeof resetCode !== 'string' || !resetCode.trim()) return false;
    const store = loadStore();
    const adminMatch = await verifyAdminAccessCode(resetCode);
    const storedMatch =
      store.claimedLeadCodeHash &&
      (await verifySecret(resetCode.trim(), store.claimedLeadCodeHash));
    const individualGrant =
      findLeadGrantForApplicant(store, user.fullName, user.phone) ||
      (store.volunteerLeadGrants || []).find(
        (g) => phoneLookupKey(g.phone) === phoneLookupKey(user.phone),
      );
    if (user.preferredRole === 'Admin') {
      return Boolean(
        adminMatch === 'admin' ||
          (adminMatch === 'main_admin' &&
            (user.email?.trim().toLowerCase() === ADMIN_EMAIL ||
              phoneLookupKey(user.phone) === '02098007890')),
      );
    }
    return individualGrant
      ? verifySecret(resetCode.trim(), individualGrant.codeHash)
      : Boolean(adminMatch || storedMatch);
  },

  async setupVolunteerResetCode(
    resetCode: string,
    _leadAccessCode?: string,
    tokenOverride?: string | null,
  ): Promise<{ ok: boolean; resetCodeConfigured: boolean }> {
    const store = loadStore();
    if (typeof resetCode !== 'string' || resetCode.trim().length < 4) {
      throw new StaticApiError('Reset code must be at least 4 characters.');
    }
    const actor = getCurrentUserFromStore(store, tokenOverride);
    const isAdmin = Boolean(actor && actor.preferredRole === 'Admin');
    if (!isAdmin) {
      throw new StaticApiError(
        'Only a signed-in Admin can update the team password reset code.',
      );
    }

    store.claimedResetCodeHash = await hashSecret(resetCode.trim());
    saveStore(store);
    return { ok: true, resetCodeConfigured: true };
  },

  async resetPasswordWithCode(input: {
    phone: string;
    resetCode: string;
    newPassword: string;
    roleMode?: 'volunteer' | 'lead';
  }): Promise<{ ok: boolean; token: string; user: VolunteerUser }> {
    const store = loadStore();
    const { phone, resetCode, newPassword, roleMode } = input;
    const identifier = typeof phone === 'string' ? phone.trim() : '';
    const isEmailLookup = identifier.includes('@');
    const phoneKey = isEmailLookup ? '' : phoneLookupKey(identifier);

    if (
      (!isEmailLookup && phoneKey.length < 7) ||
      typeof resetCode !== 'string' ||
      resetCode.trim().length < 4 ||
      typeof newPassword !== 'string' ||
      newPassword.length < 4
    ) {
      throw new StaticApiError(
        'Registered phone number, access/reset code, and a new password (min 4 characters) are required.',
      );
    }

    const user = isEmailLookup
      ? store.users.find((u) => u.email?.toLowerCase() === identifier.toLowerCase())
      : store.users.find((u) => phoneLookupKey(u.phone) === phoneKey);

    const requestedMode: 'volunteer' | 'lead' =
      roleMode === 'lead'
        ? 'lead'
        : roleMode === 'volunteer'
          ? 'volunteer'
          : user && isLeadOrAdminRole(user.preferredRole)
            ? 'lead'
            : 'volunteer';

    if (requestedMode === 'lead') {
      if (!user) {
        throw new StaticApiError(
          'No Admin or Volunteer Leader account found with this phone number.',
        );
      }
      if (!isLeadOrAdminRole(user.preferredRole)) {
        throw new StaticApiError(
          'This account is a regular Volunteer. Please switch to the Volunteer tab and use the Team Password Reset Code.',
        );
      }
      const validReset = await this.verifyPrivilegedResetCode(user, resetCode);
      if (!validReset) {
        throw new StaticApiError(
          'Incorrect Coordinator / Admin Access Code. Please check your authorized code and try again.',
        );
      }
    } else {
      if (user && isLeadOrAdminRole(user.preferredRole)) {
        throw new StaticApiError(
          'Admin and Volunteer Leader accounts must use the Admin / Volunteer Leader tab with your Coordinator / Admin Access Code.',
        );
      }

      if (!(await this.verifyTeamResetCode(resetCode))) {
        throw new StaticApiError(
          'Incorrect Team Password Reset Code. Please check with Mailo or your Volunteer Leader and try again.',
        );
      }

      if (!user) {
        throw new StaticApiError(
          'No volunteer account found with this phone number.',
        );
      }
    }

    user.passwordHash = await hashSecret(newPassword);
    user.lastLoginAt = new Date().toISOString();
    saveStore(store);
    const token = saveStaticSessionToken(user.id) || `static:${user.id}`;
    return { ok: true, token, user: sanitizeUser(user) };
  },

  resetStaticBrowserAuth(): void {
    const store = loadStore();
    store.users = [];
    store.volunteerLeadGrants = [];
    store.claimedLeadCodeHash = null;
    store.claimedResetCodeHash = null;
    store.adminMismatchAttempts = {};
    saveStore(store);
    saveStaticSessionToken(null);
  },

  async changePassword(
    input: { currentPassword?: string; newPassword: string },
    tokenOverride?: string | null,
  ): Promise<{ ok: boolean }> {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    if (typeof input.newPassword !== 'string' || input.newPassword.length < 4) {
      throw new StaticApiError('New password must be at least 4 characters.');
    }
    if (user.passwordHash) {
      if (
        typeof input.currentPassword !== 'string' ||
        !(await verifySecret(input.currentPassword, user.passwordHash))
      ) {
        throw new StaticApiError('Current password is incorrect.');
      }
    }
    user.passwordHash = await hashSecret(input.newPassword);
    saveStore(store);
    return { ok: true };
  },

  async updateProfile(
    input: {
      fullName?: string;
      nickname?: string;
      phone?: string;
      email?: string;
      avatarId?: string;
      languages?: SpokenLanguages;
      preferredRole?: VolunteerRole;
      participationMode?: ParticipationMode;
      leadAccessCode?: string;
    },
    tokenOverride?: string | null,
  ): Promise<{ user: VolunteerUser; directory?: StaticSupportDirectoryState }> {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    const prevFullName = user.fullName;
    const prevPhone = user.phone;
    if (typeof input.fullName === 'string' && input.fullName.trim().length >= 2) {
      user.fullName = input.fullName.trim().slice(0, 100);
    }
    if (typeof input.nickname === 'string') {
      user.nickname = input.nickname.trim()
        ? input.nickname.trim().replace(/\s+/g, ' ').slice(0, 60)
        : undefined;
    }
    if (typeof input.phone === 'string' && phoneLookupKey(input.phone).length >= 7) {
      user.phone = normalizePhone(input.phone);
    }
    if (typeof input.email === 'string') {
      user.email = input.email.trim() ? input.email.trim().slice(0, 120) : undefined;
    }
    if (typeof input.avatarId === 'string') {
      const cleanAvatar = input.avatarId.trim().slice(0, 40);
      user.avatarId =
        cleanAvatar && /^[a-z0-9-]+$/.test(cleanAvatar)
          ? cleanAvatar
          : undefined;
    }
    if (
      input.languages === 'LA' ||
      input.languages === 'EN' ||
      input.languages === 'LA+EN'
    ) {
      user.languages = input.languages;
    }
    if (
      input.participationMode === 'onsite' ||
      input.participationMode === 'online' ||
      input.participationMode === 'core_team'
    ) {
      user.participationMode = input.participationMode;
    }
    if (
      input.preferredRole === 'Volunteer' ||
      input.preferredRole === 'Registration/Translation' ||
      input.preferredRole === 'Donation' ||
      input.preferredRole === 'Fundraising'
    ) {
      user.preferredRole = input.preferredRole;
    } else if (input.preferredRole === 'Admin') {
      if (user.preferredRole === 'Admin') {
        // Already Admin
      } else {
        const adminMatch = await verifyAdminAccessCode(input.leadAccessCode);
        const effectiveMode =
          input.participationMode === 'onsite' ||
          input.participationMode === 'online' ||
          input.participationMode === 'core_team'
            ? input.participationMode
            : user.participationMode || 'onsite';
        if (effectiveMode === 'core_team' && adminMatch) {
          user.preferredRole = 'Admin';
          if (adminMatch === 'main_admin' || isMainAdminUser(user)) {
            user.isMainAdmin = true;
          }
        } else {
          const pKey = phoneLookupKey(user.phone) || user.id;
          const attempts = store.adminMismatchAttempts || {};
          const nextCount = (attempts[pKey] || 0) + 1;
          attempts[pKey] = nextCount;
          store.adminMismatchAttempts = attempts;
          if (nextCount % 3 === 0) {
            const mainAdminIds = store.users
              .filter((u) => isMainAdminUser(u))
              .map((u) => u.id);
            const notif = recordCustomNotification(store, {
              action: 'admin_security_alert',
              volunteerName: user.fullName,
              volunteerPhone: user.phone,
              volunteerRole: 'Admin',
              summary: `Security Alert (${nextCount} failed Admin upgrade attempts): "${user.fullName}" (${user.phone}${user.email ? `, ${user.email}` : ''}) did not match Admin requirements.`,
              targetTab: 'account',
            });
            notif.targetUserIds = Array.from(
              new Set([...(notif.targetUserIds || []), ...mainAdminIds]),
            );
            notif.targetUserPhones = Array.from(
              new Set([...(notif.targetUserPhones || []), '02098007890']),
            );
            notif.targetUserNames = Array.from(
              new Set([...(notif.targetUserNames || []), 'mailo', 'mailo khamsay']),
            );
            saveStore(store);
            throw new StaticApiError(
              '3 mismatched Admin upgrade attempts detected. Main Admin (Mailo) has been notified.',
            );
          }
          saveStore(store);
          throw new StaticApiError(
            `Admin role requires Participation Mode (BTG Core Team) and the valid Coordinator / Admin Access Code (Attempt ${nextCount % 3}/3).`,
          );
        }
      }
    } else if (input.preferredRole === 'Volunteer Lead') {
      if (user.preferredRole === 'Volunteer Lead' || user.preferredRole === 'Admin') {
        user.preferredRole = 'Volunteer Lead';
      } else {
        const matchedGrant = await verifyIndividualLeadGrant(
          store,
          user.fullName,
          user.phone,
          input.leadAccessCode,
        );
        if (matchedGrant) {
          user.preferredRole = 'Volunteer Lead';
        } else {
          throw new StaticApiError(
            'Volunteer Leader upgrade requires an Admin-issued Coordinator / Admin Access Code matching your Full Name, Phone Number, Role (Volunteer Lead), and Access Code.',
          );
        }
      }
    }

    const userKey = phoneLookupKey(user.phone);
    const prevPhoneKey = phoneLookupKey(prevPhone);
    store.schedule = store.schedule.map((shift) => ({
      ...shift,
      participants: shift.participants.map((p) =>
        p.volunteerId === user.id ||
        (userKey.length >= 7 && phoneLookupKey(p.phone) === userKey) ||
        (prevPhoneKey.length >= 7 && phoneLookupKey(p.phone) === prevPhoneKey)
          ? {
              ...p,
              name: user.fullName,
              nickname: user.nickname,
              phone: user.phone,
              email: user.email,
              languages: user.languages,
            }
          : p,
      ),
    }));

    if (isRegisteredVolunteerLeaderRole(user.preferredRole)) {
      syncLeadGrantToDirectory(store, {
        fullName: user.fullName,
        nickname: user.nickname,
        phone: user.phone,
        languages: user.languages,
        previousFullName: prevFullName,
        previousPhone: prevPhone,
      });
    }
    upsertUserIntoDirectoryLeaders(store, user, prevPhone, prevFullName);

    saveStore(store);
    return { user: sanitizeUser(user), directory: store.directory };
  },

  bookShift(
    shiftId: string,
    options?: {
      roleOverride?: VolunteerRole;
      desk?: RegistrationDeskType;
      participationMode?: ParticipationMode;
      skipNotification?: boolean;
    },
    tokenOverride?: string | null,
  ): {
    shift: ShiftSlot;
    pendingAdminApproval: boolean;
    participant: ShiftParticipant;
  } {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');

    const shift = store.schedule[idx];
    const userPhoneKey = phoneLookupKey(user.phone);
    const alreadyJoined = shift.participants.some(
      (p) =>
        p.volunteerId === user.id ||
        (userPhoneKey.length >= 7 && phoneLookupKey(p.phone) === userPhoneKey),
    );
    if (alreadyJoined) {
      throw new StaticApiError(
        'You are already signed up (or pending Admin approval) for this shift.',
      );
    }

    const effectiveRole: VolunteerRole =
      options?.roleOverride === 'Volunteer Lead' &&
      isLeadOrAdminRole(user.preferredRole)
        ? 'Volunteer Lead'
        : options?.roleOverride === 'Registration/Translation' ||
            options?.roleOverride === 'Donation' ||
            options?.roleOverride === 'Fundraising'
          ? options.roleOverride
          : user.preferredRole === 'Admin' ||
              user.preferredRole === 'Volunteer Lead'
            ? 'Volunteer Lead'
            : user.preferredRole;

    const effectiveMode: ParticipationMode =
      options?.participationMode === 'online' ||
      options?.participationMode === 'onsite' ||
      options?.participationMode === 'core_team'
        ? options.participationMode
        : user.participationMode === 'core_team'
          ? 'core_team'
          : shift.category === 'online'
            ? 'online'
            : user.participationMode || 'onsite';

    const cap = getShiftCapacityState(shift);
    const exempt =
      user.preferredRole === 'Admin' ||
      isExemptFromShiftLimit({
        role: effectiveRole,
        preferredRole: user.preferredRole,
        participationMode: effectiveMode,
      });
    const pendingAdminApproval = !exempt && cap.needsAdminApproval;

    const newParticipant: ShiftParticipant = {
      id: `${shift.id}-p-${makeId()}`,
      volunteerId: user.id,
      name: user.fullName,
      nickname: user.nickname,
      phone: user.phone,
      email: user.email,
      languages: user.languages,
      role: effectiveRole,
      participationMode: effectiveMode,
      desk: options?.desk || shift.deskType,
      status: 'Pending',
      joinedAt: new Date().toISOString(),
      approvalStatus: pendingAdminApproval ? 'pending_admin' : 'approved',
    };

    const updatedLeaders =
      !pendingAdminApproval &&
      effectiveRole === 'Volunteer Lead' &&
      !shift.leaders.includes(user.fullName)
        ? [...shift.leaders, user.fullName]
        : shift.leaders;

    store.schedule[idx] = {
      ...shift,
      leaders: updatedLeaders,
      participants: [...shift.participants, newParticipant],
    };

    if (!options?.skipNotification) {
      recordShiftNotification(
        store,
        'joined',
        store.schedule[idx],
        newParticipant,
        pendingAdminApproval,
        {
          actor: user,
          targetParticipants: [newParticipant],
          targetTab: 'schedule',
          markReadForActor: !isLeadOrAdminRole(user.preferredRole),
        },
      );
    }
    saveStore(store);

    return {
      shift: sanitizeScheduleForViewer([store.schedule[idx]], user)[0],
      pendingAdminApproval,
      participant: newParticipant,
    };
  },

  recordBookedShiftNotification(
    shiftId: string,
    participant: ShiftParticipant,
    pendingAdminApproval: boolean,
    tokenOverride?: string | null,
  ): void {
    const store = loadStore();
    const user = getCurrentUserFromStore(store, tokenOverride);
    const shift = store.schedule.find((s) => s.id === shiftId);
    if (!shift) return;
    recordShiftNotification(
      store,
      'joined',
      shift,
      participant,
      pendingAdminApproval,
      {
        actor: user,
        targetParticipants: [participant],
        targetTab: 'schedule',
        markReadForActor: Boolean(user && !isLeadOrAdminRole(user.preferredRole)),
      },
    );
    saveStore(store);
  },

  rollbackBookShift(shiftId: string, participantId: string): void {
    const store = loadStore();
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) return;
    const shift = store.schedule[idx];
    const nextParticipants = shift.participants.filter(
      (p) => p.id !== participantId,
    );
    if (nextParticipants.length !== shift.participants.length) {
      store.schedule[idx] = { ...shift, participants: nextParticipants };
      saveStore(store);
    }
  },

  replaceShift(shift: ShiftSlot): void {
    const store = loadStore();
    const idx = store.schedule.findIndex((s) => s.id === shift.id);
    if (idx >= 0) {
      store.schedule[idx] = structuredClone(shift);
      saveStore(store);
    }
  },

  cancelShift(
    shiftId: string,
    options?: {
      participantId?: string;
      reason?: string;
      coverVolunteer?: string;
      withdrawCancelRequest?: boolean;
    },
    tokenOverride?: string | null,
  ): {
    shift: ShiftSlot;
    pendingCancelApproval?: boolean;
    withdrewCancelRequest?: boolean;
  } {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');

    const shift = store.schedule[idx];
    const isLead = isLeadOrAdminRole(user.preferredRole);
    const userPhoneKey = phoneLookupKey(user.phone);
    const target = options?.participantId
      ? shift.participants.find((p) => p.id === options.participantId)
      : shift.participants.find(
          (p) =>
            p.volunteerId === user.id || phoneLookupKey(p.phone) === userPhoneKey,
        );

    if (!target) {
      throw new StaticApiError('Volunteer slot not found on this shift.');
    }

    const isOwner =
      target.volunteerId === user.id ||
      phoneLookupKey(target.phone) === userPhoneKey;
    if (!isOwner && !isLead) {
      throw new StaticApiError('You can only modify your own shift registration.');
    }

    if (options?.withdrawCancelRequest && target.cancelRequest?.status === 'pending_approval') {
      store.schedule[idx] = {
        ...shift,
        participants: shift.participants.map((p) => {
          if (p.id !== target.id) return p;
          const { cancelRequest: _cleared, ...rest } = p;
          return rest;
        }),
      };
      recordShiftNotification(store, 'participant_updated', store.schedule[idx], target, false, {
        summary: `${target.nickname?.trim() || target.name} withdrew their cancellation request and will keep this shift`,
        actor: user,
        targetParticipants: [target],
        targetTab: 'schedule',
        markReadForActor: !isLead,
      });
      saveStore(store);
      return {
        shift: sanitizeScheduleForViewer([store.schedule[idx]], user)[0],
        pendingCancelApproval: false,
        withdrewCancelRequest: true,
      };
    }

    const withinOneWeek = isShiftWithinOneWeek(shift);
    const isPendingJoinRequest =
      getParticipantApprovalStatus(target) === 'pending_admin';

    if (withinOneWeek && !isLead && isOwner && !isPendingJoinRequest) {
      const cleanReason =
        typeof options?.reason === 'string' ? options.reason.trim() : '';
      const cleanCover =
        typeof options?.coverVolunteer === 'string'
          ? options.coverVolunteer.trim()
          : '';
      if (cleanReason.length < 5 || cleanCover.length < 2) {
        throw new StaticApiError(
          'Canceling within 1 week before the shift date requires a clear reason and who will cover your shift so Admin or your Volunteer Lead can verify and approve.',
          { code: 'CANCEL_APPROVAL_REQUIRED_7D' },
        );
      }
      const cancelRequest = {
        status: 'pending_approval' as const,
        reason: cleanReason.slice(0, 300),
        coverVolunteer: cleanCover.slice(0, 160),
        requestedAt: new Date().toISOString(),
      };
      store.schedule[idx] = {
        ...shift,
        participants: shift.participants.map((p) =>
          p.id === target.id ? { ...p, cancelRequest } : p,
        ),
      };
      recordShiftNotification(
        store,
        'cancel_requested',
        store.schedule[idx],
        { ...target, cancelRequest },
        false,
        {
          summary: `${target.nickname?.trim() || target.name} requested shift cancellation (< 7 days) — Reason: "${cancelRequest.reason}" · Cover: ${cancelRequest.coverVolunteer}`,
          actor: user,
          targetParticipants: [target],
          targetTab: 'schedule',
          markReadForActor: true,
        },
      );
      saveStore(store);
      return {
        shift: sanitizeScheduleForViewer([store.schedule[idx]], user)[0],
        pendingCancelApproval: true,
      };
    }

    store.schedule[idx] = {
      ...shift,
      participants: shift.participants.filter((p) => p.id !== target.id),
    };
    recordShiftNotification(
      store,
      isOwner ? 'canceled' : 'participant_removed',
      store.schedule[idx],
      target,
      false,
      {
        summary: isOwner
          ? undefined
          : `${user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead'} (${user.nickname?.trim() || user.fullName}) removed ${target.nickname?.trim() || target.name} from this shift`,
        actor: user,
        targetParticipants: [target],
        targetTab: 'schedule',
        markReadForActor: !isOwner || !isLead,
      },
    );
    saveStore(store);
    return {
      shift: sanitizeScheduleForViewer([store.schedule[idx]], user)[0],
      pendingCancelApproval: false,
    };
  },

  updateMyShiftSlot(
    shiftId: string,
    payload: {
      role?: VolunteerRole;
      participationMode?: ParticipationMode;
      languages?: SpokenLanguages;
      desk?: RegistrationDeskType;
      targetShiftId?: string;
    },
    tokenOverride?: string | null,
  ): {
    moved: boolean;
    pendingAdminApproval?: boolean;
    shift: ShiftSlot;
    sourceShift?: ShiftSlot;
  } {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    const sourceIdx = store.schedule.findIndex((s) => s.id === shiftId);
    if (sourceIdx === -1) throw new StaticApiError('Shift not found.');

    const sourceShift = store.schedule[sourceIdx];
    const isLead = isLeadOrAdminRole(user.preferredRole);
    if (isShiftWithin72Hours(sourceShift) && !isLead) {
      throw new StaticApiError(
        'Locked (< 3 days): Shifts within 72 hours cannot be edited online. Please contact your Volunteer Lead and post in the WhatsApp group.',
        { code: 'SHIFT_LOCKED_72H' },
      );
    }

    const userPhoneKey = phoneLookupKey(user.phone);
    const existingSlot = sourceShift.participants.find(
      (p) => p.volunteerId === user.id || phoneLookupKey(p.phone) === userPhoneKey,
    );
    if (!existingSlot) {
      throw new StaticApiError('Your shift registration was not found on this shift.');
    }

    const nextRole: VolunteerRole =
      payload.role === 'Volunteer Lead' && isLead
        ? 'Volunteer Lead'
        : payload.role === 'Volunteer' ||
            payload.role === 'Registration/Translation' ||
            payload.role === 'Donation' ||
            payload.role === 'Fundraising'
          ? payload.role
          : existingSlot.role;

    const nextMode: ParticipationMode =
      payload.participationMode === 'onsite' ||
      payload.participationMode === 'online' ||
      payload.participationMode === 'core_team'
        ? payload.participationMode
        : existingSlot.participationMode || 'onsite';

    const nextLanguages: SpokenLanguages =
      payload.languages === 'LA' ||
      payload.languages === 'EN' ||
      payload.languages === 'LA+EN'
        ? payload.languages
        : existingSlot.languages;

    const updatedSlot: ShiftParticipant = {
      ...existingSlot,
      role: nextRole,
      participationMode: nextMode,
      languages: nextLanguages,
      desk: payload.desk || existingSlot.desk,
    };

    if (
      typeof payload.targetShiftId === 'string' &&
      payload.targetShiftId.trim() &&
      payload.targetShiftId.trim() !== sourceShift.id
    ) {
      if (isShiftWithinOneWeek(sourceShift) && !isLead) {
        throw new StaticApiError(
          'Shifts within 1 week cannot be moved directly. Please submit a cancellation request with a reason and covering volunteer for Admin / Volunteer Lead approval.',
          { code: 'CANCEL_APPROVAL_REQUIRED_7D' },
        );
      }
      const targetIdx = store.schedule.findIndex(
        (s) => s.id === payload.targetShiftId!.trim(),
      );
      if (targetIdx === -1) {
        throw new StaticApiError('Selected destination shift not found.');
      }
      const targetShift = store.schedule[targetIdx];
      if (isShiftWithin72Hours(targetShift) && !isLead) {
        throw new StaticApiError(
          'Cannot move into a shift that starts within 72 hours.',
          { code: 'SHIFT_LOCKED_72H' },
        );
      }
      const alreadyInTarget = targetShift.participants.some(
        (p) => p.volunteerId === user.id || phoneLookupKey(p.phone) === userPhoneKey,
      );
      if (alreadyInTarget) {
        throw new StaticApiError(
          'You are already signed up for the selected shift.',
        );
      }

      const targetCap = getShiftCapacityState(targetShift);
      const exemptOnTarget =
        user.preferredRole === 'Admin' ||
        isExemptFromShiftLimit({
          role: nextRole,
          preferredRole: user.preferredRole,
          participationMode: nextMode,
        });
      const pendingOnTarget = !exemptOnTarget && targetCap.needsAdminApproval;

      const movedSlot: ShiftParticipant = {
        ...updatedSlot,
        id: `${targetShift.id}-p-${makeId()}`,
        desk:
          targetShift.category === 'registration'
            ? updatedSlot.desk || targetShift.deskType
            : undefined,
        status: 'Pending',
        joinedAt: new Date().toISOString(),
        approvalStatus: pendingOnTarget ? 'pending_admin' : 'approved',
      };

      const nextSourceShift: ShiftSlot = {
        ...sourceShift,
        participants: sourceShift.participants.filter((p) => p.id !== existingSlot.id),
      };
      const nextTargetShift: ShiftSlot = {
        ...targetShift,
        leaders:
          !pendingOnTarget &&
          nextRole === 'Volunteer Lead' &&
          !targetShift.leaders.includes(user.fullName)
            ? [...targetShift.leaders, user.fullName]
            : targetShift.leaders,
        participants: [...targetShift.participants, movedSlot],
      };

      store.schedule[sourceIdx] = nextSourceShift;
      store.schedule[targetIdx] = nextTargetShift;
      recordShiftNotification(store, 'canceled', nextSourceShift, existingSlot, false, {
        actor: user,
        targetParticipants: [existingSlot],
        targetTab: 'schedule',
        markReadForActor: !isLead,
      });
      recordShiftNotification(
        store,
        'joined',
        nextTargetShift,
        movedSlot,
        pendingOnTarget,
        {
          actor: user,
          targetParticipants: [movedSlot],
          targetTab: 'schedule',
          markReadForActor: !isLead,
        },
      );
      saveStore(store);

      return {
        moved: true,
        pendingAdminApproval: pendingOnTarget,
        sourceShift: sanitizeScheduleForViewer([nextSourceShift], user)[0],
        shift: sanitizeScheduleForViewer([nextTargetShift], user)[0],
      };
    }

    const updatedShift: ShiftSlot = {
      ...sourceShift,
      participants: sourceShift.participants.map((p) =>
        p.id === existingSlot.id ? updatedSlot : p,
      ),
    };
    store.schedule[sourceIdx] = updatedShift;
    recordShiftNotification(
      store,
      'participant_updated',
      updatedShift,
      updatedSlot,
      false,
      {
        summary: `${user.nickname?.trim() || user.fullName} updated their shift role/mode (${updatedSlot.role}, ${updatedSlot.participationMode || 'onsite'})`,
        actor: user,
        targetParticipants: [updatedSlot],
        targetTab: 'schedule',
        markReadForActor: !isLead,
      },
    );
    saveStore(store);

    return {
      moved: false,
      pendingAdminApproval:
        getParticipantApprovalStatus(updatedSlot) === 'pending_admin',
      shift: sanitizeScheduleForViewer([updatedShift], user)[0],
    };
  },

  updateShiftStatus(
    shiftId: string,
    status: ShiftStatus,
    participantId?: string,
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');

    const shift = store.schedule[idx];
    if (participantId) {
      store.schedule[idx] = {
        ...shift,
        participants: shift.participants.map((p) =>
          p.id === participantId ? { ...p, status } : p,
        ),
      };
    } else {
      store.schedule[idx] = {
        ...shift,
        status,
        participants: shift.participants.map((p) => ({ ...p, status })),
      };
    }

    const affected = participantId
      ? store.schedule[idx].participants.filter((p) => p.id === participantId)
      : store.schedule[idx].participants;
    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
    recordCustomNotification(store, {
      action: 'shift_status_changed',
      shift: store.schedule[idx],
      volunteerName: affected[0]?.nickname?.trim() || affected[0]?.name || user.nickname?.trim() || user.fullName,
      volunteerPhone: affected[0]?.phone || user.phone,
      volunteerRole: affected[0]?.role || user.preferredRole,
      summary: `${actorLabel} (${user.nickname?.trim() || user.fullName}) marked attendance status as "${status}"${
        status === 'Complete' ? ' — check Certificate & Records' : ''
      }`,
      actor: user,
      targetParticipants: affected,
      targetTab: status === 'Complete' ? 'account' : 'schedule',
      markReadForActor: true,
    });

    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  addActivityIdea(
    shiftId: string,
    text: string,
    authorName?: string,
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = getCurrentUserFromStore(store, tokenOverride);
    if (typeof text !== 'string' || text.trim().length < 2) {
      throw new StaticApiError('Please enter a valid activity idea.');
    }
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');

    const idea = {
      id: makeId('idea-'),
      text: text.trim().slice(0, 240),
      authorName:
        (user ? user.nickname?.trim() || user.fullName : '') ||
        (typeof authorName === 'string' && authorName.trim()
          ? authorName.trim().slice(0, 60)
          : 'Volunteer'),
      createdAt: new Date().toISOString(),
    };

    store.schedule[idx] = {
      ...store.schedule[idx],
      activityIdeas: [...store.schedule[idx].activityIdeas, idea],
    };

    recordCustomNotification(store, {
      action: 'idea_added',
      shift: store.schedule[idx],
      volunteerName: idea.authorName,
      volunteerPhone: user?.phone,
      volunteerRole: user?.preferredRole,
      summary: `${idea.authorName} added an activity idea: "${idea.text}"`,
      actor: user,
      targetParticipants: store.schedule[idx].participants,
      targetTab: 'schedule',
      markReadForActor: Boolean(user),
    });

    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  syncFromWorkspace(
    shifts: ShiftSlot[],
    tokenOverride?: string | null,
  ): ShiftSlot[] {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    store.schedule = shifts;
    saveStore(store);
    return sanitizeScheduleForViewer(store.schedule, user);
  },

  adminCreateShift(
    payload: {
      date: string;
      timeRange: string;
      startTime?: string;
      period: TimePeriod;
      category: ShiftCategory;
      deskType?: RegistrationDeskType;
      activities: string[];
      activitiesLo: string;
      leaders: string[];
      minVolunteers: number;
      maxVolunteers: number;
      status: ShiftStatus;
      notes?: string;
      notesLo?: string;
      roleLabel?: string;
      roleLabelLo?: string;
      cohortYear?: number;
      programCycle?: string;
      isPrepWindow?: boolean;
    },
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const normalizedLeaders = Array.isArray(payload.leaders)
      ? payload.leaders.map((l) => normalizeLeaderName(String(l))).filter(Boolean)
      : [];

    const validCategory: ShiftCategory =
      payload.category === 'registration'
        ? 'registration'
        : payload.category === 'online'
          ? 'online'
          : 'activity';

    const resolvedDate =
      validCategory === 'online'
        ? typeof payload.date === 'string' && isIsoDateString(payload.date)
          ? payload.date.trim()
          : ONLINE_TASK_FLEXIBLE_DATE
        : payload.date;

    const resolvedTimeRange =
      validCategory === 'online'
        ? (payload.timeRange || '').trim() || ONLINE_TASK_DEFAULT_SCHEDULE
        : payload.timeRange.trim();

    const newShiftId =
      validCategory === 'online'
        ? `online-task-${makeId()}`
        : `shift-${resolvedDate}-${makeId()}`;
    const leaderParticipants: ShiftParticipant[] = normalizedLeaders.map(
      (name, idx) => {
        const dir = store.directory.leaders.find(
          (l) => l.name.toLowerCase() === name.toLowerCase(),
        );
        return {
          id: `${newShiftId}-lead-${idx + 1}`,
          name,
          phone: dir?.phone || '02098007890',
          email: `${name.toLowerCase()}@btglaos.org`,
          languages: dir?.languages || 'LA+EN',
          role: 'Volunteer Lead',
          participationMode: validCategory === 'online' ? 'online' : 'onsite',
          status: payload.status || 'Pending',
          joinedAt: new Date().toISOString(),
        };
      },
    );

    const created: ShiftSlot = {
      id: newShiftId,
      date: resolvedDate,
      timeRange: resolvedTimeRange,
      startTime:
        typeof payload.startTime === 'string' && /^\d{2}:\d{2}$/.test(payload.startTime)
          ? payload.startTime
          : validCategory === 'online'
            ? '09:00'
            : resolvedTimeRange.slice(0, 5),
      period:
        payload.period === 'Afternoon' || payload.period === 'Evening'
          ? payload.period
          : 'Morning',
      category: validCategory,
      deskType: validCategory === 'registration' ? payload.deskType : undefined,
      activities: payload.activities.map((a) => String(a).trim()).filter(Boolean),
      activitiesLo:
        typeof payload.activitiesLo === 'string' ? payload.activitiesLo.trim() : '',
      leaders: normalizedLeaders,
      minVolunteers: Number.isFinite(Number(payload.minVolunteers))
        ? Math.max(0, Number(payload.minVolunteers))
        : validCategory === 'online'
          ? 1
          : 2,
      maxVolunteers:
        validCategory === 'registration'
          ? Math.max(1, Number(payload.maxVolunteers) || 1)
          : Math.max(
              MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
              Number(payload.maxVolunteers) || MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
            ),
      participants: leaderParticipants,
      activityIdeas: [],
      status:
        payload.status === 'Complete' || payload.status === 'Not show up'
          ? payload.status
          : 'Pending',
      notes: typeof payload.notes === 'string' ? payload.notes.trim() : undefined,
      notesLo:
        typeof payload.notesLo === 'string' && payload.notesLo.trim()
          ? payload.notesLo.trim()
          : undefined,
      roleLabel:
        typeof payload.roleLabel === 'string'
          ? payload.roleLabel.trim() || undefined
          : undefined,
      roleLabelLo:
        typeof payload.roleLabelLo === 'string' && payload.roleLabelLo.trim()
          ? payload.roleLabelLo.trim()
          : undefined,
      cohortYear:
        typeof payload.cohortYear === 'number' &&
        payload.cohortYear >= 2020 &&
        payload.cohortYear <= 2100
          ? payload.cohortYear
          : isIsoDateString(resolvedDate)
            ? Number(resolvedDate.slice(0, 4))
            : 2027,
      programCycle:
        typeof payload.programCycle === 'string' && payload.programCycle.trim()
          ? payload.programCycle.trim()
          : validCategory === 'online'
            ? 'online-tasks'
            : undefined,
      isPrepWindow:
        validCategory === 'activity' && Boolean(payload.isPrepWindow)
          ? true
          : undefined,
    };

    store.schedule = [...store.schedule, created].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    saveStore(store);
    return sanitizeScheduleForViewer([created], user)[0];
  },

  adminUpdateShift(
    shiftId: string,
    payload: Partial<ShiftSlot>,
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');

    const existing = store.schedule[idx];
    const nextLeaders = Array.isArray(payload.leaders)
      ? payload.leaders.map((l) => normalizeLeaderName(String(l))).filter(Boolean)
      : existing.leaders;

    const nextCategory: ShiftCategory =
      payload.category === 'activity' ||
      payload.category === 'registration' ||
      payload.category === 'online'
        ? payload.category
        : existing.category;

    const nextDate =
      typeof payload.date === 'string'
        ? isIsoDateString(payload.date)
          ? payload.date.trim()
          : nextCategory === 'online' &&
              (!payload.date.trim() ||
                /^(flexible|ongoing)/i.test(payload.date.trim()))
            ? ONLINE_TASK_FLEXIBLE_DATE
            : existing.date
        : existing.date;

    const updated: ShiftSlot = {
      ...existing,
      date: nextDate,
      timeRange:
        typeof payload.timeRange === 'string' && payload.timeRange.trim()
          ? payload.timeRange.trim()
          : nextCategory === 'online'
            ? existing.timeRange || ONLINE_TASK_DEFAULT_SCHEDULE
            : existing.timeRange,
      startTime:
        typeof payload.startTime === 'string' && /^\d{2}:\d{2}$/.test(payload.startTime)
          ? payload.startTime
          : existing.startTime,
      period:
        payload.period === 'Morning' ||
        payload.period === 'Afternoon' ||
        payload.period === 'Evening'
          ? payload.period
          : existing.period,
      category: nextCategory,
      deskType: payload.deskType ?? existing.deskType,
      activities:
        Array.isArray(payload.activities) && payload.activities.length > 0
          ? payload.activities.map((a) => String(a).trim()).filter(Boolean)
          : existing.activities,
      activitiesLo:
        typeof payload.activitiesLo === 'string'
          ? payload.activitiesLo.trim()
          : existing.activitiesLo,
      leaders: nextLeaders,
      minVolunteers:
        typeof payload.minVolunteers === 'number' && payload.minVolunteers >= 0
          ? payload.minVolunteers
          : existing.minVolunteers,
      maxVolunteers:
        typeof payload.maxVolunteers === 'number' && payload.maxVolunteers >= 1
          ? (payload.category || existing.category) === 'registration'
            ? payload.maxVolunteers
            : Math.max(MIN_STANDARD_VOLUNTEERS_PER_SHIFT, payload.maxVolunteers)
          : (payload.category || existing.category) === 'registration' &&
              existing.maxVolunteers >= 1
            ? existing.maxVolunteers
            : Math.max(MIN_STANDARD_VOLUNTEERS_PER_SHIFT, existing.maxVolunteers),
      status:
        payload.status === 'Pending' ||
        payload.status === 'Complete' ||
        payload.status === 'Not show up'
          ? payload.status
          : existing.status,
      notes: typeof payload.notes === 'string' ? payload.notes.trim() : existing.notes,
      notesLo:
        typeof payload.notesLo === 'string'
          ? payload.notesLo.trim() || undefined
          : existing.notesLo,
      roleLabel:
        typeof payload.roleLabel === 'string'
          ? payload.roleLabel.trim() || undefined
          : existing.roleLabel,
      roleLabelLo:
        typeof payload.roleLabelLo === 'string'
          ? payload.roleLabelLo.trim() || undefined
          : existing.roleLabelLo,
      cohortYear:
        typeof payload.cohortYear === 'number' &&
        payload.cohortYear >= 2020 &&
        payload.cohortYear <= 2100
          ? payload.cohortYear
          : existing.cohortYear,
      programCycle:
        typeof payload.programCycle === 'string'
          ? payload.programCycle.trim() || undefined
          : existing.programCycle,
      isPrepWindow:
        typeof payload.isPrepWindow === 'boolean'
          ? payload.isPrepWindow
            ? true
            : undefined
          : existing.isPrepWindow,
    };

    store.schedule[idx] = updated;
    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
    recordCustomNotification(store, {
      action: updated.status !== existing.status ? 'shift_status_changed' : 'shift_updated',
      shift: updated,
      volunteerName: user.fullName,
      volunteerPhone: user.phone,
      volunteerRole: user.preferredRole,
      summary: `${actorLabel} (${user.fullName}) updated shift`,
      actor: user,
      targetParticipants: updated.participants,
      targetTab: 'schedule',
      markReadForActor: true,
    });
    saveStore(store);
    return sanitizeScheduleForViewer([updated], user)[0];
  },

  adminDeleteShift(shiftId: string, tokenOverride?: string | null): void {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const targetShift = store.schedule.find((s) => s.id === shiftId);
    if (!targetShift) throw new StaticApiError('Shift not found.');
    store.schedule = store.schedule.filter((s) => s.id !== shiftId);
    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
    recordCustomNotification(store, {
      action: 'shift_deleted',
      shift: targetShift,
      volunteerName: user.fullName,
      volunteerPhone: user.phone,
      volunteerRole: user.preferredRole,
      summary: `${actorLabel} (${user.fullName}) removed this shift from the schedule`,
      actor: user,
      targetParticipants: targetShift.participants,
      targetTab: 'schedule',
      markReadForActor: true,
    });
    saveStore(store);
  },

  adminRestoreShifts(
    shifts: ShiftSlot[],
    tokenOverride?: string | null,
  ): ShiftSlot[] {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const nextById = new Map<string, ShiftSlot>(
      store.schedule.map((s) => [s.id, s]),
    );
    for (const snap of shifts) {
      if (snap && snap.id && /^\d{4}-\d{2}-\d{2}$/.test(snap.date)) {
        nextById.set(snap.id, snap);
      }
    }
    store.schedule = Array.from(nextById.values()).sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    saveStore(store);
    return sanitizeScheduleForViewer(store.schedule, user);
  },

  adminRemoveCalendarDate(
    date: string,
    scope: 'project' | 'prep' | 'all' = 'project',
    tokenOverride?: string | null,
  ): { removedShiftIds: string[]; shifts: ShiftSlot[] } {
    const store = loadStore();
    const user = requireAdminUser(store, tokenOverride);
    const removedShifts: ShiftSlot[] = [];
    store.schedule = store.schedule.filter((s) => {
      if (s.category !== 'activity' || s.date !== date) return true;
      if (scope === 'prep' && !s.isPrepWindow) return true;
      if (scope === 'project' && Boolean(s.isPrepWindow)) return true;
      removedShifts.push(s);
      return false;
    });

    if (removedShifts.length === 0) {
      throw new StaticApiError('No calendar shifts found for this date.');
    }

    const affectedParticipants = removedShifts.flatMap((s) => s.participants);
    const affectedLeaders = Array.from(
      new Set(removedShifts.flatMap((s) => s.leaders)),
    );
    recordCustomNotification(store, {
      action: 'shift_deleted',
      shift: {
        id: removedShifts[0].id,
        date,
        timeRange: `${removedShifts.length} shift(s) removed`,
        activities: Array.from(
          new Set(removedShifts.flatMap((s) => s.activities)),
        ).slice(0, 4),
        leaders: affectedLeaders,
        participants: affectedParticipants,
      },
      volunteerName: user.fullName,
      volunteerPhone: user.phone,
      volunteerRole: user.preferredRole,
      summary: `Admin (${user.fullName}) removed ${date} (${removedShifts.length} shift(s)) from the Schedule Calendar`,
      actor: user,
      targetParticipants: affectedParticipants,
      targetTab: 'schedule',
      markReadForActor: true,
    });
    saveStore(store);
    return {
      removedShiftIds: removedShifts.map((s) => s.id),
      shifts: sanitizeScheduleForViewer(store.schedule, user),
    };
  },

  adminAddParticipant(
    shiftId: string,
    payload: {
      name: string;
      nickname?: string;
      phone: string;
      email?: string;
      languages: SpokenLanguages;
      role: VolunteerRole;
      participationMode?: ParticipationMode;
      status?: ShiftStatus;
    },
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');
    if (!payload.name || payload.name.trim().length < 2) {
      throw new StaticApiError('Volunteer name is required.');
    }

    const shift = store.schedule[idx];
    const effectiveMode: ParticipationMode =
      payload.participationMode ||
      (shift.category === 'online' ? 'online' : 'onsite');
    const cap = getShiftCapacityState(shift);
    const exempt = isExemptFromShiftLimit({
      role: payload.role,
      participationMode: effectiveMode,
    });
    const isAdminActor = user.preferredRole === 'Admin';
    const needsApproval = !exempt && cap.needsAdminApproval && !isAdminActor;

    const normalizedManualPhone =
      payload.phone && payload.phone.trim()
        ? normalizePhone(payload.phone)
        : '020 00000000';
    const matchedAccount = store.users.find(
      (u) => phoneLookupKey(u.phone) === phoneLookupKey(normalizedManualPhone),
    );
    const cleanManualNickname =
      typeof payload.nickname === 'string' && payload.nickname.trim()
        ? payload.nickname.trim().replace(/\s+/g, ' ').slice(0, 60)
        : matchedAccount?.nickname?.trim() || undefined;

    const newParticipant: ShiftParticipant = {
      id: `${shift.id}-m-${makeId()}`,
      volunteerId: matchedAccount?.id,
      name: payload.name.trim().slice(0, 100),
      nickname: cleanManualNickname,
      phone: normalizedManualPhone,
      email: payload.email?.trim() || undefined,
      languages: payload.languages,
      role: payload.role,
      participationMode: effectiveMode,
      status: payload.status || 'Pending',
      joinedAt: new Date().toISOString(),
      approvalStatus: needsApproval ? 'pending_admin' : 'approved',
      approvedBy:
        !exempt && cap.needsAdminApproval && isAdminActor
          ? user.fullName
          : undefined,
      approvedAt:
        !exempt && cap.needsAdminApproval && isAdminActor
          ? new Date().toISOString()
          : undefined,
    };

    const nextLeaders =
      newParticipant.role === 'Volunteer Lead' &&
      !shift.leaders.includes(newParticipant.name)
        ? [...shift.leaders, newParticipant.name]
        : shift.leaders;

    store.schedule[idx] = {
      ...shift,
      leaders: nextLeaders,
      participants: [...shift.participants, newParticipant],
    };
    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
    const actorDisplay = user.nickname?.trim() || user.fullName;
    const participantDisplay =
      newParticipant.nickname?.trim() || newParticipant.name;
    recordShiftNotification(
      store,
      'participant_added',
      store.schedule[idx],
      newParticipant,
      needsApproval,
      {
        summary: `${actorLabel} (${actorDisplay}) added ${participantDisplay} to this shift (${newParticipant.role})`,
        actor: user,
        targetParticipants: [newParticipant],
        targetTab: 'schedule',
        markReadForActor: true,
      },
    );
    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  adminUpdateParticipant(
    shiftId: string,
    participantId: string,
    payload: {
      name?: string;
      nickname?: string;
      phone?: string;
      email?: string;
      languages?: SpokenLanguages;
      role?: VolunteerRole;
      participationMode?: ParticipationMode;
      status?: ShiftStatus;
    },
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');

    const shift = store.schedule[idx];
    if (!shift.participants.some((p) => p.id === participantId)) {
      throw new StaticApiError('Participant not found.');
    }

    store.schedule[idx] = {
      ...shift,
      participants: shift.participants.map((p) => {
        if (p.id !== participantId) return p;
        return {
          ...p,
          name:
            typeof payload.name === 'string' && payload.name.trim()
              ? payload.name.trim()
              : p.name,
          nickname:
            typeof payload.nickname === 'string'
              ? payload.nickname.trim().replace(/\s+/g, ' ').slice(0, 60) || undefined
              : p.nickname,
          phone:
            typeof payload.phone === 'string' && payload.phone.trim()
              ? normalizePhone(payload.phone)
              : p.phone,
          email:
            typeof payload.email === 'string'
              ? payload.email.trim() || undefined
              : p.email,
          languages: payload.languages || p.languages,
          role: payload.role || p.role,
          participationMode: payload.participationMode || p.participationMode,
          status: payload.status || p.status,
        };
      }),
    };

    const updated = store.schedule[idx].participants.find(
      (p) => p.id === participantId,
    );
    if (updated) {
      const actorLabel =
        user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
      recordShiftNotification(
        store,
        'participant_updated',
        store.schedule[idx],
        updated,
        false,
        {
          summary: `${actorLabel} (${user.nickname?.trim() || user.fullName}) updated ${updated.nickname?.trim() || updated.name}'s shift slot`,
          actor: user,
          targetParticipants: [updated],
          targetTab: updated.status === 'Complete' ? 'account' : 'schedule',
          markReadForActor: true,
        },
      );
    }
    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  adminDecideShiftApproval(
    shiftId: string,
    participantId: string,
    decision: 'approve' | 'decline',
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireAdminUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');
    const shift = store.schedule[idx];
    const target = shift.participants.find((p) => p.id === participantId);
    if (!target) throw new StaticApiError('Participant not found.');

    if (decision === 'decline') {
      store.schedule[idx] = {
        ...shift,
        participants: shift.participants.filter((p) => p.id !== participantId),
      };
    } else {
      const nowIso = new Date().toISOString();
      const nextLeaders =
        target.role === 'Volunteer Lead' && !shift.leaders.includes(target.name)
          ? [...shift.leaders, target.name]
          : shift.leaders;
      store.schedule[idx] = {
        ...shift,
        leaders: nextLeaders,
        participants: shift.participants.map((p) =>
          p.id === participantId
            ? {
                ...p,
                approvalStatus: 'approved',
                approvedBy: user.fullName,
                approvedAt: nowIso,
              }
            : p,
        ),
      };
    }

    recordShiftNotification(
      store,
      decision === 'approve' ? 'admin_approved' : 'admin_declined',
      store.schedule[idx],
      target,
      false,
      {
        summary:
          decision === 'approve'
            ? `Admin (${user.nickname?.trim() || user.fullName}) approved ${target.nickname?.trim() || target.name}'s extra volunteer spot (6th+)`
            : `Admin (${user.nickname?.trim() || user.fullName}) declined ${target.nickname?.trim() || target.name}'s extra shift request — please choose another open shift`,
        actor: user,
        targetParticipants: [target],
        targetTab: 'schedule',
        markReadForActor: true,
      },
    );
    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  decideCancelRequest(
    shiftId: string,
    participantId: string,
    decision: 'approve' | 'decline',
    note?: string,
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');
    const shift = store.schedule[idx];
    const target = shift.participants.find((p) => p.id === participantId);
    if (!target) throw new StaticApiError('Participant not found.');
    const cancelReq = target.cancelRequest;
    if (!cancelReq || cancelReq.status !== 'pending_approval') {
      throw new StaticApiError(
        'This volunteer does not have a pending cancellation request.',
      );
    }

    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 200) : '';
    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
    if (decision === 'approve') {
      store.schedule[idx] = {
        ...shift,
        participants: shift.participants.filter((p) => p.id !== participantId),
      };
    } else {
      store.schedule[idx] = {
        ...shift,
        participants: shift.participants.map((p) => {
          if (p.id !== participantId) return p;
          const { cancelRequest: _cleared, ...rest } = p;
          return rest;
        }),
      };
    }

    recordShiftNotification(
      store,
      decision === 'approve' ? 'cancel_approved' : 'cancel_declined',
      store.schedule[idx],
      target,
      false,
      {
        summary:
          decision === 'approve'
            ? `${actorLabel} (${user.nickname?.trim() || user.fullName}) verified coverage (${cancelReq.coverVolunteer}) & approved ${target.nickname?.trim() || target.name}'s shift cancellation${cleanNote ? ` — ${cleanNote}` : ''}`
            : `${actorLabel} (${user.nickname?.trim() || user.fullName}) declined ${target.nickname?.trim() || target.name}'s cancellation request — please attend or arrange verified coverage${cleanNote ? ` (${cleanNote})` : ''}`,
        actor: user,
        targetParticipants: [target],
        targetTab: 'schedule',
        markReadForActor: true,
      },
    );
    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  confirmMyShiftCompletion(
    shiftId: string,
    completed: boolean,
    note?: string,
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');
    const shift = store.schedule[idx];
    const userPhoneKey = phoneLookupKey(user.phone);
    const target = shift.participants.find(
      (p) =>
        p.volunteerId === user.id ||
        (userPhoneKey.length >= 7 && phoneLookupKey(p.phone) === userPhoneKey),
    );
    if (!target) {
      throw new StaticApiError(
        'You can only confirm completion for shifts you are registered on.',
      );
    }
    if ((target.approvalStatus || 'approved') !== 'approved') {
      throw new StaticApiError(
        'Your shift registration is still pending approval.',
      );
    }
    if (
      target.status === 'Complete' ||
      target.completionConfirm?.status === 'leader_verified'
    ) {
      throw new StaticApiError(
        'This shift has already been verified as Completed by a Volunteer Leader.',
      );
    }

    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 160) : '';
    const nowIso = new Date().toISOString();
    let updatedParticipant: ShiftParticipant = target;
    store.schedule[idx] = {
      ...shift,
      participants: shift.participants.map((p) => {
        if (p.id !== target.id) return p;
        if (completed) {
          updatedParticipant = {
            ...p,
            completionConfirm: {
              status: 'volunteer_confirmed',
              confirmedAt: nowIso,
              ...(cleanNote ? { note: cleanNote } : {}),
            },
          };
        } else {
          const { completionConfirm: _cleared, ...rest } = p;
          updatedParticipant = rest;
        }
        return updatedParticipant;
      }),
    };

    const actorName = user.nickname?.trim() || user.fullName;
    recordShiftNotification(
      store,
      'completion_confirmed',
      store.schedule[idx],
      updatedParticipant,
      false,
      {
        summary: completed
          ? `${actorName} confirmed shift "Completed" — waiting for Volunteer Leader verification${cleanNote ? ` (${cleanNote})` : ''}`
          : `${actorName} reverted their shift completion confirmation back to Pending`,
        actor: user,
        targetTab: 'account',
        markReadForActor: true,
      },
    );
    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  verifyParticipantCompletion(
    shiftId: string,
    participantId: string,
    decision: 'verify' | 'decline' | 'mark_no_show',
    note?: string,
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');
    const shift = store.schedule[idx];
    const target = shift.participants.find((p) => p.id === participantId);
    if (!target) throw new StaticApiError('Participant not found.');

    // If a shift has 2+ Volunteer Leads, a single Lead's verification is final — no second Lead confirmation needed
    if (
      decision === 'verify' &&
      target.status === 'Complete' &&
      target.completionConfirm?.status === 'leader_verified'
    ) {
      return sanitizeScheduleForViewer([shift], user)[0];
    }

    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 160) : '';
    const actorDisplay = user.nickname?.trim() || user.fullName;
    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Leader';
    const nowIso = new Date().toISOString();

    let updatedParticipant: ShiftParticipant = target;
    store.schedule[idx] = {
      ...shift,
      participants: shift.participants.map((p) => {
        if (p.id !== participantId) return p;
        if (decision === 'verify') {
          updatedParticipant = {
            ...p,
            status: 'Complete',
            completionConfirm: {
              status: 'leader_verified',
              confirmedAt: p.completionConfirm?.confirmedAt || nowIso,
              verifiedBy: user.fullName,
              verifiedAt: nowIso,
              ...(cleanNote ? { note: cleanNote } : {}),
            },
          };
        } else {
          updatedParticipant = {
            ...p,
            status: decision === 'mark_no_show' ? 'Not show up' : 'Pending',
            completionConfirm: {
              status: 'leader_declined',
              confirmedAt: p.completionConfirm?.confirmedAt,
              verifiedBy: user.fullName,
              verifiedAt: nowIso,
              ...(cleanNote ? { note: cleanNote } : {}),
            },
          };
        }
        return updatedParticipant;
      }),
    };

    const targetDisplay = target.nickname?.trim() || target.name;
    const hasCoLeads = shift.leaders.length > 1;
    recordShiftNotification(
      store,
      decision === 'verify' ? 'completion_verified' : 'completion_declined',
      store.schedule[idx],
      updatedParticipant,
      false,
      {
        summary:
          decision === 'verify'
            ? `${actorLabel} (${actorDisplay}) verified ${targetDisplay}'s shift as Completed${hasCoLeads ? ' (no other Lead confirmation needed)' : ''} — ready for Admin End-of-Project Certificate approval${cleanNote ? ` (${cleanNote})` : ''}`
            : decision === 'mark_no_show'
              ? `${actorLabel} (${actorDisplay}) marked ${targetDisplay} as Not Show Up${cleanNote ? ` (${cleanNote})` : ''}`
              : `${actorLabel} (${actorDisplay}) returned ${targetDisplay}'s completion confirmation to Pending${cleanNote ? ` (${cleanNote})` : ''}`,
        actor: user,
        targetParticipants: [updatedParticipant],
        targetTab: 'account',
        markReadForActor: true,
      },
    );
    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  adminRecordOnlineVolunteer(
    payload: {
      name: string;
      taskTitle: string;
      date: string;
      phone?: string;
      email?: string;
      languages: SpokenLanguages;
      status: ShiftStatus;
    },
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireAdminUser(store, tokenOverride);
    if (!payload.name || payload.name.trim().length < 2) {
      throw new StaticApiError('Volunteer full name is required.');
    }

    const task =
      payload.taskTitle && payload.taskTitle.trim().length >= 2
        ? payload.taskTitle.trim().slice(0, 140)
        : 'Online Volunteer Support';
    const shiftDate = /^\d{4}-\d{2}-\d{2}$/.test(payload.date || '')
      ? payload.date
      : new Date().toISOString().slice(0, 10);

    let targetIndex = store.schedule.findIndex(
      (s) =>
        s.category === 'online' &&
        s.date === shiftDate &&
        s.activities.some((a) => a.toLowerCase() === task.toLowerCase()),
    );

    const normalizedOnlinePhone =
      payload.phone && payload.phone.trim()
        ? normalizePhone(payload.phone)
        : '020 00000000';
    const matchedOnlineUser = store.users.find(
      (u) => phoneLookupKey(u.phone) === phoneLookupKey(normalizedOnlinePhone),
    );
    const newParticipant: ShiftParticipant = {
      id: makeId('online-vol-'),
      volunteerId: matchedOnlineUser?.id,
      name: payload.name.trim().slice(0, 100),
      nickname: matchedOnlineUser?.nickname?.trim() || undefined,
      phone: normalizedOnlinePhone,
      email: payload.email?.trim() || undefined,
      languages: payload.languages,
      role: 'Volunteer',
      participationMode: 'online',
      status: payload.status || 'Complete',
      joinedAt: new Date().toISOString(),
    };

    if (targetIndex === -1) {
      const shiftId = `online-${shiftDate}-${makeId()}`;
      const createdShift: ShiftSlot = {
        id: shiftId,
        date: shiftDate,
        timeRange: 'Flexible (Online)',
        startTime: '09:00',
        period: 'Morning',
        category: 'online',
        activities: [task.startsWith('Online:') ? task : `Online: ${task}`],
        activitiesLo: `ອອນລາຍ: ${task}`,
        leaders:
          user.preferredRole === 'Volunteer Lead' && user.fullName
            ? [user.fullName]
            : [],
        minVolunteers: 1,
        maxVolunteers: 10,
        participants: [newParticipant],
        activityIdeas: [],
        status: payload.status || 'Complete',
        notes: 'Recorded via Admin Online Volunteer Entry',
      };
      store.schedule = [...store.schedule, createdShift].sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
      );
      targetIndex = store.schedule.findIndex((s) => s.id === shiftId);
    } else {
      const existing = store.schedule[targetIndex];
      store.schedule[targetIndex] = {
        ...existing,
        maxVolunteers: Math.max(
          existing.maxVolunteers,
          existing.participants.length + 1,
        ),
        participants: [...existing.participants, newParticipant],
      };
    }

    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
    recordShiftNotification(
      store,
      'participant_added',
      store.schedule[targetIndex],
      newParticipant,
      false,
      {
        summary: `${actorLabel} (${user.nickname?.trim() || user.fullName}) recorded Online Volunteer "${newParticipant.nickname?.trim() || newParticipant.name}" (${newParticipant.status})`,
        actor: user,
        targetParticipants: [newParticipant],
        targetTab: 'account',
        markReadForActor: true,
      },
    );
    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[targetIndex]], user)[0];
  },

  adminRemoveParticipant(
    shiftId: string,
    participantId: string,
    tokenOverride?: string | null,
  ): ShiftSlot {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const idx = store.schedule.findIndex((s) => s.id === shiftId);
    if (idx === -1) throw new StaticApiError('Shift not found.');
    const shift = store.schedule[idx];
    const removed = shift.participants.find((p) => p.id === participantId);
    store.schedule[idx] = {
      ...shift,
      participants: shift.participants.filter((p) => p.id !== participantId),
    };
    if (removed) {
      const actorLabel =
        user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
      recordShiftNotification(
        store,
        'participant_removed',
        store.schedule[idx],
        removed,
        false,
        {
          summary: `${actorLabel} (${user.fullName}) removed ${removed.name} from this shift`,
          actor: user,
          targetParticipants: [removed],
          targetTab: 'schedule',
          markReadForActor: true,
        },
      );
    }
    saveStore(store);
    return sanitizeScheduleForViewer([store.schedule[idx]], user)[0];
  },

  adminUpdateDirectory(
    payload: Partial<StaticSupportDirectoryState>,
    tokenOverride?: string | null,
  ): StaticSupportDirectoryState {
    const store = loadStore();
    requireLeadOrAdminUser(store, tokenOverride);
    if (Array.isArray(payload.leaders)) {
      store.directory.leaders = dedupeStaticLeaderContacts(payload.leaders);
    }
    if (payload.hospitalContact && typeof payload.hospitalContact.phone === 'string') {
      store.directory.hospitalContact = {
        nameEn: String(
          payload.hospitalContact.nameEn || store.directory.hospitalContact.nameEn,
        ),
        nameLo: String(
          payload.hospitalContact.nameLo || store.directory.hospitalContact.nameLo,
        ),
        phone: normalizePhone(payload.hospitalContact.phone),
      };
    }
    if (
      typeof payload.whatsappInviteUrl === 'string' &&
      payload.whatsappInviteUrl.trim().startsWith('https://')
    ) {
      store.directory.whatsappInviteUrl = payload.whatsappInviteUrl.trim();
    }
    const sanitizeOptionalHttpUrl = (val: unknown): string | undefined => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim().slice(0, 1000);
      if (!trimmed) return '';
      if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
        return trimmed;
      }
      return undefined;
    };
    const cleanHospitalMapUrl = sanitizeOptionalHttpUrl(payload.hospitalMapUrl);
    if (cleanHospitalMapUrl !== undefined) {
      store.directory.hospitalMapUrl = cleanHospitalMapUrl || undefined;
    }
    const cleanGoogleMapsUrl = sanitizeOptionalHttpUrl(payload.googleMapsUrl);
    if (cleanGoogleMapsUrl !== undefined) {
      store.directory.googleMapsUrl = cleanGoogleMapsUrl || undefined;
    }
    const cleanDriveDocsUrl = sanitizeOptionalHttpUrl(payload.driveDocsUrl);
    if (cleanDriveDocsUrl !== undefined) {
      store.directory.driveDocsUrl = cleanDriveDocsUrl || undefined;
    }
    if (Array.isArray(payload.registrationBriefs)) {
      const sanitizedBriefs: TaskBrief[] = payload.registrationBriefs
        .slice(0, 30)
        .map((b, idx) => {
          const roleEn = String(b?.roleEn || '').trim().slice(0, 120);
          const roleLo = String(b?.roleLo || '').trim().slice(0, 120);
          const summaryEn = String(b?.summaryEn || '').trim().slice(0, 500);
          const summaryLo = String(b?.summaryLo || '').trim().slice(0, 500);
          const languageNeed = String(b?.languageNeed || 'LA / LA+EN')
            .trim()
            .slice(0, 60);
          const responsibilitiesEn = Array.isArray(b?.responsibilitiesEn)
            ? b.responsibilitiesEn
                .map((r) => String(r || '').trim().slice(0, 400))
                .filter(Boolean)
                .slice(0, 20)
            : [];
          const responsibilitiesLo = Array.isArray(b?.responsibilitiesLo)
            ? b.responsibilitiesLo
                .map((r) => String(r || '').trim().slice(0, 400))
                .filter(Boolean)
                .slice(0, 20)
            : [];
          return {
            id:
              typeof b?.id === 'string' && b.id.trim()
                ? b.id.trim().slice(0, 80)
                : `brief-${Date.now()}-${idx}`,
            roleEn: roleEn || roleLo || 'Task Role',
            roleLo: roleLo || roleEn || 'ໜ້າວຽກ',
            summaryEn: summaryEn || summaryLo,
            summaryLo: summaryLo || summaryEn,
            languageNeed: languageNeed || 'LA / LA+EN',
            responsibilitiesEn:
              responsibilitiesEn.length > 0
                ? responsibilitiesEn
                : responsibilitiesLo,
            responsibilitiesLo:
              responsibilitiesLo.length > 0
                ? responsibilitiesLo
                : responsibilitiesEn,
          };
        })
        .filter((b) => b.roleEn.length > 0);
      store.directory.registrationBriefs =
        sanitizedBriefs.length > 0 ? sanitizedBriefs : undefined;
    }
    saveStore(store);
    return store.directory;
  },

  adminUpdateGuidelines(
    guidelines: GuidelineSection[],
    tokenOverride?: string | null,
  ): GuidelineSection[] {
    const store = loadStore();
    requireLeadOrAdminUser(store, tokenOverride);
    store.guidelines = guidelines.slice(0, 30).map((sec, sIdx) => {
      const titleEn = String(sec?.titleEn || '').trim().slice(0, 140);
      const titleLo = String(sec?.titleLo || '').trim().slice(0, 140);
      const subtitleEn = String(sec?.subtitleEn || '').trim().slice(0, 300);
      const subtitleLo = String(sec?.subtitleLo || '').trim().slice(0, 300);
      const items = Array.isArray(sec?.items)
        ? sec.items
            .slice(0, 50)
            .map((it, iIdx) => {
              const en = String(it?.en || '').trim().slice(0, 600);
              const lo = String(it?.lo || '').trim().slice(0, 600);
              return {
                id:
                  typeof it?.id === 'string' && it.id.trim()
                    ? it.id.trim().slice(0, 80)
                    : `item-${Date.now()}-${sIdx}-${iIdx}`,
                en: en || lo,
                lo: lo || en,
              };
            })
            .filter((it) => it.en.length > 0 || it.lo.length > 0)
        : [];
      return {
        id:
          typeof sec?.id === 'string' && sec.id.trim()
            ? sec.id.trim().slice(0, 80)
            : `section-${Date.now()}-${sIdx}`,
        titleEn: titleEn || titleLo || 'Guideline Section',
        titleLo: titleLo || titleEn || 'ໝວດຄູ່ມື',
        subtitleEn: subtitleEn || subtitleLo,
        subtitleLo: subtitleLo || subtitleEn,
        items,
      };
    });
    saveStore(store);
    return store.guidelines;
  },

  saveCertificateDetails(
    payload: {
      fullName: string;
      certificateType?: CertificateType;
      periodLabel?: string;
      note?: string;
      leaderVerificationNote?: string;
      source?: 'shift' | 'manual';
    },
    tokenOverride?: string | null,
  ): {
    record: CertificateVerificationRecord;
    certificateRecords: CertificateVerificationRecord[];
  } {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    if (!payload.fullName || payload.fullName.trim().length < 2) {
      throw new StaticApiError('Recipient full name is required.');
    }

    const cleanName = payload.fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
    const key = normalizeCertificateNameKey(cleanName);
    const existing = store.certificateApprovals.find(
      (r) =>
        normalizeCertificateNameKey(r.fullName || r.key) === key ||
        normalizeCertificateNameKey(r.key) === key,
    );

    const isAlreadyApproved = Boolean(existing?.verified);
    if (isAlreadyApproved && user.preferredRole !== 'Admin') {
      throw new StaticApiError(
        'This certificate is already approved and frozen by Admin.',
      );
    }

    const cleanPeriod =
      typeof payload.periodLabel === 'string'
        ? payload.periodLabel.trim().length > 0
          ? payload.periodLabel.trim().slice(0, 80)
          : 'January 2027'
        : existing?.periodLabel || 'January 2027';

    const nextAdminNote =
      user.preferredRole === 'Admin' && typeof payload.note === 'string'
        ? payload.note.trim()
          ? payload.note.trim().slice(0, 160)
          : undefined
        : existing?.note;

    const nextLeaderNote =
      typeof payload.leaderVerificationNote === 'string'
        ? payload.leaderVerificationNote.trim()
          ? payload.leaderVerificationNote.trim().slice(0, 160)
          : undefined
        : existing?.leaderVerificationNote;

    // Approval Freeze: never alter Full Name, Certificate Type, or Month / Year of an already-approved certificate
    const record: CertificateVerificationRecord = {
      ...(existing || {}),
      key,
      fullName: existing?.fullName || cleanName,
      certificateType: isAlreadyApproved
        ? existing!.certificateType
        : payload.certificateType || existing?.certificateType || 'volunteer',
      periodLabel: isAlreadyApproved ? existing!.periodLabel : cleanPeriod,
      verified: existing?.verified ?? false,
      note: nextAdminNote,
      leaderVerificationNote: nextLeaderNote,
      source:
        payload.source === 'manual' || existing?.source === 'manual'
          ? 'manual'
          : 'shift',
    };

    store.certificateApprovals = [
      ...store.certificateApprovals.filter(
        (r) =>
          normalizeCertificateNameKey(r.fullName || r.key) !== key &&
          normalizeCertificateNameKey(r.key) !== key,
      ),
      record,
    ];
    saveStore(store);

    return {
      record,
      certificateRecords: store.certificateApprovals,
    };
  },

  leadVerifyCertificateRecord(
    payload: {
      fullName: string;
      leaderVerified?: boolean;
      note?: string;
      periodLabel?: string;
      certificateType?: CertificateType;
    },
    tokenOverride?: string | null,
  ): {
    record: CertificateVerificationRecord;
    certificateRecords: CertificateVerificationRecord[];
  } {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    if (!payload.fullName || payload.fullName.trim().length < 2) {
      throw new StaticApiError('Volunteer full name is required.');
    }

    const cleanName = payload.fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
    const key = normalizeCertificateNameKey(cleanName);
    const existing = store.certificateApprovals.find(
      (r) =>
        normalizeCertificateNameKey(r.fullName || r.key) === key ||
        normalizeCertificateNameKey(r.key) === key,
    );

    const cleanPeriod =
      typeof payload.periodLabel === 'string'
        ? payload.periodLabel.trim().length > 0
          ? payload.periodLabel.trim().slice(0, 80)
          : 'January 2027'
        : existing?.periodLabel || 'January 2027';

    const nextLeaderVerified =
      typeof payload.leaderVerified === 'boolean' ? payload.leaderVerified : true;
    const nowIso = new Date().toISOString();
    const cleanNote =
      typeof payload.note === 'string'
        ? payload.note.trim()
          ? payload.note.trim().slice(0, 160)
          : undefined
        : existing?.leaderVerificationNote;

    // Approval Freeze: never alter Full Name, Certificate Type, or Month/Year of an already-approved certificate
    const isAlreadyApproved = Boolean(existing?.verified);
    const record: CertificateVerificationRecord = {
      ...(existing || {}),
      key,
      fullName: existing?.fullName || cleanName,
      certificateType: isAlreadyApproved
        ? existing!.certificateType
        : payload.certificateType || existing?.certificateType || 'volunteer',
      periodLabel: isAlreadyApproved ? existing!.periodLabel : cleanPeriod,
      verified: existing?.verified ?? false,
      source: existing?.source === 'manual' ? 'manual' : 'shift',
      leaderVerified: isAlreadyApproved ? true : nextLeaderVerified,
      leaderVerifiedBy: isAlreadyApproved
        ? existing?.leaderVerifiedBy || user.fullName
        : nextLeaderVerified
          ? user.fullName
          : undefined,
      leaderVerifiedAt: isAlreadyApproved
        ? existing?.leaderVerifiedAt || nowIso
        : nextLeaderVerified
          ? nowIso
          : undefined,
      leaderVerificationNote: nextLeaderVerified ? cleanNote : undefined,
    };

    store.certificateApprovals = [
      ...store.certificateApprovals.filter(
        (r) =>
          normalizeCertificateNameKey(r.fullName || r.key) !== key &&
          normalizeCertificateNameKey(r.key) !== key,
      ),
      record,
    ];

    let completedCount = 0;
    const assignedLeaders = new Set<string>();
    for (const s of store.schedule) {
      for (const p of s.participants) {
        if ((p.approvalStatus || 'approved') !== 'approved') continue;
        if (normalizeCertificateNameKey(p.name) !== key) continue;
        if (p.status === 'Complete') completedCount += 1;
        s.leaders.forEach((l) => {
          const norm = normalizeLeaderName(l);
          if (norm) assignedLeaders.add(norm);
        });
      }
    }

    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Leader';
    recordCustomNotification(store, {
      action: 'certificate_leader_verified',
      volunteerName: record.fullName,
      shiftLeaders: Array.from(assignedLeaders),
      summary: nextLeaderVerified
        ? `${actorLabel} (${user.fullName}) verified ${record.fullName}'s attendance record (${completedCount} completed shift${completedCount === 1 ? '' : 's'}) — ready for Admin final certificate approval${record.earlyRequest ? ' (Early Request)' : ''}`
        : `${actorLabel} (${user.fullName}) cleared Step 1 leader verification for ${record.fullName}`,
      actor: user,
      targetTab: 'account',
      markReadForActor: true,
    });
    saveStore(store);

    return {
      record,
      certificateRecords: store.certificateApprovals,
    };
  },

  requestEarlyCertificate(
    payload?: { note?: string; periodLabel?: string },
    tokenOverride?: string | null,
  ): {
    record: CertificateVerificationRecord;
    certificateRecords: CertificateVerificationRecord[];
  } {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    const cleanName = user.fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
    const key = normalizeCertificateNameKey(cleanName);
    const existing = store.certificateApprovals.find(
      (r) =>
        normalizeCertificateNameKey(r.fullName || r.key) === key ||
        normalizeCertificateNameKey(r.key) === key,
    );

    if (existing?.verified) {
      throw new StaticApiError(
        'Your certificate has already been approved by Admin.',
      );
    }

    const todayLaos = new Date(Date.now() + 7 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    let completedCount = 0;
    let pendingLeaderVerifyCount = 0;
    let remainingScheduledCount = 0;
    let hasUnassignedLeaderShift = false;
    const assignedLeaders = new Set<string>();

    for (const s of store.schedule) {
      for (const p of s.participants) {
        if ((p.approvalStatus || 'approved') !== 'approved') continue;
        if (normalizeCertificateNameKey(p.name) !== key) continue;
        if (s.leaders.length === 0) {
          hasUnassignedLeaderShift = true;
        } else {
          s.leaders.forEach((l) => {
            const norm = normalizeLeaderName(l);
            if (norm) assignedLeaders.add(norm);
          });
        }
        if (p.status === 'Complete') {
          completedCount += 1;
        } else if (p.status === 'Pending') {
          if (p.completionConfirm?.status === 'volunteer_confirmed') {
            pendingLeaderVerifyCount += 1;
          } else if (
            !s.isPrepWindow &&
            (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || s.date >= todayLaos)
          ) {
            remainingScheduledCount += 1;
          }
        }
      }
    }

    if (remainingScheduledCount > 0) {
      throw new StaticApiError(
        `You still have ${remainingScheduledCount} upcoming scheduled shift${remainingScheduledCount === 1 ? '' : 's'}. Early certificate requests are available once you have no remaining scheduled shifts.`,
      );
    }
    if (completedCount === 0 && pendingLeaderVerifyCount === 0) {
      throw new StaticApiError(
        'Please complete at least one volunteer shift before submitting an early certificate request.',
      );
    }

    const nowIso = new Date().toISOString();
    const cleanPeriod =
      typeof payload?.periodLabel === 'string' &&
      payload.periodLabel.trim().length >= 3
        ? payload.periodLabel.trim().slice(0, 50)
        : existing?.periodLabel || 'January 2027';
    const cleanNote =
      typeof payload?.note === 'string' && payload.note.trim()
        ? payload.note.trim().slice(0, 160)
        : existing?.earlyRequestNote;

    const record: CertificateVerificationRecord = {
      ...(existing || {}),
      key,
      fullName: existing?.fullName || cleanName,
      certificateType:
        existing?.certificateType ||
        (user.preferredRole === 'Volunteer Lead'
          ? 'volunteer_leader'
          : 'volunteer'),
      periodLabel: cleanPeriod,
      verified: false,
      source: existing?.source === 'manual' ? 'manual' : 'shift',
      earlyRequest: true,
      earlyRequestedAt: nowIso,
      earlyRequestedBy: user.fullName,
      earlyRequestNote: cleanNote,
    };

    store.certificateApprovals = [
      ...store.certificateApprovals.filter(
        (r) =>
          normalizeCertificateNameKey(r.fullName || r.key) !== key &&
          normalizeCertificateNameKey(r.key) !== key,
      ),
      record,
    ];

    const fallbackText =
      hasUnassignedLeaderShift || assignedLeaders.size === 0
        ? ' (No Volunteer Leader assigned — Admin may verify & approve directly)'
        : '';
    recordCustomNotification(store, {
      action: 'certificate_early_requested',
      volunteerName: record.fullName,
      volunteerPhone: user.phone,
      volunteerRole: user.preferredRole,
      shiftLeaders: Array.from(assignedLeaders),
      summary: `${record.fullName} submitted an Early Certificate Request (${completedCount} completed shift${completedCount === 1 ? '' : 's'}, 0 remaining scheduled shifts)${fallbackText} — awaiting Leader verification & Admin approval${cleanNote ? ` · "${cleanNote}"` : ''}`,
      actor: user,
      targetTab: 'account',
      markReadForActor: false,
    });
    saveStore(store);

    return {
      record,
      certificateRecords: store.certificateApprovals,
    };
  },

  adminVerifyCertificate(
    payload: {
      fullName: string;
      certificateType: CertificateType;
      periodLabel?: string;
      verified: boolean;
      note?: string;
      source?: 'shift' | 'manual';
    },
    tokenOverride?: string | null,
  ): {
    record: CertificateVerificationRecord;
    certificateRecords: CertificateVerificationRecord[];
  } {
    const store = loadStore();
    const user = requireAdminUser(store, tokenOverride);
    if (!payload.fullName || payload.fullName.trim().length < 2) {
      throw new StaticApiError('Recipient full name is required.');
    }

    const cleanName = payload.fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
    const key = normalizeCertificateNameKey(cleanName);
    const existing = store.certificateApprovals.find(
      (r) =>
        normalizeCertificateNameKey(r.fullName || r.key) === key ||
        normalizeCertificateNameKey(r.key) === key,
    );

    let matchedShiftName: string | null = null;
    let completedCount = 0;
    const completedDatesSet = new Set<string>();
    const assignedLeaders = new Set<string>();
    for (const s of store.schedule) {
      for (const p of s.participants) {
        if ((p.approvalStatus || 'approved') !== 'approved') continue;
        if (normalizeCertificateNameKey(p.name) === key) {
          if (!matchedShiftName) {
            matchedShiftName = p.name.trim().replace(/\s+/g, ' ');
          }
          if (p.status === 'Complete') {
            completedCount += 1;
            if (/^\d{4}-\d{2}-\d{2}$/.test(s.date)) {
              completedDatesSet.add(s.date);
            }
          }
          s.leaders.forEach((l) => {
            const norm = normalizeLeaderName(l);
            if (norm) assignedLeaders.add(norm);
          });
        }
      }
    }

    if (payload.source === 'manual' && (existing || matchedShiftName)) {
      const displayName = existing?.fullName || matchedShiftName || cleanName;
      throw new StaticApiError(
        `Only one certificate per person is allowed. "${displayName}" already has a certificate entry in the roster — please update or verify their existing record instead.`,
      );
    }

    const cleanPeriod =
      typeof payload.periodLabel === 'string'
        ? payload.periodLabel.trim().length > 0
          ? payload.periodLabel.trim().slice(0, 80)
          : 'January 2027'
        : existing?.periodLabel || 'January 2027';

    const isVerified = Boolean(payload.verified);
    const isFrozenApproved = Boolean(existing?.verified && isVerified);
    const nowIso = new Date().toISOString();
    const approvedCompletedCount = isVerified
      ? existing?.verified && typeof existing.approvedCompletedCount === 'number'
        ? existing.approvedCompletedCount
        : completedCount
      : undefined;
    const approvedShiftDates = isVerified
      ? existing?.verified && Array.isArray(existing.approvedShiftDates)
        ? existing.approvedShiftDates
        : Array.from(completedDatesSet).sort()
      : undefined;

    // Approval Freeze: lock/snapshot Full Name, Certificate Type, and Month/Year once approved
    const record: CertificateVerificationRecord = {
      key,
      fullName: isFrozenApproved
        ? existing!.fullName
        : existing?.fullName || cleanName,
      certificateType: isFrozenApproved
        ? existing!.certificateType
        : payload.certificateType,
      periodLabel: isFrozenApproved ? existing!.periodLabel : cleanPeriod,
      verified: isVerified,
      verifiedBy: isVerified
        ? existing?.verified
          ? existing.verifiedBy || user.fullName
          : user.fullName
        : undefined,
      verifiedAt: isVerified ? existing?.verifiedAt || nowIso : undefined,
      note:
        typeof payload.note === 'string'
          ? payload.note.trim()
            ? payload.note.trim().slice(0, 160)
            : undefined
          : existing?.note,
      source:
        payload.source === 'manual' || existing?.source === 'manual'
          ? 'manual'
          : 'shift',
      leaderVerified: isVerified ? true : existing?.leaderVerified ?? false,
      leaderVerifiedBy: isVerified
        ? existing?.leaderVerifiedBy || user.fullName
        : existing?.leaderVerifiedBy,
      leaderVerifiedAt: isVerified
        ? existing?.leaderVerifiedAt || nowIso
        : existing?.leaderVerifiedAt,
      leaderVerificationNote: existing?.leaderVerificationNote,
      earlyRequest: existing?.earlyRequest,
      earlyRequestedAt: existing?.earlyRequestedAt,
      earlyRequestedBy: existing?.earlyRequestedBy,
      earlyRequestNote: existing?.earlyRequestNote,
      approvedCompletedCount,
      approvedShiftDates,
    };

    store.certificateApprovals = [
      ...store.certificateApprovals.filter(
        (r) =>
          normalizeCertificateNameKey(r.fullName || r.key) !== key &&
          normalizeCertificateNameKey(r.key) !== key,
      ),
      record,
    ];

    const actorLabel = 'Admin';
    const approvedCountText =
      typeof approvedCompletedCount === 'number' && approvedCompletedCount > 0
        ? ` (${approvedCompletedCount} verified shift${approvedCompletedCount === 1 ? '' : 's'})`
        : '';
    recordCustomNotification(store, {
      action: 'certificate_verified',
      volunteerName: record.fullName,
      shiftLeaders: Array.from(assignedLeaders),
      summary: record.verified
        ? `${actorLabel} (${user.fullName}) approved ${record.fullName}'s ${record.earlyRequest ? 'Early ' : ''}Certificate (${cleanPeriod})${approvedCountText} — Save PDF & Print unlocked`
        : `${actorLabel} (${user.fullName}) updated ${record.fullName}'s certificate approval status`,
      actor: user,
      targetTab: 'account',
      markReadForActor: true,
    });
    saveStore(store);

    return {
      record,
      certificateRecords: store.certificateApprovals,
    };
  },

  adminGetRegisteredUsers(tokenOverride?: string | null): VolunteerUser[] {
    const store = loadStore();
    const viewer = requireAuthUser(store, tokenOverride);
    const meta = getStoredSessionMeta(tokenOverride);
    return store.users
      .filter((u) => {
        if (viewer.preferredRole === 'Admin') return true;
        if (viewer.preferredRole === 'Volunteer Lead') {
          return u.id === viewer.id || !isLeadOrAdminRole(u.preferredRole);
        }
        return u.id === viewer.id;
      })
      .map((u) =>
        sanitizeUser(
          u,
          Boolean(
            meta?.isGoogleMainAdminSession &&
              u.id === viewer.id &&
              (u.email || '').trim().toLowerCase() === ADMIN_EMAIL,
          ),
        ),
      )
      .sort((a, b) =>
        (b.lastLoginAt || b.createdAt).localeCompare(a.lastLoginAt || a.createdAt),
      );
  },

  adminDeleteUser(
    target: {
      id: string;
      fullName?: string;
      nickname?: string;
      phone?: string;
      email?: string;
    },
    tokenOverride?: string | null,
  ): {
    deletedUser: { id: string; fullName: string };
    users: VolunteerUser[];
    shifts: ShiftSlot[];
    directory: StaticSupportDirectoryState;
    certificateRecords: CertificateVerificationRecord[];
    leadGrants: VolunteerLeadGrant[];
  } {
    const store = loadStore();
    const admin = requireAdminUser(store, tokenOverride);
    const meta = getStoredSessionMeta(tokenOverride);
    const targetId = String(target.id || '').trim();
    if (!targetId) {
      throw new StaticApiError('Valid user ID is required.');
    }
    if (targetId === admin.id) {
      throw new StaticApiError(
        'You cannot delete your own active Admin session.',
      );
    }

    const inputPhoneKey = phoneLookupKey(target.phone || '');
    const existing =
      store.users.find((u) => u.id === targetId) ||
      (inputPhoneKey.length >= 7
        ? store.users.find((u) => phoneLookupKey(u.phone || '') === inputPhoneKey)
        : undefined);

    const targetEmailLower = (existing?.email || target.email || '')
      .trim()
      .toLowerCase();
    if (
      (existing && (existing.id === admin.id || isMainAdminUser(existing))) ||
      targetEmailLower === ADMIN_EMAIL
    ) {
      throw new StaticApiError('The Main Admin account cannot be deleted.');
    }

    const resolvedTarget = {
      id: existing?.id || targetId,
      fullName: existing?.fullName || (target.fullName || '').trim(),
      nickname: existing?.nickname || (target.nickname || '').trim(),
      phone: existing?.phone || (target.phone || '').trim(),
      email: targetEmailLower || undefined,
    };

    const resolvedPhoneKey = phoneLookupKey(resolvedTarget.phone || '');
    store.users = store.users.filter((u) => {
      if (u.id === admin.id || isMainAdminUser(u)) return true;
      if (u.id === resolvedTarget.id || u.id === targetId) return false;
      if (
        resolvedPhoneKey.length >= 7 &&
        phoneLookupKey(u.phone || '') === resolvedPhoneKey
      ) {
        return false;
      }
      if (
        targetEmailLower &&
        (u.email || '').trim().toLowerCase() === targetEmailLower
      ) {
        return false;
      }
      return true;
    });

    cascadeRemoveUsersFromStaticStore(store, [resolvedTarget], admin, false);
    saveStore(store);
    this.purgeBrowserStorageForDeletedUsers([resolvedTarget], {
      wipeAllNonAdmin: false,
      protectedUserId: admin.id,
    });

    const isGoogleMainAdminSession = Boolean(meta?.isGoogleMainAdminSession);
    return {
      deletedUser: {
        id: resolvedTarget.id,
        fullName: resolvedTarget.fullName || 'Volunteer',
      },
      users: store.users
        .map((u) =>
          sanitizeUser(
            u,
            Boolean(
              isGoogleMainAdminSession &&
                u.id === admin.id &&
                (u.email || '').trim().toLowerCase() === ADMIN_EMAIL,
            ),
          ),
        )
        .sort((a, b) =>
          (b.lastLoginAt || b.createdAt).localeCompare(
            a.lastLoginAt || a.createdAt,
          ),
        ),
      shifts: sanitizeScheduleForViewer(store.schedule, admin),
      directory: store.directory,
      certificateRecords: [...(store.certificateApprovals || [])],
      leadGrants: (store.volunteerLeadGrants || [])
        .map((g) => sanitizeLeadGrant(store, g))
        .sort((a, b) =>
          (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
        ),
    };
  },

  adminUpdateUserRole(
    target: {
      id: string;
      fullName?: string;
      nickname?: string;
      phone?: string;
      email?: string;
      languages?: SpokenLanguages;
      participationMode?: ParticipationMode;
      preferredRole?: VolunteerRole;
    },
    nextRole: VolunteerRole,
    tokenOverride?: string | null,
  ): {
    user: VolunteerUser;
    users: VolunteerUser[];
    directory: StaticSupportDirectoryState;
    shifts: ShiftSlot[];
  } {
    const store = loadStore();
    const admin = requireAdminUser(store, tokenOverride);
    const meta = getStoredSessionMeta(tokenOverride);
    const allowedRoles: VolunteerRole[] = [
      'Volunteer',
      'Registration/Translation',
      'Donation',
      'Fundraising',
      'Volunteer Lead',
      'Admin',
    ];
    if (!allowedRoles.includes(nextRole)) {
      throw new StaticApiError('Invalid role selected.');
    }

    const targetId = String(target.id || '').trim();
    const targetPhoneKey = phoneLookupKey(target.phone || '');
    const targetEmailLower = (target.email || '').trim().toLowerCase();

    let existing =
      store.users.find((u) => u.id === targetId) ||
      (targetPhoneKey.length >= 7
        ? store.users.find((u) => phoneLookupKey(u.phone || '') === targetPhoneKey)
        : undefined) ||
      (targetEmailLower
        ? store.users.find(
            (u) => (u.email || '').trim().toLowerCase() === targetEmailLower,
          )
        : undefined);

    if (!existing && target.fullName?.trim() && targetPhoneKey.length >= 7) {
      const nowIso = new Date().toISOString();
      const hydrated: StoredStaticUser = {
        id: targetId || `vol-${Date.now().toString(36)}`,
        fullName: target.fullName.trim().slice(0, 100),
        nickname: target.nickname?.trim().slice(0, 60) || undefined,
        phone: normalizePhone(target.phone || ''),
        email: target.email?.trim().slice(0, 120) || undefined,
        languages: normalizeSpokenLanguages(target.languages),
        preferredRole: nextRole,
        participationMode:
          target.participationMode === 'online' ||
          target.participationMode === 'core_team'
            ? target.participationMode
            : 'onsite',
        passwordHash: '',
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };
      store.users.push(hydrated);
      existing = hydrated;
    }

    if (!existing) {
      throw new StaticApiError('User account not found.');
    }
    if (existing.id === admin.id) {
      throw new StaticApiError(
        'You cannot change the role of your own active Admin session.',
      );
    }
    if (isMainAdminUser(existing)) {
      throw new StaticApiError('The Main Admin account role cannot be modified.');
    }

    const previousRole = existing.preferredRole;
    existing.preferredRole = nextRole;
    upsertUserIntoDirectoryLeaders(store, existing);

    const matchPhoneKey = phoneLookupKey(existing.phone || '');
    const matchEmailLower = (existing.email || '').trim().toLowerCase();
    const matchNameLower = existing.fullName.trim().toLowerCase();
    const matchNickLower = (existing.nickname || '').trim().toLowerCase();
    const isNowExempt = nextRole === 'Volunteer Lead' || nextRole === 'Admin';

    store.schedule = store.schedule.map((shift) => {
      let modified = false;
      let userInShift = false;
      const nextParticipants = shift.participants.map((p) => {
        const matches =
          (p.volunteerId && p.volunteerId === existing.id) ||
          (matchPhoneKey.length >= 7 &&
            phoneLookupKey(p.phone || '') === matchPhoneKey) ||
          (matchEmailLower &&
            (p.email || '').trim().toLowerCase() === matchEmailLower);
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
      let nextLeaders = shift.leaders;
      if (userInShift && nextRole === 'Volunteer Lead') {
        const exists = (shift.leaders || []).some((l) => {
          const lower = l.trim().toLowerCase();
          return (
            lower === matchNameLower ||
            (matchNickLower && lower === matchNickLower)
          );
        });
        if (!exists && existing.fullName.trim()) {
          nextLeaders = [...(shift.leaders || []), existing.fullName.trim()];
          modified = true;
        }
      } else if (
        previousRole === 'Volunteer Lead' &&
        nextRole !== 'Volunteer Lead'
      ) {
        const filtered = (shift.leaders || []).filter((l) => {
          const lower = l.trim().toLowerCase();
          return (
            lower !== matchNameLower &&
            (!matchNickLower || lower !== matchNickLower)
          );
        });
        if (filtered.length !== (shift.leaders || []).length) {
          nextLeaders = filtered;
          modified = true;
        }
      }
      return modified
        ? { ...shift, leaders: nextLeaders, participants: nextParticipants }
        : shift;
    });

    saveStore(store);

    const isGoogleMainAdminSession = Boolean(meta?.isGoogleMainAdminSession);
    return {
      user: sanitizeUser(existing, false),
      users: store.users
        .map((u) =>
          sanitizeUser(
            u,
            Boolean(
              isGoogleMainAdminSession &&
                u.id === admin.id &&
                (u.email || '').trim().toLowerCase() === ADMIN_EMAIL,
            ),
          ),
        )
        .sort((a, b) =>
          (b.lastLoginAt || b.createdAt).localeCompare(
            a.lastLoginAt || a.createdAt,
          ),
        ),
      directory: store.directory,
      shifts: store.schedule,
    };
  },

  syncUserRoleInLocalCache(updatedUser: VolunteerUser): ShiftSlot[] | undefined {
    try {
      const store = loadStore();
      const pKey = phoneLookupKey(updatedUser.phone || '');
      const emailLower = (updatedUser.email || '').trim().toLowerCase();
      const nameLower = (updatedUser.fullName || '').trim().toLowerCase();
      const nickLower = (updatedUser.nickname || '').trim().toLowerCase();
      const existing =
        store.users.find((u) => u.id === updatedUser.id) ||
        (pKey.length >= 7
          ? store.users.find((u) => phoneLookupKey(u.phone || '') === pKey)
          : undefined) ||
        (emailLower
          ? store.users.find(
              (u) => (u.email || '').trim().toLowerCase() === emailLower,
            )
          : undefined);
      const previousRole = existing?.preferredRole;
      if (existing) {
        existing.preferredRole = updatedUser.preferredRole;
        existing.fullName = updatedUser.fullName || existing.fullName;
        existing.nickname = updatedUser.nickname;
        existing.languages = normalizeSpokenLanguages(updatedUser.languages);
        upsertUserIntoDirectoryLeaders(store, existing);
      } else if (updatedUser.fullName && pKey.length >= 7) {
        const nowIso = new Date().toISOString();
        const hydrated: StoredStaticUser = {
          id: updatedUser.id,
          fullName: updatedUser.fullName,
          nickname: updatedUser.nickname,
          phone: normalizePhone(updatedUser.phone),
          email: updatedUser.email,
          avatarId: updatedUser.avatarId,
          languages: normalizeSpokenLanguages(updatedUser.languages),
          preferredRole: updatedUser.preferredRole,
          participationMode: updatedUser.participationMode || 'onsite',
          passwordHash: '',
          createdAt: updatedUser.createdAt || nowIso,
          lastLoginAt: updatedUser.lastLoginAt || nowIso,
        };
        store.users.push(hydrated);
        upsertUserIntoDirectoryLeaders(store, hydrated);
      }

      const nextRole = updatedUser.preferredRole;
      const isNowExempt = nextRole === 'Volunteer Lead' || nextRole === 'Admin';
      store.schedule = store.schedule.map((shift) => {
        let modified = false;
        let userInShift = false;
        const nextParticipants = shift.participants.map((p) => {
          const matches =
            (p.volunteerId && p.volunteerId === updatedUser.id) ||
            (pKey.length >= 7 && phoneLookupKey(p.phone || '') === pKey) ||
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
        let nextLeaders = shift.leaders;
        if (userInShift && nextRole === 'Volunteer Lead') {
          const exists = (shift.leaders || []).some((l) => {
            const lower = l.trim().toLowerCase();
            return (
              lower === nameLower || (nickLower && lower === nickLower)
            );
          });
          if (!exists && updatedUser.fullName.trim()) {
            nextLeaders = [...(shift.leaders || []), updatedUser.fullName.trim()];
            modified = true;
          }
        } else if (
          previousRole === 'Volunteer Lead' &&
          nextRole !== 'Volunteer Lead'
        ) {
          const filtered = (shift.leaders || []).filter((l) => {
            const lower = l.trim().toLowerCase();
            return (
              lower !== nameLower && (!nickLower || lower !== nickLower)
            );
          });
          if (filtered.length !== (shift.leaders || []).length) {
            nextLeaders = filtered;
            modified = true;
          }
        }
        return modified
          ? { ...shift, leaders: nextLeaders, participants: nextParticipants }
          : shift;
      });

      saveStore(store);
      return store.schedule;
    } catch {
      // Ignore storage errors
      return undefined;
    }
  },

  purgeBrowserStorageForDeletedUsers(
    targets: Array<{
      id?: string;
      phone?: string;
      email?: string;
    }>,
    options?: { wipeAllNonAdmin?: boolean; protectedUserId?: string },
  ): void {
    try {
      const wipeAllNonAdmin = Boolean(options?.wipeAllNonAdmin);
      const protectedUserId = options?.protectedUserId || '';
      const targetIds = new Set(
        targets.map((t) => String(t.id || '').trim()).filter(Boolean),
      );
      const targetPhoneKeys = new Set(
        targets
          .map((t) => phoneLookupKey(t.phone || ''))
          .filter((k) => k.length >= 7),
      );
      const targetEmails = new Set(
        targets
          .map((t) => String(t.email || '').trim().toLowerCase())
          .filter(Boolean),
      );

      // Clear active static session token if it belonged to a deleted account
      const activeMeta = getStoredSessionMeta();
      if (activeMeta?.userId && activeMeta.userId !== protectedUserId) {
        const store = loadStore();
        const activeUser = store.users.find((u) => u.id === activeMeta.userId);
        const activeIsMainAdmin = Boolean(
          activeUser && isMainAdminUser(activeUser),
        );
        if (!activeIsMainAdmin) {
          const activeMatchesTarget =
            wipeAllNonAdmin ||
            !activeUser ||
            targetIds.has(activeMeta.userId) ||
            (activeUser &&
              targetPhoneKeys.has(phoneLookupKey(activeUser.phone || ''))) ||
            (activeUser &&
              targetEmails.has((activeUser.email || '').trim().toLowerCase()));
          if (activeMatchesTarget) {
            window.localStorage.removeItem(STATIC_SESSION_KEY);
          }
        }
      }

      // Clear per-user followed-shift localStorage keys
      for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith('btg_followed_shifts_')) continue;
        const suffix = key.slice('btg_followed_shifts_'.length);
        if (suffix === 'guest' || (protectedUserId && suffix === protectedUserId)) {
          continue;
        }
        if (wipeAllNonAdmin || targetIds.has(suffix)) {
          window.localStorage.removeItem(key);
        }
      }

      // Clear any sessionStorage entries belonging to deleted users
      try {
        for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
          const key = window.sessionStorage.key(i);
          if (!key) continue;
          const lowerKey = key.toLowerCase();
          if (
            lowerKey.startsWith('btg_') ||
            Array.from(targetIds).some((id) => key.includes(id))
          ) {
            window.sessionStorage.removeItem(key);
          }
        }
      } catch {
        // Ignore sessionStorage restrictions
      }
    } catch {
      // Ignore storage access errors
    }
  },

  purgeDeletedUsersFromLocalCache(
    targets: Array<{
      id?: string;
      fullName?: string;
      nickname?: string;
      phone?: string;
      email?: string;
    }>,
    options?: { wipeAllNonAdmin?: boolean },
  ): void {
    try {
      const store = loadStore();
      const wipeAllNonAdmin = Boolean(options?.wipeAllNonAdmin);
      const targetIds = new Set(
        targets.map((t) => String(t.id || '').trim()).filter(Boolean),
      );
      const targetPhoneKeys = new Set(
        targets
          .map((t) => phoneLookupKey(t.phone || ''))
          .filter((k) => k.length >= 7),
      );
      const targetEmails = new Set(
        targets
          .map((t) => String(t.email || '').trim().toLowerCase())
          .filter(Boolean),
      );

      const keptAdmin =
        store.users.find((u) => isMainAdminUser(u)) ||
        store.users.find((u) => u.preferredRole === 'Admin') ||
        ({
          id: 'main-admin-guard',
          fullName: 'Main Admin',
          phone: '02098007890',
          email: ADMIN_EMAIL,
          languages: 'LA+EN',
          preferredRole: 'Admin',
          participationMode: 'core_team',
          passwordHash: '',
          createdAt: '',
          lastLoginAt: '',
        } as StoredStaticUser);

      store.users = store.users.filter((u) => {
        if (isMainAdminUser(u)) return true;
        if (wipeAllNonAdmin) return false;
        if (targetIds.has(u.id)) return false;
        const pKey = phoneLookupKey(u.phone || '');
        if (pKey.length >= 7 && targetPhoneKeys.has(pKey)) return false;
        const em = (u.email || '').trim().toLowerCase();
        if (em && targetEmails.has(em)) return false;
        return true;
      });

      cascadeRemoveUsersFromStaticStore(
        store,
        targets,
        keptAdmin,
        wipeAllNonAdmin,
      );
      saveStore(store);
      this.purgeBrowserStorageForDeletedUsers(targets, {
        wipeAllNonAdmin,
        protectedUserId: keptAdmin.id,
      });
    } catch {
      // Ignore local cache errors
    }
  },

  getPeerProfile(
    target: PeerProfileTarget,
    options?: {
      tokenOverride?: string | null;
      viewerOverride?: VolunteerUser | null;
      previewRole?: VolunteerRole;
      maskLeaderContacts?: boolean;
      shiftsOverride?: ShiftSlot[];
      notificationsOverride?: ShiftNotification[];
      directoryLeadersOverride?: LeaderContact[];
      authorizedUsersPool?: VolunteerUser[];
    },
  ): PublicPeerProfile | null {
    const store = loadStore();
    const viewer =
      options?.viewerOverride ||
      this.getCurrentSession(options?.tokenOverride);
    if (!viewer) return null;

    const effectiveViewerRole: VolunteerRole =
      viewer.preferredRole === 'Admin' &&
      (options?.previewRole === 'Volunteer' ||
        options?.previewRole === 'Volunteer Lead')
        ? options.previewRole
        : viewer.preferredRole;

    const shiftsPool = options?.shiftsOverride || store.schedule || [];
    const notificationsPool =
      options?.notificationsOverride || store.notifications || [];
    const leadersPool =
      options?.directoryLeadersOverride || store.directory?.leaders || [];
    const usersPool: Array<VolunteerUser | StoredStaticUser> = [
      ...(options?.authorizedUsersPool || []),
      ...(store.users || []),
    ];

    const reqUserId = (target.userId || '').trim();
    const reqFullName = (target.fullName || '').trim();
    const reqNickname = (target.nickname || '').trim();
    const reqPhone = (target.phone || '').trim();
    const reqPhoneUnmasked =
      reqPhone && !isMaskedContactValue(reqPhone)
        ? phoneLookupKey(reqPhone)
        : '';
    const reqPhoneTail = reqPhone.replace(/\D/g, '').slice(-4);
    const reqNameLower = reqFullName.toLowerCase();
    const reqNickLower = reqNickname.toLowerCase();
    const reqNormLead = normalizeLeaderName(reqFullName).toLowerCase();

    let matchedUser =
      (reqUserId ? usersPool.find((u) => u.id === reqUserId) : undefined) ||
      (reqPhoneUnmasked.length >= 7
        ? usersPool.find(
            (u) => phoneLookupKey(u.phone || '') === reqPhoneUnmasked,
          )
        : undefined);
    if (!matchedUser && (reqNameLower || reqNickLower)) {
      matchedUser =
        usersPool.find((u) => {
          const uName = u.fullName.trim().toLowerCase();
          const uNick = (u.nickname || '').trim().toLowerCase();
          const uLeadNorm = normalizeLeaderName(u.fullName).toLowerCase();
          const nameMatches =
            (reqNameLower && (uName === reqNameLower || uNick === reqNameLower)) ||
            (reqNickLower && (uNick === reqNickLower || uName === reqNickLower)) ||
            (reqNormLead && uLeadNorm === reqNormLead);
          if (!nameMatches) return false;
          if (reqPhoneTail.length === 4) {
            const uTail = (u.phone || '').replace(/\D/g, '').slice(-4);
            if (uTail.length === 4 && uTail !== reqPhoneTail) return false;
          }
          return true;
        }) ||
        usersPool.find((u) => {
          const uName = u.fullName.trim().toLowerCase();
          const uNick = (u.nickname || '').trim().toLowerCase();
          return (
            (reqNameLower && (uName === reqNameLower || uNick === reqNameLower)) ||
            (reqNickLower && (uNick === reqNickLower || uName === reqNickLower))
          );
        });
    }

    const matchedLeader = leadersPool.find((l) => {
      const lPhoneKey = phoneLookupKey(l.phone || '');
      const lName = l.name.trim().toLowerCase();
      const lNick = (l.nickname || '').trim().toLowerCase();
      const lNorm = normalizeLeaderName(l.name).toLowerCase();
      if (reqPhoneUnmasked.length >= 7 && lPhoneKey === reqPhoneUnmasked) {
        return true;
      }
      return Boolean(
        reqNameLower &&
          (lName === reqNameLower || lNick === reqNameLower || lNorm === reqNormLead),
      );
    });

    let matchedParticipant: ShiftParticipant | undefined;
    let matchedParticipantShift: ShiftSlot | undefined;
    for (const s of shiftsPool) {
      for (const p of s.participants) {
        const pPhoneKey = !isMaskedContactValue(p.phone)
          ? phoneLookupKey(p.phone || '')
          : '';
        const pName = p.name.trim().toLowerCase();
        const pNick = (p.nickname || '').trim().toLowerCase();
        const hit =
          (reqUserId && p.volunteerId === reqUserId) ||
          (reqPhoneUnmasked.length >= 7 && pPhoneKey === reqPhoneUnmasked) ||
          (reqNameLower &&
            (pName === reqNameLower || pNick === reqNameLower) &&
            (reqPhoneTail.length < 4 ||
              !p.phone ||
              p.phone.replace(/\D/g, '').slice(-4) === reqPhoneTail));
        if (hit) {
          matchedParticipant = p;
          matchedParticipantShift = s;
          break;
        }
      }
      if (matchedParticipant) break;
    }

    const resolvedFullName =
      matchedUser?.fullName ||
      matchedLeader?.name ||
      matchedParticipant?.name ||
      reqFullName ||
      reqNickname;
    if (!resolvedFullName) return null;

    const resolvedUserId =
      matchedUser?.id || matchedParticipant?.volunteerId || reqUserId || undefined;
    const resolvedNickname =
      matchedUser?.nickname ||
      matchedLeader?.nickname ||
      matchedParticipant?.nickname ||
      reqNickname ||
      undefined;
    const resolvedRawPhone =
      matchedUser?.phone ||
      matchedLeader?.phone ||
      (matchedParticipant?.phone && !isMaskedContactValue(matchedParticipant.phone)
        ? matchedParticipant.phone
        : '') ||
      (reqPhone && !isMaskedContactValue(reqPhone) ? reqPhone : '');
    const resolvedRawEmail =
      matchedUser?.email ||
      (matchedParticipant?.email && !isMaskedContactValue(matchedParticipant.email)
        ? matchedParticipant.email
        : '') ||
      (target.email && !isMaskedContactValue(target.email) ? target.email : '');

    const viewerPhoneKey = phoneLookupKey(viewer.phone || '');
    const targetPhoneKey = phoneLookupKey(resolvedRawPhone);
    const isSelf =
      Boolean(resolvedUserId && resolvedUserId === viewer.id) ||
      (viewerPhoneKey.length >= 7 &&
        targetPhoneKey.length >= 7 &&
        viewerPhoneKey === targetPhoneKey) ||
      (!targetPhoneKey &&
        resolvedFullName.trim().toLowerCase() ===
          viewer.fullName.trim().toLowerCase() &&
        (!reqPhoneTail || viewerPhoneKey.slice(-4) === reqPhoneTail));

    const targetIsOnShift = (shift: ShiftSlot): boolean => {
      const tNameLower = resolvedFullName.trim().toLowerCase();
      const tNickLower = (resolvedNickname || '').trim().toLowerCase();
      if (
        (shift.leaders || []).some((l) => {
          const cleanL = normalizeLeaderName(l).toLowerCase();
          return (
            (tNameLower && cleanL === tNameLower) ||
            (tNickLower && cleanL === tNickLower)
          );
        })
      ) {
        return true;
      }
      return shift.participants.some((p) => {
        if (resolvedUserId && p.volunteerId === resolvedUserId) return true;
        const pPhoneKey = !isMaskedContactValue(p.phone)
          ? phoneLookupKey(p.phone || '')
          : '';
        if (targetPhoneKey.length >= 7 && pPhoneKey === targetPhoneKey) {
          return true;
        }
        return p.name.trim().toLowerCase() === tNameLower;
      });
    };

    const isSameShiftLeader = (() => {
      if (
        effectiveViewerRole !== 'Volunteer Lead' ||
        options?.maskLeaderContacts
      ) {
        return false;
      }
      if (target.shiftId) {
        const shift = shiftsPool.find((s) => s.id === target.shiftId);
        if (shift && isViewerInSameShift(shift, viewer) && targetIsOnShift(shift)) {
          return true;
        }
      }
      return shiftsPool.some(
        (s) => isViewerInSameShift(s, viewer) && targetIsOnShift(s),
      );
    })();

    const revealFull =
      isSelf || effectiveViewerRole === 'Admin' || isSameShiftLeader;

    const effectiveRawPhone = isSelf
      ? resolvedRawPhone || viewer.phone || ''
      : resolvedRawPhone;
    const effectiveRawEmail = isSelf
      ? resolvedRawEmail || viewer.email || ''
      : resolvedRawEmail;

    const fallbackPhoneSource =
      effectiveRawPhone || matchedParticipant?.phone || reqPhone || '';
    const phoneDisplay = fallbackPhoneSource
      ? revealFull
        ? fallbackPhoneSource
        : isMaskedContactValue(fallbackPhoneSource)
          ? fallbackPhoneSource
          : maskPhoneNumber(fallbackPhoneSource, false)
      : '';

    const fallbackEmailSource =
      effectiveRawEmail || matchedParticipant?.email || target.email || '';
    const emailDisplay = fallbackEmailSource
      ? revealFull
        ? fallbackEmailSource
        : isMaskedContactValue(fallbackEmailSource)
          ? fallbackEmailSource
          : maskEmailAddress(fallbackEmailSource)
      : undefined;

    const attendance = computeVolunteerAttendanceSummary(
      {
        userId: resolvedUserId,
        accountKey: target.accountKey || matchedParticipant?.accountKey,
        fullName: resolvedFullName,
        nickname: resolvedNickname,
        phone: effectiveRawPhone || fallbackPhoneSource,
        email: effectiveRawEmail,
      },
      shiftsPool,
      notificationsPool,
    );

    return {
      userId: resolvedUserId,
      fullName: resolvedFullName,
      nickname: resolvedNickname,
      avatarId: isSelf
        ? viewer.avatarId || matchedUser?.avatarId
        : matchedUser?.avatarId || target.avatarId,
      preferredRole:
        (isSelf ? viewer.preferredRole : undefined) ||
        matchedUser?.preferredRole ||
        (matchedLeader ? 'Volunteer Lead' : undefined) ||
        matchedParticipant?.role ||
        target.role ||
        'Volunteer',
      participationMode:
        (isSelf ? viewer.participationMode : undefined) ||
        matchedUser?.participationMode ||
        matchedParticipant?.participationMode ||
        (matchedParticipantShift?.category === 'online' ? 'online' : undefined) ||
        target.participationMode ||
        'onsite',
      languages:
        (isSelf ? viewer.languages : undefined) ||
        matchedUser?.languages ||
        matchedLeader?.languages ||
        matchedParticipant?.languages ||
        target.languages ||
        'LA',
      phoneDisplay,
      emailDisplay,
      contactUnmasked: revealFull,
      isSelf,
      attendance,
    };
  },

  adminDeleteAllUsers(tokenOverride?: string | null): {
    deletedCount: number;
    users: VolunteerUser[];
    shifts: ShiftSlot[];
    directory: StaticSupportDirectoryState;
    certificateRecords: CertificateVerificationRecord[];
    leadGrants: VolunteerLeadGrant[];
  } {
    const store = loadStore();
    const viewer = requireAuthUser(store, tokenOverride);
    const meta = getStoredSessionMeta(tokenOverride);
    const isVerifiedMainAdminGoogle =
      Boolean(meta?.isGoogleMainAdminSession) &&
      viewer.preferredRole === 'Admin' &&
      (viewer.email || '').trim().toLowerCase() === ADMIN_EMAIL;

    if (!isVerifiedMainAdminGoogle) {
      throw new StaticApiError(
        `Only Main Admin signed in with Google (${ADMIN_EMAIL}) can delete all users.`,
      );
    }

    const removedTargets = store.users
      .filter((u) => u.id !== viewer.id && !isMainAdminUser(u))
      .map((u) => ({
        id: u.id,
        fullName: u.fullName,
        nickname: u.nickname,
        phone: u.phone,
        email: u.email,
      }));
    const beforeCount = store.users.length;
    store.users = store.users.filter(
      (u) => u.id === viewer.id || isMainAdminUser(u),
    );
    const deletedCount = Math.max(0, beforeCount - store.users.length);

    cascadeRemoveUsersFromStaticStore(store, removedTargets, viewer, true);
    saveStore(store);
    this.purgeBrowserStorageForDeletedUsers(removedTargets, {
      wipeAllNonAdmin: true,
      protectedUserId: viewer.id,
    });

    return {
      deletedCount,
      users: store.users
        .map((u) =>
          sanitizeUser(
            u,
            Boolean(
              u.id === viewer.id &&
                (u.email || '').trim().toLowerCase() === ADMIN_EMAIL,
            ),
          ),
        )
        .sort((a, b) =>
          (b.lastLoginAt || b.createdAt).localeCompare(
            a.lastLoginAt || a.createdAt,
          ),
        ),
      shifts: sanitizeScheduleForViewer(store.schedule, viewer),
      directory: store.directory,
      certificateRecords: [...(store.certificateApprovals || [])],
      leadGrants: (store.volunteerLeadGrants || [])
        .map((g) => sanitizeLeadGrant(store, g))
        .sort((a, b) =>
          (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
        ),
    };
  },

  adminGetLeadGrants(tokenOverride?: string | null): VolunteerLeadGrant[] {
    const store = loadStore();
    requireAdminUser(store, tokenOverride);
    return (store.volunteerLeadGrants || [])
      .map((g) => sanitizeLeadGrant(store, g))
      .sort((a, b) =>
        (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
      );
  },

  async adminSaveLeadGrant(
    input: {
      grantId?: string;
      fullName: string;
      phone: string;
      languages?: SpokenLanguages;
      accessCode?: string;
    },
    tokenOverride?: string | null,
  ): Promise<{
    grant: VolunteerLeadGrant;
    grants: VolunteerLeadGrant[];
    directory: StaticSupportDirectoryState;
  }> {
    const store = loadStore();
    const admin = requireAdminUser(store, tokenOverride);
    if (
      typeof input.fullName !== 'string' ||
      input.fullName.trim().length < 2 ||
      typeof input.phone !== 'string' ||
      phoneLookupKey(input.phone).length < 7
    ) {
      throw new StaticApiError(
        'Full Name (min 2 chars) and valid Lao Phone Number are required.',
      );
    }

    const cleanName = input.fullName.trim().slice(0, 100);
    const cleanPhone = normalizePhone(input.phone);
    const cleanLang = normalizeSpokenLanguages(input.languages);
    const trimmedCode = typeof input.accessCode === 'string' ? input.accessCode.trim() : '';
    const pKey = phoneLookupKey(cleanPhone);
    const nowIso = new Date().toISOString();
    const grants = [...(store.volunteerLeadGrants || [])];
    let existingIdx =
      typeof input.grantId === 'string' && input.grantId.trim()
        ? grants.findIndex((g) => g.id === input.grantId!.trim())
        : -1;
    if (existingIdx === -1) {
      existingIdx = grants.findIndex((g) => phoneLookupKey(g.phone) === pKey);
    }

    if (existingIdx === -1 && trimmedCode.length < 4) {
      throw new StaticApiError(
        'Individual Access Code (min 4 chars) is required when authorizing a new Volunteer Leader.',
      );
    }
    if (trimmedCode.length > 0 && trimmedCode.length < 4) {
      throw new StaticApiError(
        'Individual Access Code must be at least 4 characters.',
      );
    }

    const nextCodeHash =
      trimmedCode.length >= 4
        ? await hashSecret(trimmedCode)
        : grants[existingIdx].codeHash;

    let saved: StoredStaticLeadGrant;
    if (existingIdx !== -1) {
      const previousGrant = grants[existingIdx];
      saved = {
        ...previousGrant,
        fullName: cleanName,
        phone: cleanPhone,
        languages: cleanLang,
        codeHash: nextCodeHash,
        accessCode:
          trimmedCode.length >= 4 ? trimmedCode : previousGrant.accessCode,
        createdBy: admin.fullName,
        updatedAt: nowIso,
      };
      grants[existingIdx] = saved;
    } else {
      saved = {
        id: makeId('lead-'),
        fullName: cleanName,
        phone: cleanPhone,
        languages: cleanLang,
        codeHash: nextCodeHash,
        accessCode: trimmedCode,
        createdBy: admin.fullName,
        createdAt: nowIso,
      };
      grants.unshift(saved);
    }

    store.volunteerLeadGrants = grants;
    store.migratedLeadGrantsToDirectory = true;
    saveStore(store);
    return {
      grant: sanitizeLeadGrant(store, saved),
      grants: grants
        .map((g) => sanitizeLeadGrant(store, g))
        .sort((a, b) =>
          (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
        ),
      directory: store.directory,
    };
  },

  adminDeleteLeadGrant(
    grantId: string,
    tokenOverride?: string | null,
  ): { grants: VolunteerLeadGrant[]; directory: StaticSupportDirectoryState } {
    const store = loadStore();
    requireAdminUser(store, tokenOverride);
    const grants = (store.volunteerLeadGrants || []).filter((g) => g.id !== grantId);
    store.volunteerLeadGrants = grants;
    saveStore(store);
    return {
      grants: grants
        .map((g) => sanitizeLeadGrant(store, g))
        .sort((a, b) =>
          (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
        ),
      directory: store.directory,
    };
  },

  adminLookupVolunteerProfile(
    params: { name?: string; phone?: string },
    tokenOverride?: string | null,
  ): VolunteerUser | null {
    const store = loadStore();
    requireLeadOrAdminUser(store, tokenOverride);
    const phoneQuery = params.phone ? phoneLookupKey(params.phone) : '';
    const nameQuery = params.name ? params.name.trim().toLowerCase() : '';
    let matched: StoredStaticUser | undefined;
    if (phoneQuery.length >= 7) {
      matched = store.users.find((u) => phoneLookupKey(u.phone) === phoneQuery);
    }
    if (!matched && nameQuery) {
      matched = store.users.find(
        (u) => u.fullName.trim().toLowerCase() === nameQuery,
      );
    }
    return matched ? sanitizeUser(matched) : null;
  },

  adminRevokeOrDeleteCertificate(
    key: string,
    tokenOverride?: string | null,
  ): CertificateVerificationRecord[] {
    const store = loadStore();
    const user = requireLeadOrAdminUser(store, tokenOverride);
    const targetKey = normalizeCertificateNameKey(decodeURIComponent(key || ''));
    const existingRecord = store.certificateApprovals.find(
      (r) =>
        normalizeCertificateNameKey(r.key) === targetKey ||
        normalizeCertificateNameKey(r.fullName || r.key) === targetKey,
    );
    store.certificateApprovals = store.certificateApprovals.filter(
      (r) =>
        normalizeCertificateNameKey(r.key) !== targetKey &&
        normalizeCertificateNameKey(r.fullName || r.key) !== targetKey,
    );
    if (existingRecord) {
      const actorLabel =
        user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
      recordCustomNotification(store, {
        action: 'certificate_revoked',
        volunteerName: existingRecord.fullName,
        summary: `${actorLabel} (${user.fullName}) reset certificate verification for ${existingRecord.fullName}`,
        actor: user,
        targetTab: 'account',
        markReadForActor: true,
      });
    }
    saveStore(store);
    return store.certificateApprovals;
  },

  getNotifications(tokenOverride?: string | null): {
    notifications: ShiftNotification[];
    unreadCount: number;
  } {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    if (syncAutomatedNotifications(store)) {
      saveStore(store);
    }
    return getNotificationsForViewer(store, user);
  },

  markNotificationsRead(
    notificationId?: string,
    tokenOverride?: string | null,
  ): { notifications: ShiftNotification[]; unreadCount: number } {
    const store = loadStore();
    const user = requireAuthUser(store, tokenOverride);
    store.notifications = store.notifications.map((n) => {
      if (!isUserTargetedByNotification(store, user, n)) return n;
      if (notificationId && n.id !== notificationId) return n;
      if (n.readByUserIds.includes(user.id)) return n;
      return {
        ...n,
        readByUserIds: [...n.readByUserIds, user.id],
      };
    });
    saveStore(store);
    return getNotificationsForViewer(store, user);
  },

  getCommunityChatMessages(options?: {
    limit?: number;
    before?: string;
  }): { messages: CommunityChatMessage[]; hasMore: boolean } {
    const store = loadStore();
    const pageLimit = Math.max(
      1,
      Math.min(
        COMMUNITY_CHAT_PAGE_SIZE,
        Math.floor(options?.limit || COMMUNITY_CHAT_PAGE_SIZE),
      ),
    );
    const list = Array.isArray(store.chatMessages) ? store.chatMessages : [];
    const sorted = [...list].sort((a, b) => {
      const tDiff = a.createdAt.localeCompare(b.createdAt);
      return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id);
    });
    let pool = sorted;
    if (options?.before) {
      const idx = sorted.findIndex((m) => m.id === options.before);
      pool =
        idx >= 0
          ? sorted.slice(0, idx)
          : sorted.filter((m) => m.createdAt < options.before!);
    }
    const startIdx = Math.max(0, pool.length - pageLimit);
    return {
      messages: pool.slice(startIdx).map((m) => ({
        id: m.id,
        authorId: m.authorId,
        ...(m.authorAccountKey ? { authorAccountKey: m.authorAccountKey } : {}),
        authorNickname: m.authorNickname,
        ...(m.authorAvatarId ? { authorAvatarId: m.authorAvatarId } : {}),
        authorRole: m.authorRole,
        text: m.text,
        createdAt: m.createdAt,
      })),
      hasMore: startIdx > 0,
    };
  },

  cacheCommunityChatMessages(
    messages: CommunityChatMessage[],
    options?: { replaceLatest?: boolean },
  ): void {
    try {
      const store = loadStore();
      const sanitized: CommunityChatMessage[] = messages
        .filter((m) => m && typeof m.id === 'string' && typeof m.text === 'string' && m.text.trim())
        .map((m) => ({
          id: m.id.slice(0, 128),
          authorId: String(m.authorId || 'unknown').slice(0, 128),
          ...(m.authorAccountKey ? { authorAccountKey: m.authorAccountKey } : {}),
          authorNickname: String(m.authorNickname || 'Volunteer').slice(0, 80),
          ...(m.authorAvatarId ? { authorAvatarId: m.authorAvatarId.slice(0, 40) } : {}),
          authorRole: m.authorRole,
          text: m.text.slice(0, COMMUNITY_CHAT_MAX_LENGTH),
          createdAt: m.createdAt,
        }));

      if (options?.replaceLatest) {
        // Keep older cached messages strictly older than the latest window, and replace the latest window so deletions sync too
        const prev = Array.isArray(store.chatMessages) ? store.chatMessages : [];
        const oldestIncomingTs =
          sanitized.length > 0
            ? sanitized.reduce(
                (min, m) => (m.createdAt < min ? m.createdAt : min),
                sanitized[0].createdAt,
              )
            : '';
        const olderKept = oldestIncomingTs
          ? prev.filter((m) => m.createdAt < oldestIncomingTs)
          : [];
        const byId = new Map<string, CommunityChatMessage>();
        for (const m of olderKept) byId.set(m.id, m);
        for (const m of sanitized) byId.set(m.id, m);
        store.chatMessages = Array.from(byId.values())
          .sort((a, b) => {
            const tDiff = a.createdAt.localeCompare(b.createdAt);
            return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id);
          })
          .slice(-500);
      } else {
        const prev = Array.isArray(store.chatMessages) ? store.chatMessages : [];
        const byId = new Map<string, CommunityChatMessage>();
        for (const m of prev) byId.set(m.id, m);
        for (const m of sanitized) byId.set(m.id, m);
        store.chatMessages = Array.from(byId.values())
          .sort((a, b) => {
            const tDiff = a.createdAt.localeCompare(b.createdAt);
            return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id);
          })
          .slice(-500);
      }
      saveStore(store);
    } catch {
      // Ignore storage quota errors
    }
  },

  sendCommunityChatMessage(
    params: { text: string; viewerOverride?: VolunteerUser | null; messageOverride?: CommunityChatMessage },
    tokenOverride?: string | null,
  ): CommunityChatMessage {
    const store = loadStore();
    const user =
      params.viewerOverride || requireAuthUser(store, tokenOverride);
    const cleanText = params.text.trim();
    if (!cleanText || cleanText.length > COMMUNITY_CHAT_MAX_LENGTH) {
      throw new StaticApiError(
        `Message must be between 1 and ${COMMUNITY_CHAT_MAX_LENGTH} characters.`,
      );
    }
    const nickname =
      user.nickname?.trim().slice(0, 80) ||
      (user.fullName?.trim().split(/\s+/)[0] || 'Volunteer').slice(0, 80);

    const msg: CommunityChatMessage = params.messageOverride || {
      id: `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      authorId: user.id,
      authorNickname: nickname,
      ...(user.avatarId ? { authorAvatarId: user.avatarId } : {}),
      authorRole: user.preferredRole,
      text: cleanText,
      createdAt: new Date().toISOString(),
    };
    const prev = Array.isArray(store.chatMessages) ? store.chatMessages : [];
    const deduped = prev.filter((m) => m.id !== msg.id);
    store.chatMessages = [...deduped, msg].slice(-1000);
    saveStore(store);
    return msg;
  },

  deleteCommunityChatMessage(
    messageId: string,
    tokenOverride?: string | null,
    viewerOverride?: VolunteerUser | null,
  ): string {
    const store = loadStore();
    const user = viewerOverride || requireAuthUser(store, tokenOverride);
    const prev = Array.isArray(store.chatMessages) ? store.chatMessages : [];
    const target = prev.find((m) => m.id === messageId);
    if (!target) {
      return messageId;
    }
    const isAdmin =
      user.preferredRole === 'Admin' ||
      user.email?.toLowerCase() === ADMIN_EMAIL;
    if (!isAdmin && target.authorId !== user.id) {
      throw new StaticApiError('You can only delete your own chat messages.');
    }
    store.chatMessages = prev.filter((m) => m.id !== messageId);
    saveStore(store);
    return messageId;
  },
};

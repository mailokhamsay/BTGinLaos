import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildInitialSchedule,
  HOSPITAL_CONTACT,
  normalizeLeaderName,
  WHATSAPP_GROUP_INVITE_URL,
} from './src/data/initialSchedule.ts';
import {
  computePhoneAccountKey,
  normalizePhoneDisplay,
  normalizePhoneKey,
} from './src/utils/phoneAuth.ts';
import {
  GUIDELINE_SECTIONS,
  REGISTRATION_TASK_BRIEFS,
  type GuidelineSection,
  type TaskBrief,
} from './src/data/guidelinesData.ts';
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
} from './src/types/volunteer.ts';
import {
  computeVolunteerAttendanceSummary,
  getParticipantApprovalStatus,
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
  ONLINE_TASK_DEFAULT_SCHEDULE,
  ONLINE_TASK_FLEXIBLE_DATE,
} from './src/utils/shiftHelpers.ts';
import {
  evaluateAutomatedNotifications,
  TEAMMATE_BROADCAST_ACTIONS,
} from './src/utils/autoNotifications.ts';

dotenv.config();

const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
const geminiClient = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, '.btg-data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const SESSION_COOKIE_NAME = 'btg_session';
const ADMIN_EMAIL = (
  process.env.ADMIN_EMAIL || 'mailokhamsay@gmail.com'
).toLowerCase();

interface StoredUser extends VolunteerUser {
  passwordHash: string;
}

interface SessionPayload {
  userId: string;
  role: VolunteerRole;
  exp: number;
  authProvider?: 'google' | 'password';
  verifiedGoogleEmail?: string;
}

interface SupportDirectoryState {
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

interface StoredVolunteerLeadGrant {
  id: string;
  fullName: string;
  phone: string;
  languages?: SpokenLanguages;
  codeHash: string;
  encryptedAccessCode?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

interface PersistedStore {
  sessionSecret?: string;
  users: StoredUser[];
  schedule: ShiftSlot[];
  guidelines: GuidelineSection[];
  directory: SupportDirectoryState;
  certificateApprovals: CertificateVerificationRecord[];
  notifications?: ShiftNotification[];
  chatMessages?: CommunityChatMessage[];
  volunteerLeadGrants?: StoredVolunteerLeadGrant[];
  migratedLeadGrantsToDirectory?: boolean;
  freshLeaderResetV1?: boolean;
  migratedOnlineTasksBoardV1?: boolean;
  claimedLeadCodeHash: string | null;
  claimedResetCodeHash: string | null;
}

let SESSION_SECRET = process.env.SESSION_SECRET || '';
const usersByPhone = new Map<string, StoredUser>();
const usersById = new Map<string, StoredUser>();
let scheduleStore: ShiftSlot[] = buildInitialSchedule();
let guidelinesStore: GuidelineSection[] = structuredClone(GUIDELINE_SECTIONS);
let directoryStore: SupportDirectoryState = {
  leaders: [],
  hospitalContact: { ...HOSPITAL_CONTACT },
  whatsappInviteUrl: WHATSAPP_GROUP_INVITE_URL,
};
let claimedLeadCodeHash: string | null = null;
let claimedResetCodeHash: string | null = null;
const certificateApprovalsStore = new Map<string, CertificateVerificationRecord>();
let notificationsStore: ShiftNotification[] = [];
let chatMessagesStore: CommunityChatMessage[] = [];
let volunteerLeadGrantsStore: StoredVolunteerLeadGrant[] = [];
let migratedLeadGrantsToDirectory = false;
let freshLeaderResetV1 = false;
let migratedOnlineTasksBoardV1 = false;

const resetAttemptTracker = new Map<
  string,
  { count: number; blockedUntil: number }
>();
const adminMismatchTracker = new Map<string, number>();
const RESET_MAX_ATTEMPTS = 5;
const RESET_BLOCK_MS = 15 * 60 * 1000;

const ADMIN_CODE_SHA256 =
  '3df1f5590f355470abe3da3ade88e1ca9bc2b24c24de1ebcf347a9ae2edfedd8';
const MAIN_ADMIN_CODE_SHA256 =
  'f8b0aca191af133e22752630bfd41e105049723d9ea053af32e16dc25287e8b3';

function sha256HexSync(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'utf8');
  const b = Buffer.from(bHex, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyAdminAccessCode(
  inputCode?: string,
): 'main_admin' | 'admin' | null {
  if (typeof inputCode !== 'string' || !inputCode.trim()) return null;
  const trimmed = inputCode.trim();
  const inputHash = sha256HexSync(trimmed);
  const envMainHash = process.env.MAIN_ADMIN_CODE?.trim()
    ? sha256HexSync(process.env.MAIN_ADMIN_CODE.trim())
    : MAIN_ADMIN_CODE_SHA256;
  if (timingSafeHexEqual(inputHash, envMainHash)) {
    return 'main_admin';
  }
  const envAdminHash = process.env.ADMIN_ACCESS_CODE?.trim()
    ? sha256HexSync(process.env.ADMIN_ACCESS_CODE.trim())
    : ADMIN_CODE_SHA256;
  if (timingSafeHexEqual(inputHash, envAdminHash)) {
    return 'admin';
  }
  return null;
}

function isMainAdminUser(user?: StoredUser | null): boolean {
  if (!user) return false;
  return Boolean(
    user.isMainAdmin ||
      user.email?.toLowerCase() === ADMIN_EMAIL ||
      phoneLookupKey(user.phone) === '02098007890',
  );
}

function normalizePhone(raw: string): string {
  return normalizePhoneDisplay(raw);
}

function phoneLookupKey(raw: string): string {
  return normalizePhoneKey(raw);
}

// Connected Server-Sent Events (SSE) clients for real-time cross-device updates
const sseClients = new Set<Response>();

function broadcastRealtimeUpdate(reason = 'mutation'): void {
  if (sseClients.size === 0) return;
  const payload = `data: ${JSON.stringify({
    type: 'store_updated',
    reason,
    ts: Date.now(),
  })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function saveStoreToDisk(reason = 'mutation'): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const payload: PersistedStore = {
      sessionSecret: process.env.SESSION_SECRET ? undefined : SESSION_SECRET,
      users: Array.from(usersById.values()),
      schedule: scheduleStore,
      guidelines: guidelinesStore,
      directory: directoryStore,
      certificateApprovals: Array.from(certificateApprovalsStore.values()),
      notifications: notificationsStore,
      chatMessages: chatMessagesStore,
      volunteerLeadGrants: volunteerLeadGrantsStore,
      migratedLeadGrantsToDirectory,
      freshLeaderResetV1,
      migratedOnlineTasksBoardV1,
      claimedLeadCodeHash,
      claimedResetCodeHash,
    };
    const tmpPath = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, DATA_FILE);
    broadcastRealtimeUpdate(reason);
  } catch (err) {
    console.error('[Store] Failed to persist store to disk:', err);
    throw err;
  }
}

function loadStoreFromDisk(): void {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      if (!SESSION_SECRET && typeof parsed.sessionSecret === 'string' && parsed.sessionSecret) {
        SESSION_SECRET = parsed.sessionSecret;
      }
      if (Array.isArray(parsed.users)) {
        for (const u of parsed.users) {
          if (u && u.id) {
            usersById.set(u.id, u);
            const pKey = phoneLookupKey(u.phone || '');
            if (pKey.length >= 7) {
              usersByPhone.set(pKey, u);
            }
          }
        }
      }
      if (Array.isArray(parsed.schedule) && parsed.schedule.length > 0) {
        const legacyRegIds = new Set([
          'reg-2027-01-10-regdesk',
          'reg-2027-01-10-compdesk',
          'reg-2027-01-10-discharged',
          'reg-2027-01-10-nurses',
          'reg-2027-01-10-exam',
        ]);
        const hasUpdatedReg = parsed.schedule.some(
          (s) => s.id === 'reg-2027-01-10-briefing',
        );
        if (!hasUpdatedReg) {
          const freshRegShifts = buildInitialSchedule().filter(
            (s) => s.category === 'registration' && s.date === '2027-01-10',
          );
          const kept = parsed.schedule.filter(
            (s) =>
              !legacyRegIds.has(s.id) ||
              (Array.isArray(s.participants) && s.participants.length > 0),
          );
          scheduleStore = [...kept, ...freshRegShifts].sort((a, b) =>
            `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
          );
        } else {
          scheduleStore = parsed.schedule;
        }
        let migratedMorningTimes = false;
        scheduleStore = scheduleStore.map((s) => {
          if (
            s.category === 'activity' &&
            s.period === 'Morning' &&
            (s.timeRange === '08:30 - 11:30' || s.startTime === '08:30')
          ) {
            migratedMorningTimes = true;
            return {
              ...s,
              timeRange: '09:30 - 11:30',
              startTime: '09:30',
            };
          }
          return s;
        });
        if (migratedMorningTimes) {
          scheduleStore.sort((a, b) =>
            `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
          );
          saveStoreToDisk();
        }
      }
      if (Array.isArray(parsed.guidelines) && parsed.guidelines.length > 0) {
        guidelinesStore = parsed.guidelines;
      }
      if (parsed.directory && typeof parsed.directory === 'object') {
        directoryStore = parsed.directory;
      }
      if (Array.isArray(parsed.certificateApprovals)) {
        for (const rec of parsed.certificateApprovals) {
          if (rec && rec.key) {
            certificateApprovalsStore.set(rec.key.toLowerCase(), rec);
          }
        }
      }
      if (Array.isArray(parsed.notifications)) {
        notificationsStore = parsed.notifications.slice(0, 300);
      }
      if (Array.isArray(parsed.chatMessages)) {
        chatMessagesStore = parsed.chatMessages
          .filter(
            (m): m is CommunityChatMessage =>
              Boolean(
                m &&
                  typeof m.id === 'string' &&
                  typeof m.authorId === 'string' &&
                  typeof m.authorNickname === 'string' &&
                  typeof m.text === 'string' &&
                  m.text.trim().length > 0,
              ),
          )
          .map((m) => ({
            id: m.id.slice(0, 128),
            authorId: m.authorId.slice(0, 128),
            ...(typeof m.authorAccountKey === 'string' &&
            /^ph_[a-f0-9]{40}$/.test(m.authorAccountKey)
              ? { authorAccountKey: m.authorAccountKey }
              : {}),
            authorNickname: m.authorNickname.trim().slice(0, 80) || 'Volunteer',
            ...(typeof m.authorAvatarId === 'string' && m.authorAvatarId.trim()
              ? { authorAvatarId: m.authorAvatarId.trim().slice(0, 40) }
              : {}),
            authorRole: m.authorRole || 'Volunteer',
            text: m.text.trim().slice(0, COMMUNITY_CHAT_MAX_LENGTH),
            createdAt: m.createdAt || new Date().toISOString(),
          }))
          .slice(-1000);
      }
      if (Array.isArray(parsed.volunteerLeadGrants)) {
        volunteerLeadGrantsStore = parsed.volunteerLeadGrants.filter(
          (g): g is StoredVolunteerLeadGrant =>
            Boolean(g && g.id && g.fullName && g.phone && g.codeHash),
        );
      }
      freshLeaderResetV1 = Boolean(parsed.freshLeaderResetV1);
      migratedOnlineTasksBoardV1 = Boolean(parsed.migratedOnlineTasksBoardV1);
      if (typeof parsed.claimedLeadCodeHash === 'string' || parsed.claimedLeadCodeHash === null) {
        claimedLeadCodeHash = parsed.claimedLeadCodeHash ?? null;
      }
      if (typeof parsed.claimedResetCodeHash === 'string' || parsed.claimedResetCodeHash === null) {
        claimedResetCodeHash = parsed.claimedResetCodeHash ?? null;
      }

      const onlineMigration = migrateOnlineTasksSchedule(scheduleStore, {
        ensureAllCanonical: !migratedOnlineTasksBoardV1,
      });
      if (onlineMigration.changed || !migratedOnlineTasksBoardV1) {
        scheduleStore = onlineMigration.shifts;
        migratedOnlineTasksBoardV1 = true;
        saveStoreToDisk('online_tasks_migration');
      }

      if (!freshLeaderResetV1) {
        // Fresh Start: wipe all pre-existing Volunteer Leader accounts, grants,
        // directory cards, shift leader assignments, and leader certificate records.
        volunteerLeadGrantsStore = [];
        directoryStore = {
          ...directoryStore,
          leaders: [],
        };
        claimedLeadCodeHash = null;
        for (const [id, user] of Array.from(usersById.entries())) {
          if (user.preferredRole === 'Volunteer Lead') {
            usersById.delete(id);
            const pKey = phoneLookupKey(user.phone || '');
            if (pKey && usersByPhone.get(pKey)?.id === id) {
              usersByPhone.delete(pKey);
            }
          }
        }
        scheduleStore = scheduleStore.map((s) => ({
          ...s,
          leaders: [],
          participants: Array.isArray(s.participants)
            ? s.participants.filter((p) => p.role !== 'Volunteer Lead')
            : [],
        }));
        for (const [key, rec] of Array.from(certificateApprovalsStore.entries())) {
          if (rec.certificateType === 'volunteer_leader') {
            certificateApprovalsStore.delete(key);
          }
        }
        notificationsStore = notificationsStore.filter(
          (n) =>
            n.volunteerRole !== 'Volunteer Lead' &&
            n.actorRole !== 'Volunteer Lead',
        );
        freshLeaderResetV1 = true;
        migratedLeadGrantsToDirectory = true;
        saveStoreToDisk();
      } else {
        const leadersBefore = JSON.stringify(directoryStore.leaders || []);
        rebuildDirectoryLeadersFromUsers();
        migratedLeadGrantsToDirectory = true;
        if (JSON.stringify(directoryStore.leaders || []) !== leadersBefore) {
          saveStoreToDisk();
        }
      }
    } else {
      freshLeaderResetV1 = true;
    }
  } catch (err) {
    console.error('Failed to load store from disk:', err);
  }
  if (!SESSION_SECRET) {
    SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    saveStoreToDisk();
  }
}

loadStoreFromDisk();

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return Boolean(req.secure || forwardedProto === 'https');
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = isHttpsRequest(req);
  const maxAgeSeconds = 7 * 24 * 60 * 60;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(secret: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(secret, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SessionPayload;
    if (!parsed.userId || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  authUser?: StoredUser;
  authSession?: SessionPayload;
}

function attachOptionalAuth(
  req: AuthedRequest,
  _res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  let token = '';
  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookieHeader(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
    }
  }
  if (token) {
    const payload = verifyToken(token);
    if (payload) {
      const user = usersById.get(payload.userId);
      if (user) {
        req.authUser = user;
        req.authSession = payload;
      }
    }
  }
  next();
}

function isVerifiedMainAdminGoogleSession(req: AuthedRequest): boolean {
  return Boolean(
    req.authUser &&
      req.authUser.preferredRole === 'Admin' &&
      req.authSession?.authProvider === 'google' &&
      req.authSession.verifiedGoogleEmail?.toLowerCase() === ADMIN_EMAIL,
  );
}

function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

function requireLeadOrAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isLeadOrAdminRole(req.authUser.preferredRole)) {
    res.status(403).json({
      error: 'Admin or Volunteer Lead permissions required for this action.',
    });
    return;
  }
  next();
}

function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.authUser.preferredRole !== 'Admin') {
    res.status(403).json({
      error: 'Admin permissions required for this action.',
    });
    return;
  }
  next();
}

function requireMainAdminGoogle(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isVerifiedMainAdminGoogleSession(req)) {
    res.status(403).json({
      error: `Only Main Admin signed in with Google (${ADMIN_EMAIL}) can delete all users.`,
    });
    return;
  }
  // CSRF check when authenticated via cookie without Bearer header
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (!hasBearer) {
    const origin = String(req.headers.origin || '').trim();
    const expectedHost = String(
      req.headers['x-forwarded-host'] || req.headers.host || '',
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    const hasCustomHeader = Boolean(req.headers['x-requested-with']);
    let originMatches = false;
    if (origin && expectedHost) {
      try {
        originMatches = new URL(origin).host.toLowerCase() === expectedHost;
      } catch {
        originMatches = false;
      }
    }
    if (!originMatches && !hasCustomHeader) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
  }
  next();
}

function sanitizeUser(
  user: StoredUser,
  authSession?: SessionPayload,
): VolunteerUser {
  const { passwordHash: _ignored, ...safe } = user;
  const googleAuthVerified = Boolean(
    authSession &&
      authSession.userId === user.id &&
      authSession.authProvider === 'google' &&
      authSession.verifiedGoogleEmail?.toLowerCase() === ADMIN_EMAIL,
  );
  return {
    ...safe,
    ...(googleAuthVerified ? { googleAuthVerified: true } : {}),
  };
}

function isViewerInSameShiftServer(
  shift: ShiftSlot,
  viewer?: StoredUser,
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

  return shift.participants.some(
    (p) =>
      (p.volunteerId && p.volunteerId === viewer.id) ||
      (viewerPhoneKey.length >= 7 && phoneLookupKey(p.phone) === viewerPhoneKey),
  );
}

function sanitizeScheduleForViewer(
  shifts: ShiftSlot[],
  viewer?: StoredUser,
): ShiftSlot[] {
  const isAdminViewer = viewer?.preferredRole === 'Admin';
  const isVolunteerLeadViewer = viewer?.preferredRole === 'Volunteer Lead';
  const viewerPhoneKey = viewer ? phoneLookupKey(viewer.phone) : '';

  return shifts.map((shift) => {
    const isSameShiftLead =
      isVolunteerLeadViewer && isViewerInSameShiftServer(shift, viewer);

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

function collectParticipantTargets(participants: ShiftParticipant[]): {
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
      const matchedByPhone = usersByPhone.get(pKey);
      if (matchedByPhone) userIds.add(matchedByPhone.id);
    }
    const cleanLower = p.name.trim().toLowerCase();
    if (cleanLower) {
      userNames.add(cleanLower);
      for (const u of usersById.values()) {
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

function collectTargetsByNameOrPhone(
  fullName?: string,
  phone?: string,
  userId?: string,
): {
  targetUserIds: string[];
  targetUserPhones: string[];
  targetUserNames: string[];
} {
  const userIds = new Set<string>();
  const userPhones = new Set<string>();
  const userNames = new Set<string>();

  if (userId) userIds.add(userId);
  const pKey = phone ? phoneLookupKey(phone) : '';
  if (pKey.length >= 7) {
    userPhones.add(pKey);
    const matched = usersByPhone.get(pKey);
    if (matched) userIds.add(matched.id);
  }
  const cleanLower = fullName?.trim().toLowerCase();
  if (cleanLower) {
    userNames.add(cleanLower);
    for (const u of usersById.values()) {
      if (u.fullName.trim().toLowerCase() === cleanLower) {
        userIds.add(u.id);
      }
    }
  }

  return {
    targetUserIds: Array.from(userIds),
    targetUserPhones: Array.from(userPhones),
    targetUserNames: Array.from(userNames),
  };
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
  action: ShiftNotificationAction,
  shift: ShiftSlot,
  participant: ShiftParticipant,
  pendingAdminApproval = false,
  options?: {
    summary?: string;
    actor?: StoredUser;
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
  const targets = collectParticipantTargets(combinedTargets);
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
    const existingDup = notificationsStore.find((n) => {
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
    id: `notif-${crypto.randomUUID().slice(0, 10)}`,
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
  notificationsStore = [notif, ...notificationsStore].slice(0, 300);
  return notif;
}

function recordCustomNotification(params: {
  action: ShiftNotificationAction;
  shift?: Pick<
    ShiftSlot,
    'id' | 'date' | 'timeRange' | 'activities' | 'leaders' | 'participants'
  >;
  volunteerName: string;
  volunteerPhone?: string;
  volunteerRole?: VolunteerRole;
  summary: string;
  actor?: StoredUser;
  targetParticipants?: ShiftParticipant[];
  targetUserId?: string;
  targetTab?: 'schedule' | 'account';
  shiftLeaders?: string[];
  markReadForActor?: boolean;
}): ShiftNotification {
  const effectiveParticipants =
    params.targetParticipants ??
    (params.shift && TEAMMATE_BROADCAST_ACTIONS.has(params.action)
      ? params.shift.participants
      : undefined);
  const targets = effectiveParticipants
    ? collectParticipantTargets(effectiveParticipants)
    : collectTargetsByNameOrPhone(
        params.volunteerName,
        params.volunteerPhone,
        params.targetUserId,
      );

  const readByUserIds =
    params.markReadForActor && params.actor ? [params.actor.id] : [];

  const resolvedLeaders =
    params.shiftLeaders && params.shiftLeaders.length > 0
      ? params.shiftLeaders.map((l) => normalizeLeaderName(l)).filter(Boolean)
      : params.shift?.leaders
        ? params.shift.leaders.map((l) => normalizeLeaderName(l)).filter(Boolean)
        : [];

  const notif: ShiftNotification = {
    id: `notif-${crypto.randomUUID().slice(0, 10)}`,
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
  notificationsStore = [notif, ...notificationsStore].slice(0, 300);
  return notif;
}

function isLeadAssignedToNotification(
  user: StoredUser,
  notif: ShiftNotification,
): boolean {
  if (user.preferredRole === 'Admin') return true;
  if (user.preferredRole !== 'Volunteer Lead') return false;
  const userNorm = normalizeLeaderName(user.fullName).toLowerCase();
  const userFirst = user.fullName.trim().split(/\s+/)[0]?.toLowerCase() || '';
  const userPhoneKey = phoneLookupKey(user.phone);

  return notif.shiftLeaders.some((leaderName) => {
    const leadLower = normalizeLeaderName(leaderName).toLowerCase();
    if (leadLower === userNorm || (userFirst && leadLower === userFirst)) {
      return true;
    }
    const dir = directoryStore.leaders.find(
      (l) => l.name.toLowerCase() === leadLower,
    );
    return Boolean(
      dir && userPhoneKey.length >= 7 && phoneLookupKey(dir.phone) === userPhoneKey,
    );
  });
}

function isDirectUserTarget(user: StoredUser, notif: ShiftNotification): boolean {
  if (notif.targetUserIds?.includes(user.id)) return true;
  const userPhoneKey = phoneLookupKey(user.phone);
  if (userPhoneKey.length >= 7 && notif.targetUserPhones?.includes(userPhoneKey)) {
    return true;
  }
  const userNameLower = user.fullName.trim().toLowerCase();
  if (userNameLower && notif.targetUserNames?.includes(userNameLower)) {
    return true;
  }
  // Backward-compatible fallback for older notifications
  if (
    userPhoneKey.length >= 7 &&
    phoneLookupKey(notif.volunteerPhone) === userPhoneKey
  ) {
    return true;
  }
  if (
    userNameLower &&
    notif.volunteerName.trim().toLowerCase() === userNameLower
  ) {
    return true;
  }
  return false;
}

function syncAutomatedNotifications(): void {
  const generated = evaluateAutomatedNotifications({
    shifts: scheduleStore,
    existingNotifications: notificationsStore,
    certificateRecords: Array.from(certificateApprovalsStore.values()),
    resolveTargets: (participants) => collectParticipantTargets(participants),
    normalizeLeader: normalizeLeaderName,
  });
  if (generated.length > 0) {
    notificationsStore = [...generated, ...notificationsStore].slice(0, 300);
    saveStoreToDisk();
  }
}

function isUserTargetedByNotification(
  user: StoredUser,
  notif: ShiftNotification,
): boolean {
  if (notif.action === 'admin_security_alert') {
    return isMainAdminUser(user);
  }
  if (notif.action === 'admin_post_project_approve_reminder') {
    return user.preferredRole === 'Admin';
  }
  if (notif.action === 'daily_completion_reminder') {
    return isDirectUserTarget(user, notif);
  }
  if (
    notif.action === 'lead_post_project_verify_reminder' ||
    notif.action === 'lead_daily_confirm_reminder'
  ) {
    return (
      user.preferredRole === 'Admin' || isLeadAssignedToNotification(user, notif)
    );
  }
  if (user.preferredRole === 'Admin') return true;
  if (user.preferredRole === 'Volunteer Lead') {
    return (
      isLeadAssignedToNotification(user, notif) || isDirectUserTarget(user, notif)
    );
  }
  return isDirectUserTarget(user, notif);
}

function getNotificationsForViewer(user: StoredUser): {
  notifications: ShiftNotification[];
  unreadCount: number;
} {
  syncAutomatedNotifications();
  const rawVisible = notificationsStore.filter((n) =>
    isUserTargetedByNotification(user, n),
  );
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

// Periodically evaluate 22:00 shift-day & 1-week post-project reminders
setInterval(() => {
  try {
    syncAutomatedNotifications();
  } catch {
    // Keep server timer resilient
  }
}, 5 * 60 * 1000).unref?.();

function normalizeNameKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeSpokenLanguages(raw: unknown): SpokenLanguages {
  return raw === 'LA' || raw === 'EN' || raw === 'LA+EN' ? raw : 'LA+EN';
}

function isRegisteredVolunteerLeaderRole(role?: string | null): boolean {
  const norm = String(role || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return norm === 'volunteer lead' || norm === 'volunteer leader';
}

function rebuildDirectoryLeadersFromUsers(): LeaderContact[] {
  const dedupedByPhone = new Map<
    string,
    { contact: LeaderContact; ts: string }
  >();

  for (const user of usersById.values()) {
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

  directoryStore.leaders = nextLeaders;
  return nextLeaders;
}

function syncLeadGrantToDirectory(entry: {
  fullName: string;
  nickname?: string;
  phone: string;
  languages?: SpokenLanguages;
  previousFullName?: string;
  previousPhone?: string;
}): boolean {
  const cleanPhone = normalizePhone(entry.phone);
  const pKey = phoneLookupKey(cleanPhone);
  const prevPKey = entry.previousPhone ? phoneLookupKey(entry.previousPhone) : '';
  const grant = volunteerLeadGrantsStore.find(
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
  rebuildDirectoryLeadersFromUsers();
  return true;
}

function removeLeadGrantFromDirectory(_grant: {
  fullName: string;
  phone: string;
}): boolean {
  rebuildDirectoryLeadersFromUsers();
  return true;
}

function getLeadCodeCipherKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`${SESSION_SECRET}:btg-lead-invite-code-v1`)
    .digest();
}

function encryptLeadAccessCode(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getLeadCodeCipherKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptLeadAccessCode(payload?: string): string | undefined {
  if (!payload || typeof payload !== 'string') return undefined;
  const parts = payload.split(':');
  if (parts.length !== 3) return undefined;
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const data = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getLeadCodeCipherKey(),
      iv,
    );
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    const code = decrypted.toString('utf8').trim();
    return code || undefined;
  } catch {
    return undefined;
  }
}

function sanitizeLeadGrant(grant: StoredVolunteerLeadGrant): VolunteerLeadGrant {
  const registered = usersByPhone.get(phoneLookupKey(grant.phone));
  return {
    id: grant.id,
    fullName: grant.fullName,
    phone: grant.phone,
    languages: normalizeSpokenLanguages(grant.languages || registered?.languages),
    accessCode: decryptLeadAccessCode(grant.encryptedAccessCode),
    createdBy: grant.createdBy,
    createdAt: grant.createdAt,
    updatedAt: grant.updatedAt,
    registeredUserId: registered?.id,
  };
}

function findLeadGrantForApplicant(
  fullName: string,
  phone: string,
): StoredVolunteerLeadGrant | undefined {
  const nameKey = normalizeNameKey(fullName);
  const pKey = phoneLookupKey(phone);
  if (!nameKey || pKey.length < 7) return undefined;
  return volunteerLeadGrantsStore.find(
    (g) => normalizeNameKey(g.fullName) === nameKey && phoneLookupKey(g.phone) === pKey,
  );
}

function verifyIndividualLeadGrant(
  fullName: string,
  phone: string,
  inputCode?: string,
): StoredVolunteerLeadGrant | null {
  if (typeof inputCode !== 'string' || !inputCode.trim()) return null;
  const grant = findLeadGrantForApplicant(fullName, phone);
  if (!grant) return null;
  return verifySecret(inputCode.trim(), grant.codeHash) ? grant : null;
}

function isLeadAccessConfigured(): boolean {
  return true;
}

function verifyLeadAccessCode(inputCode?: string): boolean {
  if (verifyAdminAccessCode(inputCode)) return true;
  const envCode = process.env.LEAD_ACCESS_CODE?.trim();
  if (envCode) {
    if (!inputCode) return false;
    const a = Buffer.from(inputCode.trim());
    const b = Buffer.from(envCode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (claimedLeadCodeHash) {
    if (!inputCode) return false;
    return verifySecret(inputCode.trim(), claimedLeadCodeHash);
  }
  return false;
}

function recordAdminMismatchAlert(params: {
  fullName: string;
  phone: string;
  email?: string;
  preferredRole?: string;
  participationMode?: string;
  attemptCount: number;
}): void {
  const mainAdminIds = Array.from(usersById.values())
    .filter((u) => isMainAdminUser(u))
    .map((u) => u.id);

  const notif = recordCustomNotification({
    action: 'admin_security_alert',
    volunteerName: params.fullName || 'Unknown Applicant',
    volunteerPhone: params.phone || '—',
    volunteerRole: 'Admin',
    summary: `Security Alert (${params.attemptCount} failed Admin attempts): "${params.fullName}" (${params.phone}${params.email ? `, ${params.email}` : ''}) did not match Admin requirements (Role: ${params.preferredRole || 'Admin'}, Mode: ${params.participationMode || 'onsite'}).`,
    targetTab: 'account',
  });
  notif.targetUserIds = Array.from(new Set([...(notif.targetUserIds || []), ...mainAdminIds]));
  notif.targetUserPhones = Array.from(new Set([...(notif.targetUserPhones || []), '02098007890']));
  notif.targetUserNames = Array.from(new Set([...(notif.targetUserNames || []), 'mailo', 'mailo khamsay']));
  saveStoreToDisk();
}

const DEFAULT_VOLUNTEER_RESET_CODE = 'BTG2027';

function isVolunteerResetCodeConfigured(): boolean {
  // Always active out of the box (env VOLUNTEER_RESET_CODE -> Admin custom code -> default BTG2027)
  return true;
}

function verifyVolunteerResetCode(inputCode?: string): boolean {
  if (!inputCode || !inputCode.trim()) return false;
  const trimmed = inputCode.trim();
  const envCode = process.env.VOLUNTEER_RESET_CODE?.trim();
  if (envCode) {
    const a = Buffer.from(trimmed);
    const b = Buffer.from(envCode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (claimedResetCodeHash) {
    return verifySecret(trimmed, claimedResetCodeHash);
  }
  const a = Buffer.from(trimmed.toUpperCase());
  const b = Buffer.from(DEFAULT_VOLUNTEER_RESET_CODE);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(attachOptionalAuth);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Coordinator lead code status
  app.get('/api/auth/lead-status', (_req, res) => {
    res.json({
      leadCodeConfigured: isLeadAccessConfigured(),
      hasEnvLeadCode: Boolean(process.env.LEAD_ACCESS_CODE?.trim()),
      adminEmail: ADMIN_EMAIL,
    });
  });

  // Volunteer reset code status
  app.get('/api/auth/reset-code-status', (_req, res) => {
    res.json({
      resetCodeConfigured: isVolunteerResetCodeConfigured(),
      hasEnvResetCode: Boolean(process.env.VOLUNTEER_RESET_CODE?.trim()),
    });
  });

  // Google Sign-In session exchange (automatically grants Admin role to ADMIN_EMAIL)
  app.post('/api/auth/google-session', async (req: Request, res: Response) => {
    const { googleAccessToken } = req.body as { googleAccessToken?: string };
    if (typeof googleAccessToken !== 'string' || !googleAccessToken.trim()) {
      res.status(400).json({ error: 'Google access token is required.' });
      return;
    }

    try {
      const userInfoRes = await fetch(
        'https://www.googleapis.com/oauth2/v3/userinfo',
        {
          headers: { Authorization: `Bearer ${googleAccessToken.trim()}` },
        },
      );
      if (!userInfoRes.ok) {
        res.status(401).json({ error: 'Unable to verify Google sign-in token.' });
        return;
      }

      const info = (await userInfoRes.json()) as {
        email?: string;
        email_verified?: boolean;
        name?: string;
        sub?: string;
      };

      const verifiedEmail =
        info.email_verified && typeof info.email === 'string'
          ? info.email.toLowerCase()
          : '';

      if (!verifiedEmail) {
        res.status(401).json({ error: 'Verified Google email is required.' });
        return;
      }

      const isAdminEmail = verifiedEmail === ADMIN_EMAIL;
      if (!isAdminEmail) {
        res.status(403).json({
          error: `Google Sign-In is reserved for the Main Admin account (${ADMIN_EMAIL}) only. Volunteers should register or log in with phone and password.`,
        });
        return;
      }
      const defaultPhone = '02098007890';
      const lookupKey = phoneLookupKey(defaultPhone) || verifiedEmail;

      let existing = Array.from(usersById.values()).find(
        (u) => u.email?.toLowerCase() === verifiedEmail,
      );

      if (!existing && isAdminEmail) {
        existing = usersByPhone.get(phoneLookupKey('02098007890'));
      }

      if (!existing) {
        const assignedRole: VolunteerRole = isAdminEmail ? 'Admin' : 'Volunteer';
        const nowIso = new Date().toISOString();
        const created: StoredUser = {
          id: isAdminEmail ? 'admin-mailo' : `vol-g-${crypto.randomUUID()}`,
          fullName: isAdminEmail
            ? 'Mailo (Admin)'
            : (info.name || verifiedEmail.split('@')[0]).slice(0, 100),
          phone: defaultPhone,
          email: verifiedEmail,
          languages: 'LA+EN',
          preferredRole: assignedRole,
          participationMode: 'onsite',
          isMainAdmin: true,
          createdAt: nowIso,
          lastLoginAt: nowIso,
          passwordHash: '', // Google OAuth verified
        };
        usersById.set(created.id, created);
        if (phoneLookupKey(created.phone).length >= 7) {
          usersByPhone.set(lookupKey, created);
        }
        existing = created;
      } else {
        if (isAdminEmail && existing.preferredRole !== 'Admin') {
          existing.preferredRole = 'Admin';
        }
        existing.isMainAdmin = true;
        existing.email = verifiedEmail;
        existing.lastLoginAt = new Date().toISOString();
      }

      rebuildDirectoryLeadersFromUsers();
      saveStoreToDisk();
      const sessionPayload: SessionPayload = {
        userId: existing.id,
        role: existing.preferredRole,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
        authProvider: 'google',
        verifiedGoogleEmail: verifiedEmail,
      };
      const token = signToken(sessionPayload);
      setSessionCookie(req, res, token);

      res.json({
        token,
        user: sanitizeUser(existing, sessionPayload),
        directory: directoryStore,
      });
    } catch {
      res.status(500).json({ error: 'Failed to verify Google account.' });
    }
  });

  // Claim / verify coordinator access code (never allows unauthenticated open Admin takeover)
  app.post('/api/auth/claim-lead-code', (req: AuthedRequest, res: Response) => {
    const { accessCode } = req.body as { accessCode?: string };
    const matched = verifyAdminAccessCode(accessCode);
    if (!matched) {
      res.status(403).json({
        error: 'Valid Coordinator / Admin Access Code is required.',
      });
      return;
    }
    if (req.authUser) {
      req.authUser.preferredRole = 'Admin';
      if (matched === 'main_admin') {
        req.authUser.isMainAdmin = true;
      }
      rebuildDirectoryLeadersFromUsers();
      saveStoreToDisk();
      res.json({
        ok: true,
        user: sanitizeUser(req.authUser),
        directory: directoryStore,
      });
      return;
    }
    res.json({ ok: true });
  });

  // Screen potential duplicate volunteer profiles (1 Person = 1 Profile)
  app.post('/api/auth/check-duplicates', (req: AuthedRequest, res: Response) => {
    const { fullName, nickname, phone, email, excludeUserId } = req.body as {
      fullName?: string;
      nickname?: string;
      phone?: string;
      email?: string;
      excludeUserId?: string;
    };

    const normText = (v?: string) =>
      String(v || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    const queryFull = normText(fullName);
    const queryNick = normText(nickname);
    const queryPhone = typeof phone === 'string' ? phoneLookupKey(phone) : '';
    const queryEmail = normText(email);
    const viewerIsPrivileged = Boolean(
      req.authUser && isLeadOrAdminRole(req.authUser.preferredRole),
    );

    if (
      queryFull.length < 2 &&
      queryNick.length < 2 &&
      queryPhone.length < 7 &&
      queryEmail.length < 4
    ) {
      const empty: DuplicateCheckResult = { hasMatches: false, matches: [] };
      res.json(empty);
      return;
    }

    const matches: DuplicateMatchCandidate[] = [];
    const seenKeys = new Set<string>();

    // Helper to count shifts & years for a given user/person
    const getParticipationStats = (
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
      for (const s of scheduleStore) {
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

    // 1. Check registered user accounts
    for (const user of usersById.values()) {
      if (excludeUserId && user.id === excludeUserId) continue;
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
        const stats = getParticipationStats(
          user.id,
          user.fullName,
          user.phone,
          user.email,
        );
        const dedupeKey = `user:${user.id}`;
        seenKeys.add(dedupeKey);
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

    // Only screen against active, non-deleted registered user accounts (usersById).
    // Shift rosters, notifications, and deleted history must never trigger 1 Person = 1 Profile warnings.
    matches.sort((a, b) => b.reasons.length - a.reasons.length);

    const result: DuplicateCheckResult = {
      hasMatches: matches.length > 0,
      matches: matches.slice(0, 8),
    };
    res.json(result);
  });

  // Merge incoming details into an existing volunteer profile (1 Person = 1 Profile)
  app.post('/api/auth/merge-profile', (req: AuthedRequest, res: Response) => {
    const {
      targetUserId,
      fullName,
      nickname,
      phone,
      email,
      avatarId,
      languages,
      preferredRole,
      participationMode,
      verificationPassword,
      resetCode,
      newPassword,
      leadAccessCode,
    } = req.body as {
      targetUserId?: string;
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
    };

    if (!targetUserId || !usersById.has(targetUserId)) {
      res.status(404).json({ error: 'Existing volunteer profile not found.' });
      return;
    }

    const target = usersById.get(targetUserId)!;
    const callerIsAdminOrLead = Boolean(
      req.authUser && isLeadOrAdminRole(req.authUser.preferredRole),
    );
    const callerIsSelf = Boolean(req.authUser && req.authUser.id === target.id);

    let verified = callerIsAdminOrLead || callerIsSelf;

    if (!verified) {
      if (
        typeof verificationPassword === 'string' &&
        verificationPassword.length > 0 &&
        target.passwordHash &&
        verifySecret(verificationPassword, target.passwordHash)
      ) {
        verified = true;
      } else if (typeof resetCode === 'string' && resetCode.trim().length >= 4) {
        if (isLeadOrAdminRole(target.preferredRole)) {
          const adminCodeMatch = verifyAdminAccessCode(resetCode);
          const individualGrant =
            findLeadGrantForApplicant(target.fullName, target.phone) ||
            volunteerLeadGrantsStore.find(
              (g) => phoneLookupKey(g.phone) === phoneLookupKey(target.phone),
            );
          verified =
            target.preferredRole === 'Admin'
              ? Boolean(
                  adminCodeMatch === 'admin' ||
                    (adminCodeMatch === 'main_admin' && isMainAdminUser(target)),
                )
              : individualGrant
                ? verifySecret(resetCode.trim(), individualGrant.codeHash)
                : verifyLeadAccessCode(resetCode);
        } else {
          verified = isVolunteerResetCodeConfigured() && verifyVolunteerResetCode(resetCode);
        }
      }
    }

    if (!verified) {
      res.status(403).json({
        error:
          'Please enter your existing account password or the team reset code to merge into this existing profile.',
      });
      return;
    }

    const oldPhoneKey = phoneLookupKey(target.phone);
    const oldName = target.fullName;

    if (typeof fullName === 'string' && fullName.trim().length >= 2) {
      target.fullName = fullName.trim().slice(0, 100);
    }
    if (typeof nickname === 'string' && nickname.trim().length > 0) {
      target.nickname = nickname.trim().replace(/\s+/g, ' ').slice(0, 60);
    }
    if (typeof phone === 'string' && phoneLookupKey(phone).length >= 7) {
      const nextPhoneKey = phoneLookupKey(phone);
      const conflict = usersByPhone.get(nextPhoneKey);
      if (conflict && conflict.id !== target.id) {
        res.status(409).json({
          error: 'Another account already uses that phone number.',
        });
        return;
      }
      if (oldPhoneKey !== nextPhoneKey) {
        usersByPhone.delete(oldPhoneKey);
        target.phone = normalizePhone(phone);
        usersByPhone.set(nextPhoneKey, target);
      }
    }
    if (typeof email === 'string' && email.trim().length > 0) {
      target.email = email.trim().slice(0, 120);
    }
    if (typeof avatarId === 'string') {
      const cleanAvatar = avatarId.trim().slice(0, 40);
      if (cleanAvatar && /^[a-z0-9-]+$/.test(cleanAvatar)) {
        target.avatarId = cleanAvatar;
      } else if (cleanAvatar === '') {
        target.avatarId = undefined;
      }
    }
    if (languages === 'LA' || languages === 'EN' || languages === 'LA+EN') {
      target.languages = languages;
    }
    if (
      participationMode === 'onsite' ||
      participationMode === 'online' ||
      participationMode === 'core_team'
    ) {
      if (participationMode !== 'core_team' || isLeadOrAdminRole(target.preferredRole) || callerIsAdminOrLead) {
        target.participationMode = participationMode;
      }
    }
    if (preferredRole) {
      if (
        preferredRole === 'Volunteer' ||
        preferredRole === 'Registration/Translation' ||
        preferredRole === 'Donation' ||
        preferredRole === 'Fundraising'
      ) {
        if (!isLeadOrAdminRole(target.preferredRole) || callerIsAdminOrLead) {
          target.preferredRole = preferredRole;
        }
      } else if (
        preferredRole === 'Volunteer Lead' &&
        (callerIsAdminOrLead ||
          verifyIndividualLeadGrant(target.fullName, target.phone, leadAccessCode))
      ) {
        target.preferredRole = 'Volunteer Lead';
      } else if (
        preferredRole === 'Admin' &&
        (callerIsAdminOrLead ||
          (target.participationMode === 'core_team' &&
            Boolean(verifyAdminAccessCode(leadAccessCode))))
      ) {
        target.preferredRole = 'Admin';
      }
    }

    if (typeof newPassword === 'string' && newPassword.length >= 4) {
      target.passwordHash = hashSecret(newPassword);
    }
    target.lastLoginAt = new Date().toISOString();

    // Sync updated identity fields across existing schedule participations
    for (const shift of scheduleStore) {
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
      syncLeadGrantToDirectory({
        fullName: target.fullName,
        nickname: target.nickname,
        phone: target.phone,
        languages: target.languages,
      });
    } else {
      rebuildDirectoryLeadersFromUsers();
    }

    saveStoreToDisk();

    if (!req.authUser || callerIsSelf) {
      const token = signToken({
        userId: target.id,
        role: target.preferredRole,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: sanitizeUser(target),
        directory: directoryStore,
        merged: true,
        selfSignedIn: true,
      });
      return;
    }

    res.json({
      user: sanitizeUser(target),
      directory: directoryStore,
      merged: true,
      selfSignedIn: false,
    });
  });

  // Register new volunteer (Admin requires Role=Admin + Mode=core_team + Admin/Main Admin Code)
  app.post('/api/auth/register', (req: Request, res: Response) => {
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
    } = req.body as {
      fullName?: string;
      nickname?: string;
      phone?: string;
      password?: string;
      email?: string;
      avatarId?: string;
      languages?: SpokenLanguages;
      preferredRole?: VolunteerRole;
      participationMode?: ParticipationMode;
      leadAccessCode?: string;
    };

    if (
      typeof fullName !== 'string' ||
      fullName.trim().length < 2 ||
      typeof phone !== 'string' ||
      phoneLookupKey(phone).length < 7 ||
      typeof password !== 'string' ||
      password.length < 4
    ) {
      res.status(400).json({
        error:
          'Full name, valid Lao phone/WhatsApp number, and password (min 4 characters) are required.',
      });
      return;
    }

    const key = phoneLookupKey(phone);
    if (usersByPhone.has(key)) {
      res.status(409).json({
        error: 'An account with this phone number already exists. Please sign in.',
      });
      return;
    }

    let assignedRole: VolunteerRole =
      preferredRole === 'Registration/Translation' ||
      preferredRole === 'Donation' ||
      preferredRole === 'Fundraising'
        ? preferredRole
        : 'Volunteer';
    let isMainAdmin = false;

    if (preferredRole === 'Admin') {
      const adminCodeMatch = verifyAdminAccessCode(leadAccessCode);
      const isCoreTeam = participationMode === 'core_team';
      if (isCoreTeam && adminCodeMatch) {
        assignedRole = 'Admin';
        isMainAdmin =
          adminCodeMatch === 'main_admin' ||
          (typeof email === 'string' && email.trim().toLowerCase() === ADMIN_EMAIL) ||
          key === '02098007890';
        adminMismatchTracker.delete(key);
      } else {
        const mismatchKey = key || req.ip || 'unknown';
        const attemptCount = (adminMismatchTracker.get(mismatchKey) || 0) + 1;
        adminMismatchTracker.set(mismatchKey, attemptCount);
        if (attemptCount % 3 === 0) {
          recordAdminMismatchAlert({
            fullName: fullName.trim(),
            phone: normalizePhone(phone),
            email: typeof email === 'string' ? email.trim() : undefined,
            preferredRole,
            participationMode: participationMode || 'onsite',
            attemptCount,
          });
          res.status(403).json({
            error:
              '3 mismatched Admin registration attempts detected. Main Admin (Mailo) has been notified.',
          });
          return;
        }
        res.status(403).json({
          error: `Admin registration requires matching Preferred Role (Admin), Participation Mode (BTG Core Team), and the valid Coordinator / Admin Access Code (Attempt ${attemptCount % 3}/3).`,
        });
        return;
      }
    } else if (preferredRole === 'Volunteer Lead') {
      if (verifyIndividualLeadGrant(fullName, phone, leadAccessCode)) {
        assignedRole = 'Volunteer Lead';
      } else {
        res.status(403).json({
          error:
            'Volunteer Leader registration requires an Admin to create your individual access code first. Your Full Name, Phone Number, Role (Volunteer Lead), and Coordinator / Admin Access Code must all match.',
        });
        return;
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
    const user: StoredUser = {
      id: `vol-${crypto.randomUUID()}`,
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
      passwordHash: hashSecret(password),
    };

    usersByPhone.set(key, user);
    usersById.set(user.id, user);
    if (isRegisteredVolunteerLeaderRole(user.preferredRole)) {
      syncLeadGrantToDirectory({
        fullName: user.fullName,
        nickname: user.nickname,
        phone: user.phone,
        languages: user.languages,
      });
    } else {
      rebuildDirectoryLeadersFromUsers();
    }
    try {
      saveStoreToDisk('users');
    } catch (err) {
      // Roll back in-memory maps if persistence failed
      usersByPhone.delete(key);
      usersById.delete(user.id);
      rebuildDirectoryLeadersFromUsers();
      console.error('[Auth] Failed to persist newly registered user:', err);
      res.status(500).json({
        error: 'Failed to save your registration. Please try again.',
      });
      return;
    }

    const token = signToken({
      userId: user.id,
      role: user.preferredRole,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(req, res, token);

    res.status(201).json({
      token,
      user: sanitizeUser(user),
      directory: directoryStore,
    });
  });

  // Login with Phone Number (or Email) + Password
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { phone, password } = req.body as {
      phone?: string;
      password?: string;
    };

    if (typeof phone !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Phone number (or email) and password are required.' });
      return;
    }

    const identifier = phone.trim();
    let user: StoredUser | undefined;
    if (identifier.includes('@')) {
      const targetEmail = identifier.toLowerCase();
      user = Array.from(usersById.values()).find(
        (u) => u.email?.toLowerCase() === targetEmail,
      );
    } else {
      user = usersByPhone.get(phoneLookupKey(identifier));
    }

    if (!user || !user.passwordHash || !verifySecret(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid phone number or password.' });
      return;
    }

    user.lastLoginAt = new Date().toISOString();
    saveStoreToDisk('users');

    const token = signToken({
      userId: user.id,
      role: user.preferredRole,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(req, res, token);

    res.json({
      token,
      user: sanitizeUser(user),
    });
  });

  // Hydrate a Firestore-verified cross-browser volunteer login into this container instance
  app.post('/api/auth/cloud-login', (req: Request, res: Response) => {
    const {
      id,
      fullName,
      nickname,
      phone,
      password,
      email,
      avatarId,
      languages,
      preferredRole,
      participationMode,
      createdAt,
    } = req.body as {
      id?: string;
      fullName?: string;
      nickname?: string;
      phone?: string;
      password?: string;
      email?: string;
      avatarId?: string;
      languages?: SpokenLanguages;
      preferredRole?: VolunteerRole;
      participationMode?: ParticipationMode;
      createdAt?: string;
    };

    if (
      typeof fullName !== 'string' ||
      fullName.trim().length < 2 ||
      typeof phone !== 'string' ||
      phoneLookupKey(phone).length < 7 ||
      typeof password !== 'string' ||
      password.length < 4
    ) {
      res.status(400).json({
        error: 'Valid volunteer account details and password are required.',
      });
      return;
    }

    const key = phoneLookupKey(phone);
    const existing = usersByPhone.get(key);
    const nowIso = new Date().toISOString();

    if (existing) {
      // Never allow cloud-login to overwrite an existing Admin's password or role
      if (existing.preferredRole === 'Admin' || isMainAdminUser(existing)) {
        if (!existing.passwordHash || !verifySecret(password, existing.passwordHash)) {
          res.status(401).json({ error: 'Invalid phone number or password.' });
          return;
        }
      } else {
        existing.fullName = fullName.trim().slice(0, 100);
        if (typeof nickname === 'string' && nickname.trim()) {
          existing.nickname = nickname.trim().replace(/\s+/g, ' ').slice(0, 60);
        }
        if (typeof email === 'string' && email.trim()) {
          existing.email = email.trim().slice(0, 120);
        }
        if (typeof avatarId === 'string' && /^[a-z0-9-]{1,40}$/.test(avatarId.trim())) {
          existing.avatarId = avatarId.trim();
        }
        if (languages === 'LA' || languages === 'EN' || languages === 'LA+EN') {
          existing.languages = languages;
        }
        if (
          participationMode === 'onsite' ||
          participationMode === 'online' ||
          participationMode === 'core_team'
        ) {
          existing.participationMode = participationMode;
        }
        existing.passwordHash = hashSecret(password);
      }
      existing.lastLoginAt = nowIso;
      rebuildDirectoryLeadersFromUsers();
      saveStoreToDisk('users');

      const token = signToken({
        userId: existing.id,
        role: existing.preferredRole,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: sanitizeUser(existing),
        directory: directoryStore,
      });
      return;
    }

    // Security invariant: never allow self-escalating to Admin via cloud-login;
    // Volunteer Lead is only preserved if a matching server lead grant exists for this phone.
    let safeRole: VolunteerRole =
      preferredRole === 'Registration/Translation' ||
      preferredRole === 'Donation' ||
      preferredRole === 'Fundraising'
        ? preferredRole
        : 'Volunteer';
    if (
      preferredRole === 'Volunteer Lead' &&
      volunteerLeadGrantsStore.some((g) => phoneLookupKey(g.phone) === key)
    ) {
      safeRole = 'Volunteer Lead';
    }

    const validLang: SpokenLanguages =
      languages === 'LA+EN' || languages === 'EN' ? languages : 'LA';
    const validMode: ParticipationMode =
      participationMode === 'online' || participationMode === 'core_team'
        ? participationMode
        : 'onsite';
    const cleanId =
      typeof id === 'string' && /^[a-zA-Z0-9_\-]{3,120}$/.test(id.trim()) && !usersById.has(id.trim())
        ? id.trim()
        : `vol-${crypto.randomUUID()}`;

    const user: StoredUser = {
      id: cleanId,
      fullName: fullName.trim().slice(0, 100),
      nickname:
        typeof nickname === 'string' && nickname.trim()
          ? nickname.trim().replace(/\s+/g, ' ').slice(0, 60)
          : undefined,
      phone: normalizePhone(phone),
      email:
        typeof email === 'string' && email.trim()
          ? email.trim().slice(0, 120)
          : undefined,
      avatarId:
        typeof avatarId === 'string' && /^[a-z0-9-]{1,40}$/.test(avatarId.trim())
          ? avatarId.trim()
          : undefined,
      languages: validLang,
      preferredRole: safeRole,
      participationMode: validMode,
      createdAt:
        typeof createdAt === 'string' && createdAt.trim() ? createdAt.trim() : nowIso,
      lastLoginAt: nowIso,
      passwordHash: hashSecret(password),
    };

    usersByPhone.set(key, user);
    usersById.set(user.id, user);
    rebuildDirectoryLeadersFromUsers();
    saveStoreToDisk('users');

    const token = signToken({
      userId: user.id,
      role: user.preferredRole,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(req, res, token);

    res.json({
      token,
      user: sanitizeUser(user),
      directory: directoryStore,
    });
  });

  // Sign out and clear session cookie
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Configure or update shared Volunteer Password Reset Code (Admin Only panel)
  app.post('/api/auth/setup-reset-code', (req: AuthedRequest, res: Response) => {
    const { resetCode } = req.body as {
      resetCode?: string;
    };

    if (process.env.VOLUNTEER_RESET_CODE?.trim()) {
      res.status(409).json({
        error:
          'VOLUNTEER_RESET_CODE is already configured via server environment Secrets.',
      });
      return;
    }

    if (typeof resetCode !== 'string' || resetCode.trim().length < 4) {
      res.status(400).json({
        error: 'Reset code must be at least 4 characters.',
      });
      return;
    }

    const isAdmin =
      Boolean(req.authUser) && req.authUser!.preferredRole === 'Admin';
    if (!isAdmin) {
      res.status(403).json({
        error: 'Only a signed-in Admin can update the team password reset code.',
      });
      return;
    }

    claimedResetCodeHash = hashSecret(resetCode.trim());
    saveStoreToDisk();
    res.json({ ok: true, resetCodeConfigured: true });
  });

  // Single-step password reset with strict role-tab split:
  // - Volunteer tab: validates Team Password Reset Code (env / Admin custom / default BTG2027) for regular Volunteer accounts only
  // - Admin / Volunteer Leader tab: validates Coordinator / Admin Access Code (or individual Leader grant code) for Admin/Leader accounts only
  app.post('/api/auth/forgot-password/reset', (req: Request, res: Response) => {
    const { phone, resetCode, newPassword, roleMode } = req.body as {
      phone?: string;
      resetCode?: string;
      newPassword?: string;
      roleMode?: 'volunteer' | 'lead';
    };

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
      res.status(400).json({
        error:
          'Registered phone number, access/reset code, and a new password (min 4 characters) are required.',
      });
      return;
    }

    const rateKey = isEmailLookup ? identifier.toLowerCase() : phoneKey;
    const now = Date.now();
    const tracker = resetAttemptTracker.get(rateKey);
    if (tracker && tracker.blockedUntil > now) {
      const minsLeft = Math.ceil((tracker.blockedUntil - now) / 60000);
      res.status(429).json({
        error: `Too many invalid reset attempts. Please try again in ~${minsLeft} minute(s).`,
      });
      return;
    }

    const user: StoredUser | undefined = isEmailLookup
      ? Array.from(usersById.values()).find(
          (u) => u.email?.toLowerCase() === identifier.toLowerCase(),
        )
      : usersByPhone.get(phoneKey);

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
        res.status(404).json({
          error: 'No Admin or Volunteer Leader account found with this phone number.',
        });
        return;
      }
      if (!isLeadOrAdminRole(user.preferredRole)) {
        res.status(400).json({
          error:
            'This account is a regular Volunteer. Please switch to the Volunteer tab and use the Team Password Reset Code.',
        });
        return;
      }
      const adminCodeMatch = verifyAdminAccessCode(resetCode);
      const individualGrant =
        findLeadGrantForApplicant(user.fullName, user.phone) ||
        volunteerLeadGrantsStore.find(
          (g) => phoneLookupKey(g.phone) === phoneLookupKey(user.phone),
        );
      const validReset =
        user.preferredRole === 'Admin'
          ? Boolean(
              adminCodeMatch === 'admin' ||
                (adminCodeMatch === 'main_admin' && isMainAdminUser(user)),
            )
          : individualGrant
            ? verifySecret(resetCode.trim(), individualGrant.codeHash)
            : verifyLeadAccessCode(resetCode);

      if (!validReset) {
        const nextCount = (tracker?.count || 0) + 1;
        resetAttemptTracker.set(rateKey, {
          count: nextCount,
          blockedUntil: nextCount >= RESET_MAX_ATTEMPTS ? now + RESET_BLOCK_MS : 0,
        });
        res.status(401).json({
          error:
            'Incorrect Coordinator / Admin Access Code. Please check your authorized code and try again.',
        });
        return;
      }
    } else {
      if (user && isLeadOrAdminRole(user.preferredRole)) {
        res.status(403).json({
          error:
            'Admin and Volunteer Leader accounts must use the Admin / Volunteer Leader tab with your Coordinator / Admin Access Code.',
        });
        return;
      }

      if (!verifyVolunteerResetCode(resetCode)) {
        const nextCount = (tracker?.count || 0) + 1;
        resetAttemptTracker.set(rateKey, {
          count: nextCount,
          blockedUntil: nextCount >= RESET_MAX_ATTEMPTS ? now + RESET_BLOCK_MS : 0,
        });
        res.status(401).json({
          error:
            'Incorrect Team Password Reset Code. Please check with Mailo or your Volunteer Leader and try again.',
        });
        return;
      }

      if (!user) {
        res.status(404).json({
          error: 'No volunteer account found with this phone number.',
        });
        return;
      }
    }

    resetAttemptTracker.delete(rateKey);

    user.passwordHash = hashSecret(newPassword);
    user.lastLoginAt = new Date().toISOString();
    saveStoreToDisk();

    const token = signToken({
      userId: user.id,
      role: user.preferredRole,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(req, res, token);

    res.json({
      ok: true,
      token,
      user: sanitizeUser(user),
    });
  });

  // Change password for signed-in user
  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };

    if (typeof newPassword !== 'string' || newPassword.length < 4) {
      res.status(400).json({
        error: 'New password must be at least 4 characters.',
      });
      return;
    }

    if (user.passwordHash) {
      if (
        typeof currentPassword !== 'string' ||
        !verifySecret(currentPassword, user.passwordHash)
      ) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    user.passwordHash = hashSecret(newPassword);
    saveStoreToDisk();
    res.json({ ok: true });
  });

  // Get current authenticated profile (clears stale session cookie if the user was deleted)
  app.get('/api/auth/me', (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.authUser) {
      clearSessionCookie(req, res);
      res.json({ user: null, authenticated: false });
      return;
    }
    res.json({ user: sanitizeUser(req.authUser, req.authSession), authenticated: true });
  });

  // Read-only Public / Peer Profile lookup (authenticated users only; enforces strict phone & email masking)
  app.post('/api/users/peer-profile', requireAuth, (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const viewer = req.authUser!;
    const body = (req.body || {}) as PeerProfileTarget & {
      maskLeaderContacts?: boolean;
      previewRole?: VolunteerRole;
    };

    // Only allow Admin to preview downward (Volunteer / Volunteer Lead); never allow privilege escalation
    const effectiveViewerRole: VolunteerRole =
      viewer.preferredRole === 'Admin' &&
      (body.previewRole === 'Volunteer' || body.previewRole === 'Volunteer Lead')
        ? body.previewRole
        : viewer.preferredRole;

    const reqUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const reqFullName =
      typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const reqNickname =
      typeof body.nickname === 'string' ? body.nickname.trim() : '';
    const reqPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const reqPhoneUnmasked =
      reqPhone && !isMaskedContactValue(reqPhone)
        ? phoneLookupKey(reqPhone)
        : '';
    const reqPhoneTail = reqPhone.replace(/\D/g, '').slice(-4);
    const reqShiftId = typeof body.shiftId === 'string' ? body.shiftId.trim() : '';
    const maskLeaderContacts = Boolean(body.maskLeaderContacts);

    const reqNameLower = reqFullName.toLowerCase();
    const reqNickLower = reqNickname.toLowerCase();
    const reqNormLead = normalizeLeaderName(reqFullName).toLowerCase();

    // 1. Resolve matching registered user account (if any)
    let matchedUser: StoredUser | undefined;
    if (reqUserId) {
      matchedUser = usersById.get(reqUserId);
    }
    if (!matchedUser && reqPhoneUnmasked.length >= 7) {
      matchedUser = usersByPhone.get(reqPhoneUnmasked);
    }
    if (!matchedUser && (reqNameLower || reqNickLower)) {
      const allUsers = Array.from(usersById.values());
      matchedUser =
        allUsers.find((u) => {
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
        allUsers.find((u) => {
          const uName = u.fullName.trim().toLowerCase();
          const uNick = (u.nickname || '').trim().toLowerCase();
          return (
            (reqNameLower && (uName === reqNameLower || uNick === reqNameLower)) ||
            (reqNickLower && (uNick === reqNickLower || uName === reqNickLower))
          );
        });
    }

    // 2. Fallback to directory leader or schedule participant metadata
    const matchedLeader = directoryStore.leaders.find((l) => {
      const lPhoneKey = phoneLookupKey(l.phone || '');
      const lName = l.name.trim().toLowerCase();
      const lNick = (l.nickname || '').trim().toLowerCase();
      const lNorm = normalizeLeaderName(l.name).toLowerCase();
      if (reqPhoneUnmasked.length >= 7 && lPhoneKey === reqPhoneUnmasked) {
        return true;
      }
      if (reqNameLower && (lName === reqNameLower || lNick === reqNameLower || lNorm === reqNormLead)) {
        return true;
      }
      return false;
    });

    let matchedParticipant: ShiftParticipant | undefined;
    let matchedParticipantShift: ShiftSlot | undefined;
    for (const s of scheduleStore) {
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

    if (!resolvedFullName) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const resolvedUserId = matchedUser?.id || matchedParticipant?.volunteerId || reqUserId || undefined;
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
      '';
    const resolvedRole: VolunteerRole =
      matchedUser?.preferredRole ||
      (matchedLeader ? 'Volunteer Lead' : undefined) ||
      matchedParticipant?.role ||
      body.role ||
      'Volunteer';
    const resolvedMode: ParticipationMode =
      matchedUser?.participationMode ||
      matchedParticipant?.participationMode ||
      (matchedParticipantShift?.category === 'online' ? 'online' : undefined) ||
      body.participationMode ||
      'onsite';
    const resolvedLanguages: SpokenLanguages =
      matchedUser?.languages ||
      matchedLeader?.languages ||
      matchedParticipant?.languages ||
      body.languages ||
      'LA';
    const resolvedAvatarId = matchedUser?.avatarId || undefined;

    // 3. Enforce existing Phone & Email Masking Rule strictly on server
    const viewerPhoneKey = phoneLookupKey(viewer.phone || '');
    const targetPhoneKey = phoneLookupKey(resolvedRawPhone);
    const isSelf =
      Boolean(resolvedUserId && resolvedUserId === viewer.id) ||
      (viewerPhoneKey.length >= 7 &&
        targetPhoneKey.length >= 7 &&
        viewerPhoneKey === targetPhoneKey);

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
      if (effectiveViewerRole !== 'Volunteer Lead' || maskLeaderContacts) {
        return false;
      }
      if (reqShiftId) {
        const shift = scheduleStore.find((s) => s.id === reqShiftId);
        if (shift && isViewerInSameShift(shift, viewer) && targetIsOnShift(shift)) {
          return true;
        }
      }
      return scheduleStore.some(
        (s) => isViewerInSameShift(s, viewer) && targetIsOnShift(s),
      );
    })();

    const revealFull =
      isSelf || effectiveViewerRole === 'Admin' || isSameShiftLeader;

    const fallbackPhoneSource =
      resolvedRawPhone || matchedParticipant?.phone || reqPhone || '';
    const phoneDisplay = fallbackPhoneSource
      ? revealFull
        ? fallbackPhoneSource
        : isMaskedContactValue(fallbackPhoneSource)
          ? fallbackPhoneSource
          : maskPhoneNumber(fallbackPhoneSource, false)
      : '';
    const emailDisplay = resolvedRawEmail
      ? revealFull
        ? resolvedRawEmail
        : maskEmailAddress(resolvedRawEmail)
      : undefined;

    const attendance = computeVolunteerAttendanceSummary(
      {
        userId: resolvedUserId,
        fullName: resolvedFullName,
        nickname: resolvedNickname,
        phone: resolvedRawPhone || fallbackPhoneSource,
        email: resolvedRawEmail,
      },
      scheduleStore,
      notificationsStore,
    );

    const profile: PublicPeerProfile = {
      userId: resolvedUserId,
      fullName: resolvedFullName,
      nickname: resolvedNickname,
      avatarId: resolvedAvatarId,
      preferredRole: resolvedRole,
      participationMode: resolvedMode,
      languages: resolvedLanguages,
      phoneDisplay,
      emailDisplay,
      contactUnmasked: revealFull,
      isSelf,
      attendance,
    };

    res.json({ profile });
  });

  // Community Chat helpers (strictly PII-free: avatar + nickname + role + timestamp only)
  const sanitizeServerChatMessage = (m: CommunityChatMessage): CommunityChatMessage => ({
    id: m.id,
    authorId: m.authorId,
    ...(m.authorAccountKey && /^ph_[a-f0-9]{40}$/.test(m.authorAccountKey)
      ? { authorAccountKey: m.authorAccountKey }
      : {}),
    authorNickname: m.authorNickname,
    ...(m.authorAvatarId ? { authorAvatarId: m.authorAvatarId } : {}),
    authorRole: m.authorRole,
    text: m.text,
    createdAt: m.createdAt,
  });

  const resolveServerChatNickname = (user: StoredUser): string => {
    const nick = (user.nickname || '').trim();
    if (nick) return nick.slice(0, 80);
    const full = (user.fullName || '').trim();
    if (full) {
      return (full.split(/\s+/)[0] || full).slice(0, 80);
    }
    return 'Volunteer';
  };

  // GET /api/chat/messages — returns latest N messages (default 50, ascending order) with cursor pagination
  app.get('/api/chat/messages', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawLimit = Number(req.query.limit);
    const pageLimit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(COMMUNITY_CHAT_PAGE_SIZE, Math.floor(rawLimit)))
      : COMMUNITY_CHAT_PAGE_SIZE;
    const beforeParam =
      typeof req.query.before === 'string' ? req.query.before.trim() : '';

    // Sort ascending by createdAt then id
    const sorted = [...chatMessagesStore].sort((a, b) => {
      const tDiff = a.createdAt.localeCompare(b.createdAt);
      return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id);
    });

    let slicePool = sorted;
    if (beforeParam) {
      const idxById = sorted.findIndex((m) => m.id === beforeParam);
      if (idxById >= 0) {
        slicePool = sorted.slice(0, idxById);
      } else {
        slicePool = sorted.filter((m) => m.createdAt < beforeParam);
      }
    }

    const startIdx = Math.max(0, slicePool.length - pageLimit);
    const page = slicePool.slice(startIdx).map(sanitizeServerChatMessage);
    const hasMore = startIdx > 0;
    res.json({ messages: page, hasMore });
  });

  // POST /api/chat/messages — authenticated users post a PII-free message (max 400 chars)
  app.post('/api/chat/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const user = req.authUser!;
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const cleanText = rawText.trim();
    if (!cleanText) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }
    if (cleanText.length > COMMUNITY_CHAT_MAX_LENGTH) {
      res.status(400).json({
        error: `Message must be ${COMMUNITY_CHAT_MAX_LENGTH} characters or fewer.`,
      });
      return;
    }

    const authorAccountKey = user.phone
      ? (await computePhoneAccountKey(user.phone)) || undefined
      : undefined;

    const msg: CommunityChatMessage = sanitizeServerChatMessage({
      id: `chat_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      authorId: user.id,
      authorAccountKey,
      authorNickname: resolveServerChatNickname(user),
      authorAvatarId: user.avatarId?.trim()
        ? user.avatarId.trim().slice(0, 40)
        : undefined,
      authorRole: user.preferredRole,
      text: cleanText,
      createdAt: new Date().toISOString(),
    });

    chatMessagesStore = [...chatMessagesStore, msg].slice(-1000);
    saveStoreToDisk('chat');
    res.status(201).json({ message: msg });
  });

  // DELETE /api/chat/messages/:id — message owner or Admin only
  app.delete('/api/chat/messages/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const user = req.authUser!;
    const targetId = String(req.params.id || '').trim();
    if (!targetId) {
      res.status(400).json({ error: 'Message ID is required.' });
      return;
    }

    const existing = chatMessagesStore.find((m) => m.id === targetId);
    if (!existing) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const viewerAccountKey = user.phone
      ? (await computePhoneAccountKey(user.phone)) || undefined
      : undefined;
    const isAdminViewer = user.preferredRole === 'Admin' || isMainAdminUser(user);
    const isOwnerViewer =
      existing.authorId === user.id ||
      Boolean(
        viewerAccountKey &&
          existing.authorAccountKey &&
          existing.authorAccountKey === viewerAccountKey,
      );

    if (!isAdminViewer && !isOwnerViewer) {
      res.status(403).json({
        error: 'You can only delete your own chat messages.',
      });
      return;
    }

    chatMessagesStore = chatMessagesStore.filter((m) => m.id !== targetId);
    saveStoreToDisk('chat');
    res.json({ deletedId: targetId });
  });

  // Update profile
  app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const {
      fullName,
      nickname,
      phone,
      email,
      avatarId,
      languages,
      preferredRole,
      participationMode,
      leadAccessCode,
    } = req.body as {
      fullName?: string;
      nickname?: string;
      phone?: string;
      email?: string;
      avatarId?: string;
      languages?: SpokenLanguages;
      preferredRole?: VolunteerRole;
      participationMode?: ParticipationMode;
      leadAccessCode?: string;
    };

    const nextFullName =
      typeof fullName === 'string' && fullName.trim().length >= 2
        ? fullName.trim().slice(0, 100)
        : user.fullName;
    const nextPhone =
      typeof phone === 'string' && phoneLookupKey(phone).length >= 7
        ? normalizePhone(phone)
        : user.phone;
    const nextMode =
      participationMode === 'onsite' ||
      participationMode === 'online' ||
      participationMode === 'core_team'
        ? participationMode
        : user.participationMode || 'onsite';

    if (preferredRole === 'Admin' && user.preferredRole !== 'Admin') {
      const adminMatch = verifyAdminAccessCode(leadAccessCode);
      if (nextMode !== 'core_team' || !adminMatch) {
        const mismatchKey = phoneLookupKey(nextPhone) || user.id;
        const attemptCount = (adminMismatchTracker.get(mismatchKey) || 0) + 1;
        adminMismatchTracker.set(mismatchKey, attemptCount);
        if (attemptCount % 3 === 0) {
          recordAdminMismatchAlert({
            fullName: nextFullName,
            phone: nextPhone,
            email: typeof email === 'string' ? email.trim() || undefined : user.email,
            preferredRole,
            participationMode: nextMode,
            attemptCount,
          });
          res.status(403).json({
            error:
              '3 mismatched Admin upgrade attempts detected. Main Admin (Mailo) has been notified.',
          });
          return;
        }
        res.status(403).json({
          error: `Admin role requires Participation Mode (BTG Core Team) and the valid Coordinator / Admin Access Code (Attempt ${attemptCount % 3}/3).`,
        });
        return;
      }
      if (adminMatch === 'main_admin' || isMainAdminUser(user)) {
        user.isMainAdmin = true;
      }
      adminMismatchTracker.delete(phoneLookupKey(nextPhone) || user.id);
    } else if (
      preferredRole === 'Volunteer Lead' &&
      user.preferredRole !== 'Volunteer Lead' &&
      user.preferredRole !== 'Admin'
    ) {
      if (!verifyIndividualLeadGrant(nextFullName, nextPhone, leadAccessCode)) {
        res.status(403).json({
          error:
            'Volunteer Leader upgrade requires an Admin-issued Coordinator / Admin Access Code matching your Full Name, Phone Number, Role (Volunteer Lead), and Access Code.',
        });
        return;
      }
    }

    const prevFullName = user.fullName;
    const prevPhone = user.phone;

    user.fullName = nextFullName;
    if (typeof nickname === 'string') {
      user.nickname = nickname.trim()
        ? nickname.trim().replace(/\s+/g, ' ').slice(0, 60)
        : undefined;
    }
    if (nextPhone !== user.phone) {
      const prevPhoneKey = phoneLookupKey(prevPhone);
      const nextPhoneKey = phoneLookupKey(nextPhone);
      if (prevPhoneKey && prevPhoneKey !== nextPhoneKey && usersByPhone.get(prevPhoneKey)?.id === user.id) {
        usersByPhone.delete(prevPhoneKey);
      }
      user.phone = nextPhone;
      usersByPhone.set(nextPhoneKey, user);
    }
    if (typeof email === 'string') {
      user.email = email.trim() ? email.trim().slice(0, 120) : undefined;
    }
    if (typeof avatarId === 'string') {
      const cleanAvatar = avatarId.trim().slice(0, 40);
      user.avatarId =
        cleanAvatar && /^[a-z0-9-]+$/.test(cleanAvatar)
          ? cleanAvatar
          : undefined;
    }
    if (languages === 'LA' || languages === 'EN' || languages === 'LA+EN') {
      user.languages = languages;
    }
    if (
      participationMode === 'onsite' ||
      participationMode === 'online' ||
      participationMode === 'core_team'
    ) {
      user.participationMode = participationMode;
    }
    if (
      preferredRole === 'Volunteer' ||
      preferredRole === 'Registration/Translation' ||
      preferredRole === 'Donation' ||
      preferredRole === 'Fundraising' ||
      preferredRole === 'Volunteer Lead' ||
      preferredRole === 'Admin'
    ) {
      user.preferredRole = preferredRole;
    }

    const userKey = phoneLookupKey(user.phone);
    scheduleStore = scheduleStore.map((shift) => ({
      ...shift,
      participants: shift.participants.map((p) =>
        p.volunteerId === user.id || phoneLookupKey(p.phone) === userKey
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
      syncLeadGrantToDirectory({
        fullName: user.fullName,
        nickname: user.nickname,
        phone: user.phone,
        languages: user.languages,
        previousFullName: prevFullName,
        previousPhone: prevPhone,
      });
    } else {
      rebuildDirectoryLeadersFromUsers();
    }

    saveStoreToDisk();
    res.json({
      user: sanitizeUser(user, req.authSession),
      directory: directoryStore,
    });
  });

  // Real-time Server-Sent Events stream for instant updates across browsers/devices
  app.get('/api/events', (req: AuthedRequest, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`: connected\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // Get schedule, directory, guidelines, and verified certificate records
  app.get('/api/schedule', (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    rebuildDirectoryLeadersFromUsers();
    res.json({
      shifts: sanitizeScheduleForViewer(scheduleStore, req.authUser),
      directory: directoryStore,
      guidelines: guidelinesStore,
      certificateRecords: Array.from(certificateApprovalsStore.values()),
      serverTime: new Date().toISOString(),
    });
  });

  // Replace/merge schedule after pulling from Google Sheets (Admin/Lead only)
  app.post('/api/schedule/sync', requireLeadOrAdmin, (req: AuthedRequest, res: Response) => {
    const { shifts } = req.body as { shifts?: ShiftSlot[] };
    if (!Array.isArray(shifts)) {
      res.status(400).json({ error: 'Invalid shifts payload.' });
      return;
    }
    scheduleStore = shifts;
    saveStoreToDisk();
    res.json({
      shifts: sanitizeScheduleForViewer(scheduleStore, req.authUser),
    });
  });

  // --- ADMIN MANUAL EDITING ROUTES ---

  // Create a new shift manually (Admin / Lead)
  app.post('/api/admin/shifts', requireLeadOrAdmin, (req: AuthedRequest, res: Response) => {
    const {
      date,
      timeRange,
      startTime,
      period,
      category,
      deskType,
      activities,
      activitiesLo,
      leaders,
      minVolunteers,
      maxVolunteers,
      status,
      notes,
      notesLo,
      roleLabelLo,
      cohortYear,
      programCycle,
      isPrepWindow,
    } = req.body as {
      date?: string;
      timeRange?: string;
      startTime?: string;
      period?: TimePeriod;
      category?: ShiftCategory;
      deskType?: RegistrationDeskType;
      activities?: string[];
      activitiesLo?: string;
      leaders?: string[];
      minVolunteers?: number;
      maxVolunteers?: number;
      status?: ShiftStatus;
      notes?: string;
      notesLo?: string;
      roleLabelLo?: string;
      cohortYear?: number;
      programCycle?: string;
      isPrepWindow?: boolean;
    };

    const validCategory: ShiftCategory =
      category === 'registration'
        ? 'registration'
        : category === 'online'
          ? 'online'
          : 'activity';

    const resolvedDate =
      validCategory === 'online'
        ? typeof date === 'string' && isIsoDateString(date)
          ? date.trim()
          : ONLINE_TASK_FLEXIBLE_DATE
        : typeof date === 'string'
          ? date.trim()
          : '';

    const resolvedTimeRange =
      validCategory === 'online'
        ? typeof timeRange === 'string' && timeRange.trim()
          ? timeRange.trim()
          : ONLINE_TASK_DEFAULT_SCHEDULE
        : typeof timeRange === 'string'
          ? timeRange.trim()
          : '';

    if (
      (validCategory !== 'online' && !isIsoDateString(resolvedDate)) ||
      !resolvedTimeRange ||
      !Array.isArray(activities) ||
      activities.length === 0
    ) {
      res.status(400).json({
        error:
          validCategory === 'online'
            ? 'At least one task title is required for an Online Volunteer Task.'
            : 'Valid date (YYYY-MM-DD), time range, and at least one activity are required.',
      });
      return;
    }

    const normalizedLeaders = Array.isArray(leaders)
      ? leaders.map((l) => normalizeLeaderName(String(l))).filter(Boolean)
      : [];

    const newShiftId =
      validCategory === 'online'
        ? `online-task-${crypto.randomUUID().slice(0, 8)}`
        : `shift-${resolvedDate}-${crypto.randomUUID().slice(0, 6)}`;
    const leaderParticipants: ShiftParticipant[] = normalizedLeaders.map((name, idx) => {
      const dir = directoryStore.leaders.find(
        (l) => l.name.toLowerCase() === name.toLowerCase(),
      );
      return {
        id: `${newShiftId}-lead-${idx + 1}`,
        name,
        nickname: dir?.nickname,
        phone: dir?.phone || '02098007890',
        email: `${name.toLowerCase()}@btglaos.org`,
        languages: dir?.languages || 'LA+EN',
        role: 'Volunteer Lead',
        participationMode: validCategory === 'online' ? 'online' : 'onsite',
        status: status || 'Pending',
        joinedAt: new Date().toISOString(),
      };
    });

    const created: ShiftSlot = {
      id: newShiftId,
      date: resolvedDate,
      timeRange: resolvedTimeRange,
      startTime:
        typeof startTime === 'string' && /^\d{2}:\d{2}$/.test(startTime)
          ? startTime
          : validCategory === 'online'
            ? '09:00'
            : resolvedTimeRange.slice(0, 5),
      period:
        period === 'Afternoon' || period === 'Evening' ? period : 'Morning',
      category: validCategory,
      deskType: validCategory === 'registration' ? deskType : undefined,
      activities: activities.map((a) => String(a).trim()).filter(Boolean),
      activitiesLo: typeof activitiesLo === 'string' ? activitiesLo.trim() : '',
      leaders: normalizedLeaders,
      minVolunteers: Number.isFinite(Number(minVolunteers))
        ? Math.max(0, Number(minVolunteers))
        : validCategory === 'online'
          ? 1
          : 2,
      maxVolunteers:
        validCategory === 'registration'
          ? Math.max(1, Number(maxVolunteers) || 1)
          : Math.max(
              MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
              Number(maxVolunteers) || MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
            ),
      participants: leaderParticipants,
      activityIdeas: [],
      status:
        status === 'Complete' || status === 'Not show up' ? status : 'Pending',
      notes: typeof notes === 'string' ? notes.trim() : undefined,
      notesLo: typeof notesLo === 'string' && notesLo.trim() ? notesLo.trim() : undefined,
      roleLabel:
        typeof (req.body as { roleLabel?: string }).roleLabel === 'string'
          ? (req.body as { roleLabel?: string }).roleLabel?.trim() || undefined
          : undefined,
      roleLabelLo:
        typeof roleLabelLo === 'string' && roleLabelLo.trim()
          ? roleLabelLo.trim()
          : undefined,
      cohortYear:
        typeof cohortYear === 'number' && cohortYear >= 2020 && cohortYear <= 2100
          ? cohortYear
          : isIsoDateString(resolvedDate)
            ? Number(resolvedDate.slice(0, 4))
            : 2027,
      programCycle:
        typeof programCycle === 'string' && programCycle.trim()
          ? programCycle.trim()
          : validCategory === 'online'
            ? 'online-tasks'
            : undefined,
      isPrepWindow:
        validCategory === 'activity' && Boolean(isPrepWindow) ? true : undefined,
    };

    scheduleStore = [...scheduleStore, created].sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );
    saveStoreToDisk();

    res.status(201).json({
      shift: sanitizeScheduleForViewer([created], req.authUser)[0],
    });
  });

  // Update an existing shift manually (Admin / Lead)
  app.patch(
    '/api/admin/shifts/:shiftId',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shiftId } = req.params;
      const idx = scheduleStore.findIndex((s) => s.id === shiftId);
      if (idx === -1) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }

      const existing = scheduleStore[idx];
      const body = req.body as Partial<ShiftSlot>;

      const nextLeaders = Array.isArray(body.leaders)
        ? body.leaders.map((l) => normalizeLeaderName(String(l))).filter(Boolean)
        : existing.leaders;

      const nextCategory: ShiftCategory =
        body.category === 'activity' ||
        body.category === 'registration' ||
        body.category === 'online'
          ? body.category
          : existing.category;

      const nextDate =
        typeof body.date === 'string'
          ? isIsoDateString(body.date)
            ? body.date.trim()
            : nextCategory === 'online' &&
                (!body.date.trim() ||
                  /^(flexible|ongoing)/i.test(body.date.trim()))
              ? ONLINE_TASK_FLEXIBLE_DATE
              : existing.date
          : existing.date;

      const updated: ShiftSlot = {
        ...existing,
        date: nextDate,
        timeRange:
          typeof body.timeRange === 'string' && body.timeRange.trim()
            ? body.timeRange.trim()
            : nextCategory === 'online'
              ? existing.timeRange || ONLINE_TASK_DEFAULT_SCHEDULE
              : existing.timeRange,
        startTime:
          typeof body.startTime === 'string' && /^\d{2}:\d{2}$/.test(body.startTime)
            ? body.startTime
            : existing.startTime,
        period:
          body.period === 'Morning' ||
          body.period === 'Afternoon' ||
          body.period === 'Evening'
            ? body.period
            : existing.period,
        category: nextCategory,
        deskType: body.deskType ?? existing.deskType,
        activities: Array.isArray(body.activities) && body.activities.length > 0
          ? body.activities.map((a) => String(a).trim()).filter(Boolean)
          : existing.activities,
        activitiesLo:
          typeof body.activitiesLo === 'string'
            ? body.activitiesLo.trim()
            : existing.activitiesLo,
        leaders: nextLeaders,
        minVolunteers:
          typeof body.minVolunteers === 'number' && body.minVolunteers >= 0
            ? body.minVolunteers
            : existing.minVolunteers,
        maxVolunteers:
          typeof body.maxVolunteers === 'number' && body.maxVolunteers >= 1
            ? (body.category || existing.category) === 'registration'
              ? body.maxVolunteers
              : Math.max(MIN_STANDARD_VOLUNTEERS_PER_SHIFT, body.maxVolunteers)
            : (body.category || existing.category) === 'registration' &&
                existing.maxVolunteers >= 1
              ? existing.maxVolunteers
              : Math.max(
                  MIN_STANDARD_VOLUNTEERS_PER_SHIFT,
                  existing.maxVolunteers,
                ),
        status:
          body.status === 'Pending' ||
          body.status === 'Complete' ||
          body.status === 'Not show up'
            ? body.status
            : existing.status,
        notes: typeof body.notes === 'string' ? body.notes.trim() : existing.notes,
        notesLo:
          typeof body.notesLo === 'string'
            ? body.notesLo.trim() || undefined
            : existing.notesLo,
        roleLabel:
          typeof body.roleLabel === 'string'
            ? body.roleLabel.trim() || undefined
            : existing.roleLabel,
        roleLabelLo:
          typeof body.roleLabelLo === 'string'
            ? body.roleLabelLo.trim() || undefined
            : existing.roleLabelLo,
        cohortYear:
          typeof body.cohortYear === 'number' &&
          body.cohortYear >= 2020 &&
          body.cohortYear <= 2100
            ? body.cohortYear
            : existing.cohortYear,
        programCycle:
          typeof body.programCycle === 'string'
            ? body.programCycle.trim() || undefined
            : existing.programCycle,
        isPrepWindow:
          typeof body.isPrepWindow === 'boolean'
            ? body.isPrepWindow
              ? true
              : undefined
            : existing.isPrepWindow,
      };

      scheduleStore[idx] = updated;

      const changeNotes: string[] = [];
      if (updated.date !== existing.date) changeNotes.push(`date -> ${updated.date}`);
      if (updated.timeRange !== existing.timeRange) changeNotes.push(`time -> ${updated.timeRange}`);
      if (updated.status !== existing.status) changeNotes.push(`status -> ${updated.status}`);
      if (updated.activities.join(', ') !== existing.activities.join(', ')) {
        changeNotes.push(`activities updated`);
      }
      if ((updated.notes || '') !== (existing.notes || '')) {
        changeNotes.push('notes updated');
      }
      if (updated.leaders.join(', ') !== existing.leaders.join(', ')) {
        changeNotes.push(`lead(s) -> ${updated.leaders.join(', ') || 'None'}`);
      }

      if (changeNotes.length > 0 || updated.participants.length > 0) {
        const actorLabel =
          req.authUser!.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
        recordCustomNotification({
          action:
            updated.status !== existing.status && changeNotes.length === 1
              ? 'shift_status_changed'
              : 'shift_updated',
          shift: updated,
          volunteerName: req.authUser!.fullName,
          volunteerPhone: req.authUser!.phone,
          volunteerRole: req.authUser!.preferredRole,
          summary: `${actorLabel} (${req.authUser!.fullName}) updated shift${
            changeNotes.length > 0 ? `: ${changeNotes.join(', ')}` : ''
          }`,
          actor: req.authUser,
          targetParticipants: updated.participants,
          targetTab: 'schedule',
          markReadForActor: true,
        });
      }

      saveStoreToDisk();
      res.json({
        shift: sanitizeScheduleForViewer([updated], req.authUser)[0],
      });
    },
  );

  // Delete a shift manually (Admin / Lead)
  app.delete(
    '/api/admin/shifts/:shiftId',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shiftId } = req.params;
      const targetShift = scheduleStore.find((s) => s.id === shiftId);
      if (!targetShift) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }
      scheduleStore = scheduleStore.filter((s) => s.id !== shiftId);

      const actorLabel =
        req.authUser!.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
      recordCustomNotification({
        action: 'shift_deleted',
        shift: targetShift,
        volunteerName: req.authUser!.fullName,
        volunteerPhone: req.authUser!.phone,
        volunteerRole: req.authUser!.preferredRole,
        summary: `${actorLabel} (${req.authUser!.fullName}) removed this shift from the schedule`,
        actor: req.authUser,
        targetParticipants: targetShift.participants,
        targetTab: 'schedule',
        markReadForActor: true,
      });

      saveStoreToDisk();
      res.json({ ok: true, deletedShiftId: shiftId });
    },
  );

  // Restore one or more shifts from a previous snapshot (Undo support for Admin / Lead)
  app.post(
    '/api/admin/shifts/restore',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shifts } = req.body as { shifts?: ShiftSlot[] };
      if (!Array.isArray(shifts) || shifts.length === 0) {
        res.status(400).json({ error: 'shifts array is required.' });
        return;
      }
      const nextById = new Map<string, ShiftSlot>(
        scheduleStore.map((s) => [s.id, s]),
      );
      for (const snap of shifts) {
        if (
          snap &&
          typeof snap.id === 'string' &&
          typeof snap.date === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(snap.date)
        ) {
          nextById.set(snap.id, snap);
        }
      }
      scheduleStore = Array.from(nextById.values()).sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
      );
      saveStoreToDisk();
      res.json({
        shifts: sanitizeScheduleForViewer(scheduleStore, req.authUser),
      });
    },
  );

  // Remove an entire date (all activity shifts on that date) from the Schedule Calendar (Admin ONLY)
  app.delete(
    '/api/admin/calendar-dates/:date',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const targetDate = req.params.date;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        res.status(400).json({ error: 'Valid date (YYYY-MM-DD) is required.' });
        return;
      }
      const scope =
        req.query.scope === 'prep'
          ? 'prep'
          : req.query.scope === 'all'
            ? 'all'
            : 'project';

      const removedShifts: ShiftSlot[] = [];
      scheduleStore = scheduleStore.filter((s) => {
        if (s.category !== 'activity' || s.date !== targetDate) return true;
        if (scope === 'prep' && !s.isPrepWindow) return true;
        if (scope === 'project' && Boolean(s.isPrepWindow)) return true;
        removedShifts.push(s);
        return false;
      });

      if (removedShifts.length === 0) {
        res.status(404).json({ error: 'No calendar shifts found for this date.' });
        return;
      }

      const affectedParticipants = removedShifts.flatMap((s) => s.participants);
      const affectedLeaders = Array.from(
        new Set(removedShifts.flatMap((s) => s.leaders)),
      );
      recordCustomNotification({
        action: 'shift_deleted',
        shift: {
          id: removedShifts[0].id,
          date: targetDate,
          timeRange: `${removedShifts.length} shift(s) removed`,
          activities: Array.from(
            new Set(removedShifts.flatMap((s) => s.activities)),
          ).slice(0, 4),
          leaders: affectedLeaders,
          participants: affectedParticipants,
        },
        volunteerName: req.authUser!.fullName,
        volunteerPhone: req.authUser!.phone,
        volunteerRole: req.authUser!.preferredRole,
        summary: `Admin (${req.authUser!.fullName}) removed ${targetDate} (${removedShifts.length} shift(s)) from the Schedule Calendar`,
        actor: req.authUser,
        targetParticipants: affectedParticipants,
        targetTab: 'schedule',
        markReadForActor: true,
      });

      saveStoreToDisk();
      res.json({
        ok: true,
        removedShiftIds: removedShifts.map((s) => s.id),
        shifts: sanitizeScheduleForViewer(scheduleStore, req.authUser),
      });
    },
  );

  // Manually add a volunteer participant to a shift (Admin / Lead)
  app.post(
    '/api/admin/shifts/:shiftId/participants',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shiftId } = req.params;
      const idx = scheduleStore.findIndex((s) => s.id === shiftId);
      if (idx === -1) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }

      const { name, nickname, phone, email, languages, role, status, participationMode } =
        req.body as {
          name?: string;
          nickname?: string;
          phone?: string;
          email?: string;
          languages?: SpokenLanguages;
          role?: VolunteerRole;
          status?: ShiftStatus;
          participationMode?: ParticipationMode;
        };

      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Volunteer name is required.' });
        return;
      }

      const shift = scheduleStore[idx];
      const effectiveMode: ParticipationMode =
        participationMode === 'online' ||
        participationMode === 'onsite' ||
        participationMode === 'core_team'
          ? participationMode
          : shift.category === 'online'
            ? 'online'
            : 'onsite';
      const effectiveRole: VolunteerRole =
        role === 'Volunteer Lead' ||
        role === 'Registration/Translation' ||
        role === 'Donation' ||
        role === 'Fundraising' ||
        role === 'Admin'
          ? role
          : 'Volunteer';

      const cap = getShiftCapacityState(shift);
      const exempt = isExemptFromShiftLimit({
        role: effectiveRole,
        participationMode: effectiveMode,
      });
      const isAdminActor = req.authUser?.preferredRole === 'Admin';
      const needsApproval = !exempt && cap.needsAdminApproval && !isAdminActor;

      const normalizedManualPhone =
        typeof phone === 'string' && phone.trim() ? normalizePhone(phone) : '020 00000000';
      const matchedAccount = usersByPhone.get(phoneLookupKey(normalizedManualPhone));
      const cleanManualNickname =
        typeof nickname === 'string' && nickname.trim()
          ? nickname.trim().replace(/\s+/g, ' ').slice(0, 60)
          : matchedAccount?.nickname?.trim() || undefined;

      const newParticipant: ShiftParticipant = {
        id: `${shift.id}-m-${crypto.randomUUID().slice(0, 6)}`,
        volunteerId: matchedAccount?.id,
        name: name.trim().slice(0, 100),
        nickname: cleanManualNickname,
        phone: normalizedManualPhone,
        email: typeof email === 'string' && email.trim() ? email.trim() : undefined,
        languages:
          languages === 'LA+EN' || languages === 'EN' ? languages : 'LA',
        role: effectiveRole,
        participationMode: effectiveMode,
        status:
          status === 'Complete' || status === 'Not show up' ? status : 'Pending',
        joinedAt: new Date().toISOString(),
        approvalStatus: needsApproval ? 'pending_admin' : 'approved',
        approvedBy:
          !exempt && cap.needsAdminApproval && isAdminActor
            ? req.authUser!.fullName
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

      scheduleStore[idx] = {
        ...shift,
        leaders: nextLeaders,
        participants: [...shift.participants, newParticipant],
      };

      const actorLabel =
        req.authUser!.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
      const actorDisplay =
        req.authUser!.nickname?.trim() || req.authUser!.fullName;
      const participantDisplay =
        newParticipant.nickname?.trim() || newParticipant.name;
      recordShiftNotification(
        'participant_added',
        scheduleStore[idx],
        newParticipant,
        needsApproval,
        {
          summary: `${actorLabel} (${actorDisplay}) added ${participantDisplay} to this shift (${newParticipant.role})`,
          actor: req.authUser,
          targetParticipants: [newParticipant],
          targetTab: 'schedule',
          markReadForActor: true,
        },
      );

      saveStoreToDisk();

      res.status(201).json({
        shift: sanitizeScheduleForViewer([scheduleStore[idx]], req.authUser)[0],
      });
    },
  );

  // Admin approval / decline for >5 volunteers on a shift (Admin ONLY)
  app.post(
    '/api/admin/shifts/:shiftId/participants/:participantId/approval',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shiftId, participantId } = req.params;
      const { decision } = req.body as { decision?: 'approve' | 'decline' };
      if (decision !== 'approve' && decision !== 'decline') {
        res.status(400).json({ error: 'Decision must be "approve" or "decline".' });
        return;
      }

      const idx = scheduleStore.findIndex((s) => s.id === shiftId);
      if (idx === -1) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }

      const shift = scheduleStore[idx];
      const target = shift.participants.find((p) => p.id === participantId);
      if (!target) {
        res.status(404).json({ error: 'Participant not found.' });
        return;
      }

      if (decision === 'decline') {
        scheduleStore[idx] = {
          ...shift,
          participants: shift.participants.filter((p) => p.id !== participantId),
        };
      } else {
        const nowIso = new Date().toISOString();
        const nextLeaders =
          target.role === 'Volunteer Lead' && !shift.leaders.includes(target.name)
            ? [...shift.leaders, target.name]
            : shift.leaders;
        scheduleStore[idx] = {
          ...shift,
          leaders: nextLeaders,
          participants: shift.participants.map((p) =>
            p.id === participantId
              ? {
                  ...p,
                  approvalStatus: 'approved',
                  approvedBy: req.authUser!.fullName,
                  approvedAt: nowIso,
                }
              : p,
          ),
        };
      }

      recordShiftNotification(
        decision === 'approve' ? 'admin_approved' : 'admin_declined',
        scheduleStore[idx],
        target,
        false,
        {
          summary:
            decision === 'approve'
              ? `Admin (${req.authUser!.nickname?.trim() || req.authUser!.fullName}) approved ${target.nickname?.trim() || target.name}'s extra volunteer spot (6th+)`
              : `Admin (${req.authUser!.nickname?.trim() || req.authUser!.fullName}) declined ${target.nickname?.trim() || target.name}'s extra shift request — please choose another open shift`,
          actor: req.authUser,
          targetParticipants: [target],
          targetTab: 'schedule',
          markReadForActor: true,
        },
      );

      saveStoreToDisk();
      res.json({
        decision,
        shift: sanitizeScheduleForViewer([scheduleStore[idx]], req.authUser)[0],
      });
    },
  );

  // Admin or Volunteer Lead verification & approval for cancellation requests within 1 week
  app.post(
    '/api/admin/shifts/:shiftId/participants/:participantId/cancel-decision',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shiftId, participantId } = req.params;
      const { decision, note } = (req.body || {}) as {
        decision?: 'approve' | 'decline';
        note?: string;
      };
      if (decision !== 'approve' && decision !== 'decline') {
        res.status(400).json({ error: 'Decision must be "approve" or "decline".' });
        return;
      }

      const idx = scheduleStore.findIndex((s) => s.id === shiftId);
      if (idx === -1) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }

      const shift = scheduleStore[idx];
      const target = shift.participants.find((p) => p.id === participantId);
      if (!target) {
        res.status(404).json({ error: 'Participant not found.' });
        return;
      }

      const cancelReq = target.cancelRequest;
      if (!cancelReq || cancelReq.status !== 'pending_approval') {
        res.status(409).json({
          error: 'This volunteer does not have a pending cancellation request.',
        });
        return;
      }

      const cleanNote = typeof note === 'string' ? note.trim().slice(0, 200) : '';
      const actorLabel =
        req.authUser!.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';

      if (decision === 'approve') {
        scheduleStore[idx] = {
          ...shift,
          participants: shift.participants.filter((p) => p.id !== participantId),
        };
      } else {
        scheduleStore[idx] = {
          ...shift,
          participants: shift.participants.map((p) => {
            if (p.id !== participantId) return p;
            const { cancelRequest: _cleared, ...rest } = p;
            return rest;
          }),
        };
      }

      recordShiftNotification(
        decision === 'approve' ? 'cancel_approved' : 'cancel_declined',
        scheduleStore[idx],
        target,
        false,
        {
          summary:
            decision === 'approve'
              ? `${actorLabel} (${req.authUser!.nickname?.trim() || req.authUser!.fullName}) verified coverage (${cancelReq.coverVolunteer}) & approved ${target.nickname?.trim() || target.name}'s shift cancellation${cleanNote ? ` — ${cleanNote}` : ''}`
              : `${actorLabel} (${req.authUser!.nickname?.trim() || req.authUser!.fullName}) declined ${target.nickname?.trim() || target.name}'s cancellation request — please attend or arrange verified coverage${cleanNote ? ` (${cleanNote})` : ''}`,
          actor: req.authUser,
          targetParticipants: [target],
          targetTab: 'schedule',
          markReadForActor: true,
        },
      );

      saveStoreToDisk();
      res.json({
        decision,
        shift: sanitizeScheduleForViewer([scheduleStore[idx]], req.authUser)[0],
      });
    },
  );

  // Volunteer self-confirmation: mark own finished shift as "Completed" for Volunteer Leader verification
  app.post(
    '/api/shifts/:shiftId/participants/self-complete',
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const { shiftId } = req.params;
      const user = req.authUser!;
      const { completed, note } = (req.body || {}) as {
        completed?: boolean;
        note?: string;
      };
      const isCompleted = typeof completed === 'boolean' ? completed : true;
      const cleanNote = typeof note === 'string' ? note.trim().slice(0, 160) : '';

      const idx = scheduleStore.findIndex((s) => s.id === shiftId);
      if (idx === -1) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }

      const shift = scheduleStore[idx];
      const userPhoneKey = phoneLookupKey(user.phone);
      const target = shift.participants.find(
        (p) =>
          p.volunteerId === user.id ||
          (userPhoneKey.length >= 7 &&
            phoneLookupKey(p.phone) === userPhoneKey),
      );
      if (!target) {
        res.status(403).json({
          error: 'You can only confirm completion for shifts you are registered on.',
        });
        return;
      }
      if ((target.approvalStatus || 'approved') !== 'approved') {
        res.status(409).json({
          error: 'Your shift registration is still pending approval.',
        });
        return;
      }
      if (
        target.status === 'Complete' ||
        target.completionConfirm?.status === 'leader_verified'
      ) {
        res.status(409).json({
          error: 'This shift has already been verified as Completed by a Volunteer Leader.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      let updatedParticipant: ShiftParticipant = target;
      scheduleStore[idx] = {
        ...shift,
        participants: shift.participants.map((p) => {
          if (p.id !== target.id) return p;
          if (isCompleted) {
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
        'completion_confirmed',
        scheduleStore[idx],
        updatedParticipant,
        false,
        {
          summary: isCompleted
            ? `${actorName} confirmed shift "Completed" — waiting for Volunteer Leader verification${cleanNote ? ` (${cleanNote})` : ''}`
            : `${actorName} reverted their shift completion confirmation back to Pending`,
          actor: user,
          targetTab: 'account',
          markReadForActor: true,
        },
      );

      saveStoreToDisk();
      res.json({
        shift: sanitizeScheduleForViewer([scheduleStore[idx]], user)[0],
      });
    },
  );

  // Volunteer Leader (or Admin) verifies or declines a volunteer's shift completion
  app.post(
    '/api/admin/shifts/:shiftId/participants/:participantId/verify-completion',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shiftId, participantId } = req.params;
      const { decision, note } = (req.body || {}) as {
        decision?: 'verify' | 'decline' | 'mark_no_show';
        note?: string;
      };
      if (
        decision !== 'verify' &&
        decision !== 'decline' &&
        decision !== 'mark_no_show'
      ) {
        res.status(400).json({
          error: 'Decision must be "verify", "decline", or "mark_no_show".',
        });
        return;
      }

      const idx = scheduleStore.findIndex((s) => s.id === shiftId);
      if (idx === -1) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }

      const shift = scheduleStore[idx];
      const target = shift.participants.find((p) => p.id === participantId);
      if (!target) {
        res.status(404).json({ error: 'Participant not found.' });
        return;
      }

      // If a shift has 2+ Volunteer Leads, a single Lead's verification is final — no second Lead confirmation needed
      if (
        decision === 'verify' &&
        target.status === 'Complete' &&
        target.completionConfirm?.status === 'leader_verified'
      ) {
        res.json({
          shift: sanitizeScheduleForViewer([shift], req.authUser)[0],
          alreadyVerifiedBy: target.completionConfirm.verifiedBy,
        });
        return;
      }

      const cleanNote = typeof note === 'string' ? note.trim().slice(0, 160) : '';
      const actor = req.authUser!;
      const actorDisplay = actor.nickname?.trim() || actor.fullName;
      const actorLabel =
        actor.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Leader';
      const nowIso = new Date().toISOString();

      let updatedParticipant: ShiftParticipant = target;
      scheduleStore[idx] = {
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
                verifiedBy: actor.fullName,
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
                verifiedBy: actor.fullName,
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
        decision === 'verify' ? 'completion_verified' : 'completion_declined',
        scheduleStore[idx],
        updatedParticipant,
        false,
        {
          summary:
            decision === 'verify'
              ? `${actorLabel} (${actorDisplay}) verified ${targetDisplay}'s shift as Completed${hasCoLeads ? ' (no other Lead confirmation needed)' : ''} — ready for Admin End-of-Project Certificate approval${cleanNote ? ` (${cleanNote})` : ''}`
              : decision === 'mark_no_show'
                ? `${actorLabel} (${actorDisplay}) marked ${targetDisplay} as Not Show Up${cleanNote ? ` (${cleanNote})` : ''}`
                : `${actorLabel} (${actorDisplay}) returned ${targetDisplay}'s completion confirmation to Pending${cleanNote ? ` (${cleanNote})` : ''}`,
          actor,
          targetParticipants: [updatedParticipant],
          targetTab: 'account',
          markReadForActor: true,
        },
      );

      saveStoreToDisk();
      res.json({
        decision,
        shift: sanitizeScheduleForViewer([scheduleStore[idx]], actor)[0],
      });
    },
  );

  // Update a specific participant on a shift (Admin / Lead)
  app.patch(
    '/api/admin/shifts/:shiftId/participants/:participantId',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shiftId, participantId } = req.params;
      const idx = scheduleStore.findIndex((s) => s.id === shiftId);
      if (idx === -1) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }

      const body = req.body as Partial<ShiftParticipant>;
      const shift = scheduleStore[idx];
      const targetExists = shift.participants.some((p) => p.id === participantId);
      if (!targetExists) {
        res.status(404).json({ error: 'Participant not found.' });
        return;
      }
      const isAdminActor = req.authUser?.preferredRole === 'Admin';

      scheduleStore[idx] = {
        ...shift,
        participants: shift.participants.map((p) => {
          if (p.id !== participantId) return p;
          const nextApproval =
            isAdminActor &&
            (body.approvalStatus === 'approved' ||
              body.approvalStatus === 'pending_admin')
              ? body.approvalStatus
              : getParticipantApprovalStatus(p);
          return {
            ...p,
            name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : p.name,
            nickname:
              typeof body.nickname === 'string'
                ? body.nickname.trim().replace(/\s+/g, ' ').slice(0, 60) || undefined
                : p.nickname,
            phone: typeof body.phone === 'string' && body.phone.trim() ? normalizePhone(body.phone) : p.phone,
            email: typeof body.email === 'string' ? body.email.trim() || undefined : p.email,
            languages:
              body.languages === 'LA' ||
              body.languages === 'EN' ||
              body.languages === 'LA+EN'
                ? body.languages
                : p.languages,
            role:
              body.role === 'Volunteer' ||
              body.role === 'Volunteer Lead' ||
              body.role === 'Registration/Translation' ||
              body.role === 'Donation' ||
              body.role === 'Fundraising' ||
              body.role === 'Admin'
                ? body.role
                : p.role,
            participationMode:
              body.participationMode === 'onsite' ||
              body.participationMode === 'online' ||
              body.participationMode === 'core_team'
                ? body.participationMode
                : p.participationMode,
            status:
              body.status === 'Pending' ||
              body.status === 'Complete' ||
              body.status === 'Not show up'
                ? body.status
                : p.status,
            approvalStatus: nextApproval,
            approvedBy:
              isAdminActor && body.approvalStatus === 'approved'
                ? req.authUser!.fullName
                : p.approvedBy,
            approvedAt:
              isAdminActor && body.approvalStatus === 'approved'
                ? new Date().toISOString()
                : p.approvedAt,
          };
        }),
      };

      const updatedParticipant = scheduleStore[idx].participants.find(
        (p) => p.id === participantId,
      );
      if (updatedParticipant) {
        const actorLabel =
          req.authUser!.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
        const actorDisplay =
          req.authUser!.nickname?.trim() || req.authUser!.fullName;
        const participantDisplay =
          updatedParticipant.nickname?.trim() || updatedParticipant.name;
        const changeDetails: string[] = [];
        if (typeof body.status === 'string') changeDetails.push(`status -> ${updatedParticipant.status}`);
        if (typeof body.role === 'string') changeDetails.push(`role -> ${updatedParticipant.role}`);
        if (typeof body.participationMode === 'string') {
          changeDetails.push(`mode -> ${updatedParticipant.participationMode}`);
        }
        recordShiftNotification(
          'participant_updated',
          scheduleStore[idx],
          updatedParticipant,
          false,
          {
            summary: `${actorLabel} (${actorDisplay}) updated ${participantDisplay}'s shift slot${
              changeDetails.length > 0 ? ` (${changeDetails.join(', ')})` : ''
            }`,
            actor: req.authUser,
            targetParticipants: [updatedParticipant],
            targetTab: updatedParticipant.status === 'Complete' ? 'account' : 'schedule',
            markReadForActor: true,
          },
        );
      }

      saveStoreToDisk();

      res.json({
        shift: sanitizeScheduleForViewer([scheduleStore[idx]], req.authUser)[0],
      });
    },
  );

  // Quick-record an Online Volunteer & mark Complete/Pending (Admin ONLY)
  app.post(
    '/api/admin/online-volunteer',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const { name, taskTitle, date, phone, email, languages, status } =
        req.body as {
          name?: string;
          taskTitle?: string;
          date?: string;
          phone?: string;
          email?: string;
          languages?: SpokenLanguages;
          status?: ShiftStatus;
        };

      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Volunteer full name is required.' });
        return;
      }

      const task =
        typeof taskTitle === 'string' && taskTitle.trim().length >= 2
          ? taskTitle.trim().slice(0, 140)
          : 'Online Volunteer Support';
      const shiftDate =
        typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
          ? date
          : new Date().toISOString().slice(0, 10);
      const effectiveStatus: ShiftStatus =
        status === 'Pending' || status === 'Not show up' ? status : 'Complete';

      let targetIndex = scheduleStore.findIndex(
        (s) =>
          s.category === 'online' &&
          s.date === shiftDate &&
          s.activities.some((a) => a.toLowerCase() === task.toLowerCase()),
      );

      const normalizedOnlinePhone =
        typeof phone === 'string' && phone.trim()
          ? normalizePhone(phone)
          : '020 00000000';
      const matchedOnlineUser = usersByPhone.get(
        phoneLookupKey(normalizedOnlinePhone),
      );
      const newParticipant: ShiftParticipant = {
        id: `online-vol-${crypto.randomUUID().slice(0, 8)}`,
        volunteerId: matchedOnlineUser?.id,
        name: name.trim().slice(0, 100),
        nickname: matchedOnlineUser?.nickname?.trim() || undefined,
        phone: normalizedOnlinePhone,
        email: typeof email === 'string' && email.trim() ? email.trim() : undefined,
        languages:
          languages === 'LA+EN' || languages === 'EN' ? languages : 'LA',
        role: 'Volunteer',
        participationMode: 'online',
        status: effectiveStatus,
        joinedAt: new Date().toISOString(),
      };

      if (targetIndex === -1) {
        const shiftId = `online-${shiftDate}-${crypto.randomUUID().slice(0, 6)}`;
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
            req.authUser?.preferredRole === 'Volunteer Lead' && req.authUser.fullName
              ? [req.authUser.fullName]
              : [],
          minVolunteers: 1,
          maxVolunteers: 10,
          participants: [newParticipant],
          activityIdeas: [],
          status: effectiveStatus,
          notes: 'Recorded via Admin Online Volunteer Entry',
        };
        scheduleStore = [...scheduleStore, createdShift].sort((a, b) =>
          `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
        );
        targetIndex = scheduleStore.findIndex((s) => s.id === shiftId);
      } else {
        const existing = scheduleStore[targetIndex];
        scheduleStore[targetIndex] = {
          ...existing,
          maxVolunteers: Math.max(
            existing.maxVolunteers,
            existing.participants.length + 1,
          ),
          participants: [...existing.participants, newParticipant],
        };
      }
      const actorLabel =
        req.authUser!.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
      const actorDisplay =
        req.authUser!.nickname?.trim() || req.authUser!.fullName;
      const onlineDisplay =
        newParticipant.nickname?.trim() || newParticipant.name;
      recordShiftNotification(
        'participant_added',
        scheduleStore[targetIndex],
        newParticipant,
        false,
        {
          summary: `${actorLabel} (${actorDisplay}) recorded Online Volunteer "${onlineDisplay}" (${effectiveStatus})`,
          actor: req.authUser,
          targetParticipants: [newParticipant],
          targetTab: 'account',
          markReadForActor: true,
        },
      );
      saveStoreToDisk();

      res.status(201).json({
        shift: sanitizeScheduleForViewer([scheduleStore[targetIndex]], req.authUser)[0],
      });
    },
  );

  // Remove a specific participant (Admin / Lead — overrides 72h lock)
  app.delete(
    '/api/admin/shifts/:shiftId/participants/:participantId',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { shiftId, participantId } = req.params;
      const idx = scheduleStore.findIndex((s) => s.id === shiftId);
      if (idx === -1) {
        res.status(404).json({ error: 'Shift not found.' });
        return;
      }
      const shift = scheduleStore[idx];
      const removedParticipant = shift.participants.find(
        (p) => p.id === participantId,
      );
      scheduleStore[idx] = {
        ...shift,
        participants: shift.participants.filter((p) => p.id !== participantId),
      };
      if (removedParticipant) {
        const actorLabel =
          req.authUser!.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
        recordShiftNotification(
          'participant_removed',
          scheduleStore[idx],
          removedParticipant,
          false,
          {
            summary: `${actorLabel} (${req.authUser!.nickname?.trim() || req.authUser!.fullName}) removed ${removedParticipant.nickname?.trim() || removedParticipant.name} from this shift`,
            actor: req.authUser,
            targetParticipants: [removedParticipant],
            targetTab: 'schedule',
            markReadForActor: true,
          },
        );
      }
      saveStoreToDisk();
      res.json({
        shift: sanitizeScheduleForViewer([scheduleStore[idx]], req.authUser)[0],
      });
    },
  );

  // Update Support Directory (leaders, hospital contact, WhatsApp invite)
  app.patch(
    '/api/admin/directory',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const {
        leaders,
        hospitalContact,
        whatsappInviteUrl,
        hospitalMapUrl,
        googleMapsUrl,
        driveDocsUrl,
        registrationBriefs,
      } = req.body as Partial<SupportDirectoryState>;

      const sanitizeOptionalHttpUrl = (val: unknown): string | undefined => {
        if (typeof val !== 'string') return undefined;
        const trimmed = val.trim().slice(0, 1000);
        if (!trimmed) return '';
        if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
          return trimmed;
        }
        return undefined;
      };

      // Direct Contact to Volunteer Leaders is always derived from registered Volunteer Lead accounts
      rebuildDirectoryLeadersFromUsers();
      if (hospitalContact && typeof hospitalContact.phone === 'string') {
        directoryStore.hospitalContact = {
          nameEn: String(hospitalContact.nameEn || directoryStore.hospitalContact.nameEn),
          nameLo: String(hospitalContact.nameLo || directoryStore.hospitalContact.nameLo),
          phone: normalizePhone(hospitalContact.phone),
        };
      }
      if (
        typeof whatsappInviteUrl === 'string' &&
        whatsappInviteUrl.trim().startsWith('https://')
      ) {
        directoryStore.whatsappInviteUrl = whatsappInviteUrl.trim();
      }
      const cleanHospitalMapUrl = sanitizeOptionalHttpUrl(hospitalMapUrl);
      if (cleanHospitalMapUrl !== undefined) {
        directoryStore.hospitalMapUrl = cleanHospitalMapUrl || undefined;
      }
      const cleanGoogleMapsUrl = sanitizeOptionalHttpUrl(googleMapsUrl);
      if (cleanGoogleMapsUrl !== undefined) {
        directoryStore.googleMapsUrl = cleanGoogleMapsUrl || undefined;
      }
      const cleanDriveDocsUrl = sanitizeOptionalHttpUrl(driveDocsUrl);
      if (cleanDriveDocsUrl !== undefined) {
        directoryStore.driveDocsUrl = cleanDriveDocsUrl || undefined;
      }
      if (Array.isArray(registrationBriefs)) {
        const sanitizedBriefs: TaskBrief[] = registrationBriefs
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
        directoryStore.registrationBriefs =
          sanitizedBriefs.length > 0 ? sanitizedBriefs : undefined;
      }
      saveStoreToDisk();

      res.json({ directory: directoryStore });
    },
  );

  // Update Guidelines Checklist Sections (Admin / Lead)
  app.patch(
    '/api/admin/guidelines',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const { guidelines } = req.body as { guidelines?: GuidelineSection[] };
      if (!Array.isArray(guidelines)) {
        res.status(400).json({ error: 'Invalid guidelines payload.' });
        return;
      }
      guidelinesStore = guidelines.slice(0, 30).map((sec, sIdx) => {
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
      saveStoreToDisk();
      res.json({ guidelines: guidelinesStore });
    },
  );

  // List registered & recently logged-in users scoped by viewer role:
  // - Admin: all registered accounts
  // - Volunteer Lead: own account + Volunteer accounts (excluding Admin and other Volunteer Leads)
  // - Volunteer: own account only
  app.get(
    '/api/admin/registered-users',
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const viewer = req.authUser!;
      const users = Array.from(usersById.values())
        .filter((u) => {
          if (viewer.preferredRole === 'Admin') return true;
          if (viewer.preferredRole === 'Volunteer Lead') {
            return u.id === viewer.id || !isLeadOrAdminRole(u.preferredRole);
          }
          return u.id === viewer.id;
        })
        .map((u) => sanitizeUser(u, req.authSession))
        .sort((a, b) =>
          (b.lastLoginAt || b.createdAt).localeCompare(
            a.lastLoginAt || a.createdAt,
          ),
        );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ users });
    },
  );

  type CascadeDeleteTarget = {
    id?: string;
    fullName?: string;
    nickname?: string;
    phone?: string;
    email?: string;
  };

  function cascadeRemoveUsersFromState(
    targets: CascadeDeleteTarget[],
    keptAdmin: StoredUser,
    options?: { wipeAllNonAdmin?: boolean },
  ): {
    removedParticipants: number;
    removedLeadGrants: number;
    removedDirectoryLeaders: number;
    removedCertificates: number;
    removedNotifications: number;
  } {
    const wipeAllNonAdmin = Boolean(options?.wipeAllNonAdmin);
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
      if (
        pEmail &&
        (pEmail === adminEmailLower || pEmail === ADMIN_EMAIL)
      ) {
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

    // Collect directory leader names whose phone belongs to a deleted user
    const deletedDirLeaderNames = new Set<string>();
    for (const leader of directoryStore.leaders) {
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

    // 1. Remove deleted users from every shift roster (participants + leaders)
    let removedParticipants = 0;
    scheduleStore = scheduleStore.map((shift) => {
      const nextParticipants = shift.participants.filter((p) => {
        const remove = matchesTargetParticipant(p);
        if (remove) removedParticipants += 1;
        return !remove;
      });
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

    // 2. Remove Volunteer Leader authorizations (lead grants)
    const grantsBefore = volunteerLeadGrantsStore.length;
    volunteerLeadGrantsStore = volunteerLeadGrantsStore.filter((g) => {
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
    const removedLeadGrants = Math.max(
      0,
      grantsBefore - volunteerLeadGrantsStore.length,
    );

    // 3. Re-sync Direct Contact to Volunteer Leaders directly from remaining registered Volunteer Leader accounts
    const dirBefore = directoryStore.leaders.length;
    rebuildDirectoryLeadersFromUsers();
    const removedDirectoryLeaders = Math.max(
      0,
      dirBefore - directoryStore.leaders.length,
    );

    // 4. Remove Certificate & Verification records
    let removedCertificates = 0;
    for (const [certKey, rec] of Array.from(certificateApprovalsStore.entries())) {
      const recNameLower = (rec.fullName || '').trim().toLowerCase();
      const recLeadNorm = normalizeLeaderName(rec.fullName || '')
        .trim()
        .toLowerCase();
      const recKeyLower = (rec.key || certKey || '').trim().toLowerCase();
      const isAdminCert =
        (recNameLower && adminNameKeys.has(recNameLower)) ||
        (adminPhoneKey.length >= 7 && recKeyLower.includes(adminPhoneKey));
      if (isAdminCert) continue;

      let shouldRemove = wipeAllNonAdmin;
      if (!shouldRemove) {
        if (
          (recNameLower && targetNameKeys.has(recNameLower)) ||
          (recLeadNorm && targetNameKeys.has(recLeadNorm))
        ) {
          shouldRemove = true;
        } else {
          for (const pKey of targetPhoneKeys) {
            if (pKey.length >= 7 && recKeyLower.includes(pKey)) {
              shouldRemove = true;
              break;
            }
          }
        }
      }
      if (shouldRemove) {
        certificateApprovalsStore.delete(certKey);
        removedCertificates += 1;
      }
    }

    // 5. Remove user-specific notifications & prune deleted user references from broadcast targets
    const notifsBefore = notificationsStore.length;
    notificationsStore = notificationsStore
      .filter((n) => {
        const nPhoneKey = phoneLookupKey(n.volunteerPhone || '');
        const nNameLower = (n.volunteerName || '').trim().toLowerCase();
        const isAdminOwnNotif =
          (adminPhoneKey.length >= 7 && nPhoneKey === adminPhoneKey) ||
          (nNameLower && adminNameKeys.has(nNameLower)) ||
          n.action === 'admin_security_alert';
        if (wipeAllNonAdmin) {
          return isAdminOwnNotif;
        }
        if (nPhoneKey.length >= 7 && targetPhoneKeys.has(nPhoneKey)) {
          return false;
        }
        if (nNameLower && targetNameKeys.has(nNameLower)) {
          return false;
        }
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
    const removedNotifications = Math.max(
      0,
      notifsBefore - notificationsStore.length,
    );

    // 6. Clean up rate-limit trackers for deleted phones
    for (const pKey of targetPhoneKeys) {
      resetAttemptTracker.delete(pKey);
      adminMismatchTracker.delete(pKey);
    }

    return {
      removedParticipants,
      removedLeadGrants,
      removedDirectoryLeaders,
      removedCertificates,
      removedNotifications,
    };
  }

  // Delete a single registered user account with full cascade cleanup (Admin ONLY)
  // Refuses to delete the active Admin's own account or the Main Admin account.
  app.delete(
    '/api/admin/registered-users/:userId',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const targetId = decodeURIComponent(String(req.params.userId || '')).trim();
      const body = (req.body || {}) as Partial<CascadeDeleteTarget>;

      if (!targetId) {
        res.status(400).json({ error: 'Valid user ID is required.' });
        return;
      }
      if (targetId === admin.id) {
        res.status(400).json({
          error: 'You cannot delete your own active Admin session.',
        });
        return;
      }

      let existing = usersById.get(targetId);
      if (!existing && typeof body.phone === 'string') {
        const pKey = phoneLookupKey(body.phone);
        if (pKey.length >= 7) {
          existing = usersByPhone.get(pKey);
        }
      }
      if (!existing && typeof body.email === 'string' && body.email.trim()) {
        const emailLower = body.email.trim().toLowerCase();
        existing = Array.from(usersById.values()).find(
          (u) => (u.email || '').trim().toLowerCase() === emailLower,
        );
      }

      const targetEmailLower = (
        existing?.email ||
        (typeof body.email === 'string' ? body.email : '') ||
        ''
      )
        .trim()
        .toLowerCase();

      if (
        (existing && (existing.id === admin.id || isMainAdminUser(existing))) ||
        targetEmailLower === ADMIN_EMAIL
      ) {
        res.status(403).json({
          error: 'The Main Admin account cannot be deleted.',
        });
        return;
      }

      const fallbackMeta: CascadeDeleteTarget = {
        id: existing?.id || targetId,
        fullName:
          existing?.fullName ||
          (typeof body.fullName === 'string' ? body.fullName.trim() : ''),
        nickname:
          existing?.nickname ||
          (typeof body.nickname === 'string' ? body.nickname.trim() : ''),
        phone:
          existing?.phone ||
          (typeof body.phone === 'string' ? body.phone.trim() : ''),
        email: targetEmailLower || undefined,
      };

      if (!existing && !fallbackMeta.fullName && !fallbackMeta.phone) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }

      const targetPhoneKey = phoneLookupKey(fallbackMeta.phone || '');
      const removedTargets: CascadeDeleteTarget[] = [fallbackMeta];

      // Purge ALL matching accounts across normalized id, phone (020... vs 85620...), and lowercase email
      for (const [uid, stored] of Array.from(usersById.entries())) {
        if (uid === admin.id || isMainAdminUser(stored)) continue;
        const storedPhoneKey = phoneLookupKey(stored.phone || '');
        const storedEmailLower = (stored.email || '').trim().toLowerCase();
        const matches =
          uid === targetId ||
          (existing && uid === existing.id) ||
          (targetPhoneKey.length >= 7 && storedPhoneKey === targetPhoneKey) ||
          (targetEmailLower && storedEmailLower === targetEmailLower);
        if (matches) {
          removedTargets.push({
            id: stored.id,
            fullName: stored.fullName,
            nickname: stored.nickname,
            phone: stored.phone,
            email: stored.email,
          });
          usersById.delete(uid);
          if (storedPhoneKey) {
            usersByPhone.delete(storedPhoneKey);
          }
        }
      }

      if (targetPhoneKey.length >= 7) {
        const byPhone = usersByPhone.get(targetPhoneKey);
        if (!byPhone || (byPhone.id !== admin.id && !isMainAdminUser(byPhone))) {
          usersByPhone.delete(targetPhoneKey);
        }
      }

      // Prune any orphaned usersByPhone entries whose user ID is no longer in usersById
      for (const [pKey, stored] of Array.from(usersByPhone.entries())) {
        if (!usersById.has(stored.id)) {
          usersByPhone.delete(pKey);
        }
      }

      const cascade = cascadeRemoveUsersFromState(removedTargets, admin, {
        wipeAllNonAdmin: false,
      });

      saveStoreToDisk('users');

      const remainingUsers = Array.from(usersById.values())
        .map((u) => sanitizeUser(u, req.authSession))
        .sort((a, b) =>
          (b.lastLoginAt || b.createdAt).localeCompare(
            a.lastLoginAt || a.createdAt,
          ),
        );

      res.json({
        confirmed: true,
        deletedUser: {
          id: fallbackMeta.id || targetId,
          fullName: fallbackMeta.fullName || 'Volunteer',
        },
        cascade,
        users: remainingUsers,
        shifts: sanitizeScheduleForViewer(scheduleStore, admin),
        directory: directoryStore,
        certificateRecords: Array.from(certificateApprovalsStore.values()),
        leadGrants: volunteerLeadGrantsStore
          .map(sanitizeLeadGrant)
          .sort((a, b) =>
            (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
          ),
      });
    },
  );

  // Update a registered user's Preferred Role anytime (Admin ONLY)
  // Supports Volunteer <-> Registration/Translation <-> Donation <-> Fundraising <-> Volunteer Lead <-> Admin
  app.patch(
    '/api/admin/registered-users/:userId/role',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const targetId = decodeURIComponent(String(req.params.userId || '')).trim();
      const body = (req.body || {}) as {
        preferredRole?: string;
        phone?: string;
        email?: string;
        fullName?: string;
        nickname?: string;
        languages?: SpokenLanguages;
        participationMode?: ParticipationMode;
      };

      const allowedRoles: VolunteerRole[] = [
        'Volunteer',
        'Registration/Translation',
        'Donation',
        'Fundraising',
        'Volunteer Lead',
        'Admin',
      ];
      const nextRole = allowedRoles.find((r) => r === body.preferredRole);
      if (!targetId || !nextRole) {
        res.status(400).json({
          error:
            'Valid user ID and role (Volunteer, Registration/Translation, Donation, Fundraising, Volunteer Lead, or Admin) are required.',
        });
        return;
      }

      let target = usersById.get(targetId);
      if (!target && typeof body.phone === 'string') {
        const pKey = phoneLookupKey(body.phone);
        if (pKey.length >= 7) {
          target = usersByPhone.get(pKey);
        }
      }
      if (!target && typeof body.email === 'string' && body.email.trim()) {
        const emailLower = body.email.trim().toLowerCase();
        target = Array.from(usersById.values()).find(
          (u) => (u.email || '').trim().toLowerCase() === emailLower,
        );
      }

      // If user existed only in Cloud Firestore and not yet in Express memory, hydrate cleanly when phone + fullName provided
      if (!target && typeof body.phone === 'string' && typeof body.fullName === 'string') {
        const pKey = phoneLookupKey(body.phone);
        const cleanName = body.fullName.trim().slice(0, 100);
        if (pKey.length >= 7 && cleanName.length >= 2) {
          const nowIso = new Date().toISOString();
          const hydrated: StoredUser = {
            id: targetId,
            fullName: cleanName,
            nickname:
              typeof body.nickname === 'string' && body.nickname.trim()
                ? body.nickname.trim().slice(0, 60)
                : undefined,
            phone: normalizePhoneDisplay(body.phone),
            email:
              typeof body.email === 'string' && body.email.trim()
                ? body.email.trim().slice(0, 120)
                : undefined,
            languages:
              body.languages === 'LA+EN' || body.languages === 'EN'
                ? body.languages
                : 'LA',
            preferredRole: nextRole,
            participationMode:
              body.participationMode === 'online' ||
              body.participationMode === 'core_team'
                ? body.participationMode
                : 'onsite',
            passwordHash: hashSecret(crypto.randomBytes(24).toString('hex')),
            createdAt: nowIso,
            lastLoginAt: nowIso,
          };
          usersById.set(hydrated.id, hydrated);
          usersByPhone.set(pKey, hydrated);
          target = hydrated;
        }
      }

      if (!target) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }

      if (target.id === admin.id) {
        res.status(400).json({
          error: 'You cannot change the role of your own active Admin session.',
        });
        return;
      }

      if (isMainAdminUser(target)) {
        res.status(403).json({
          error: 'The Main Admin account role cannot be modified.',
        });
        return;
      }

      const previousRole = target.preferredRole;
      target.preferredRole = nextRole;
      rebuildDirectoryLeadersFromUsers();

      // Propagate role change to existing shift participants & leaders so Shift Schedule re-sorts live
      const targetIdVal = target.id;
      const targetPhoneNormalized = phoneLookupKey(target.phone || '');
      const targetEmailNormalized = (target.email || '').trim().toLowerCase();
      const targetNameNormalized = target.fullName.trim().toLowerCase();
      const targetNickNormalized = (target.nickname || '').trim().toLowerCase();
      const isNowExempt = nextRole === 'Volunteer Lead' || nextRole === 'Admin';
      let scheduleChanged = false;

      scheduleStore = scheduleStore.map((shift) => {
        let shiftModified = false;
        let userParticipates = false;
        const nextParticipants = shift.participants.map((p) => {
          const matchesUser =
            (p.volunteerId && p.volunteerId === targetIdVal) ||
            (targetPhoneNormalized.length >= 7 &&
              phoneLookupKey(p.phone || '') === targetPhoneNormalized) ||
            (targetEmailNormalized &&
              (p.email || '').trim().toLowerCase() === targetEmailNormalized);
          if (!matchesUser) return p;
          userParticipates = true;
          const nextApprovalStatus =
            isNowExempt && p.approvalStatus === 'pending_admin'
              ? 'approved'
              : p.approvalStatus;
          if (p.role !== nextRole || p.approvalStatus !== nextApprovalStatus) {
            shiftModified = true;
            return {
              ...p,
              role: nextRole,
              approvalStatus: nextApprovalStatus,
            };
          }
          return p;
        });

        let nextLeaders = shift.leaders;
        if (userParticipates && nextRole === 'Volunteer Lead') {
          const alreadyListed = (shift.leaders || []).some((l) => {
            const lower = l.trim().toLowerCase();
            return (
              lower === targetNameNormalized ||
              (targetNickNormalized && lower === targetNickNormalized)
            );
          });
          if (!alreadyListed && target.fullName.trim()) {
            nextLeaders = [...(shift.leaders || []), target.fullName.trim()];
            shiftModified = true;
          }
        } else if (
          previousRole === 'Volunteer Lead' &&
          nextRole !== 'Volunteer Lead'
        ) {
          const filteredLeaders = (shift.leaders || []).filter((l) => {
            const lower = l.trim().toLowerCase();
            return (
              lower !== targetNameNormalized &&
              (!targetNickNormalized || lower !== targetNickNormalized)
            );
          });
          if (filteredLeaders.length !== (shift.leaders || []).length) {
            nextLeaders = filteredLeaders;
            shiftModified = true;
          }
        }

        if (!shiftModified) return shift;
        scheduleChanged = true;
        return {
          ...shift,
          leaders: nextLeaders,
          participants: nextParticipants,
        };
      });

      saveStoreToDisk(scheduleChanged ? undefined : 'users');

      const allUsers = Array.from(usersById.values())
        .map((u) => sanitizeUser(u, req.authSession))
        .sort((a, b) =>
          (b.lastLoginAt || b.createdAt).localeCompare(
            a.lastLoginAt || a.createdAt,
          ),
        );

      res.json({
        user: sanitizeUser(target, req.authSession),
        users: allUsers,
        directory: directoryStore,
        shifts: sanitizeScheduleForViewer(scheduleStore, req.authUser),
      });
    },
  );

  // Delete all registered user accounts (Main Admin Google Sign-In mailokhamsay@gmail.com ONLY)
  // Keeps the active Main Admin account and performs full cascade removal across shifts, grants, directory, certificates, and notifications.
  app.delete(
    '/api/admin/registered-users',
    requireMainAdminGoogle,
    (req: AuthedRequest, res: Response) => {
      const mainAdmin = req.authUser!;
      let deletedCount = 0;
      const removedTargets: CascadeDeleteTarget[] = [];

      for (const [id, user] of Array.from(usersById.entries())) {
        if (id === mainAdmin.id || isMainAdminUser(user)) continue;
        removedTargets.push({
          id: user.id,
          fullName: user.fullName,
          nickname: user.nickname,
          phone: user.phone,
          email: user.email,
        });
        usersById.delete(id);
        deletedCount += 1;
      }

      // Rebuild usersByPhone strictly from remaining protected Admin entries
      usersByPhone.clear();
      for (const remaining of usersById.values()) {
        const pKey = phoneLookupKey(remaining.phone || '');
        if (pKey.length >= 7) {
          usersByPhone.set(pKey, remaining);
        }
      }
      resetAttemptTracker.clear();
      adminMismatchTracker.clear();

      const cascade = cascadeRemoveUsersFromState(removedTargets, mainAdmin, {
        wipeAllNonAdmin: true,
      });

      saveStoreToDisk('users');
      res.json({
        confirmed: true,
        deletedCount,
        cascade,
        users: Array.from(usersById.values())
          .map((u) => sanitizeUser(u, req.authSession))
          .sort((a, b) =>
            (b.lastLoginAt || b.createdAt).localeCompare(
              a.lastLoginAt || a.createdAt,
            ),
          ),
        shifts: sanitizeScheduleForViewer(scheduleStore, mainAdmin),
        directory: directoryStore,
        certificateRecords: Array.from(certificateApprovalsStore.values()),
        leadGrants: volunteerLeadGrantsStore
          .map(sanitizeLeadGrant)
          .sort((a, b) =>
            (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
          ),
      });
    },
  );

  // Manage Admin-authorized individual Volunteer Leader Access Codes (Admin ONLY)
  app.get('/api/admin/lead-grants', requireAdmin, (_req: AuthedRequest, res: Response) => {
    res.json({
      grants: volunteerLeadGrantsStore
        .map(sanitizeLeadGrant)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    });
  });

  app.post('/api/admin/lead-grants', requireAdmin, (req: AuthedRequest, res: Response) => {
    const { grantId, fullName, phone, languages, accessCode } = req.body as {
      grantId?: string;
      fullName?: string;
      phone?: string;
      languages?: SpokenLanguages;
      accessCode?: string;
    };

    if (
      typeof fullName !== 'string' ||
      fullName.trim().length < 2 ||
      typeof phone !== 'string' ||
      phoneLookupKey(phone).length < 7
    ) {
      res.status(400).json({
        error: 'Full Name (min 2 chars) and valid Lao Phone Number are required.',
      });
      return;
    }

    const cleanName = fullName.trim().slice(0, 100);
    const cleanPhone = normalizePhone(phone);
    const cleanLang = normalizeSpokenLanguages(languages);
    const trimmedCode = typeof accessCode === 'string' ? accessCode.trim() : '';
    const pKey = phoneLookupKey(cleanPhone);
    const nowIso = new Date().toISOString();
    let existingIdx =
      typeof grantId === 'string' && grantId.trim()
        ? volunteerLeadGrantsStore.findIndex((g) => g.id === grantId.trim())
        : -1;
    if (existingIdx === -1) {
      existingIdx = volunteerLeadGrantsStore.findIndex(
        (g) => phoneLookupKey(g.phone) === pKey,
      );
    }

    if (existingIdx === -1 && trimmedCode.length < 4) {
      res.status(400).json({
        error:
          'Individual Access Code (min 4 chars) is required when authorizing a new Volunteer Leader.',
      });
      return;
    }
    if (trimmedCode.length > 0 && trimmedCode.length < 4) {
      res.status(400).json({
        error: 'Individual Access Code must be at least 4 characters.',
      });
      return;
    }

    let savedGrant: StoredVolunteerLeadGrant;
    if (existingIdx !== -1) {
      const previousGrant = volunteerLeadGrantsStore[existingIdx];
      savedGrant = {
        ...previousGrant,
        fullName: cleanName,
        phone: cleanPhone,
        languages: cleanLang,
        codeHash:
          trimmedCode.length >= 4 ? hashSecret(trimmedCode) : previousGrant.codeHash,
        encryptedAccessCode:
          trimmedCode.length >= 4
            ? encryptLeadAccessCode(trimmedCode)
            : previousGrant.encryptedAccessCode,
        createdBy: req.authUser!.fullName,
        updatedAt: nowIso,
      };
      volunteerLeadGrantsStore[existingIdx] = savedGrant;
    } else {
      savedGrant = {
        id: `lead-${crypto.randomUUID()}`,
        fullName: cleanName,
        phone: cleanPhone,
        languages: cleanLang,
        codeHash: hashSecret(trimmedCode),
        encryptedAccessCode: encryptLeadAccessCode(trimmedCode),
        createdBy: req.authUser!.fullName,
        createdAt: nowIso,
      };
      volunteerLeadGrantsStore.unshift(savedGrant);
    }

    rebuildDirectoryLeadersFromUsers();
    migratedLeadGrantsToDirectory = true;

    saveStoreToDisk();
    res.json({
      grant: sanitizeLeadGrant(savedGrant),
      grants: volunteerLeadGrantsStore
        .map(sanitizeLeadGrant)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
      directory: directoryStore,
    });
  });

  app.delete('/api/admin/lead-grants/:grantId', requireAdmin, (req: AuthedRequest, res: Response) => {
    const { grantId } = req.params;
    const removed = volunteerLeadGrantsStore.find((g) => g.id === grantId);
    if (!removed) {
      res.status(404).json({ error: 'Authorized Volunteer Leader entry not found.' });
      return;
    }
    volunteerLeadGrantsStore = volunteerLeadGrantsStore.filter((g) => g.id !== grantId);
    rebuildDirectoryLeadersFromUsers();
    saveStoreToDisk();
    res.json({
      ok: true,
      grants: volunteerLeadGrantsStore
        .map(sanitizeLeadGrant)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
      directory: directoryStore,
    });
  });

  // Look up a volunteer's registered profile for verification recheck (Admin / Lead ONLY)
  app.get(
    '/api/admin/volunteer-profile',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const nameQuery =
        typeof req.query.name === 'string'
          ? req.query.name.trim().toLowerCase()
          : '';
      const phoneQuery =
        typeof req.query.phone === 'string'
          ? phoneLookupKey(req.query.phone)
          : '';

      if (!nameQuery && !phoneQuery) {
        res.status(400).json({ error: 'Name or phone query is required.' });
        return;
      }

      let matched: StoredUser | undefined;
      if (phoneQuery.length >= 7) {
        matched = usersByPhone.get(phoneQuery);
      }
      if (!matched && nameQuery) {
        for (const u of usersById.values()) {
          if (u.fullName.trim().toLowerCase() === nameQuery) {
            matched = u;
            break;
          }
        }
      }

      res.json({
        profile: matched ? sanitizeUser(matched) : null,
      });
    },
  );

  const normalizeCertKey = (name: string): string =>
    name.trim().replace(/\s+/g, ' ').toLowerCase();

  const getServerProjectReleaseDate = (
    yearFilter?: number,
  ): {
    projectEnded: boolean;
    lastScheduleDate: string;
    releaseDate: string;
    releaseDateLabel: string;
  } => {
    const validIso = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
    const scopedShifts =
      typeof yearFilter === 'number'
        ? scheduleStore.filter((s) => {
            const yr =
              typeof s.cohortYear === 'number' && s.cohortYear >= 2020
                ? s.cohortYear
                : validIso(s.date)
                  ? Number(s.date.slice(0, 4))
                  : NaN;
            return yr === yearFilter;
          })
        : scheduleStore;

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

    let lastScheduleDate = new Date(Date.now() + 7 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    if (targetShifts.length > 0) {
      let maxDate = '';
      for (const s of targetShifts) {
        if (s.date > maxDate) maxDate = s.date;
      }
      if (maxDate) {
        lastScheduleDate = maxDate;
      }
    }
    // Standard timeline: Verification and approval open 1 week (+7 days) after the last scheduled day
    const lastDayMs = new Date(`${lastScheduleDate}T00:00:00+07:00`).getTime();
    const releaseMs = lastDayMs + 7 * 24 * 60 * 60 * 1000;
    const releaseDate = new Date(releaseMs + 7 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const releaseDateObj = new Date(`${releaseDate}T00:00:00+07:00`);
    const releaseDateLabel = Number.isNaN(releaseDateObj.getTime())
      ? releaseDate
      : new Intl.DateTimeFormat('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'Asia/Vientiane',
        }).format(releaseDateObj);
    return {
      projectEnded: Date.now() >= releaseMs,
      lastScheduleDate,
      releaseDate,
      releaseDateLabel,
    };
  };

  const computeVolunteerShiftSnapshot = (fullName: string) => {
    const targetKey = normalizeCertKey(fullName);
    const todayLaos = new Date(Date.now() + 7 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    let completedCount = 0;
    let pendingLeaderVerifyCount = 0;
    let remainingScheduledCount = 0;
    let hasUnassignedLeaderShift = false;
    const completedDatesSet = new Set<string>();
    const assignedLeadersSet = new Set<string>();

    for (const shift of scheduleStore) {
      for (const p of shift.participants) {
        if ((p.approvalStatus || 'approved') !== 'approved') continue;
        if (normalizeCertKey(p.name) !== targetKey) continue;
        if (shift.leaders.length === 0) {
          hasUnassignedLeaderShift = true;
        } else {
          shift.leaders.forEach((l) => {
            const norm = normalizeLeaderName(l);
            if (norm) assignedLeadersSet.add(norm);
          });
        }
        if (p.status === 'Complete') {
          completedCount += 1;
          if (/^\d{4}-\d{2}-\d{2}$/.test(shift.date)) {
            completedDatesSet.add(shift.date);
          }
        } else if (p.status === 'Pending') {
          if (p.completionConfirm?.status === 'volunteer_confirmed') {
            pendingLeaderVerifyCount += 1;
          } else if (
            !shift.isPrepWindow &&
            (!/^\d{4}-\d{2}-\d{2}$/.test(shift.date) || shift.date >= todayLaos)
          ) {
            remainingScheduledCount += 1;
          }
        }
      }
    }

    return {
      completedCount,
      completedDates: Array.from(completedDatesSet).sort(),
      pendingLeaderVerifyCount,
      remainingScheduledCount,
      assignedLeaders: Array.from(assignedLeadersSet),
      hasUnassignedLeaderShift,
    };
  };

  // Save certificate details (Certificate Type, Month / Year, Note) before Leader Verification or Admin Approval
  app.post(
    '/api/certificates/save-details',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const actor = req.authUser!;
      const {
        fullName,
        certificateType,
        periodLabel,
        note,
        leaderVerificationNote,
        source,
      } = (req.body || {}) as {
        fullName?: string;
        certificateType?: CertificateType;
        periodLabel?: string;
        note?: string;
        leaderVerificationNote?: string;
        source?: 'shift' | 'manual';
      };

      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Recipient full name is required.' });
        return;
      }

      const validTypes: CertificateType[] = [
        'volunteer',
        'volunteer_leader',
        'fundraising',
        'donation',
      ];
      const cleanName = fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
      const key = normalizeCertKey(cleanName);

      let existing = certificateApprovalsStore.get(key);
      for (const [k, rec] of certificateApprovalsStore.entries()) {
        if (
          normalizeCertKey(rec.fullName || rec.key) === key ||
          normalizeCertKey(k) === key
        ) {
          if (!existing) existing = rec;
          if (k !== key) certificateApprovalsStore.delete(k);
        }
      }

      const isAlreadyApproved = Boolean(existing?.verified);
      if (isAlreadyApproved && actor.preferredRole !== 'Admin') {
        res.status(409).json({
          error:
            'This certificate is already approved and frozen by Admin.',
        });
        return;
      }

      const normalizedType: CertificateType = validTypes.includes(
        certificateType as CertificateType,
      )
        ? (certificateType as CertificateType)
        : existing?.certificateType || 'volunteer';

      const cleanPeriod =
        typeof periodLabel === 'string'
          ? periodLabel.trim().length > 0
            ? periodLabel.trim().slice(0, 80)
            : 'January 2027'
          : existing?.periodLabel || 'January 2027';

      const nextAdminNote =
        actor.preferredRole === 'Admin' && typeof note === 'string'
          ? note.trim()
            ? note.trim().slice(0, 160)
            : undefined
          : existing?.note;

      const nextLeaderNote =
        typeof leaderVerificationNote === 'string'
          ? leaderVerificationNote.trim()
            ? leaderVerificationNote.trim().slice(0, 160)
            : undefined
          : existing?.leaderVerificationNote;

      // Approval Freeze: never alter Full Name, Certificate Type, or Month / Year of an approved certificate
      const record: CertificateVerificationRecord = {
        ...(existing || {}),
        key,
        fullName: existing?.fullName || cleanName,
        certificateType: isAlreadyApproved
          ? existing!.certificateType
          : normalizedType,
        periodLabel: isAlreadyApproved ? existing!.periodLabel : cleanPeriod,
        verified: existing?.verified ?? false,
        note: nextAdminNote,
        leaderVerificationNote: nextLeaderNote,
        source:
          source === 'manual' || existing?.source === 'manual'
            ? 'manual'
            : 'shift',
      };

      certificateApprovalsStore.set(key, record);
      saveStoreToDisk();
      res.json({
        record,
        certificateRecords: Array.from(certificateApprovalsStore.values()),
      });
    },
  );

  // Step 1: Volunteer Leader verifies volunteer's record & attendance (Admin can also verify directly, e.g. when no Volunteer Leader is assigned)
  app.post(
    '/api/lead/certificates/verify-record',
    requireLeadOrAdmin,
    (req: AuthedRequest, res: Response) => {
      const {
        fullName,
        leaderVerified,
        note,
        periodLabel,
        certificateType,
      } = req.body as {
        fullName?: string;
        leaderVerified?: boolean;
        note?: string;
        periodLabel?: string;
        certificateType?: CertificateType;
      };

      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Volunteer full name is required.' });
        return;
      }

      const cleanName = fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
      const key = normalizeCertKey(cleanName);
      let existing = certificateApprovalsStore.get(key);
      for (const [k, rec] of certificateApprovalsStore.entries()) {
        if (
          normalizeCertKey(rec.fullName || rec.key) === key ||
          normalizeCertKey(k) === key
        ) {
          if (!existing) existing = rec;
          if (k !== key) certificateApprovalsStore.delete(k);
        }
      }

      const validTypes: CertificateType[] = [
        'volunteer',
        'volunteer_leader',
        'fundraising',
        'donation',
      ];
      const normalizedType: CertificateType = validTypes.includes(
        certificateType as CertificateType,
      )
        ? (certificateType as CertificateType)
        : existing?.certificateType || 'volunteer';

      const cleanPeriod =
        typeof periodLabel === 'string'
          ? periodLabel.trim().length > 0
            ? periodLabel.trim().slice(0, 80)
            : 'January 2027'
          : existing?.periodLabel || 'January 2027';

      const nextLeaderVerified =
        typeof leaderVerified === 'boolean' ? leaderVerified : true;
      const nowIso = new Date().toISOString();
      const actor = req.authUser!;
      const cleanNote =
        typeof note === 'string'
          ? note.trim()
            ? note.trim().slice(0, 160)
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
          : normalizedType,
        periodLabel: isAlreadyApproved ? existing!.periodLabel : cleanPeriod,
        verified: existing?.verified ?? false,
        source: existing?.source === 'manual' ? 'manual' : 'shift',
        leaderVerified: isAlreadyApproved ? true : nextLeaderVerified,
        leaderVerifiedBy: isAlreadyApproved
          ? existing?.leaderVerifiedBy || actor.fullName
          : nextLeaderVerified
            ? actor.fullName
            : undefined,
        leaderVerifiedAt: isAlreadyApproved
          ? existing?.leaderVerifiedAt || nowIso
          : nextLeaderVerified
            ? nowIso
            : undefined,
        leaderVerificationNote: nextLeaderVerified ? cleanNote : undefined,
      };

      certificateApprovalsStore.set(key, record);
      const snapshot = computeVolunteerShiftSnapshot(record.fullName);
      const actorLabel =
        actor.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Leader';
      recordCustomNotification({
        action: 'certificate_leader_verified',
        volunteerName: record.fullName,
        shiftLeaders: snapshot.assignedLeaders,
        summary: nextLeaderVerified
          ? `${actorLabel} (${actor.fullName}) verified ${record.fullName}'s attendance record (${snapshot.completedCount} completed shift${snapshot.completedCount === 1 ? '' : 's'}) — ready for Admin final certificate approval${record.earlyRequest ? ' (Early Request)' : ''}`
          : `${actorLabel} (${actor.fullName}) cleared Step 1 leader verification for ${record.fullName}`,
        actor,
        targetTab: 'account',
        markReadForActor: true,
      });
      saveStoreToDisk();
      res.json({
        record,
        certificateRecords: Array.from(certificateApprovalsStore.values()),
      });
    },
  );

  // Volunteer submits an Early Certificate Request (eligible when no remaining scheduled shifts)
  app.post(
    '/api/certificates/early-request',
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const user = req.authUser!;
      const { note, periodLabel } = (req.body || {}) as {
        note?: string;
        periodLabel?: string;
      };

      const cleanName = user.fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
      const key = normalizeCertKey(cleanName);
      let existing = certificateApprovalsStore.get(key);
      for (const [k, rec] of certificateApprovalsStore.entries()) {
        if (
          normalizeCertKey(rec.fullName || rec.key) === key ||
          normalizeCertKey(k) === key
        ) {
          if (!existing) existing = rec;
          if (k !== key) certificateApprovalsStore.delete(k);
        }
      }

      if (existing?.verified) {
        res.status(409).json({
          error: 'Your certificate has already been approved by Admin.',
        });
        return;
      }

      const snapshot = computeVolunteerShiftSnapshot(cleanName);
      if (snapshot.remainingScheduledCount > 0) {
        res.status(400).json({
          error: `You still have ${snapshot.remainingScheduledCount} upcoming scheduled shift${snapshot.remainingScheduledCount === 1 ? '' : 's'}. Early certificate requests are available once you have no remaining scheduled shifts.`,
        });
        return;
      }
      if (
        snapshot.completedCount === 0 &&
        snapshot.pendingLeaderVerifyCount === 0
      ) {
        res.status(400).json({
          error:
            'Please complete at least one volunteer shift before submitting an early certificate request.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const cleanPeriod =
        typeof periodLabel === 'string' && periodLabel.trim().length >= 3
          ? periodLabel.trim().slice(0, 50)
          : existing?.periodLabel || 'January 2027';
      const cleanNote =
        typeof note === 'string' && note.trim()
          ? note.trim().slice(0, 160)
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

      certificateApprovalsStore.set(key, record);
      const fallbackText =
        snapshot.hasUnassignedLeaderShift || snapshot.assignedLeaders.length === 0
          ? ' (No Volunteer Leader assigned — Admin may verify & approve directly)'
          : '';
      recordCustomNotification({
        action: 'certificate_early_requested',
        volunteerName: record.fullName,
        volunteerPhone: user.phone,
        volunteerRole: user.preferredRole,
        shiftLeaders: snapshot.assignedLeaders,
        summary: `${record.fullName} submitted an Early Certificate Request (${snapshot.completedCount} completed shift${snapshot.completedCount === 1 ? '' : 's'}, 0 remaining scheduled shifts)${fallbackText} — awaiting Leader verification & Admin approval${cleanNote ? ` · "${cleanNote}"` : ''}`,
        actor: user,
        targetUserId: user.id,
        targetTab: 'account',
        markReadForActor: false,
      });
      saveStoreToDisk();
      res.json({
        record,
        certificateRecords: Array.from(certificateApprovalsStore.values()),
      });
    },
  );

  // Step 2: Final Approval or update Certificate Type & Approval (Admin ONLY)
  app.post(
    '/api/admin/certificates/verify',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const {
        fullName,
        certificateType,
        periodLabel,
        verified,
        note,
        source,
      } = req.body as {
        fullName?: string;
        certificateType?: CertificateType;
        periodLabel?: string;
        verified?: boolean;
        note?: string;
        source?: 'shift' | 'manual';
      };

      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Recipient full name is required.' });
        return;
      }

      const validTypes: CertificateType[] = [
        'volunteer',
        'volunteer_leader',
        'fundraising',
        'donation',
      ];
      const normalizedType: CertificateType = validTypes.includes(
        certificateType as CertificateType,
      )
        ? (certificateType as CertificateType)
        : 'volunteer';

      const cleanName = fullName.trim().replace(/\s+/g, ' ').slice(0, 100);
      const key = normalizeCertKey(cleanName);

      // Find any existing record matching this normalized name key (even if legacy stored extra spaces)
      let existing = certificateApprovalsStore.get(key);
      const duplicateKeysToClean: string[] = [];
      for (const [k, rec] of certificateApprovalsStore.entries()) {
        if (
          normalizeCertKey(rec.fullName || rec.key) === key ||
          normalizeCertKey(k) === key
        ) {
          if (!existing) existing = rec;
          if (k !== key) duplicateKeysToClean.push(k);
        }
      }

      // Check if this person already has an approved shift record
      let matchedShiftParticipantName: string | null = null;
      for (const s of scheduleStore) {
        for (const p of s.participants) {
          if ((p.approvalStatus || 'approved') !== 'approved') continue;
          if (normalizeCertKey(p.name) === key) {
            matchedShiftParticipantName = p.name.trim().replace(/\s+/g, ' ');
            break;
          }
        }
        if (matchedShiftParticipantName) break;
      }

      // Strictly 1 certificate per person: block manual add if person already has a certificate record or shift roster entry
      if (source === 'manual' && (existing || matchedShiftParticipantName)) {
        const displayName =
          existing?.fullName || matchedShiftParticipantName || cleanName;
        res.status(409).json({
          error: `Only one certificate per person is allowed. "${displayName}" already has a certificate entry in the roster — please update or verify their existing record instead.`,
        });
        return;
      }

      for (const oldKey of duplicateKeysToClean) {
        certificateApprovalsStore.delete(oldKey);
      }

      const cleanPeriod =
        typeof periodLabel === 'string'
          ? periodLabel.trim().length > 0
            ? periodLabel.trim().slice(0, 80)
            : 'January 2027'
          : existing?.periodLabel || 'January 2027';

      const isVerified = typeof verified === 'boolean' ? verified : true;
      const isFrozenApproved = Boolean(existing?.verified && isVerified);
      const nowIso = new Date().toISOString();
      // Approval Freeze: lock/snapshot Full Name, Certificate Type, and Month/Year once approved
      // so subsequent edits cannot silently alter already-approved certificates unless revoked first.
      const targetFullName = isFrozenApproved
        ? existing!.fullName
        : existing?.fullName || cleanName;
      const frozenType: CertificateType = isFrozenApproved
        ? existing!.certificateType
        : normalizedType;
      const frozenPeriod = isFrozenApproved
        ? existing!.periodLabel
        : cleanPeriod;
      const snapshot = computeVolunteerShiftSnapshot(targetFullName);

      // Preserve approved shift snapshot once approved (early-request volunteers may join future shifts later,
      // but their Certificate only counts & displays shifts verified and approved at approval time).
      const approvedCompletedCount = isVerified
        ? existing?.verified && typeof existing.approvedCompletedCount === 'number'
          ? existing.approvedCompletedCount
          : snapshot.completedCount
        : undefined;
      const approvedShiftDates = isVerified
        ? existing?.verified && Array.isArray(existing.approvedShiftDates)
          ? existing.approvedShiftDates
          : snapshot.completedDates
        : undefined;

      // Support Admin direct verification & approval fallback (e.g., when no Volunteer Leader was assigned)
      const nextLeaderVerified = isVerified
        ? true
        : existing?.leaderVerified ?? false;
      const nextLeaderVerifiedBy = isVerified
        ? existing?.leaderVerifiedBy || req.authUser!.fullName
        : existing?.leaderVerifiedBy;
      const nextLeaderVerifiedAt = isVerified
        ? existing?.leaderVerifiedAt || nowIso
        : existing?.leaderVerifiedAt;

      const record: CertificateVerificationRecord = {
        key,
        fullName: targetFullName,
        certificateType: frozenType,
        periodLabel: frozenPeriod,
        verified: isVerified,
        verifiedBy: isVerified
          ? existing?.verified
            ? existing.verifiedBy || req.authUser!.fullName
            : req.authUser!.fullName
          : undefined,
        verifiedAt: isVerified ? existing?.verifiedAt || nowIso : undefined,
        note:
          typeof note === 'string'
            ? note.trim()
              ? note.trim().slice(0, 160)
              : undefined
            : existing?.note,
        source:
          source === 'manual' || existing?.source === 'manual'
            ? 'manual'
            : 'shift',
        leaderVerified: nextLeaderVerified,
        leaderVerifiedBy: nextLeaderVerifiedBy,
        leaderVerifiedAt: nextLeaderVerifiedAt,
        leaderVerificationNote: existing?.leaderVerificationNote,
        earlyRequest: existing?.earlyRequest,
        earlyRequestedAt: existing?.earlyRequestedAt,
        earlyRequestedBy: existing?.earlyRequestedBy,
        earlyRequestNote: existing?.earlyRequestNote,
        approvedCompletedCount,
        approvedShiftDates,
      };

      certificateApprovalsStore.set(key, record);
      const actorLabel = 'Admin';
      const approvedCountText =
        typeof approvedCompletedCount === 'number' && approvedCompletedCount > 0
          ? ` (${approvedCompletedCount} verified shift${approvedCompletedCount === 1 ? '' : 's'})`
          : '';
      recordCustomNotification({
        action: 'certificate_verified',
        volunteerName: record.fullName,
        shiftLeaders: snapshot.assignedLeaders,
        summary: isVerified
          ? `${actorLabel} (${req.authUser!.fullName}) approved ${record.fullName}'s ${record.earlyRequest ? 'Early ' : ''}Certificate (${cleanPeriod})${approvedCountText} — Save PDF & Print unlocked`
          : `${actorLabel} (${req.authUser!.fullName}) updated ${record.fullName}'s certificate approval status`,
        actor: req.authUser,
        targetTab: 'account',
        markReadForActor: true,
      });
      saveStoreToDisk();
      res.json({
        record,
        certificateRecords: Array.from(certificateApprovalsStore.values()),
      });
    },
  );

  // Remove manual certificate record or reset approval (Admin ONLY)
  app.delete(
    '/api/admin/certificates/:key',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const targetKey = normalizeCertKey(
        decodeURIComponent(req.params.key || ''),
      );
      if (!targetKey) {
        res.status(400).json({ error: 'Invalid certificate key.' });
        return;
      }
      let existingRecord = certificateApprovalsStore.get(targetKey);
      for (const [k, rec] of certificateApprovalsStore.entries()) {
        if (
          normalizeCertKey(k) === targetKey ||
          normalizeCertKey(rec.fullName || rec.key) === targetKey
        ) {
          if (!existingRecord) existingRecord = rec;
          certificateApprovalsStore.delete(k);
        }
      }
      if (existingRecord) {
        const actorLabel =
          req.authUser!.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
        recordCustomNotification({
          action: 'certificate_revoked',
          volunteerName: existingRecord.fullName,
          summary: `${actorLabel} (${req.authUser!.fullName}) reset certificate verification for ${existingRecord.fullName}`,
          actor: req.authUser,
          targetTab: 'account',
          markReadForActor: true,
        });
      }
      saveStoreToDisk();
      res.json({
        ok: true,
        certificateRecords: Array.from(certificateApprovalsStore.values()),
      });
    },
  );

  // Book / Join a shift
  app.post('/api/shifts/:shiftId/book', requireAuth, (req: AuthedRequest, res: Response) => {
    const { shiftId } = req.params;
    const user = req.authUser!;
    const { roleOverride, desk, participationMode } = req.body as {
      roleOverride?: VolunteerRole;
      desk?: RegistrationDeskType;
      participationMode?: ParticipationMode;
    };

    const idx = scheduleStore.findIndex((s) => s.id === shiftId);
    if (idx === -1) {
      res.status(404).json({ error: 'Shift not found.' });
      return;
    }

    const shift = scheduleStore[idx];
    const userPhoneKey = phoneLookupKey(user.phone);
    const alreadyJoined = shift.participants.some(
      (p) => p.volunteerId === user.id || phoneLookupKey(p.phone) === userPhoneKey,
    );
    if (alreadyJoined) {
      res.status(409).json({
        error:
          'You are already signed up (or pending Admin approval) for this shift.',
      });
      return;
    }

    const effectiveRole: VolunteerRole =
      roleOverride === 'Volunteer Lead' && isLeadOrAdminRole(user.preferredRole)
        ? 'Volunteer Lead'
        : roleOverride === 'Registration/Translation' ||
            roleOverride === 'Donation' ||
            roleOverride === 'Fundraising'
          ? roleOverride
          : user.preferredRole === 'Admin' || user.preferredRole === 'Volunteer Lead'
            ? 'Volunteer Lead'
            : user.preferredRole;

    const effectiveMode: ParticipationMode =
      participationMode === 'online' ||
      participationMode === 'onsite' ||
      participationMode === 'core_team'
        ? participationMode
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
      id: `${shift.id}-p-${crypto.randomUUID().slice(0, 8)}`,
      volunteerId: user.id,
      name: user.fullName,
      nickname: user.nickname,
      phone: user.phone,
      email: user.email,
      languages: user.languages,
      role: effectiveRole,
      participationMode: effectiveMode,
      desk: desk || shift.deskType,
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

    const previousShift = scheduleStore[idx];
    scheduleStore[idx] = {
      ...shift,
      leaders: updatedLeaders,
      participants: [...shift.participants, newParticipant],
    };

    // Confirm shift record is persisted FIRST before creating any notification
    try {
      saveStoreToDisk('schedule');
    } catch (err) {
      scheduleStore[idx] = previousShift;
      console.error('[Shifts] Failed to persist shift join:', err);
      res.status(500).json({
        error: 'Failed to save your shift signup. Please try again.',
      });
      return;
    }

    const notification = recordShiftNotification(
      'joined',
      scheduleStore[idx],
      newParticipant,
      pendingAdminApproval,
      {
        actor: user,
        targetParticipants: [newParticipant],
        targetTab: 'schedule',
        markReadForActor: !isLeadOrAdminRole(user.preferredRole),
      },
    );
    saveStoreToDisk('notifications');

    res.json({
      shift: sanitizeScheduleForViewer([scheduleStore[idx]], user)[0],
      pendingAdminApproval,
      notification,
    });
  });

  // Cancel / Leave a shift (Requires Admin / Volunteer Lead approval within 1 week!)
  app.post('/api/shifts/:shiftId/leave', requireAuth, (req: AuthedRequest, res: Response) => {
    const { shiftId } = req.params;
    const user = req.authUser!;
    const { participantId, reason, coverVolunteer, withdrawCancelRequest } = (req.body || {}) as {
      participantId?: string;
      reason?: string;
      coverVolunteer?: string;
      withdrawCancelRequest?: boolean;
    };

    const idx = scheduleStore.findIndex((s) => s.id === shiftId);
    if (idx === -1) {
      res.status(404).json({ error: 'Shift not found.' });
      return;
    }

    const shift = scheduleStore[idx];
    const isLead = isLeadOrAdminRole(user.preferredRole);
    const userPhoneKey = phoneLookupKey(user.phone);
    const target = participantId
      ? shift.participants.find((p) => p.id === participantId)
      : shift.participants.find(
          (p) => p.volunteerId === user.id || phoneLookupKey(p.phone) === userPhoneKey,
        );

    if (!target) {
      res.status(404).json({ error: 'Volunteer slot not found on this shift.' });
      return;
    }

    const isOwner =
      target.volunteerId === user.id || phoneLookupKey(target.phone) === userPhoneKey;
    if (!isOwner && !isLead) {
      res.status(403).json({ error: 'You can only modify your own shift registration.' });
      return;
    }

    if (withdrawCancelRequest) {
      if (target.cancelRequest?.status === 'pending_approval') {
        scheduleStore[idx] = {
          ...shift,
          participants: shift.participants.map((p) => {
            if (p.id !== target.id) return p;
            const { cancelRequest: _cleared, ...rest } = p;
            return rest;
          }),
        };
        const notification = recordShiftNotification(
          'participant_updated',
          scheduleStore[idx],
          target,
          false,
          {
            summary: `${target.nickname?.trim() || target.name} withdrew their cancellation request and will keep this shift`,
            actor: user,
            targetParticipants: [target],
            targetTab: 'schedule',
            markReadForActor: !isLeadOrAdminRole(user.preferredRole),
          },
        );
        saveStoreToDisk();
        res.json({
          shift: sanitizeScheduleForViewer([scheduleStore[idx]], user)[0],
          pendingCancelApproval: false,
          withdrewCancelRequest: true,
          notification,
        });
        return;
      }
    }

    const withinOneWeek = isShiftWithinOneWeek(shift);
    const isPendingJoinRequest =
      getParticipantApprovalStatus(target) === 'pending_admin';

    // Within 1 week (7 days) of the shift date, regular volunteers must submit reason + cover for Admin or Volunteer Lead verification & approval
    if (withinOneWeek && !isLead && isOwner && !isPendingJoinRequest) {
      const cleanReason = typeof reason === 'string' ? reason.trim() : '';
      const cleanCover = typeof coverVolunteer === 'string' ? coverVolunteer.trim() : '';

      if (cleanReason.length < 5 || cleanCover.length < 2) {
        res.status(400).json({
          error:
            'Canceling within 1 week before the shift date requires a clear reason and who will cover your shift so Admin or your Volunteer Lead can verify and approve.',
          code: 'CANCEL_APPROVAL_REQUIRED_7D',
        });
        return;
      }

      const cancelRequest = {
        status: 'pending_approval' as const,
        reason: cleanReason.slice(0, 300),
        coverVolunteer: cleanCover.slice(0, 160),
        requestedAt: new Date().toISOString(),
      };

      scheduleStore[idx] = {
        ...shift,
        participants: shift.participants.map((p) =>
          p.id === target.id ? { ...p, cancelRequest } : p,
        ),
      };

      const notification = recordShiftNotification(
        'cancel_requested',
        scheduleStore[idx],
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
      saveStoreToDisk();

      res.json({
        shift: sanitizeScheduleForViewer([scheduleStore[idx]], user)[0],
        pendingCancelApproval: true,
        notification,
      });
      return;
    }

    scheduleStore[idx] = {
      ...shift,
      participants: shift.participants.filter((p) => p.id !== target.id),
    };
    const notification = recordShiftNotification(
      isOwner ? 'canceled' : 'participant_removed',
      scheduleStore[idx],
      target,
      false,
      {
        summary: isOwner
          ? undefined
          : `${user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead'} (${user.nickname?.trim() || user.fullName}) removed ${target.nickname?.trim() || target.name} from this shift`,
        actor: user,
        targetParticipants: [target],
        targetTab: 'schedule',
        markReadForActor: !isOwner || !isLeadOrAdminRole(user.preferredRole),
      },
    );
    saveStoreToDisk();

    res.json({
      shift: sanitizeScheduleForViewer([scheduleStore[idx]], user)[0],
      pendingCancelApproval: false,
      notification,
    });
  });

  // Update / Reschedule own volunteer shift slot (Enforces 72-Hour Lock for non-leads)
  app.patch('/api/shifts/:shiftId/my-slot', requireAuth, (req: AuthedRequest, res: Response) => {
    const { shiftId } = req.params;
    const user = req.authUser!;
    const {
      role,
      participationMode,
      languages,
      desk,
      targetShiftId,
    } = req.body as {
      role?: VolunteerRole;
      participationMode?: ParticipationMode;
      languages?: SpokenLanguages;
      desk?: RegistrationDeskType;
      targetShiftId?: string;
    };

    const sourceIdx = scheduleStore.findIndex((s) => s.id === shiftId);
    if (sourceIdx === -1) {
      res.status(404).json({ error: 'Shift not found.' });
      return;
    }

    const sourceShift = scheduleStore[sourceIdx];
    const isLead = isLeadOrAdminRole(user.preferredRole);
    if (isShiftWithin72Hours(sourceShift) && !isLead) {
      res.status(403).json({
        error:
          'Locked (< 3 days): Shifts within 72 hours cannot be edited online. Please contact your Volunteer Lead and post in the WhatsApp group.',
        code: 'SHIFT_LOCKED_72H',
      });
      return;
    }

    const userPhoneKey = phoneLookupKey(user.phone);
    const existingSlot = sourceShift.participants.find(
      (p) => p.volunteerId === user.id || phoneLookupKey(p.phone) === userPhoneKey,
    );
    if (!existingSlot) {
      res.status(404).json({ error: 'Your shift registration was not found on this shift.' });
      return;
    }

    const nextRole: VolunteerRole =
      role === 'Volunteer Lead' && isLead
        ? 'Volunteer Lead'
        : role === 'Volunteer' ||
            role === 'Registration/Translation' ||
            role === 'Donation' ||
            role === 'Fundraising'
          ? role
          : existingSlot.role;

    const nextMode: ParticipationMode =
      participationMode === 'onsite' ||
      participationMode === 'online' ||
      participationMode === 'core_team'
        ? participationMode
        : existingSlot.participationMode || 'onsite';

    const nextLanguages: SpokenLanguages =
      languages === 'LA' || languages === 'EN' || languages === 'LA+EN'
        ? languages
        : existingSlot.languages;

    const validDesks: RegistrationDeskType[] = [
      'Registration Desk',
      'Computer Desk',
      'Discharge Desk',
      'Nurses Desk Support',
      'Exam Room Translation',
    ];
    const nextDesk: RegistrationDeskType | undefined = validDesks.includes(
      desk as RegistrationDeskType,
    )
      ? desk
      : existingSlot.desk;

    const updatedSlot: ShiftParticipant = {
      ...existingSlot,
      role: nextRole,
      participationMode: nextMode,
      languages: nextLanguages,
      desk: nextDesk,
    };

    // Optional reschedule to another open shift
    if (
      typeof targetShiftId === 'string' &&
      targetShiftId.trim() &&
      targetShiftId.trim() !== sourceShift.id
    ) {
      if (isShiftWithinOneWeek(sourceShift) && !isLead) {
        res.status(403).json({
          error:
            'Shifts within 1 week cannot be moved directly. Please submit a cancellation request with a reason and covering volunteer for Admin / Volunteer Lead approval.',
          code: 'CANCEL_APPROVAL_REQUIRED_7D',
        });
        return;
      }
      const targetIdx = scheduleStore.findIndex((s) => s.id === targetShiftId.trim());
      if (targetIdx === -1) {
        res.status(404).json({ error: 'Selected destination shift not found.' });
        return;
      }

      const targetShift = scheduleStore[targetIdx];
      if (isShiftWithin72Hours(targetShift) && !isLead) {
        res.status(403).json({
          error: 'Cannot move into a shift that starts within 72 hours.',
          code: 'SHIFT_LOCKED_72H',
        });
        return;
      }

      const alreadyInTarget = targetShift.participants.some(
        (p) => p.volunteerId === user.id || phoneLookupKey(p.phone) === userPhoneKey,
      );
      if (alreadyInTarget) {
        res.status(409).json({ error: 'You are already signed up for the selected shift.' });
        return;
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
        id: `${targetShift.id}-p-${crypto.randomUUID().slice(0, 8)}`,
        desk:
          targetShift.category === 'registration'
            ? nextDesk || targetShift.deskType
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

      scheduleStore[sourceIdx] = nextSourceShift;
      scheduleStore[targetIdx] = nextTargetShift;
      recordShiftNotification('canceled', nextSourceShift, existingSlot, false, {
        actor: user,
        targetParticipants: [existingSlot],
        targetTab: 'schedule',
        markReadForActor: !isLeadOrAdminRole(user.preferredRole),
      });
      recordShiftNotification(
        'joined',
        nextTargetShift,
        movedSlot,
        pendingOnTarget,
        {
          actor: user,
          targetParticipants: [movedSlot],
          targetTab: 'schedule',
          markReadForActor: !isLeadOrAdminRole(user.preferredRole),
        },
      );
      saveStoreToDisk();

      res.json({
        moved: true,
        pendingAdminApproval: pendingOnTarget,
        sourceShift: sanitizeScheduleForViewer([nextSourceShift], user)[0],
        shift: sanitizeScheduleForViewer([nextTargetShift], user)[0],
      });
      return;
    }

    const updatedShift: ShiftSlot = {
      ...sourceShift,
      deskType: sourceShift.deskType,
      participants: sourceShift.participants.map((p) =>
        p.id === existingSlot.id ? updatedSlot : p,
      ),
    };
    scheduleStore[sourceIdx] = updatedShift;
    recordShiftNotification(
      'participant_updated',
      updatedShift,
      updatedSlot,
      false,
      {
        summary: `${user.nickname?.trim() || user.fullName} updated their shift role/mode (${updatedSlot.role}, ${updatedSlot.participationMode || 'onsite'})`,
        actor: user,
        targetParticipants: [updatedSlot],
        targetTab: 'schedule',
        markReadForActor: !isLeadOrAdminRole(user.preferredRole),
      },
    );
    saveStoreToDisk();

    res.json({
      moved: false,
      pendingAdminApproval:
        getParticipantApprovalStatus(updatedSlot) === 'pending_admin',
      shift: sanitizeScheduleForViewer([updatedShift], user)[0],
    });
  });

  // Update shift status (Pending / Complete / Not show up)
  app.patch('/api/shifts/:shiftId/status', requireLeadOrAdmin, (req: AuthedRequest, res: Response) => {
    const { shiftId } = req.params;
    const user = req.authUser!;
    const { status, participantId } = req.body as {
      status?: ShiftStatus;
      participantId?: string;
    };

    if (status !== 'Pending' && status !== 'Complete' && status !== 'Not show up') {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    const idx = scheduleStore.findIndex((s) => s.id === shiftId);
    if (idx === -1) {
      res.status(404).json({ error: 'Shift not found.' });
      return;
    }

    const shift = scheduleStore[idx];
    if (participantId) {
      scheduleStore[idx] = {
        ...shift,
        participants: shift.participants.map((p) =>
          p.id === participantId ? { ...p, status } : p,
        ),
      };
    } else {
      scheduleStore[idx] = {
        ...shift,
        status,
        participants: shift.participants.map((p) => ({ ...p, status })),
      };
    }

    const affected = participantId
      ? scheduleStore[idx].participants.filter((p) => p.id === participantId)
      : scheduleStore[idx].participants;
    const actorLabel =
      user.preferredRole === 'Admin' ? 'Admin' : 'Volunteer Lead';
    recordCustomNotification({
      action: 'shift_status_changed',
      shift: scheduleStore[idx],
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

    saveStoreToDisk();

    res.json({
      shift: sanitizeScheduleForViewer([scheduleStore[idx]], user)[0],
    });
  });

  // Add an activity idea to a shift
  app.post('/api/shifts/:shiftId/ideas', (req: AuthedRequest, res: Response) => {
    const { shiftId } = req.params;
    const { text, authorName } = req.body as {
      text?: string;
      authorName?: string;
    };

    if (typeof text !== 'string' || text.trim().length < 2) {
      res.status(400).json({ error: 'Please enter a valid activity idea.' });
      return;
    }

    const idx = scheduleStore.findIndex((s) => s.id === shiftId);
    if (idx === -1) {
      res.status(404).json({ error: 'Shift not found.' });
      return;
    }

    const idea = {
      id: `idea-${crypto.randomUUID().slice(0, 8)}`,
      text: text.trim().slice(0, 240),
      authorName:
        (req.authUser
          ? req.authUser.nickname?.trim() || req.authUser.fullName
          : '') ||
        (typeof authorName === 'string' && authorName.trim()
          ? authorName.trim().slice(0, 60)
          : 'Volunteer'),
      createdAt: new Date().toISOString(),
    };

    scheduleStore[idx] = {
      ...scheduleStore[idx],
      activityIdeas: [...scheduleStore[idx].activityIdeas, idea],
    };

    recordCustomNotification({
      action: 'idea_added',
      shift: scheduleStore[idx],
      volunteerName: idea.authorName,
      volunteerPhone: req.authUser?.phone,
      volunteerRole: req.authUser?.preferredRole,
      summary: `${idea.authorName} added an activity idea: "${idea.text}"`,
      actor: req.authUser,
      targetParticipants: scheduleStore[idx].participants,
      targetTab: 'schedule',
      markReadForActor: Boolean(req.authUser),
    });

    saveStoreToDisk();

    res.status(201).json({
      shift: sanitizeScheduleForViewer([scheduleStore[idx]], req.authUser)[0],
    });
  });

  // Notifications for signed-in users (Admin, Volunteer Leads, and updates related to the logged-in user)
  app.get(
    '/api/notifications',
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      res.json(getNotificationsForViewer(req.authUser!));
    },
  );

  app.post(
    '/api/notifications/read',
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const user = req.authUser!;
      const { notificationId } = (req.body || {}) as { notificationId?: string };

      notificationsStore = notificationsStore.map((n) => {
        if (!isUserTargetedByNotification(user, n)) return n;
        if (notificationId && n.id !== notificationId) return n;
        if (n.readByUserIds.includes(user.id)) return n;
        return {
          ...n,
          readByUserIds: [...n.readByUserIds, user.id],
        };
      });
      saveStoreToDisk();
      res.json(getNotificationsForViewer(user));
    },
  );

  function buildSupportSystemInstruction(
    viewer?: StoredUser,
    uiLang?: string,
  ): string {
    const laosNowDate = new Date(Date.now() + 7 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const upcomingShiftsSummary = [...scheduleStore]
      .filter((s) => s.date >= laosNowDate)
      .sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
      )
      .slice(0, 15)
      .map((s) => {
        const cap = getShiftCapacityState(s);
        const remaining = Math.max(0, cap.standardLimit - cap.regularCount);
        return `- ${s.date} (${s.timeRange}, ${s.category}): ${s.activities.join(', ')} | Leads: ${s.leaders.join(', ') || 'TBD'} | Spots: ${cap.regularCount}/${cap.standardLimit} (${cap.needsAdminApproval ? '5/5 filled; 6+ requires Admin approval' : `${remaining} open`})`;
      })
      .join('\n');

    const guidelinesText = guidelinesStore
      .map(
        (sec) =>
          `### ${sec.titleEn} / ${sec.titleLo}\n${sec.items
            .map((it) => `- EN: ${it.en} | LO: ${it.lo}`)
            .join('\n')}`,
      )
      .join('\n\n');

    const activeBriefs =
      directoryStore.registrationBriefs &&
      directoryStore.registrationBriefs.length > 0
        ? directoryStore.registrationBriefs
        : REGISTRATION_TASK_BRIEFS;
    const briefsText = activeBriefs.map(
      (b) =>
        `- **${b.roleEn} (${b.roleLo})** [${b.languageNeed}]: ${b.summaryEn} (${b.summaryLo})\n  Responsibilities: ${b.responsibilitiesEn.join('; ')}`,
    ).join('\n');

    const leadersText = directoryStore.leaders
      .map((l) => `- ${l.name} (${l.roleTitleEn}, ${l.languages}): ${l.phone}`)
      .join('\n');

    const whatsappGuidance = viewer
      ? `The user IS signed in (${viewer.fullName}, role: ${viewer.preferredRole}). They can open the Volunteer WhatsApp Group link or scan the QR code right above in the Support tab (${directoryStore.whatsappInviteUrl}).`
      : 'The user is NOT signed in yet. Remind them to sign in or register on the "Registration / Apply" tab so they can claim shifts, view the WhatsApp group invite button & QR code in Support, and track notifications and certificates.';

    return [
      'You are the helpful, warm bilingual Volunteer Help & Support Assistant for **Bridge the Gap (BtG) in Laos at Mahosot Hospital**.',
      `Current Laos date (UTC+7): ${laosNowDate}. UI language setting: ${uiLang === 'lo' ? 'Lao (ລາວ)' : 'English'}.`,
      '',
      '## Project Overview',
      '- Mission: Supporting Dutch volunteer medical teams and Lao patients (children with cleft lip and cleft palate) at Mahosot Hospital, Vientiane, Laos.',
      '- Location: Mahosot Hospital, New Building, 4th Floor, Zone A — Department of Surgery (Room 9 / Room 10 toy & mat storage near nurse reception).',
      '- Main Surgical Mission Window: January 9–29, 2027 (plus pre-mission prep and online/donation support).',
      '- Official Facebook Page: https://www.facebook.com/bridgethegapinlaos',
      '- Arrival Rule: Volunteers MUST arrive at least 15 minutes before their shift starts.',
      '',
      '## Volunteering & Scheduling Rules',
      '- Shift capacity: At least 5 regular volunteer spots per shift. Requesting a 6th+ spot requires Admin approval from Mailo. Volunteer Leads and BTG Core Team have unlimited spots.',
      '- Cancellation & 1-Week Approval Policy: Within 1 week (7 days) of a shift date (and especially within 72 hours), volunteers cannot self-cancel directly — they must submit a cancellation request with a valid reason AND who will cover their shift so Admin or their Volunteer Leader can verify coverage and approve it, ensuring the children’s activity always runs.',
      '- Participation modes: On-Site (Mahosot Hospital) and Online Volunteer (remote support, social media, fundraising, translation/coordination).',
      '- End-of-Project Certificates: 2-page official English certificate unlocked after completing at least 1 shift/contribution AND verification by Admin or Team Lead.',
      '- Notifications: Signed-in volunteers see a notification bell next to their name for updates from Admin, Volunteer Leads, and changes related to their shifts/certificates.',
      '',
      '## Volunteer Guidelines & Checklists',
      guidelinesText,
      '',
      '## Registration Day Task Briefs (also in Volunteer Guidelines)',
      briefsText,
      '',
      '## Support Directory & Hospital Contact',
      `- Hospital Desk (${directoryStore.hospitalContact.nameEn} / ${directoryStore.hospitalContact.nameLo}): ${directoryStore.hospitalContact.phone}`,
      leadersText,
      '',
      '## Upcoming Shifts Snapshot',
      upcomingShiftsSummary || '- No upcoming shifts currently scheduled.',
      '',
      '## User Auth Context',
      whatsappGuidance,
      '',
      '## Response Instructions',
      '- Answer clearly, accurately, and concisely using bullet points when helpful.',
      '- Reply in Lao (ພາສາລາວ) if the user writes in Lao, or if they ask in neutral short phrasing while UI language is Lao; reply in English if the user writes in English.',
      '- Stay strictly grounded in the Bridge the Gap Laos project, volunteering, schedule rules, guidelines, Registration Day tasks, certificates, and support contacts above. Never invent medical advice, fake phone numbers, or unverified dates.',
      '- If someone asks about an emergency shift cancellation within 72 hours, medical issue, or special approval, advise them to contact Mailo (02098007890) or their assigned Shift Lead directly.',
    ].join('\n');
  }

  // Help & Support Chatbot endpoint powered by Gemini
  app.post('/api/support/chat', async (req: AuthedRequest, res: Response) => {
    const { message, history, lang } = (req.body || {}) as {
      message?: string;
      history?: Array<{ role?: string; text?: string }>;
      lang?: string;
    };

    const cleanMessage = typeof message === 'string' ? message.trim() : '';
    if (!cleanMessage) {
      res.status(400).json({ error: 'Please enter a question for the support assistant.' });
      return;
    }
    if (cleanMessage.length > 1500) {
      res.status(400).json({ error: 'Message is too long (maximum 1,500 characters).' });
      return;
    }

    const activeKey = process.env.GEMINI_API_KEY?.trim() || '';
    const client =
      geminiClient ||
      (activeKey
        ? new GoogleGenAI({
            apiKey: activeKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          })
        : null);

    if (!client) {
      res.status(503).json({
        error:
          'Support chatbot is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const sanitizedHistory = Array.isArray(history)
      ? history
          .filter(
            (item) =>
              item &&
              (item.role === 'user' || item.role === 'model') &&
              typeof item.text === 'string' &&
              item.text.trim().length > 0,
          )
          .slice(-12)
          .map((item) => ({
            role: item.role as 'user' | 'model',
            parts: [{ text: item.text!.trim().slice(0, 2000) }],
          }))
      : [];

    try {
      const chat = client.chats.create({
        model: 'gemini-4-hydrogen',
        config: {
          systemInstruction: buildSupportSystemInstruction(req.authUser, lang),
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
        history: sanitizedHistory,
      });

      const response = await chat.sendMessage({ message: cleanMessage });
      const reply = response.text?.trim() || '';
      if (!reply) {
        res.status(502).json({
          error: 'The support assistant returned an empty reply. Please try asking again.',
        });
        return;
      }

      res.json({ reply });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const rawMsg = err instanceof Error ? err.message : String(err);
      console.error('Support chatbot error:', rawMsg);
      if (status === 401 || status === 403 || rawMsg.toLowerCase().includes('api key')) {
        res.status(502).json({
          error:
            'Gemini API key is invalid or restricted. Please verify GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error:
            'Support chatbot is busy right now (rate limit reached). Please wait a moment and try again.',
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to reach the support assistant right now. Please try again in a moment.',
      });
    }
  });

  // Guarantee /api/* routes always respond with JSON (never HTML fallback or default HTML error pages)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (req.path.startsWith('/api/')) {
        console.error(`[API] Unhandled error on ${req.method} ${req.path}:`, err);
        if (!res.headersSent) {
          res.status(500).json({
            error: 'Unexpected server error. Please try again in a moment.',
          });
        }
        return;
      }
      next(err);
    },
  );

  const httpServer = http.createServer(app);

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ...(hmrDisabled ? { ws: false, watch: null } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      }),
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/assets/') || /\.(?:js|mjs|css|map|png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(req.path)) {
        res.status(404).send('Asset not found.');
        return;
      }
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

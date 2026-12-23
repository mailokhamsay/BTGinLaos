import {
  AppsScriptConfig,
  CertificateType,
  CertificateVerificationRecord,
  COMMUNITY_CHAT_PAGE_SIZE,
  CommunityChatMessage,
  DuplicateCheckResult,
  LeaderContact,
  ParticipationMode,
  PeerProfileTarget,
  PublicPeerProfile,
  RegistrationDeskType,
  ShiftCategory,
  ShiftNotification,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  TimePeriod,
  UILanguage,
  VolunteerRole,
  VolunteerLeadGrant,
  VolunteerUser,
} from '../types/volunteer.ts';
import { type GuidelineSection, type TaskBrief } from '../data/guidelinesData.ts';
import { staticBackend } from './staticBackend.ts';
import { auth, getLastFirebaseGoogleAccessToken, isFirebaseReady } from '../firebase.ts';
import {
  adminUpdateCloudUserRole,
  checkCloudVolunteerPhoneExists,
  CloudAuthError,
  createCloudCommunityChatMessage,
  deleteAllCloudUsers,
  deleteCloudCommunityChatMessage,
  deleteCloudLeadGrant,
  deleteCloudShift,
  deleteCloudShiftsBatch,
  deleteCloudUsersCascade,
  enrichShiftsWithAuthorizedContacts,
  fetchCloudVolunteerAccountByPhone,
  fetchLatestCloudCommunityChat,
  fetchLiveCloudSnapshot,
  findCloudActiveDuplicateAccounts,
  getCachedCloudShifts,
  type CloudChatCursor,
  hasLiveCloudSchedule,
  joinCloudShiftParticipant,
  listCloudVolunteerAccounts,
  publishAllStateToCloud,
  publishShiftsBatchToCloud,
  reconcileCloudPublicLeadersFromAccounts,
  registerCloudVolunteerAccount,
  saveCloudCertificateRecord,
  saveCloudDirectory,
  saveCloudGuidelines,
  saveCloudLeadGrant,
  setActiveCloudActorPhone,
  syncCloudPublicLeaderForUser,
  syncVolunteerProfileToCloud,
  upsertCloudShift,
  upsertCloudVolunteerAccount,
  verifyAndMergeCloudVolunteerAccount,
  verifyCloudLeadGrant,
  verifyCloudVolunteerLogin,
} from './firestoreSyncService.ts';
import { emitLocalRealtimeSync } from '../utils/realtimeSync.ts';
import {
  hashPasswordPortable,
  normalizePhoneDisplay,
  normalizePhoneKey,
} from '../utils/phoneAuth.ts';

/**
 * ============================================================================
 * GOOGLE SHEETS BACKEND SCHEMA (Google Apps Script Web App Integration)
 * ============================================================================
 * Expected Google Sheet Tab Names & Column Headers:
 *
 * 1. Tab: `Volunteers`
 *    Headers: [VolunteerID, FullName, Phone, Email, Languages, PreferredRole, CreatedAt]
 *
 * 2. Tab: `Schedule`
 *    Headers: [ShiftID, Date (ວ.ດ.ປ), Time (ເວລາ), Activity(ies) (ໜ້າວຽກ),
 *              Can Speak? (ເວົ້າໄດ້), Your Role (ຄວາມຮັບຜິດຊອບ),
 *              VolunteerName, Phone, Email, Status, Capacity, ActivityIdeas]
 *
 * 3. Tab: `Registration_Day`
 *    Headers: [ShiftID, Date (ວ.ດ.ປ), Time (ເວລາ), DeskRole,
 *              Can Speak? (ເວົ້າໄດ້), Your Role (ຄວາມຮັບຜິດຊອບ),
 *              VolunteerName, Phone, Email, Status, Capacity]
 * ============================================================================
 */

export const APPS_SCRIPT_TEMPLATE = `// Paste into Extensions > Apps Script in your BtG Mahosot Google Sheet
const TABS = {
  VOLUNTEERS: 'Volunteers',
  SCHEDULE: 'Schedule',
  REGISTRATION_DAY: 'Registration_Day',
};

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'getSchedule';
  if (action === 'getSchedule') {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const scheduleSheet = ss.getSheetByName(TABS.SCHEDULE);
    const regSheet = ss.getSheetByName(TABS.REGISTRATION_DAY);
    return jsonResponse({
      ok: true,
      scheduleRows: scheduleSheet ? scheduleSheet.getDataRange().getValues() : [],
      registrationRows: regSheet ? regSheet.getDataRange().getValues() : [],
    });
  }
  return jsonResponse({ ok: false, error: 'Unknown GET action' });
}

function doPost(e) {
  const payload = JSON.parse(e.postData.contents || '{}');
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (payload.action === 'registerVolunteer') {
    const sheet = ss.getSheetByName(TABS.VOLUNTEERS);
    sheet.appendRow([
      payload.id, payload.fullName, payload.phone,
      payload.email || '', payload.languages, payload.preferredRole, new Date().toISOString()
    ]);
    return jsonResponse({ ok: true });
  }

  if (payload.action === 'updateVolunteerRole') {
    const sheet = ss.getSheetByName(TABS.VOLUNTEERS);
    if (sheet) {
      const rows = sheet.getDataRange().getValues();
      const targetPhone = String(payload.phone || '').replace(/\\D/g, '').replace(/^85620/, '020');
      const targetEmail = String(payload.email || '').trim().toLowerCase();
      for (let i = 1; i < rows.length; i++) {
        const rowId = String(rows[i][0] || '').trim();
        const rowPhone = String(rows[i][2] || '').replace(/\\D/g, '').replace(/^85620/, '020');
        const rowEmail = String(rows[i][3] || '').trim().toLowerCase();
        if (
          (payload.id && rowId === payload.id) ||
          (targetPhone.length >= 7 && rowPhone === targetPhone) ||
          (targetEmail && rowEmail === targetEmail)
        ) {
          sheet.getRange(i + 1, 6).setValue(payload.preferredRole || 'Volunteer');
        }
      }
    }
    return jsonResponse({ ok: true });
  }

  if (payload.action === 'deleteVolunteer' || payload.action === 'deleteAllVolunteers') {
    const sheet = ss.getSheetByName(TABS.VOLUNTEERS);
    if (sheet) {
      const rows = sheet.getDataRange().getValues();
      const targetPhone = String(payload.phone || '').replace(/\\D/g, '').replace(/^85620/, '020');
      const targetEmail = String(payload.email || '').trim().toLowerCase();
      for (let i = rows.length - 1; i >= 1; i--) {
        const rowId = String(rows[i][0] || '').trim();
        const rowPhone = String(rows[i][2] || '').replace(/\\D/g, '').replace(/^85620/, '020');
        const rowEmail = String(rows[i][3] || '').trim().toLowerCase();
        if (rowEmail === 'mailokhamsay@gmail.com' || rowPhone === '02098007890') continue;
        const shouldDelete =
          payload.action === 'deleteAllVolunteers' ||
          (payload.id && rowId === payload.id) ||
          (targetPhone.length >= 7 && rowPhone === targetPhone) ||
          (targetEmail && rowEmail === targetEmail);
        if (shouldDelete) {
          sheet.deleteRow(i + 1);
        }
      }
    }
    return jsonResponse({ ok: true });
  }

  if (payload.action === 'bookShift' || payload.action === 'updateShiftStatus' || payload.action === 'addActivityIdea') {
    const targetTab = payload.category === 'registration' ? TABS.REGISTRATION_DAY : TABS.SCHEDULE;
    const sheet = ss.getSheetByName(targetTab);
    sheet.appendRow([
      payload.shiftId, payload.date, payload.timeRange, payload.activities,
      payload.languages || '', payload.role || '', payload.volunteerName || '',
      payload.phone || '', payload.email || '', payload.status || 'Pending', payload.idea || ''
    ]);
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ ok: false, error: 'Unknown POST action' });
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}`;

const CONFIG_STORAGE_KEY = 'btg_mahosot_sheets_config';

export function loadAppsScriptConfig(): AppsScriptConfig {
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppsScriptConfig>;
      return {
        webAppUrl: parsed.webAppUrl || '',
        spreadsheetId: parsed.spreadsheetId || '',
        sheetMode: parsed.sheetMode || 'preview',
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    webAppUrl: '',
    spreadsheetId: '',
    sheetMode: 'preview',
  };
}

export function saveAppsScriptConfig(config: AppsScriptConfig): void {
  try {
    window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

// In-memory auth session token (never stored in localStorage/sessionStorage for live backend mode)
let memorySessionToken: string | null = null;
let staticModeDetected = false;
let backendVerifiedLive = false;

export function isStaticHostMode(): boolean {
  return staticModeDetected;
}

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

function authHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }
  return headers;
}

const inFlightBookShiftRequests = new Map<
  string,
  Promise<{ shift: ShiftSlot; pendingAdminApproval: boolean }>
>();

type BackendResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'no_backend' };

class BackendApiError extends Error {
  code?: string;
  needsLeadSetup?: boolean;
  status?: number;
  isConnectionError?: boolean;

  constructor(
    message: string,
    options?: {
      code?: string;
      needsLeadSetup?: boolean;
      status?: number;
      isConnectionError?: boolean;
    },
  ) {
    super(message);
    this.code = options?.code;
    this.needsLeadSetup = options?.needsLeadSetup;
    this.status = options?.status;
    this.isConnectionError = options?.isConnectionError;
  }
}

const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function tryBackendJson<T>(
  url: string,
  init?: RequestInit,
  fallbackError = 'Request failed',
): Promise<BackendResult<T>> {
  if (staticModeDetected) {
    return { kind: 'no_backend' };
  }

  const method = (init?.method || 'GET').toUpperCase();
  const isReadOnlyGet = method === 'GET' || method === 'HEAD';
  const retryDelays = isReadOnlyGet ? [600, 1200, 2000] : [900];
  let attempt = 0;

  let res!: Response;
  while (true) {
    try {
      res = await fetch(url, {
        cache: 'no-store',
        ...init,
      });
    } catch (err) {
      if (isReadOnlyGet && attempt < retryDelays.length) {
        await waitMs(retryDelays[attempt]);
        attempt += 1;
        continue;
      }
      if (backendVerifiedLive) {
        console.warn(`[API] Network error calling ${url}:`, err);
        if (isReadOnlyGet) {
          return { kind: 'no_backend' };
        }
        throw new BackendApiError(
          'Cannot reach the server right now. Please check your internet connection and try again.',
          { isConnectionError: true },
        );
      }
      // Probe /api/health once before deciding whether this is a static host (e.g. GitHub Pages)
      try {
        const health = await fetch('/api/health', { cache: 'no-store' });
        const healthCt = (health.headers.get('content-type') || '').toLowerCase();
        if (health.ok && healthCt.includes('application/json')) {
          backendVerifiedLive = true;
          console.warn(`[API] Transient request failure on ${url}:`, err);
          if (isReadOnlyGet) {
            return { kind: 'no_backend' };
          }
          throw new BackendApiError(
            'Unable to connect to the server. Please check your internet connection and try again.',
            { isConnectionError: true },
          );
        }
      } catch (healthErr) {
        if (healthErr instanceof BackendApiError) throw healthErr;
      }
      staticModeDetected = true;
      return { kind: 'no_backend' };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      // Retry transient 502/503/504 reverse-proxy / server-restart responses before failing
      if (
        TRANSIENT_GATEWAY_STATUSES.has(res.status) &&
        attempt < retryDelays.length
      ) {
        await waitMs(retryDelays[attempt]);
        attempt += 1;
        continue;
      }

      // Only treat clean 404/405 HTML responses on an unverified host as a static host (GitHub Pages).
      // Never latch static mode on 5xx proxy/restart errors!
      if (!backendVerifiedLive && (res.status === 404 || res.status === 405)) {
        staticModeDetected = true;
        return { kind: 'no_backend' };
      }

      if (TRANSIENT_GATEWAY_STATUSES.has(res.status) && isReadOnlyGet) {
        // Gracefully fall back to cached/cloud data without latching staticModeDetected
        // so the next sync immediately reconnects when Express finishes restarting.
        console.warn(
          `[API] Temporary gateway response (${res.status}) from ${url}; using cached/cloud fallback until server reconnects.`,
        );
        return { kind: 'no_backend' };
      }

      console.error(
        `[API] Non-JSON response (${res.status} ${res.statusText}) from ${url}`,
      );
      throw new BackendApiError(
        res.status >= 500
          ? 'Server is temporarily restarting. Please try again in a moment.'
          : fallbackError,
        { status: res.status, isConnectionError: res.status >= 500 },
      );
    }

    break;
  }

  backendVerifiedLive = true;

  let parsed: Record<string, unknown> = {};
  try {
    const rawText = await res.text();
    parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch (parseErr) {
    console.error(`[API] Failed to parse JSON from ${url}:`, parseErr);
    throw new BackendApiError(fallbackError, {
      status: res.status,
      isConnectionError: true,
    });
  }

  if (!res.ok) {
    throw new BackendApiError(
      typeof parsed.error === 'string' ? parsed.error : fallbackError,
      {
        code: typeof parsed.code === 'string' ? parsed.code : undefined,
        needsLeadSetup: Boolean(parsed.needsLeadSetup),
        status: res.status,
        isConnectionError: res.status >= 500,
      },
    );
  }

  return { kind: 'ok', data: parsed as T };
}

async function callAppsScriptPost(
  webAppUrl: string,
  payload: Record<string, unknown>,
): Promise<unknown> {
  if (!webAppUrl || !webAppUrl.startsWith('https://')) {
    return null;
  }
  const res = await fetch(webAppUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Apps Script request failed (${res.status})`);
  }
  return res.json().catch(() => ({ ok: true }));
}

export interface SupportDirectoryState {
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

export const apiService = {
  async getLeadStatus(): Promise<{
    leadCodeConfigured: boolean;
    hasEnvLeadCode: boolean;
    adminEmail: string;
  }> {
    const res = await tryBackendJson<{
      leadCodeConfigured: boolean;
      hasEnvLeadCode: boolean;
      adminEmail: string;
    }>('/api/auth/lead-status', undefined, 'Failed to check lead setup status');
    if (res.kind === 'ok') return res.data;
    return staticBackend.getLeadStatus();
  },

  async getCurrentSession(): Promise<VolunteerUser | null> {
    try {
      const res = await tryBackendJson<{ user?: VolunteerUser }>(
        '/api/auth/me',
        {
          headers: authHeaders(),
          credentials: 'include',
        },
        'Authentication required',
      );
      if (res.kind === 'ok') {
        const me = res.data.user ?? null;
        if (!me) {
          setMemorySessionToken(null);
          setActiveCloudActorPhone(null);
          staticBackend.logoutSession();
          return null;
        }
        setActiveCloudActorPhone(me.phone || null);
        staticBackend.syncUserRoleInLocalCache(me);
        return me;
      }
      const localMe = staticBackend.getCurrentSession(memorySessionToken);
      if (localMe && isFirebaseReady() && localMe.phone) {
        const cloudCheck = await fetchCloudVolunteerAccountByPhone(localMe.phone);
        if (cloudCheck.reachable) {
          if (!cloudCheck.exists && !localMe.googleAuthVerified) {
            // Account was permanently deleted by an Admin — purge local session immediately
            setMemorySessionToken(null);
            setActiveCloudActorPhone(null);
            staticBackend.logoutSession();
            staticBackend.purgeDeletedUsersFromLocalCache([localMe]);
            return null;
          }
          if (cloudCheck.exists && cloudCheck.user) {
            const refreshed: VolunteerUser = {
              ...localMe,
              ...cloudCheck.user,
              googleAuthVerified: localMe.googleAuthVerified,
            };
            staticBackend.syncUserRoleInLocalCache(refreshed);
            setActiveCloudActorPhone(refreshed.phone || null);
            return refreshed;
          }
        }
      }
      setActiveCloudActorPhone(localMe?.phone || null);
      return localMe;
    } catch (err) {
      if (err instanceof BackendApiError && err.status === 401) {
        // Server confirmed session is no longer valid (e.g., user was deleted or logged out)
        setMemorySessionToken(null);
        setActiveCloudActorPhone(null);
        staticBackend.logoutSession();
      }
      return null;
    }
  },

  async logoutSession(): Promise<void> {
    setMemorySessionToken(null);
    setActiveCloudActorPhone(null);
    staticBackend.logoutSession();
    if (!staticModeDetected) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      }).catch(() => undefined);
    }
  },

  async exchangeGoogleSession(
    googleAccessToken?: string,
  ): Promise<{
    token: string;
    user: VolunteerUser;
    directory?: SupportDirectoryState;
  }> {
    const resolvedAccessToken =
      googleAccessToken || getLastFirebaseGoogleAccessToken() || undefined;
    if (resolvedAccessToken) {
      const res = await tryBackendJson<{
        token: string;
        user: VolunteerUser;
        directory?: SupportDirectoryState;
      }>(
        '/api/auth/google-session',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ googleAccessToken: resolvedAccessToken }),
        },
        'Google session exchange failed',
      );
      if (res.kind === 'ok') {
        setMemorySessionToken(res.data.token);
        setActiveCloudActorPhone(res.data.user?.phone || null);
        void syncVolunteerProfileToCloud(res.data.user).catch(() => undefined);
        emitLocalRealtimeSync('directory');
        return res.data;
      }
    }

    const fbUser = auth?.currentUser;
    if (!fbUser) {
      throw new Error(
        'Please complete Google Sign-In to connect your live account.',
      );
    }
    const localSession = staticBackend.signInWithGoogleUser({
      uid: fbUser.uid,
      email: fbUser.email,
      displayName: fbUser.displayName,
      emailVerified: fbUser.emailVerified,
    });
    setMemorySessionToken(localSession.token);
    setActiveCloudActorPhone(localSession.user?.phone || null);
    void syncVolunteerProfileToCloud(localSession.user).catch(() => undefined);
    emitLocalRealtimeSync('directory');
    return localSession;
  },

  async claimLeadCode(
    accessCode: string,
  ): Promise<{
    ok: boolean;
    user?: VolunteerUser;
    directory?: SupportDirectoryState;
  }> {
    const res = await tryBackendJson<{
      ok: boolean;
      user?: VolunteerUser;
      directory?: SupportDirectoryState;
    }>(
      '/api/auth/claim-lead-code',
      {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ accessCode }),
      },
      'Failed to claim coordinator code',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : await staticBackend.claimLeadCode(accessCode, memorySessionToken);
    emitLocalRealtimeSync('users');
    emitLocalRealtimeSync('directory');
    if (isFirebaseReady() && result.user) {
      void syncCloudPublicLeaderForUser(result.user).catch(() => undefined);
    }
    return result;
  },

  async getSchedule(appsScriptUrl?: string): Promise<{
    shifts: ShiftSlot[];
    directory?: SupportDirectoryState;
    guidelines?: GuidelineSection[];
    certificateRecords?: CertificateVerificationRecord[];
    appsScriptConnected?: boolean;
    appsScriptRowCount?: number;
  }> {
    const res = await tryBackendJson<{
      shifts: ShiftSlot[];
      directory?: SupportDirectoryState;
      guidelines?: GuidelineSection[];
      certificateRecords?: CertificateVerificationRecord[];
    }>(
      '/api/schedule',
      { headers: authHeaders(), credentials: 'include' },
      'Failed to load schedule',
    );

    let shifts: ShiftSlot[];
    let directory: SupportDirectoryState | undefined;
    let guidelines: GuidelineSection[] | undefined;
    let certificateRecords: CertificateVerificationRecord[] | undefined;

    if (res.kind === 'ok') {
      // Live Express backend is authoritative — never overwrite with stale Firestore snapshots
      shifts = (res.data.shifts || []) as ShiftSlot[];
      directory = res.data.directory as SupportDirectoryState | undefined;
      guidelines = res.data.guidelines as GuidelineSection[] | undefined;
      certificateRecords = res.data.certificateRecords as
        | CertificateVerificationRecord[]
        | undefined;
    } else {
      // Static-host fallback mode (e.g., GitHub Pages): combine Firestore cloud + staticBackend
      const cloudSnap = await fetchLiveCloudSnapshot().catch(() => null);
      if (cloudSnap) {
        staticBackend.hydrateFromCloud({
          shifts: cloudSnap.hasCloudShifts ? cloudSnap.shifts : undefined,
          guidelines: cloudSnap.guidelines,
          directory: cloudSnap.directory,
          certificateRecords: cloudSnap.certificateRecords,
        });
      }
      const fallbackData = staticBackend.getSchedule(memorySessionToken);
      const rawShifts = cloudSnap?.hasCloudShifts
        ? cloudSnap.shifts
        : (fallbackData.shifts as ShiftSlot[]);
      const activeViewer = staticBackend.getCurrentSession(memorySessionToken);
      shifts = activeViewer
        ? await enrichShiftsWithAuthorizedContacts(rawShifts, activeViewer)
        : rawShifts;
      directory =
        cloudSnap?.directory ||
        (fallbackData.directory as SupportDirectoryState | undefined);
      guidelines =
        cloudSnap?.guidelines ||
        (fallbackData.guidelines as GuidelineSection[] | undefined);
      certificateRecords =
        cloudSnap?.certificateRecords && cloudSnap.certificateRecords.length > 0
          ? cloudSnap.certificateRecords
          : (fallbackData.certificateRecords as
              | CertificateVerificationRecord[]
              | undefined);
    }

    let appsScriptConnected = false;
    let appsScriptRowCount = 0;
    if (appsScriptUrl && appsScriptUrl.startsWith('https://')) {
      try {
        const url = new URL(appsScriptUrl);
        url.searchParams.set('action', 'getSchedule');
        const gsRes = await fetch(url.toString());
        if (gsRes.ok) {
          const gsData = (await gsRes.json()) as {
            scheduleRows?: unknown[][];
            registrationRows?: unknown[][];
          };
          appsScriptConnected = true;
          appsScriptRowCount =
            (gsData.scheduleRows?.length || 0) +
            (gsData.registrationRows?.length || 0);
        }
      } catch {
        // Ignore Apps Script CORS/network errors during initial load
      }
    }

    return {
      shifts,
      directory,
      guidelines,
      certificateRecords,
      appsScriptConnected,
      appsScriptRowCount,
    };
  },

  async publishLiveCloudData(params: {
    shifts: ShiftSlot[];
    guidelines?: GuidelineSection[];
    directory?: SupportDirectoryState;
    certificateRecords?: CertificateVerificationRecord[];
  }): Promise<boolean> {
    return publishAllStateToCloud(params);
  },

  async checkDuplicateVolunteer(input: {
    fullName?: string;
    nickname?: string;
    phone?: string;
    email?: string;
    excludeUserId?: string;
  }): Promise<DuplicateCheckResult> {
    const res = await tryBackendJson<DuplicateCheckResult>(
      '/api/auth/check-duplicates',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(input),
      },
      'Failed to check duplicate volunteers',
    );
    if (res.kind === 'ok') return res.data;

    // Static / GitHub Pages mode: NEVER trust stale localStorage snapshots for
    // 1 Person = 1 Profile duplicate checks when Cloud Firestore is configured.
    // Query active non-deleted cloud accounts directly from Firestore server.
    if (isFirebaseReady()) {
      const cloudRes = await findCloudActiveDuplicateAccounts({
        phone: input.phone,
        email: input.email,
        excludeUserId: input.excludeUserId,
      });
      if (cloudRes.reachable) {
        if (cloudRes.accounts.length === 0) {
          // Confirmed not active in cloud — purge any stale local cache entry for this phone/email
          if (cloudRes.checkedPhone || cloudRes.checkedEmail) {
            staticBackend.purgeDeletedUsersFromLocalCache([
              {
                phone: cloudRes.checkedPhone ? input.phone : undefined,
                email: cloudRes.checkedEmail ? input.email : undefined,
              },
            ]);
          }
          return { hasMatches: false, matches: [] };
        }

        const currentViewer = staticBackend.getCurrentSession(memorySessionToken);
        const viewerIsPrivileged = Boolean(
          currentViewer &&
            (currentViewer.preferredRole === 'Admin' ||
              currentViewer.preferredRole === 'Volunteer Lead'),
        );
        const liveShifts = getCachedCloudShifts() || [];

        const maskPhone = (raw: string): string => {
          const digits = String(raw || '').replace(/\D/g, '');
          if (digits.length < 4) return '••• ••••';
          return `${digits.slice(0, 3)} •••• ${digits.slice(-4)}`;
        };
        const maskEmail = (raw?: string): string | undefined => {
          const clean = String(raw || '').trim();
          const atIdx = clean.indexOf('@');
          if (atIdx <= 0) return undefined;
          const local = clean.slice(0, atIdx);
          const domain = clean.slice(atIdx + 1);
          return `${local.slice(0, 1)}***@${domain}`;
        };

        const matches = cloudRes.accounts.map(({ user, accountKey, reasons }) => {
          const years = new Set<number>();
          let totalShifts = 0;
          const uPhoneKey = normalizePhoneKey(user.phone || '');
          const uNameLower = (user.fullName || '').trim().toLowerCase();
          for (const s of liveShifts) {
            const matchedShift = s.participants.some((p) => {
              if (p.volunteerId && p.volunteerId === user.id) return true;
              if (p.accountKey && p.accountKey === accountKey) return true;
              if (
                uPhoneKey.length >= 7 &&
                p.phone &&
                !p.phone.includes('•') &&
                !p.phone.includes('*') &&
                normalizePhoneKey(p.phone) === uPhoneKey
              ) {
                return true;
              }
              if (
                uNameLower &&
                (p.name || '').trim().toLowerCase() === uNameLower
              ) {
                return true;
              }
              return false;
            });
            if (matchedShift) {
              totalShifts += 1;
              const yMatch = String(s.date || '').match(/\b(20\d{2})\b/);
              if (yMatch) years.add(Number(yMatch[1]));
            }
          }

          return {
            source: 'registered_user' as const,
            userId: user.id,
            fullName: user.fullName,
            nickname: user.nickname,
            phoneMasked: maskPhone(user.phone),
            emailMasked: maskEmail(user.email),
            phone: viewerIsPrivileged ? user.phone : undefined,
            email: viewerIsPrivileged ? user.email : undefined,
            languages: user.languages,
            preferredRole: user.preferredRole,
            participationMode: user.participationMode,
            reasons,
            totalShifts,
            cohortYears: Array.from(years).sort((a, b) => a - b),
          };
        });

        matches.sort((a, b) => b.reasons.length - a.reasons.length);
        return {
          hasMatches: matches.length > 0,
          matches: matches.slice(0, 8),
        };
      }
      // If Firestore is temporarily unreachable, never falsely block with stale local cache
      return { hasMatches: false, matches: [] };
    }

    return staticBackend.checkDuplicateVolunteer(input, memorySessionToken);
  },

  async mergeVolunteerProfile(input: {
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
  }): Promise<{
    token?: string;
    user: VolunteerUser;
    directory?: SupportDirectoryState;
    merged: boolean;
    selfSignedIn: boolean;
  }> {
    const res = await tryBackendJson<{
      token?: string;
      user: VolunteerUser;
      directory?: SupportDirectoryState;
      merged: boolean;
      selfSignedIn: boolean;
    }>(
      '/api/auth/merge-profile',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(input),
      },
      'Failed to merge volunteer profile',
    );
    let data: {
      token?: string;
      user: VolunteerUser;
      directory?: SupportDirectoryState;
      merged: boolean;
      selfSignedIn: boolean;
    };

    if (res.kind === 'ok') {
      data = res.data;
    } else if (isFirebaseReady()) {
      // Try cloud-authoritative merge first so active cloud accounts can always be merged on any browser
      const newPasswordHash =
        input.newPassword && input.newPassword.length >= 4
          ? await hashPasswordPortable(input.newPassword)
          : undefined;
      try {
        const cloudMerged = await verifyAndMergeCloudVolunteerAccount({
          targetUserId: input.targetUserId,
          phone: input.phone,
          email: input.email,
          fullName: input.fullName,
          nickname: input.nickname,
          avatarId: input.avatarId,
          languages: input.languages,
          preferredRole: input.preferredRole,
          participationMode: input.participationMode,
          verificationPassword: input.verificationPassword,
          newPasswordHash,
        });
        if (cloudMerged) {
          const hydrated = staticBackend.hydrateCloudSession(
            cloudMerged.user,
            cloudMerged.passwordHash,
          );
          data = {
            token: hydrated.token,
            user: hydrated.user,
            directory: hydrated.directory,
            merged: true,
            selfSignedIn: true,
          };
        } else {
          data = await staticBackend.mergeVolunteerProfile(
            input,
            memorySessionToken,
          );
        }
      } catch (cloudErr) {
        if (cloudErr instanceof CloudAuthError && cloudErr.code === 'permission') {
          throw new BackendApiError(cloudErr.message, { status: 401 });
        }
        data = await staticBackend.mergeVolunteerProfile(
          input,
          memorySessionToken,
        );
      }
    } else {
      data = await staticBackend.mergeVolunteerProfile(input, memorySessionToken);
    }

    if (data.token) {
      setMemorySessionToken(data.token);
    }
    emitLocalRealtimeSync('users');
    emitLocalRealtimeSync('directory');
    if (isFirebaseReady() && data.user) {
      void upsertCloudVolunteerAccount(data.user).catch(() => undefined);
      void syncCloudPublicLeaderForUser(data.user).catch(() => undefined);
    }
    return data;
  },

  async registerVolunteer(
    input: {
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
    },
    appsScriptUrl?: string,
  ): Promise<{
    token: string;
    user: VolunteerUser;
    directory?: SupportDirectoryState;
  }> {
    const cleanPhone = normalizePhoneDisplay(input.phone);
    const phoneNormalized = normalizePhoneKey(cleanPhone);
    if (
      !input.fullName.trim() ||
      input.fullName.trim().length < 2 ||
      phoneNormalized.length < 7 ||
      input.password.length < 4
    ) {
      throw new BackendApiError(
        'Full name, valid Lao phone/WhatsApp number, and password (min 4 characters) are required.',
      );
    }

    const sanitizedInput = {
      ...input,
      fullName: input.fullName.trim(),
      nickname: input.nickname?.trim() || undefined,
      phone: cleanPhone,
      email: input.email?.trim() || undefined,
      leadAccessCode: input.leadAccessCode?.trim() || undefined,
    };

    // In static host mode (no Express backend), pre-check shared Cloud Firestore before creating the account
    if (staticModeDetected && isFirebaseReady()) {
      const cloudExisting = await checkCloudVolunteerPhoneExists(cleanPhone);
      if (cloudExisting.exists) {
        throw new BackendApiError(
          'An account with this phone number already exists. Please sign in.',
          { status: 409 },
        );
      }
    }

    // Compute strong PBKDF2-SHA256 hash once so browser & server cloud records match identically
    const portablePasswordHash = await hashPasswordPortable(
      sanitizedInput.password,
    );

    const res = await tryBackendJson<{
      token: string;
      user: VolunteerUser;
      directory?: SupportDirectoryState;
    }>(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(sanitizedInput),
      },
      'Registration failed',
    );

    let data: {
      token: string;
      user: VolunteerUser;
      directory?: SupportDirectoryState;
    };

    if (res.kind === 'ok') {
      data = res.data;
      if (!data?.user?.id || !data?.token) {
        console.error('[API] Registration response missing user or session token:', data);
        throw new BackendApiError(
          'Registration did not return a valid saved account. Please try again.',
        );
      }

      // Persist account to shared Firestore cloud database so login works across ALL browsers & devices
      if (isFirebaseReady()) {
        try {
          await registerCloudVolunteerAccount(data.user, portablePasswordHash);
        } catch (cloudErr) {
          if (cloudErr instanceof CloudAuthError) {
            if (cloudErr.code === 'already_exists') {
              // Express already accepted registration (e.g., after an Admin deleted the user without Google Firebase auth).
              // Attempt non-fatal cloud profile sync rather than falsely blocking re-registration.
              console.warn(
                '[API] Cloud doc existed for freshly registered Express user; attempting non-fatal sync:',
                cloudErr.message,
              );
              await upsertCloudVolunteerAccount(
                data.user,
                portablePasswordHash,
              ).catch(() => undefined);
            } else if (
              cloudErr.code === 'permission' &&
              (data.user.preferredRole === 'Admin' ||
                data.user.preferredRole === 'Volunteer Lead')
            ) {
              console.warn(
                '[API] Privileged role cloud mirror deferred until Google Admin session:',
                cloudErr.message,
              );
            } else {
              console.error('[API] Cloud account save failed:', cloudErr);
              throw new BackendApiError(cloudErr.message, {
                isConnectionError: cloudErr.code === 'connection',
              });
            }
          } else {
            console.error('[API] Unexpected cloud save error:', cloudErr);
          }
        }
      }
    } else {
      // Static host mode: pre-check Firestore now that staticModeDetected is true
      if (isFirebaseReady()) {
        const cloudExisting = await checkCloudVolunteerPhoneExists(cleanPhone);
        if (cloudExisting.exists) {
          throw new BackendApiError(
            'An account with this phone number already exists. Please sign in.',
            { status: 409 },
          );
        }
        // Firestore confirmed this phone is NOT registered — clear any stale localStorage record
        // left over from a previous Admin deletion so re-registration succeeds cleanly.
        staticBackend.purgeDeletedUsersFromLocalCache([
          {
            phone: cleanPhone,
            email: sanitizedInput.email,
          },
        ]);
      }
      // Static host mode: Cloud Firestore is the master user database (localStorage only stores active session!)
      let assignedRole: VolunteerRole =
        sanitizedInput.preferredRole === 'Registration/Translation' ||
        sanitizedInput.preferredRole === 'Donation' ||
        sanitizedInput.preferredRole === 'Fundraising'
          ? sanitizedInput.preferredRole
          : 'Volunteer';

      if (sanitizedInput.preferredRole === 'Volunteer Lead') {
        const cloudLeadOk = await verifyCloudLeadGrant(
          sanitizedInput.fullName,
          cleanPhone,
          sanitizedInput.leadAccessCode,
        );
        if (cloudLeadOk) {
          assignedRole = 'Volunteer Lead';
        } else {
          // Fall back to staticBackend validation (throws helpful error if grant doesn't match)
          const staticRes = await staticBackend.registerVolunteer(sanitizedInput);
          assignedRole = staticRes.user.preferredRole;
          if (isFirebaseReady()) {
            await registerCloudVolunteerAccount(
              staticRes.user,
              portablePasswordHash,
            ).catch((err) => {
              if (err instanceof CloudAuthError && err.code === 'connection') {
                throw new BackendApiError(err.message, { isConnectionError: true });
              }
            });
          }
          setMemorySessionToken(staticRes.token);
          emitLocalRealtimeSync('users');
          emitLocalRealtimeSync('directory');
          return staticRes;
        }
      } else if (sanitizedInput.preferredRole === 'Admin') {
        const staticRes = await staticBackend.registerVolunteer(sanitizedInput);
        setMemorySessionToken(staticRes.token);
        emitLocalRealtimeSync('users');
        emitLocalRealtimeSync('directory');
        return staticRes;
      }

      const nowIso = new Date().toISOString();
      const newUser: VolunteerUser = {
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `vol-${crypto.randomUUID().slice(0, 12)}`
            : `vol-${Date.now().toString(36)}`,
        fullName: sanitizedInput.fullName.slice(0, 100),
        nickname: sanitizedInput.nickname?.slice(0, 60),
        phone: cleanPhone,
        email: sanitizedInput.email?.slice(0, 120),
        avatarId: sanitizedInput.avatarId,
        languages:
          sanitizedInput.languages === 'LA+EN' || sanitizedInput.languages === 'EN'
            ? sanitizedInput.languages
            : 'LA',
        preferredRole: assignedRole,
        participationMode:
          sanitizedInput.participationMode === 'online' ||
          sanitizedInput.participationMode === 'core_team'
            ? sanitizedInput.participationMode
            : 'onsite',
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };

      // Write to shared Cloud Firestore FIRST (throws clear connection error if offline!)
      await registerCloudVolunteerAccount(newUser, portablePasswordHash);

      // Remember only the currently logged-in session locally
      data = staticBackend.hydrateCloudSession(newUser, portablePasswordHash);
    }

    setMemorySessionToken(data.token);
    setActiveCloudActorPhone(data.user?.phone || null);
    emitLocalRealtimeSync('users');
    emitLocalRealtimeSync('directory');

    if (appsScriptUrl) {
      void callAppsScriptPost(appsScriptUrl, {
        action: 'registerVolunteer',
        id: data.user.id,
        fullName: data.user.fullName,
        nickname: data.user.nickname || '',
        phone: data.user.phone,
        email: data.user.email || '',
        languages: data.user.languages,
        preferredRole: data.user.preferredRole,
      }).catch((err) => {
        console.error('[AppsScript] Failed to mirror registered volunteer to Google Sheets:', err);
      });
    }

    return data;
  },

  async loginVolunteer(
    input: { phone: string; password: string },
    appsScriptUrl?: string,
  ): Promise<{
    token: string;
    user: VolunteerUser;
    directory?: SupportDirectoryState;
  }> {
    const rawIdentifier = String(input.phone || '').trim();
    const isEmail = rawIdentifier.includes('@');
    const normalizedIdentifier = isEmail
      ? rawIdentifier.toLowerCase()
      : normalizePhoneDisplay(rawIdentifier);

    if (!normalizedIdentifier || !input.password) {
      throw new BackendApiError(
        'Phone number (or email) and password are required.',
        { status: 400 },
      );
    }

    const payload = {
      phone: normalizedIdentifier,
      password: input.password,
    };

    let data: {
      token: string;
      user: VolunteerUser;
      directory?: SupportDirectoryState;
    } | null = null;
    let backendRes: BackendResult<{
      token: string;
      user: VolunteerUser;
      directory?: SupportDirectoryState;
    }> | null = null;
    let backendAuthFailed = false;

    try {
      backendRes = await tryBackendJson<{
        token: string;
        user: VolunteerUser;
        directory?: SupportDirectoryState;
      }>(
        '/api/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload),
        },
        'Invalid phone number or password.',
      );
    } catch (err) {
      if (err instanceof BackendApiError) {
        // Connection/network/5xx errors must NEVER be shown as "Invalid phone number or password."
        if (err.isConnectionError || (err.status && err.status >= 500)) {
          throw err;
        }
        if (err.status === 401 || err.status === 404) {
          backendAuthFailed = true;
        } else {
          throw err;
        }
      } else {
        throw new BackendApiError(
          'Unable to connect to the server to sign in. Please check your internet connection and try again.',
          { isConnectionError: true },
        );
      }
    }

    if (backendRes?.kind === 'ok') {
      data = backendRes.data;
      // Auto-backfill pre-existing server-only accounts into Cloud Firestore so other browsers can sign in too
      if (isFirebaseReady()) {
        void hashPasswordPortable(input.password)
          .then((hash) => upsertCloudVolunteerAccount(data!.user, hash))
          .catch(() => undefined);
      }
    } else if (backendAuthFailed) {
      // User was not found on this container's local disk (or password was changed on another browser).
      // Verify directly against the shared Cloud Firestore database!
      if (!isFirebaseReady()) {
        throw new BackendApiError('Invalid phone number or password.', {
          status: 401,
        });
      }

      const cloudResult = await verifyCloudVolunteerLogin(
        normalizedIdentifier,
        input.password,
      );

      if (cloudResult.status === 'ok') {
        // Hydrate the cloud-verified account into this live Express instance & set its Partitioned session cookie
        const syncRes = await tryBackendJson<{
          token: string;
          user: VolunteerUser;
          directory?: SupportDirectoryState;
        }>(
          '/api/auth/cloud-login',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              ...cloudResult.user,
              password: input.password,
            }),
          },
          'Unable to complete cloud sign-in on server.',
        );
        if (syncRes.kind === 'ok') {
          data = syncRes.data;
        } else {
          data = staticBackend.hydrateCloudSession(cloudResult.user);
        }
      } else {
        throw new BackendApiError('Invalid phone number or password.', {
          status: 401,
        });
      }
    } else {
      // Static host mode (no Express server): ALWAYS verify directly against Cloud Firestore first!
      const cloudResult = await verifyCloudVolunteerLogin(
        normalizedIdentifier,
        input.password,
      );

      if (cloudResult.status === 'ok') {
        const hash = await hashPasswordPortable(input.password);
        data = staticBackend.hydrateCloudSession(cloudResult.user, hash);
      } else if (cloudResult.status === 'invalid_password') {
        throw new BackendApiError('Invalid phone number or password.', {
          status: 401,
        });
      } else {
        // Cloud returned not_found: check legacy local-only account ONLY to auto-migrate it to Cloud Firestore
        try {
          const localLegacy = await staticBackend.loginVolunteer(payload);
          data = localLegacy;
          void hashPasswordPortable(input.password)
            .then((hash) => upsertCloudVolunteerAccount(localLegacy.user, hash))
            .catch(() => undefined);
        } catch {
          throw new BackendApiError('Invalid phone number or password.', {
            status: 401,
          });
        }
      }
    }

    setMemorySessionToken(data.token);
    setActiveCloudActorPhone(data.user?.phone || null);
    emitLocalRealtimeSync('auth');

    if (appsScriptUrl) {
      void callAppsScriptPost(appsScriptUrl, {
        action: 'loginVolunteer',
        phone: data.user.phone,
      }).catch(() => undefined);
    }

    return data;
  },

  async getResetCodeStatus(): Promise<{
    resetCodeConfigured: boolean;
    hasEnvResetCode: boolean;
  }> {
    const res = await tryBackendJson<{
      resetCodeConfigured: boolean;
      hasEnvResetCode: boolean;
    }>(
      '/api/auth/reset-code-status',
      undefined,
      'Failed to check reset code setup status',
    );
    if (res.kind === 'ok') return res.data;
    return staticBackend.getResetCodeStatus();
  },

  async setupVolunteerResetCode(
    resetCode: string,
    leadAccessCode?: string,
  ): Promise<{ ok: boolean; resetCodeConfigured: boolean }> {
    const res = await tryBackendJson<{
      ok: boolean;
      resetCodeConfigured: boolean;
    }>(
      '/api/auth/setup-reset-code',
      {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ resetCode, leadAccessCode }),
      },
      'Failed to save reset code',
    );
    if (res.kind === 'ok') return res.data;
    return staticBackend.setupVolunteerResetCode(
      resetCode,
      leadAccessCode,
      memorySessionToken,
    );
  },

  async resetPasswordWithCode(input: {
    phone: string;
    resetCode: string;
    newPassword: string;
    roleMode?: 'volunteer' | 'lead';
  }): Promise<{ ok: boolean; token: string; user: VolunteerUser }> {
    const res = await tryBackendJson<{
      ok: boolean;
      token: string;
      user: VolunteerUser;
    }>(
      '/api/auth/forgot-password/reset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
      'Failed to reset password',
    );

    let data: { ok: boolean; token: string; user: VolunteerUser };

    if (res.kind === 'ok') {
      data = res.data;
      if (isFirebaseReady() && data.user) {
        const portableHash = await hashPasswordPortable(input.newPassword);
        await upsertCloudVolunteerAccount(data.user, portableHash).catch(
          () => undefined,
        );
      }
    } else if (isFirebaseReady()) {
      const identifier = String(input.phone || '').trim();
      const isEmailLookup = identifier.includes('@');
      const phoneKey = isEmailLookup ? '' : normalizePhoneKey(identifier);

      if (
        (!isEmailLookup && phoneKey.length < 7) ||
        typeof input.resetCode !== 'string' ||
        input.resetCode.trim().length < 4 ||
        typeof input.newPassword !== 'string' ||
        input.newPassword.length < 4
      ) {
        throw new BackendApiError(
          'Registered phone number, access/reset code, and a new password (min 4 characters) are required.',
          { status: 400 },
        );
      }

      // Resolve active account from shared Cloud Firestore so resets work across any browser/device
      let cloudUser: VolunteerUser | null = null;
      if (isEmailLookup) {
        const dupRes = await findCloudActiveDuplicateAccounts({
          email: identifier,
        });
        cloudUser = dupRes.accounts[0]?.user ?? null;
      } else {
        const phoneRes = await fetchCloudVolunteerAccountByPhone(identifier);
        cloudUser = phoneRes.exists ? phoneRes.user : null;
      }

      if (cloudUser) {
        const isPrivileged =
          cloudUser.preferredRole === 'Admin' ||
          cloudUser.preferredRole === 'Volunteer Lead';
        const requestedMode: 'volunteer' | 'lead' =
          input.roleMode === 'lead'
            ? 'lead'
            : input.roleMode === 'volunteer'
              ? 'volunteer'
              : isPrivileged
                ? 'lead'
                : 'volunteer';

        if (requestedMode === 'lead') {
          if (!isPrivileged) {
            throw new BackendApiError(
              'This account is a regular Volunteer. Please switch to the Volunteer tab and use the Team Password Reset Code.',
              { status: 400 },
            );
          }
          const validLocal = await staticBackend.verifyPrivilegedResetCode(
            cloudUser,
            input.resetCode,
          );
          const validCloudGrant =
            !validLocal && cloudUser.preferredRole === 'Volunteer Lead'
              ? await verifyCloudLeadGrant(
                  cloudUser.fullName,
                  cloudUser.phone,
                  input.resetCode,
                ).catch(() => false)
              : false;
          if (!validLocal && !validCloudGrant) {
            throw new BackendApiError(
              'Incorrect Coordinator / Admin Access Code. Please check your authorized code and try again.',
              { status: 401 },
            );
          }
        } else {
          if (isPrivileged) {
            throw new BackendApiError(
              'Admin and Volunteer Leader accounts must use the Admin / Volunteer Leader tab with your Coordinator / Admin Access Code.',
              { status: 403 },
            );
          }
          const validTeamCode = await staticBackend.verifyTeamResetCode(
            input.resetCode,
          );
          if (!validTeamCode) {
            throw new BackendApiError(
              'Incorrect Team Password Reset Code. Please check with Mailo or your Volunteer Leader and try again.',
              { status: 401 },
            );
          }
        }

        const portableHash = await hashPasswordPortable(input.newPassword);
        const updatedUser: VolunteerUser = {
          ...cloudUser,
          lastLoginAt: new Date().toISOString(),
        };
        const saved = await upsertCloudVolunteerAccount(
          updatedUser,
          portableHash,
        );
        if (!saved) {
          throw new BackendApiError(
            'Unable to save the new password right now. Please check your connection and try again.',
            { isConnectionError: true },
          );
        }
        const hydrated = staticBackend.hydrateCloudSession(
          updatedUser,
          portableHash,
        );
        data = { ok: true, token: hydrated.token, user: hydrated.user };
      } else {
        data = await staticBackend.resetPasswordWithCode(input);
        const portableHash = await hashPasswordPortable(input.newPassword);
        await upsertCloudVolunteerAccount(data.user, portableHash).catch(
          () => undefined,
        );
      }
    } else {
      data = await staticBackend.resetPasswordWithCode(input);
    }

    setMemorySessionToken(data.token);
    setActiveCloudActorPhone(data.user?.phone || null);
    return data;
  },

  resetStaticBrowserAuth(): void {
    setMemorySessionToken(null);
    setActiveCloudActorPhone(null);
    staticBackend.resetStaticBrowserAuth();
  },

  async changePassword(input: {
    currentPassword?: string;
    newPassword: string;
  }): Promise<{ ok: boolean }> {
    const res = await tryBackendJson<{ ok: boolean }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(input),
      },
      'Failed to change password',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : await staticBackend.changePassword(input, memorySessionToken);

    if (result.ok && isFirebaseReady()) {
      const currentMe = await this.getCurrentSession().catch(() => null);
      if (currentMe) {
        void hashPasswordPortable(input.newPassword)
          .then((hash) => upsertCloudVolunteerAccount(currentMe, hash))
          .catch(() => undefined);
      }
    }
    return result;
  },

  async updateProfile(input: {
    fullName?: string;
    nickname?: string;
    phone?: string;
    email?: string;
    avatarId?: string;
    languages?: SpokenLanguages;
    preferredRole?: VolunteerRole;
    participationMode?: ParticipationMode;
    leadAccessCode?: string;
  }): Promise<{ user: VolunteerUser; directory?: SupportDirectoryState }> {
    const previousSession = await this.getCurrentSession().catch(() => null);
    const previousPhone = previousSession?.phone;
    const sanitized = {
      ...input,
      phone: input.phone ? normalizePhoneDisplay(input.phone) : undefined,
    };
    const res = await tryBackendJson<{
      user: VolunteerUser;
      directory?: SupportDirectoryState;
    }>(
      '/api/auth/profile',
      {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(sanitized),
      },
      'Failed to update profile',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : await staticBackend.updateProfile(sanitized, memorySessionToken);
    if (result.user?.phone) {
      setActiveCloudActorPhone(result.user.phone);
    }
    emitLocalRealtimeSync('users');
    emitLocalRealtimeSync('directory');
    if (isFirebaseReady() && result.user) {
      void upsertCloudVolunteerAccount(
        result.user,
        undefined,
        previousPhone,
      ).catch(() => undefined);
    }
    return result;
  },

  async bookShift(
    shift: ShiftSlot,
    user: VolunteerUser,
    options?: {
      roleOverride?: VolunteerRole;
      desk?: RegistrationDeskType;
      participationMode?: ParticipationMode;
    },
    appsScriptUrl?: string,
  ): Promise<{ shift: ShiftSlot; pendingAdminApproval: boolean }> {
    const dedupKey = `${shift.id}::${user.id || normalizePhoneKey(user.phone)}`;
    const existingInFlight = inFlightBookShiftRequests.get(dedupKey);
    if (existingInFlight) {
      return existingInFlight;
    }

    const requestPromise = (async () => {
      if (user.phone) {
        setActiveCloudActorPhone(user.phone);
      }

      const res = await tryBackendJson<{
        shift: ShiftSlot;
        pendingAdminApproval: boolean;
      }>(
        `/api/shifts/${encodeURIComponent(shift.id)}/book`,
        {
          method: 'POST',
          headers: authHeaders(),
          credentials: 'include',
          body: JSON.stringify(options || {}),
        },
        'Failed to join shift',
      );

      let updatedShift: ShiftSlot;
      let pendingAdminApproval = false;

      if (res.kind === 'ok') {
        updatedShift = res.data.shift as ShiftSlot;
        pendingAdminApproval = Boolean(res.data.pendingAdminApproval);

        // Mirror newly joined participant to Cloud Firestore so cross-browser / static viewers stay in sync
        if (isFirebaseReady()) {
          const userPhoneKey = normalizePhoneKey(user.phone);
          const matchedParticipant = updatedShift.participants.find(
            (p) =>
              p.volunteerId === user.id ||
              (userPhoneKey.length >= 7 &&
                normalizePhoneKey(p.phone) === userPhoneKey),
          );
          if (matchedParticipant) {
            await joinCloudShiftParticipant(
              updatedShift,
              matchedParticipant,
              user,
            ).catch(() => undefined);
          } else {
            await upsertCloudShift(
              updatedShift,
              hasLiveCloudSchedule()
                ? undefined
                : staticBackend.getSchedule(memorySessionToken).shifts,
              user,
            ).catch(() => undefined);
          }
        }
      } else {
        // Static host mode: stage participant locally WITHOUT firing notification yet.
        // Confirm Cloud Firestore save FIRST, then create the notification only on confirmed save!
        const localBooked = staticBackend.bookShift(
          shift.id,
          { ...(options || {}), skipNotification: true },
          memorySessionToken,
        );
        updatedShift = localBooked.shift;
        pendingAdminApproval = Boolean(localBooked.pendingAdminApproval);

        if (isFirebaseReady()) {
          let cloudRes: { saved: boolean; shift: ShiftSlot };
          try {
            cloudRes = await joinCloudShiftParticipant(
              localBooked.shift,
              localBooked.participant,
              user,
            );
          } catch (cloudErr) {
            if (hasLiveCloudSchedule()) {
              staticBackend.rollbackBookShift(
                shift.id,
                localBooked.participant.id,
              );
              throw new BackendApiError(
                'Unable to save your shift signup to the cloud database. Please check your internet connection and try again.',
                { isConnectionError: true },
              );
            }
            console.warn(
              '[CloudShift] Offline/fallback local shift join (no live cloud schedule):',
              cloudErr,
            );
            cloudRes = { saved: false, shift: localBooked.shift };
          }

          if (cloudRes.saved) {
            updatedShift = cloudRes.shift;
            staticBackend.replaceShift(updatedShift);
          } else if (hasLiveCloudSchedule()) {
            staticBackend.rollbackBookShift(
              shift.id,
              localBooked.participant.id,
            );
            throw new BackendApiError(
              'Unable to save your shift signup to the shared schedule. Please sign in again and retry.',
              { status: 403 },
            );
          }
        }

        // Shift record is now confirmed saved — record the joined notification once.
        staticBackend.recordBookedShiftNotification(
          updatedShift.id,
          localBooked.participant,
          pendingAdminApproval,
          memorySessionToken,
        );
      }

      emitLocalRealtimeSync('schedule');
      emitLocalRealtimeSync('notifications');

      if (appsScriptUrl) {
        void callAppsScriptPost(appsScriptUrl, {
          action: 'bookShift',
          shiftId: shift.id,
          category: shift.category,
          date: shift.date,
          timeRange: shift.timeRange,
          activities: shift.activities.join(', '),
          languages: user.languages,
          role: options?.roleOverride || user.preferredRole,
          volunteerName: user.fullName,
          phone: user.phone,
          email: user.email || '',
          status: 'Pending',
        }).catch(() => undefined);
      }

      return {
        shift: updatedShift,
        pendingAdminApproval,
      };
    })();

    inFlightBookShiftRequests.set(dedupKey, requestPromise);
    try {
      return await requestPromise;
    } finally {
      if (inFlightBookShiftRequests.get(dedupKey) === requestPromise) {
        inFlightBookShiftRequests.delete(dedupKey);
      }
    }
  },

  async cancelShift(
    shift: ShiftSlot,
    options?: {
      participantId?: string;
      reason?: string;
      coverVolunteer?: string;
      withdrawCancelRequest?: boolean;
    },
  ): Promise<{
    shift: ShiftSlot;
    pendingCancelApproval?: boolean;
    withdrewCancelRequest?: boolean;
  }> {
    const res = await tryBackendJson<{
      shift: ShiftSlot;
      pendingCancelApproval?: boolean;
      withdrewCancelRequest?: boolean;
    }>(
      `/api/shifts/${encodeURIComponent(shift.id)}/leave`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(options || {}),
      },
      'Cannot cancel shift',
    );
    const result =
      res.kind === 'ok'
        ? {
            shift: res.data.shift,
            pendingCancelApproval: Boolean(res.data.pendingCancelApproval),
            withdrewCancelRequest: Boolean(res.data.withdrewCancelRequest),
          }
        : staticBackend.cancelShift(shift.id, options, memorySessionToken);

    if (isFirebaseReady()) {
      await upsertCloudShift(result.shift).catch(() => undefined);
    }
    emitLocalRealtimeSync('schedule');
    emitLocalRealtimeSync('notifications');
    return result;
  },

  async updateMyShiftSlot(
    shiftId: string,
    payload: {
      role?: VolunteerRole;
      participationMode?: ParticipationMode;
      languages?: SpokenLanguages;
      desk?: RegistrationDeskType;
      targetShiftId?: string;
    },
  ): Promise<{
    moved: boolean;
    pendingAdminApproval?: boolean;
    shift: ShiftSlot;
    sourceShift?: ShiftSlot;
  }> {
    const res = await tryBackendJson<{
      moved: boolean;
      pendingAdminApproval?: boolean;
      shift: ShiftSlot;
      sourceShift?: ShiftSlot;
    }>(
      `/api/shifts/${encodeURIComponent(shiftId)}/my-slot`,
      {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Cannot update shift',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : staticBackend.updateMyShiftSlot(
            shiftId,
            payload,
            memorySessionToken,
          );
    if (isFirebaseReady()) {
      await upsertCloudShift(result.shift).catch(() => undefined);
      if (result.sourceShift) {
        await upsertCloudShift(result.sourceShift).catch(() => undefined);
      }
    }
    emitLocalRealtimeSync('schedule');
    return result;
  },

  async confirmMyShiftCompletion(
    shiftId: string,
    completed: boolean,
    note?: string,
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/shifts/${encodeURIComponent(shiftId)}/participants/self-complete`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ completed, note }),
      },
      'Cannot confirm shift completion',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.confirmMyShiftCompletion(
            shiftId,
            completed,
            note,
            memorySessionToken,
          );
    if (isFirebaseReady()) {
      await upsertCloudShift(updated).catch(() => undefined);
    }
    emitLocalRealtimeSync('schedule');
    return updated;
  },

  async verifyParticipantCompletion(
    shiftId: string,
    participantId: string,
    decision: 'verify' | 'decline' | 'mark_no_show',
    note?: string,
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}/verify-completion`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ decision, note }),
      },
      'Cannot verify shift completion',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.verifyParticipantCompletion(
            shiftId,
            participantId,
            decision,
            note,
            memorySessionToken,
          );
    if (isFirebaseReady()) {
      await upsertCloudShift(updated).catch(() => undefined);
    }
    emitLocalRealtimeSync('schedule');
    return updated;
  },

  async updateShiftStatus(
    shift: ShiftSlot,
    status: ShiftStatus,
    participantId?: string,
    appsScriptUrl?: string,
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/shifts/${encodeURIComponent(shift.id)}/status`,
      {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ status, participantId }),
      },
      'Failed to update status',
    );

    const updatedShift =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.updateShiftStatus(
            shift.id,
            status,
            participantId,
            memorySessionToken,
          );

    if (isFirebaseReady()) {
      await upsertCloudShift(updatedShift).catch(() => undefined);
    }
    emitLocalRealtimeSync('schedule');

    if (appsScriptUrl) {
      void callAppsScriptPost(appsScriptUrl, {
        action: 'updateShiftStatus',
        shiftId: shift.id,
        category: shift.category,
        date: shift.date,
        timeRange: shift.timeRange,
        activities: shift.activities.join(', '),
        status,
      }).catch(() => undefined);
    }

    return updatedShift;
  },

  async addActivityIdea(
    shift: ShiftSlot,
    text: string,
    authorName?: string,
    appsScriptUrl?: string,
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/shifts/${encodeURIComponent(shift.id)}/ideas`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ text, authorName }),
      },
      'Failed to add activity idea',
    );

    const updatedShift =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.addActivityIdea(
            shift.id,
            text,
            authorName,
            memorySessionToken,
          );

    if (isFirebaseReady()) {
      await upsertCloudShift(updatedShift).catch(() => undefined);
    }
    emitLocalRealtimeSync('schedule');

    if (appsScriptUrl) {
      void callAppsScriptPost(appsScriptUrl, {
        action: 'addActivityIdea',
        shiftId: shift.id,
        category: shift.category,
        date: shift.date,
        timeRange: shift.timeRange,
        activities: shift.activities.join(', '),
        idea: text,
        volunteerName: authorName || 'Volunteer',
      }).catch(() => undefined);
    }

    return updatedShift;
  },

  async syncFromWorkspace(shifts: ShiftSlot[]): Promise<ShiftSlot[]> {
    const res = await tryBackendJson<{ shifts: ShiftSlot[] }>(
      '/api/schedule/sync',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ shifts }),
      },
      'Failed to save synced shifts',
    );
    const saved =
      res.kind === 'ok'
        ? res.data.shifts
        : staticBackend.syncFromWorkspace(shifts, memorySessionToken);
    emitLocalRealtimeSync('schedule');
    void publishShiftsBatchToCloud(saved).catch(() => undefined);
    return saved;
  },

  // --- ADMIN MANUAL EDIT ENDPOINTS ---

  async adminCreateShift(payload: {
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
  }): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      '/api/admin/shifts',
      {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create shift',
    );
    const created =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.adminCreateShift(payload, memorySessionToken);
    const baseline = hasLiveCloudSchedule()
      ? undefined
      : (getCachedCloudShifts().length > 0
          ? getCachedCloudShifts()
          : staticBackend.getSchedule(memorySessionToken).shifts);
    emitLocalRealtimeSync('schedule');
    void upsertCloudShift(created, baseline).catch(() => undefined);
    return created;
  },

  async adminUpdateShift(
    shiftId: string,
    payload: Partial<ShiftSlot>,
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}`,
      {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to update shift',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.adminUpdateShift(shiftId, payload, memorySessionToken);
    const baseline = hasLiveCloudSchedule()
      ? undefined
      : staticBackend.getSchedule(memorySessionToken).shifts;
    emitLocalRealtimeSync('schedule');
    void upsertCloudShift(updated, baseline).catch(() => undefined);
    return updated;
  },

  async adminDeleteShift(shiftId: string): Promise<void> {
    const res = await tryBackendJson<{ ok: boolean }>(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to delete shift',
    );
    if (res.kind === 'no_backend') {
      staticBackend.adminDeleteShift(shiftId, memorySessionToken);
    }
    emitLocalRealtimeSync('schedule');
    void deleteCloudShift(shiftId).catch(() => undefined);
  },

  async adminRestoreShifts(shifts: ShiftSlot[]): Promise<ShiftSlot[]> {
    const res = await tryBackendJson<{ shifts: ShiftSlot[] }>(
      '/api/admin/shifts/restore',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ shifts }),
      },
      'Failed to restore shifts',
    );
    const restored =
      res.kind === 'ok'
        ? res.data.shifts
        : staticBackend.adminRestoreShifts(shifts, memorySessionToken);
    emitLocalRealtimeSync('schedule');
    void publishShiftsBatchToCloud(shifts).catch(() => undefined);
    return restored;
  },

  async adminRemoveCalendarDate(
    date: string,
    scope: 'project' | 'prep' | 'all' = 'project',
  ): Promise<{ removedShiftIds: string[]; shifts: ShiftSlot[] }> {
    const res = await tryBackendJson<{
      removedShiftIds: string[];
      shifts: ShiftSlot[];
    }>(
      `/api/admin/calendar-dates/${encodeURIComponent(date)}?scope=${encodeURIComponent(scope)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to remove calendar date',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : staticBackend.adminRemoveCalendarDate(
            date,
            scope,
            memorySessionToken,
          );
    emitLocalRealtimeSync('schedule');
    void deleteCloudShiftsBatch(result.removedShiftIds).catch(() => undefined);
    return result;
  },

  async adminAddParticipant(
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
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to add volunteer',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.adminAddParticipant(
            shiftId,
            payload,
            memorySessionToken,
          );
    emitLocalRealtimeSync('schedule');
    void upsertCloudShift(updated).catch(() => undefined);
    return updated;
  },

  async adminUpdateParticipant(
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
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}`,
      {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to update volunteer',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.adminUpdateParticipant(
            shiftId,
            participantId,
            payload,
            memorySessionToken,
          );
    emitLocalRealtimeSync('schedule');
    void upsertCloudShift(updated).catch(() => undefined);
    return updated;
  },

  async adminDecideShiftApproval(
    shiftId: string,
    participantId: string,
    decision: 'approve' | 'decline',
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}/approval`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ decision }),
      },
      'Failed to update volunteer approval',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.adminDecideShiftApproval(
            shiftId,
            participantId,
            decision,
            memorySessionToken,
          );
    emitLocalRealtimeSync('schedule');
    void upsertCloudShift(updated).catch(() => undefined);
    return updated;
  },

  async decideCancelRequest(
    shiftId: string,
    participantId: string,
    decision: 'approve' | 'decline',
    note?: string,
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}/cancel-decision`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ decision, note }),
      },
      'Failed to process cancellation decision',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.decideCancelRequest(
            shiftId,
            participantId,
            decision,
            note,
            memorySessionToken,
          );
    emitLocalRealtimeSync('schedule');
    void upsertCloudShift(updated).catch(() => undefined);
    return updated;
  },

  async adminRecordOnlineVolunteer(payload: {
    name: string;
    taskTitle: string;
    date: string;
    phone?: string;
    email?: string;
    languages: SpokenLanguages;
    status: ShiftStatus;
  }): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      '/api/admin/online-volunteer',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to record online volunteer',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.adminRecordOnlineVolunteer(
            payload,
            memorySessionToken,
          );
    emitLocalRealtimeSync('schedule');
    void upsertCloudShift(updated).catch(() => undefined);
    return updated;
  },

  async adminRemoveParticipant(
    shiftId: string,
    participantId: string,
  ): Promise<ShiftSlot> {
    const res = await tryBackendJson<{ shift: ShiftSlot }>(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to remove volunteer',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.shift
        : staticBackend.adminRemoveParticipant(
            shiftId,
            participantId,
            memorySessionToken,
          );
    emitLocalRealtimeSync('schedule');
    void upsertCloudShift(updated).catch(() => undefined);
    return updated;
  },

  async adminUpdateDirectory(
    payload: Partial<SupportDirectoryState>,
  ): Promise<SupportDirectoryState> {
    const res = await tryBackendJson<{ directory: SupportDirectoryState }>(
      '/api/admin/directory',
      {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to update directory',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.directory
        : staticBackend.adminUpdateDirectory(payload, memorySessionToken);
    emitLocalRealtimeSync('directory');
    void saveCloudDirectory(updated).catch(() => undefined);
    return updated;
  },

  async adminUpdateGuidelines(
    guidelines: GuidelineSection[],
  ): Promise<GuidelineSection[]> {
    const res = await tryBackendJson<{ guidelines: GuidelineSection[] }>(
      '/api/admin/guidelines',
      {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ guidelines }),
      },
      'Failed to update guidelines',
    );
    const updated =
      res.kind === 'ok'
        ? res.data.guidelines
        : staticBackend.adminUpdateGuidelines(guidelines, memorySessionToken);
    emitLocalRealtimeSync('guidelines');
    void saveCloudGuidelines(updated).catch(() => undefined);
    return updated;
  },

  async saveCertificateDetails(payload: {
    fullName: string;
    certificateType?: CertificateType;
    periodLabel?: string;
    note?: string;
    leaderVerificationNote?: string;
    source?: 'shift' | 'manual';
  }): Promise<{
    record: CertificateVerificationRecord;
    certificateRecords: CertificateVerificationRecord[];
  }> {
    const res = await tryBackendJson<{
      record: CertificateVerificationRecord;
      certificateRecords: CertificateVerificationRecord[];
    }>(
      '/api/certificates/save-details',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to save certificate changes',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : staticBackend.saveCertificateDetails(payload, memorySessionToken);
    emitLocalRealtimeSync('certificates');
    void saveCloudCertificateRecord(result.record).catch(() => undefined);
    return result;
  },

  async leadVerifyCertificateRecord(payload: {
    fullName: string;
    leaderVerified?: boolean;
    note?: string;
    periodLabel?: string;
    certificateType?: CertificateType;
  }): Promise<{
    record: CertificateVerificationRecord;
    certificateRecords: CertificateVerificationRecord[];
  }> {
    const res = await tryBackendJson<{
      record: CertificateVerificationRecord;
      certificateRecords: CertificateVerificationRecord[];
    }>(
      '/api/lead/certificates/verify-record',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to verify volunteer record',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : staticBackend.leadVerifyCertificateRecord(payload, memorySessionToken);
    emitLocalRealtimeSync('certificates');
    void saveCloudCertificateRecord(result.record).catch(() => undefined);
    return result;
  },

  async requestEarlyCertificate(payload?: {
    note?: string;
    periodLabel?: string;
  }): Promise<{
    record: CertificateVerificationRecord;
    certificateRecords: CertificateVerificationRecord[];
  }> {
    const res = await tryBackendJson<{
      record: CertificateVerificationRecord;
      certificateRecords: CertificateVerificationRecord[];
    }>(
      '/api/certificates/early-request',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload || {}),
      },
      'Failed to submit early certificate request',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : staticBackend.requestEarlyCertificate(payload, memorySessionToken);
    emitLocalRealtimeSync('certificates');
    return result;
  },

  async adminVerifyCertificate(payload: {
    fullName: string;
    certificateType: CertificateType;
    periodLabel?: string;
    verified: boolean;
    note?: string;
    source?: 'shift' | 'manual';
  }): Promise<{
    record: CertificateVerificationRecord;
    certificateRecords: CertificateVerificationRecord[];
  }> {
    const res = await tryBackendJson<{
      record: CertificateVerificationRecord;
      certificateRecords: CertificateVerificationRecord[];
    }>(
      '/api/admin/certificates/verify',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to update certificate verification',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : staticBackend.adminVerifyCertificate(payload, memorySessionToken);
    emitLocalRealtimeSync('certificates');
    void saveCloudCertificateRecord(result.record).catch(() => undefined);
    return result;
  },

  async adminGetRegisteredUsers(): Promise<VolunteerUser[]> {
    const res = await tryBackendJson<{ users: VolunteerUser[] }>(
      '/api/admin/registered-users',
      {
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to load registered users',
    );
    const localUsers =
      res.kind === 'ok'
        ? res.data.users || []
        : staticBackend.adminGetRegisteredUsers(memorySessionToken);

    // Merge with Cloud Firestore volunteerAccounts so Admin sees users registered on ANY browser/device
    const cloudUsers = await listCloudVolunteerAccounts().catch(() => []);
    if (cloudUsers.length === 0) {
      if (isFirebaseReady() && localUsers.length > 0) {
        void reconcileCloudPublicLeadersFromAccounts(localUsers).catch(
          () => undefined,
        );
      }
      return localUsers;
    }

    const mergedByPhone = new Map<string, VolunteerUser>();
    for (const u of cloudUsers) {
      const pKey = normalizePhoneKey(u.phone) || u.id;
      mergedByPhone.set(pKey, u);
    }
    for (const u of localUsers) {
      const pKey = normalizePhoneKey(u.phone) || u.id;
      const existing = mergedByPhone.get(pKey);
      if (!existing) {
        mergedByPhone.set(pKey, u);
      } else {
        // Keep most recent lastLoginAt across local & cloud
        const existingTs = existing.lastLoginAt || existing.createdAt || '';
        const localTs = u.lastLoginAt || u.createdAt || '';
        mergedByPhone.set(pKey, localTs >= existingTs ? u : existing);
      }
    }
    const mergedUsers = Array.from(mergedByPhone.values()).sort((a, b) =>
      (b.lastLoginAt || b.createdAt || '').localeCompare(
        a.lastLoginAt || a.createdAt || '',
      ),
    );
    if (isFirebaseReady()) {
      void reconcileCloudPublicLeadersFromAccounts(mergedUsers).catch(
        () => undefined,
      );
    }
    return mergedUsers;
  },

  async adminDeleteUser(
    targetUser: VolunteerUser,
    appsScriptUrl?: string,
  ): Promise<{
    deletedUser: { id: string; fullName: string };
    users: VolunteerUser[];
    shifts?: ShiftSlot[];
    directory?: SupportDirectoryState;
    certificateRecords?: CertificateVerificationRecord[];
    leadGrants?: VolunteerLeadGrant[];
  }> {
    const res = await tryBackendJson<{
      confirmed?: boolean;
      deletedUser: { id: string; fullName: string };
      users: VolunteerUser[];
      shifts?: ShiftSlot[];
      directory?: SupportDirectoryState;
      certificateRecords?: CertificateVerificationRecord[];
      leadGrants?: VolunteerLeadGrant[];
    }>(
      `/api/admin/registered-users/${encodeURIComponent(targetUser.id)}`,
      {
        method: 'DELETE',
        headers: {
          ...authHeaders(),
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify({
          id: targetUser.id,
          fullName: targetUser.fullName,
          nickname: targetUser.nickname,
          phone: targetUser.phone,
          email: targetUser.email,
        }),
      },
      'Failed to delete user account',
    );

    // Verify authoritative Cloud Firestore purge BEFORE updating UI / local caches on static host,
    // and propagate real cloud deletion errors instead of silently faking deletion.
    if (isFirebaseReady()) {
      const cloudRes = await deleteCloudUsersCascade([targetUser]);
      if (
        res.kind === 'no_backend' &&
        !cloudRes.cloudPurged &&
        cloudRes.skippedReason === 'admin_google_auth_required'
      ) {
        throw new BackendApiError(
          'Permanent cloud deletion requires Main Admin Google Sign-In (mailokhamsay@gmail.com) so the account is purged across all devices. Please sign in with Google and try again. / ການລຶບບັນຊີຖາວອນຈາກລະບົບ Cloud ຕ້ອງເຂົ້າລະບົບດ້ວຍ Google Admin (mailokhamsay@gmail.com) ກ່ອນ.',
          { status: 403 },
        );
      }
    }

    const result =
      res.kind === 'ok'
        ? res.data
        : staticBackend.adminDeleteUser(targetUser, memorySessionToken);

    // Always purge deleted user from local browser cache (localStorage, sessionStorage, followed shifts)
    // even when Admin was authenticated only on Express and not staticBackend.
    staticBackend.purgeDeletedUsersFromLocalCache([targetUser], {
      wipeAllNonAdmin: false,
    });

    if (appsScriptUrl) {
      await callAppsScriptPost(appsScriptUrl, {
        action: 'deleteVolunteer',
        id: targetUser.id,
        fullName: targetUser.fullName,
        phone: targetUser.phone,
        email: targetUser.email || '',
      }).catch((err) => {
        console.warn('[AppsScript] Non-fatal deleteVolunteer mirror error:', err);
      });
    }

    // Re-merge remaining users with cloud so the table immediately reflects the truth
    const cloudUsers = await listCloudVolunteerAccounts().catch(() => []);
    const targetPhoneKey = normalizePhoneKey(targetUser.phone || '');
    const targetEmailLower = (targetUser.email || '').trim().toLowerCase();
    const mergedByPhone = new Map<string, VolunteerUser>();
    for (const u of cloudUsers) {
      const pKey = normalizePhoneKey(u.phone) || u.id;
      if (
        u.id === targetUser.id ||
        (targetPhoneKey.length >= 7 && pKey === targetPhoneKey) ||
        (targetEmailLower && (u.email || '').trim().toLowerCase() === targetEmailLower)
      ) {
        continue;
      }
      mergedByPhone.set(pKey, u);
    }
    for (const u of result.users || []) {
      const pKey = normalizePhoneKey(u.phone) || u.id;
      const existing = mergedByPhone.get(pKey);
      if (!existing) {
        mergedByPhone.set(pKey, u);
      } else {
        const existingTs = existing.lastLoginAt || existing.createdAt || '';
        const localTs = u.lastLoginAt || u.createdAt || '';
        mergedByPhone.set(pKey, localTs >= existingTs ? u : existing);
      }
    }

    const finalUsers = Array.from(mergedByPhone.values()).sort((a, b) =>
      (b.lastLoginAt || b.createdAt || '').localeCompare(
        a.lastLoginAt || a.createdAt || '',
      ),
    );

    if (isFirebaseReady()) {
      void reconcileCloudPublicLeadersFromAccounts(finalUsers).catch(
        () => undefined,
      );
    }

    emitLocalRealtimeSync('users');
    emitLocalRealtimeSync('schedule');
    emitLocalRealtimeSync('directory');
    emitLocalRealtimeSync('certificates');
    emitLocalRealtimeSync('notifications');

    return {
      deletedUser: result.deletedUser || {
        id: targetUser.id,
        fullName: targetUser.fullName,
      },
      users: finalUsers,
      shifts: result.shifts,
      directory: result.directory,
      certificateRecords: result.certificateRecords,
      leadGrants: result.leadGrants,
    };
  },

  async adminUpdateUserRole(
    targetUser: VolunteerUser,
    preferredRole: VolunteerRole,
    appsScriptUrl?: string,
  ): Promise<{
    user: VolunteerUser;
    users: VolunteerUser[];
    directory?: SupportDirectoryState;
    shifts?: ShiftSlot[];
  }> {
    const res = await tryBackendJson<{
      user: VolunteerUser;
      users: VolunteerUser[];
      directory?: SupportDirectoryState;
      shifts?: ShiftSlot[];
    }>(
      `/api/admin/registered-users/${encodeURIComponent(targetUser.id)}/role`,
      {
        method: 'PATCH',
        headers: {
          ...authHeaders(),
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify({
          preferredRole,
          phone: targetUser.phone,
          email: targetUser.email,
          fullName: targetUser.fullName,
          nickname: targetUser.nickname,
          languages: targetUser.languages,
          participationMode: targetUser.participationMode,
        }),
      },
      'Failed to update user role',
    );

    const result =
      res.kind === 'ok'
        ? res.data
        : staticBackend.adminUpdateUserRole(
            targetUser,
            preferredRole,
            memorySessionToken,
          );

    const updatedUser: VolunteerUser = {
      ...targetUser,
      ...(result.user || {}),
      preferredRole,
    };

    const cachedShifts = staticBackend.syncUserRoleInLocalCache(updatedUser);

    if (isFirebaseReady()) {
      await adminUpdateCloudUserRole(updatedUser, preferredRole).catch((err) => {
        console.warn('[CloudAuth] Non-fatal role sync warning:', err);
      });
    }

    if (appsScriptUrl) {
      void callAppsScriptPost(appsScriptUrl, {
        action: 'updateVolunteerRole',
        id: updatedUser.id,
        fullName: updatedUser.fullName,
        phone: updatedUser.phone,
        email: updatedUser.email || '',
        preferredRole,
      }).catch((err) => {
        console.warn('[AppsScript] Non-fatal updateVolunteerRole mirror error:', err);
      });
    }

    const cloudUsers = await listCloudVolunteerAccounts().catch(() => []);
    const targetPhoneKey = normalizePhoneKey(updatedUser.phone || '');
    const mergedByPhone = new Map<string, VolunteerUser>();
    for (const u of cloudUsers) {
      const pKey = normalizePhoneKey(u.phone) || u.id;
      const isTarget =
        u.id === updatedUser.id ||
        (targetPhoneKey.length >= 7 && pKey === targetPhoneKey);
      mergedByPhone.set(pKey, isTarget ? { ...u, preferredRole } : u);
    }
    for (const u of result.users || []) {
      const pKey = normalizePhoneKey(u.phone) || u.id;
      const isTarget =
        u.id === updatedUser.id ||
        (targetPhoneKey.length >= 7 && pKey === targetPhoneKey);
      mergedByPhone.set(pKey, isTarget ? { ...u, preferredRole } : u);
    }
    if (targetPhoneKey.length >= 7 || updatedUser.id) {
      mergedByPhone.set(targetPhoneKey || updatedUser.id, updatedUser);
    }

    const finalUsers = Array.from(mergedByPhone.values()).sort((a, b) =>
      (b.lastLoginAt || b.createdAt || '').localeCompare(
        a.lastLoginAt || a.createdAt || '',
      ),
    );

    if (isFirebaseReady()) {
      void reconcileCloudPublicLeadersFromAccounts(finalUsers).catch(
        () => undefined,
      );
    }

    emitLocalRealtimeSync('users');
    emitLocalRealtimeSync('directory');
    emitLocalRealtimeSync('schedule');

    return {
      user: updatedUser,
      users: finalUsers,
      directory: result.directory,
      shifts: result.shifts || cachedShifts,
    };
  },

  async adminDeleteAllUsers(appsScriptUrl?: string): Promise<{
    deletedCount: number;
    users: VolunteerUser[];
    shifts?: ShiftSlot[];
    directory?: SupportDirectoryState;
    certificateRecords?: CertificateVerificationRecord[];
    leadGrants?: VolunteerLeadGrant[];
  }> {
    const res = await tryBackendJson<{
      confirmed?: boolean;
      deletedCount: number;
      users: VolunteerUser[];
      shifts?: ShiftSlot[];
      directory?: SupportDirectoryState;
      certificateRecords?: CertificateVerificationRecord[];
      leadGrants?: VolunteerLeadGrant[];
    }>(
      '/api/admin/registered-users',
      {
        method: 'DELETE',
        headers: {
          ...authHeaders(),
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
      },
      'Only Main Admin signed in with Google (mailokhamsay@gmail.com) can delete all users.',
    );

    if (isFirebaseReady()) {
      const cloudRes = await deleteAllCloudUsers();
      if (
        res.kind === 'no_backend' &&
        !cloudRes.cloudPurged &&
        cloudRes.skippedReason === 'admin_google_auth_required'
      ) {
        throw new BackendApiError(
          'Permanent cloud deletion requires Main Admin Google Sign-In (mailokhamsay@gmail.com) so all accounts are purged across all devices. Please sign in with Google and try again.',
          { status: 403 },
        );
      }
    }

    const result =
      res.kind === 'ok'
        ? {
            deletedCount: Number(res.data.deletedCount) || 0,
            users: res.data.users || [],
            shifts: res.data.shifts,
            directory: res.data.directory,
            certificateRecords: res.data.certificateRecords,
            leadGrants: res.data.leadGrants,
          }
        : staticBackend.adminDeleteAllUsers(memorySessionToken);

    // Always purge all non-admin accounts from local browser caches
    staticBackend.purgeDeletedUsersFromLocalCache([], {
      wipeAllNonAdmin: true,
    });

    if (appsScriptUrl) {
      await callAppsScriptPost(appsScriptUrl, {
        action: 'deleteAllVolunteers',
      }).catch((err) => {
        console.warn('[AppsScript] Non-fatal deleteAllVolunteers mirror error:', err);
      });
    }

    emitLocalRealtimeSync('users');
    emitLocalRealtimeSync('schedule');
    emitLocalRealtimeSync('directory');
    emitLocalRealtimeSync('certificates');
    emitLocalRealtimeSync('notifications');

    return result;
  },

  async adminGetLeadGrants(): Promise<VolunteerLeadGrant[]> {
    const res = await tryBackendJson<{ grants: VolunteerLeadGrant[] }>(
      '/api/admin/lead-grants',
      {
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to load authorized Volunteer Leaders',
    );
    if (res.kind === 'ok') return res.data.grants || [];
    return staticBackend.adminGetLeadGrants(memorySessionToken);
  },

  async adminSaveLeadGrant(input: {
    grantId?: string;
    fullName: string;
    phone: string;
    languages?: SpokenLanguages;
    accessCode?: string;
  }): Promise<{
    grant: VolunteerLeadGrant;
    grants: VolunteerLeadGrant[];
    directory?: SupportDirectoryState;
  }> {
    const res = await tryBackendJson<{
      grant: VolunteerLeadGrant;
      grants: VolunteerLeadGrant[];
      directory?: SupportDirectoryState;
    }>(
      '/api/admin/lead-grants',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(input),
      },
      'Failed to save Volunteer Leader access code',
    );
    const result =
      res.kind === 'ok'
        ? res.data
        : await staticBackend.adminSaveLeadGrant(input, memorySessionToken);
    emitLocalRealtimeSync('directory');
    if (input.accessCode?.trim()) {
      void saveCloudLeadGrant({
        fullName: input.fullName,
        phone: input.phone,
        accessCode: input.accessCode,
      }).catch(() => undefined);
    }
    return result;
  },

  async adminDeleteLeadGrant(grantId: string): Promise<{
    grants: VolunteerLeadGrant[];
    directory?: SupportDirectoryState;
  }> {
    const existingGrants = await this.adminGetLeadGrants().catch(() => []);
    const targetGrant = existingGrants.find((g) => g.id === grantId);
    const res = await tryBackendJson<{
      grants: VolunteerLeadGrant[];
      directory?: SupportDirectoryState;
    }>(
      `/api/admin/lead-grants/${encodeURIComponent(grantId)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to revoke Volunteer Leader access code',
    );
    const result =
      res.kind === 'ok'
        ? {
            grants: res.data.grants || [],
            directory: res.data.directory,
          }
        : staticBackend.adminDeleteLeadGrant(grantId, memorySessionToken);
    emitLocalRealtimeSync('directory');
    if (targetGrant?.phone) {
      void deleteCloudLeadGrant(targetGrant.phone).catch(() => undefined);
    }
    return result;
  },

  async adminLookupVolunteerProfile(params: {
    name?: string;
    phone?: string;
  }): Promise<VolunteerUser | null> {
    const qs = new URLSearchParams();
    if (params.name?.trim()) qs.set('name', params.name.trim());
    if (params.phone?.trim()) qs.set('phone', params.phone.trim());
    const res = await tryBackendJson<{ profile: VolunteerUser | null }>(
      `/api/admin/volunteer-profile?${qs.toString()}`,
      {
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to look up volunteer profile',
    );
    if (res.kind === 'ok') return res.data.profile ?? null;
    return staticBackend.adminLookupVolunteerProfile(params, memorySessionToken);
  },

  async getPeerProfile(
    target: PeerProfileTarget,
    context: {
      viewer: VolunteerUser;
      effectiveViewerRole?: VolunteerRole;
      maskLeaderContacts?: boolean;
      shifts: ShiftSlot[];
      notifications: ShiftNotification[];
      directoryLeaders?: LeaderContact[];
    },
  ): Promise<PublicPeerProfile | null> {
    const previewRole =
      context.viewer.preferredRole === 'Admin' &&
      context.effectiveViewerRole &&
      context.effectiveViewerRole !== 'Admin'
        ? context.effectiveViewerRole
        : undefined;

    const res = await tryBackendJson<{ profile: PublicPeerProfile }>(
      '/api/users/peer-profile',
      {
        method: 'POST',
        headers: {
          ...authHeaders(),
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          userId: target.userId,
          accountKey: target.accountKey,
          fullName: target.fullName,
          nickname: target.nickname,
          phone: target.phone,
          role: target.role,
          languages: target.languages,
          participationMode: target.participationMode,
          shiftId: target.shiftId,
          maskLeaderContacts: Boolean(context.maskLeaderContacts),
          previewRole,
        }),
      },
      'Failed to load user profile',
    );
    if (res.kind === 'ok') {
      return res.data.profile ?? null;
    }

    // Static / GitHub Pages mode: ONLY Admins pull cloud volunteer accounts;
    // regular volunteers NEVER fetch raw peer PII documents from Firestore.
    const effectiveRole = previewRole || context.viewer.preferredRole;
    const authorizedUsersPool: VolunteerUser[] = [context.viewer];
    if (effectiveRole === 'Admin' && isFirebaseReady()) {
      const cloudAccounts = await listCloudVolunteerAccounts().catch(() => []);
      authorizedUsersPool.push(...cloudAccounts);
    }

    return staticBackend.getPeerProfile(target, {
      tokenOverride: memorySessionToken,
      viewerOverride: context.viewer,
      previewRole,
      maskLeaderContacts: context.maskLeaderContacts,
      shiftsOverride: context.shifts,
      notificationsOverride: context.notifications,
      directoryLeadersOverride: context.directoryLeaders,
      authorizedUsersPool,
    });
  },

  async adminRevokeOrDeleteCertificate(
    key: string,
  ): Promise<CertificateVerificationRecord[]> {
    const res = await tryBackendJson<{
      certificateRecords: CertificateVerificationRecord[];
    }>(
      `/api/admin/certificates/${encodeURIComponent(key)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to remove certificate record',
    );
    const records =
      res.kind === 'ok'
        ? res.data.certificateRecords
        : staticBackend.adminRevokeOrDeleteCertificate(
            key,
            memorySessionToken,
          );
    emitLocalRealtimeSync('certificates');
    return records;
  },

  async getNotifications(): Promise<{
    notifications: ShiftNotification[];
    unreadCount: number;
  }> {
    const res = await tryBackendJson<{
      notifications: ShiftNotification[];
      unreadCount: number;
    }>(
      '/api/notifications',
      {
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to load notifications',
    );
    if (res.kind === 'ok') {
      return {
        notifications: res.data.notifications || [],
        unreadCount: Number(res.data.unreadCount) || 0,
      };
    }
    return staticBackend.getNotifications(memorySessionToken);
  },

  async markNotificationsRead(notificationId?: string): Promise<{
    notifications: ShiftNotification[];
    unreadCount: number;
  }> {
    const res = await tryBackendJson<{
      notifications: ShiftNotification[];
      unreadCount: number;
    }>(
      '/api/notifications/read',
      {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(notificationId ? { notificationId } : {}),
      },
      'Failed to mark notifications read',
    );
    if (res.kind === 'ok') {
      return {
        notifications: res.data.notifications || [],
        unreadCount: Number(res.data.unreadCount) || 0,
      };
    }
    return staticBackend.markNotificationsRead(
      notificationId,
      memorySessionToken,
    );
  },

  async askSupportChatbot(payload: {
    message: string;
    history: Array<{ role: 'user' | 'model'; text: string }>;
    lang: UILanguage;
  }): Promise<{ reply: string }> {
    const res = await tryBackendJson<{ reply: string }>(
      '/api/support/chat',
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      },
      'Failed to get support assistant reply',
    );
    if (res.kind === 'no_backend') {
      throw new Error(
        'AI Support Assistant requires the live backend server (unavailable on static GitHub Pages). Please use the WhatsApp group or leader contacts above.',
      );
    }
    return { reply: String(res.data.reply || '') };
  },

  getCachedCommunityChatMessages(options?: {
    limit?: number;
    before?: string;
  }): { messages: CommunityChatMessage[]; hasMore: boolean } {
    return staticBackend.getCommunityChatMessages(options);
  },

  async getCommunityChatMessages(options?: {
    limit?: number;
    before?: string;
  }): Promise<{
    messages: CommunityChatMessage[];
    hasMore: boolean;
    oldestCursor?: CloudChatCursor | null;
    source: 'live' | 'cloud' | 'cache';
  }> {
    const pageLimit = Math.max(
      1,
      Math.min(
        COMMUNITY_CHAT_PAGE_SIZE,
        Math.floor(options?.limit || COMMUNITY_CHAT_PAGE_SIZE),
      ),
    );
    const params = new URLSearchParams();
    params.set('limit', String(pageLimit));
    if (options?.before) {
      params.set('before', options.before);
    }
    const res = await tryBackendJson<{
      messages: CommunityChatMessage[];
      hasMore: boolean;
    }>(
      `/api/chat/messages?${params.toString()}`,
      {
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to load community chat messages',
    );
    if (res.kind === 'ok') {
      const messages = Array.isArray(res.data.messages) ? res.data.messages : [];
      staticBackend.cacheCommunityChatMessages(messages, {
        replaceLatest: !options?.before,
      });
      return {
        messages,
        hasMore: Boolean(res.data.hasMore),
        source: 'live',
      };
    }

    // Static host (e.g., GitHub Pages): use resilient one-time Firestore getDocs (HTTPS, no WebSocket required)
    if (isFirebaseReady() && !options?.before) {
      const cloud = await fetchLatestCloudCommunityChat(pageLimit);
      staticBackend.cacheCommunityChatMessages(cloud.messages, {
        replaceLatest: true,
      });
      return {
        messages: cloud.messages,
        hasMore: cloud.hasMore,
        oldestCursor: cloud.oldestCursor,
        source: 'cloud',
      };
    }

    const cached = staticBackend.getCommunityChatMessages(options);
    return {
      ...cached,
      source: 'cache',
    };
  },

  async sendCommunityChatMessage(params: {
    text: string;
    viewer: VolunteerUser;
  }): Promise<CommunityChatMessage> {
    const res = await tryBackendJson<{ message: CommunityChatMessage }>(
      '/api/chat/messages',
      {
        method: 'POST',
        headers: {
          ...authHeaders(),
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ text: params.text }),
      },
      'Failed to send message',
    );

    let saved: CommunityChatMessage;
    if (res.kind === 'ok') {
      saved = res.data.message;
      // Mirror to Firestore when configured so static/cross-device listeners receive it too
      if (isFirebaseReady()) {
        void createCloudCommunityChatMessage({
          id: saved.id,
          user: params.viewer,
          text: saved.text,
        }).catch(() => undefined);
      }
    } else if (isFirebaseReady()) {
      saved = await createCloudCommunityChatMessage({
        user: params.viewer,
        text: params.text,
      });
      staticBackend.sendCommunityChatMessage(
        { text: saved.text, viewerOverride: params.viewer, messageOverride: saved },
        memorySessionToken,
      );
    } else {
      saved = staticBackend.sendCommunityChatMessage(
        { text: params.text, viewerOverride: params.viewer },
        memorySessionToken,
      );
    }

    emitLocalRealtimeSync('chat');
    return saved;
  },

  async deleteCommunityChatMessage(params: {
    messageId: string;
    viewer: VolunteerUser;
  }): Promise<string> {
    const res = await tryBackendJson<{ deletedId: string }>(
      `/api/chat/messages/${encodeURIComponent(params.messageId)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      },
      'Failed to delete message',
    );

    if (res.kind === 'ok') {
      if (isFirebaseReady()) {
        void deleteCloudCommunityChatMessage(params.messageId).catch(
          () => undefined,
        );
      }
    } else {
      if (isFirebaseReady()) {
        await deleteCloudCommunityChatMessage(params.messageId);
      }
      staticBackend.deleteCommunityChatMessage(
        params.messageId,
        memorySessionToken,
        params.viewer,
      );
    }

    emitLocalRealtimeSync('chat');
    return params.messageId;
  },
};

import {
  AppsScriptConfig,
  CertificateType,
  CertificateVerificationRecord,
  LeaderContact,
  ParticipationMode,
  RegistrationDeskType,
  ShiftCategory,
  ShiftNotification,
  ShiftSlot,
  ShiftStatus,
  SpokenLanguages,
  TimePeriod,
  UILanguage,
  VolunteerRole,
  VolunteerUser,
} from '../types/volunteer.ts';
import { GUIDELINE_SECTIONS, type GuidelineSection } from '../data/guidelinesData.ts';
import {
  buildInitialSchedule,
  HOSPITAL_CONTACT,
  LEADER_DIRECTORY,
  WHATSAPP_GROUP_INVITE_URL,
} from '../data/initialSchedule.ts';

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

// In-memory auth session token (never stored in localStorage/sessionStorage)
let memorySessionToken: string | null = null;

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
}

export const apiService = {
  async getLeadStatus(): Promise<{
    leadCodeConfigured: boolean;
    hasEnvLeadCode: boolean;
    adminEmail: string;
  }> {
    const res = await fetch('/api/auth/lead-status');
    if (!res.ok) throw new Error('Failed to check lead setup status');
    return res.json();
  },

  async getCurrentSession(): Promise<VolunteerUser | null> {
    try {
      const res = await fetch('/api/auth/me', {
        headers: authHeaders(),
        credentials: 'include',
      });
      if (!res.ok) return null;
      const data = await res.json();
      return (data.user as VolunteerUser) ?? null;
    } catch {
      return null;
    }
  },

  async logoutSession(): Promise<void> {
    setMemorySessionToken(null);
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    }).catch(() => undefined);
  },

  async exchangeGoogleSession(
    googleAccessToken: string,
  ): Promise<{ token: string; user: VolunteerUser }> {
    const res = await fetch('/api/auth/google-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ googleAccessToken }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Google session exchange failed');
    setMemorySessionToken(data.token);
    return data;
  },

  async claimLeadCode(
    accessCode: string,
  ): Promise<{ ok: boolean; user?: VolunteerUser }> {
    const res = await fetch('/api/auth/claim-lead-code', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ accessCode }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to claim coordinator code');
    return data;
  },

  async getSchedule(appsScriptUrl?: string): Promise<{
    shifts: ShiftSlot[];
    directory?: SupportDirectoryState;
    guidelines?: GuidelineSection[];
    certificateRecords?: CertificateVerificationRecord[];
    appsScriptConnected?: boolean;
    appsScriptRowCount?: number;
  }> {
    let data: {
      shifts?: ShiftSlot[];
      directory?: SupportDirectoryState;
      guidelines?: GuidelineSection[];
      certificateRecords?: CertificateVerificationRecord[];
      error?: string;
    } | null = null;

    try {
      const res = await fetch('/api/schedule', { headers: authHeaders() });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        data = await res.json();
      } else if (!res.ok && contentType.includes('application/json')) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to load schedule');
      }
    } catch (err) {
      // Static hosts (like GitHub Pages) have no /api/schedule server; fall back cleanly below.
      if (err instanceof Error && err.message === 'Failed to load schedule') {
        throw err;
      }
    }

    if (!data || !Array.isArray(data.shifts)) {
      data = {
        shifts: buildInitialSchedule(),
        directory: {
          leaders: LEADER_DIRECTORY,
          hospitalContact: HOSPITAL_CONTACT,
          whatsappInviteUrl: WHATSAPP_GROUP_INVITE_URL,
        },
        guidelines: GUIDELINE_SECTIONS,
        certificateRecords: [],
      };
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
            (gsData.scheduleRows?.length || 0) + (gsData.registrationRows?.length || 0);
        }
      } catch {
        // Ignore Apps Script CORS/network errors during initial load
      }
    }

    return {
      shifts: data.shifts as ShiftSlot[],
      directory: data.directory as SupportDirectoryState | undefined,
      guidelines: data.guidelines as GuidelineSection[] | undefined,
      certificateRecords: data.certificateRecords as
        | CertificateVerificationRecord[]
        | undefined,
      appsScriptConnected,
      appsScriptRowCount,
    };
  },

  async registerVolunteer(
    input: {
      fullName: string;
      phone: string;
      password: string;
      email?: string;
      languages: SpokenLanguages;
      preferredRole: VolunteerRole;
      participationMode?: ParticipationMode;
      leadAccessCode?: string;
    },
    appsScriptUrl?: string,
  ): Promise<{ token: string; user: VolunteerUser }> {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || 'Registration failed') as Error & {
        needsLeadSetup?: boolean;
      };
      err.needsLeadSetup = Boolean(data.needsLeadSetup);
      throw err;
    }

    setMemorySessionToken(data.token);

    if (appsScriptUrl) {
      await callAppsScriptPost(appsScriptUrl, {
        action: 'registerVolunteer',
        id: data.user.id,
        fullName: data.user.fullName,
        phone: data.user.phone,
        email: data.user.email || '',
        languages: data.user.languages,
        preferredRole: data.user.preferredRole,
      }).catch(() => undefined);
    }

    return data;
  },

  async loginVolunteer(
    input: { phone: string; password: string },
    appsScriptUrl?: string,
  ): Promise<{ token: string; user: VolunteerUser }> {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Invalid credentials');

    setMemorySessionToken(data.token);

    if (appsScriptUrl) {
      await callAppsScriptPost(appsScriptUrl, {
        action: 'loginVolunteer',
        phone: input.phone,
      }).catch(() => undefined);
    }

    return data;
  },

  async getResetCodeStatus(): Promise<{
    resetCodeConfigured: boolean;
    hasEnvResetCode: boolean;
  }> {
    const res = await fetch('/api/auth/reset-code-status');
    if (!res.ok) throw new Error('Failed to check reset code setup status');
    return res.json();
  },

  async setupVolunteerResetCode(
    resetCode: string,
    leadAccessCode?: string,
  ): Promise<{ ok: boolean; resetCodeConfigured: boolean }> {
    const res = await fetch('/api/auth/setup-reset-code', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ resetCode, leadAccessCode }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save reset code');
    return data;
  },

  async resetPasswordWithCode(input: {
    phone: string;
    resetCode: string;
    newPassword: string;
  }): Promise<{ ok: boolean; token: string; user: VolunteerUser }> {
    const res = await fetch('/api/auth/forgot-password/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to reset password');
    setMemorySessionToken(data.token);
    return data;
  },

  async changePassword(input: {
    currentPassword?: string;
    newPassword: string;
  }): Promise<{ ok: boolean }> {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to change password');
    return data;
  },

  async updateProfile(input: {
    fullName?: string;
    phone?: string;
    email?: string;
    languages?: SpokenLanguages;
    preferredRole?: VolunteerRole;
    participationMode?: ParticipationMode;
    leadAccessCode?: string;
  }): Promise<{ user: VolunteerUser }> {
    const res = await fetch('/api/auth/profile', {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update profile');
    return data;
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
    const res = await fetch(`/api/shifts/${encodeURIComponent(shift.id)}/book`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(options || {}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to join shift');

    if (appsScriptUrl) {
      await callAppsScriptPost(appsScriptUrl, {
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
      shift: data.shift as ShiftSlot,
      pendingAdminApproval: Boolean(data.pendingAdminApproval),
    };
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
    const res = await fetch(`/api/shifts/${encodeURIComponent(shift.id)}/leave`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(options || {}),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || 'Cannot cancel shift') as Error & {
        code?: string;
      };
      err.code = data.code;
      throw err;
    }
    return {
      shift: data.shift as ShiftSlot,
      pendingCancelApproval: Boolean(data.pendingCancelApproval),
      withdrewCancelRequest: Boolean(data.withdrewCancelRequest),
    };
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
    const res = await fetch(`/api/shifts/${encodeURIComponent(shiftId)}/my-slot`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || 'Cannot update shift') as Error & {
        code?: string;
      };
      err.code = data.code;
      throw err;
    }
    return data as {
      moved: boolean;
      pendingAdminApproval?: boolean;
      shift: ShiftSlot;
      sourceShift?: ShiftSlot;
    };
  },

  async updateShiftStatus(
    shift: ShiftSlot,
    status: ShiftStatus,
    participantId?: string,
    appsScriptUrl?: string,
  ): Promise<ShiftSlot> {
    const res = await fetch(`/api/shifts/${encodeURIComponent(shift.id)}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status, participantId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update status');

    if (appsScriptUrl) {
      await callAppsScriptPost(appsScriptUrl, {
        action: 'updateShiftStatus',
        shiftId: shift.id,
        category: shift.category,
        date: shift.date,
        timeRange: shift.timeRange,
        activities: shift.activities.join(', '),
        status,
      }).catch(() => undefined);
    }

    return data.shift as ShiftSlot;
  },

  async addActivityIdea(
    shift: ShiftSlot,
    text: string,
    authorName?: string,
    appsScriptUrl?: string,
  ): Promise<ShiftSlot> {
    const res = await fetch(`/api/shifts/${encodeURIComponent(shift.id)}/ideas`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ text, authorName }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add activity idea');

    if (appsScriptUrl) {
      await callAppsScriptPost(appsScriptUrl, {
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

    return data.shift as ShiftSlot;
  },

  async syncFromWorkspace(shifts: ShiftSlot[]): Promise<ShiftSlot[]> {
    const res = await fetch('/api/schedule/sync', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ shifts }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save synced shifts');
    return data.shifts as ShiftSlot[];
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
    isPrepWindow?: boolean;
  }): Promise<ShiftSlot> {
    const res = await fetch('/api/admin/shifts', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create shift');
    return data.shift as ShiftSlot;
  },

  async adminUpdateShift(
    shiftId: string,
    payload: Partial<ShiftSlot>,
  ): Promise<ShiftSlot> {
    const res = await fetch(`/api/admin/shifts/${encodeURIComponent(shiftId)}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update shift');
    return data.shift as ShiftSlot;
  },

  async adminDeleteShift(shiftId: string): Promise<void> {
    const res = await fetch(`/api/admin/shifts/${encodeURIComponent(shiftId)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to delete shift');
  },

  async adminRemoveCalendarDate(
    date: string,
    scope: 'project' | 'prep' | 'all' = 'project',
  ): Promise<{ removedShiftIds: string[]; shifts: ShiftSlot[] }> {
    const res = await fetch(
      `/api/admin/calendar-dates/${encodeURIComponent(date)}?scope=${encodeURIComponent(scope)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
      },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to remove calendar date');
    return {
      removedShiftIds: data.removedShiftIds as string[],
      shifts: data.shifts as ShiftSlot[],
    };
  },

  async adminAddParticipant(
    shiftId: string,
    payload: {
      name: string;
      phone: string;
      email?: string;
      languages: SpokenLanguages;
      role: VolunteerRole;
      participationMode?: ParticipationMode;
      status?: ShiftStatus;
    },
  ): Promise<ShiftSlot> {
    const res = await fetch(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants`,
      {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add volunteer');
    return data.shift as ShiftSlot;
  },

  async adminUpdateParticipant(
    shiftId: string,
    participantId: string,
    payload: {
      name?: string;
      phone?: string;
      email?: string;
      languages?: SpokenLanguages;
      role?: VolunteerRole;
      participationMode?: ParticipationMode;
      status?: ShiftStatus;
    },
  ): Promise<ShiftSlot> {
    const res = await fetch(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}`,
      {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update volunteer');
    return data.shift as ShiftSlot;
  },

  async adminDecideShiftApproval(
    shiftId: string,
    participantId: string,
    decision: 'approve' | 'decline',
  ): Promise<ShiftSlot> {
    const res = await fetch(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}/approval`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ decision }),
      },
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to update volunteer approval');
    }
    return data.shift as ShiftSlot;
  },

  async decideCancelRequest(
    shiftId: string,
    participantId: string,
    decision: 'approve' | 'decline',
    note?: string,
  ): Promise<ShiftSlot> {
    const res = await fetch(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}/cancel-decision`,
      {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ decision, note }),
      },
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to process cancellation decision');
    }
    return data.shift as ShiftSlot;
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
    const res = await fetch('/api/admin/online-volunteer', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to record online volunteer');
    return data.shift as ShiftSlot;
  },

  async adminRemoveParticipant(
    shiftId: string,
    participantId: string,
  ): Promise<ShiftSlot> {
    const res = await fetch(
      `/api/admin/shifts/${encodeURIComponent(shiftId)}/participants/${encodeURIComponent(participantId)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
      },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to remove volunteer');
    return data.shift as ShiftSlot;
  },

  async adminUpdateDirectory(
    payload: Partial<SupportDirectoryState>,
  ): Promise<SupportDirectoryState> {
    const res = await fetch('/api/admin/directory', {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update directory');
    return data.directory as SupportDirectoryState;
  },

  async adminUpdateGuidelines(
    guidelines: GuidelineSection[],
  ): Promise<GuidelineSection[]> {
    const res = await fetch('/api/admin/guidelines', {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ guidelines }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update guidelines');
    return data.guidelines as GuidelineSection[];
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
    const res = await fetch('/api/admin/certificates/verify', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to update certificate verification');
    }
    return data as {
      record: CertificateVerificationRecord;
      certificateRecords: CertificateVerificationRecord[];
    };
  },

  async adminGetRegisteredUsers(): Promise<VolunteerUser[]> {
    const res = await fetch('/api/admin/registered-users', {
      headers: authHeaders(),
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load registered users');
    }
    return (data.users as VolunteerUser[]) || [];
  },

  async adminLookupVolunteerProfile(params: {
    name?: string;
    phone?: string;
  }): Promise<VolunteerUser | null> {
    const qs = new URLSearchParams();
    if (params.name?.trim()) qs.set('name', params.name.trim());
    if (params.phone?.trim()) qs.set('phone', params.phone.trim());
    const res = await fetch(`/api/admin/volunteer-profile?${qs.toString()}`, {
      headers: authHeaders(),
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to look up volunteer profile');
    }
    return (data.profile as VolunteerUser | null) ?? null;
  },

  async adminRevokeOrDeleteCertificate(
    key: string,
  ): Promise<CertificateVerificationRecord[]> {
    const res = await fetch(
      `/api/admin/certificates/${encodeURIComponent(key)}`,
      {
        method: 'DELETE',
        headers: authHeaders(),
      },
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to remove certificate record');
    }
    return data.certificateRecords as CertificateVerificationRecord[];
  },

  async getNotifications(): Promise<{
    notifications: ShiftNotification[];
    unreadCount: number;
  }> {
    const res = await fetch('/api/notifications', {
      headers: authHeaders(),
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load notifications');
    }
    return {
      notifications: (data.notifications as ShiftNotification[]) || [],
      unreadCount: Number(data.unreadCount) || 0,
    };
  },

  async markNotificationsRead(notificationId?: string): Promise<{
    notifications: ShiftNotification[];
    unreadCount: number;
  }> {
    const res = await fetch('/api/notifications/read', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(notificationId ? { notificationId } : {}),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to mark notifications read');
    }
    return {
      notifications: (data.notifications as ShiftNotification[]) || [],
      unreadCount: Number(data.unreadCount) || 0,
    };
  },

  async askSupportChatbot(payload: {
    message: string;
    history: Array<{ role: 'user' | 'model'; text: string }>;
    lang: UILanguage;
  }): Promise<{ reply: string }> {
    const res = await fetch('/api/support/chat', {
      method: 'POST',
      headers: authHeaders(),
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(
        'AI Support Assistant requires the live backend server (unavailable on static GitHub Pages). Please use the WhatsApp group or leader contacts above.',
      );
    }
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to get support assistant reply');
    }
    return { reply: String(data.reply || '') };
  },
};

import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import {
  auth,
  createAdminOnlyAuthError,
  isMainAdminEmail,
  MAIN_ADMIN_EMAIL,
} from '../firebase.ts';
import { DriveFileItem, ShiftSlot } from '../types/volunteer.ts';
import {
  getSortedDistinctParticipantRoleLabels,
  sortShiftParticipants,
} from '../utils/shiftHelpers.ts';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.readonly',
];

export function isWorkspaceAuthEnabled(): boolean {
  return Boolean(auth);
}

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  prompt: 'select_account',
  login_hint: MAIN_ADMIN_EMAIL,
});

let isSigningIn = false;
// Access token strictly cached in memory only (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export const initWorkspaceAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
) => {
  if (!auth) {
    onAuthFailure?.();
    return () => {};
  }
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user && user.emailVerified && isMainAdminEmail(user.email)) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleWorkspaceSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  if (!auth) {
    throw new Error('Google Sign-In is unavailable on this host.');
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    if (!result.user.emailVerified || !isMainAdminEmail(result.user.email)) {
      cachedAccessToken = null;
      await auth.signOut().catch(() => undefined);
      throw createAdminOnlyAuthError();
    }
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Google Workspace access token.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getWorkspaceAccessToken = (): string | null => cachedAccessToken;

export const googleWorkspaceSignOut = async (): Promise<void> => {
  if (auth) {
    await auth.signOut().catch(() => undefined);
  }
  cachedAccessToken = null;
};

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheetNames: string[];
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
): Promise<SpreadsheetMetadata> {
  if (!cachedAccessToken) {
    throw new Error('Sign in with Google first to access Google Sheets.');
  }
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${cachedAccessToken}` },
    },
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message || 'Failed to load spreadsheet metadata.');
  }
  const sheetNames: string[] = Array.isArray(data.sheets)
    ? data.sheets
        .map((s: { properties?: { title?: string } }) => s.properties?.title)
        .filter((t: unknown): t is string => typeof t === 'string')
    : [];

  return {
    spreadsheetId,
    title: data.properties?.title || 'Google Spreadsheet',
    sheetNames,
  };
}

export async function readSheetValues(
  spreadsheetId: string,
  range: string,
): Promise<string[][]> {
  if (!cachedAccessToken) {
    throw new Error('Sign in with Google first to read Google Sheets.');
  }
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    {
      headers: { Authorization: `Bearer ${cachedAccessToken}` },
    },
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message || 'Failed to read spreadsheet values.');
  }
  return Array.isArray(data.values) ? (data.values as string[][]) : [];
}

/**
 * Writes the current volunteer schedule into the selected Google Spreadsheet.
 * MUST ONLY be called after the user confirms via the explicit Confirmation Dialog.
 */
export async function syncScheduleToGoogleSheet(
  spreadsheetId: string,
  shifts: ShiftSlot[],
): Promise<{ updatedRows: number; tabUsed: string; spreadsheetTitle: string }> {
  if (!cachedAccessToken) {
    throw new Error('Sign in with Google first to update Google Sheets.');
  }

  const meta = await fetchSpreadsheetMetadata(spreadsheetId);
  const tabUsed =
    meta.sheetNames.find((n) => n === 'Schedule') ||
    meta.sheetNames[0];

  if (!tabUsed) {
    throw new Error('No sheet tabs found in this spreadsheet.');
  }

  const headerRow = [
    'ShiftID',
    'Date (ວ.ດ.ປ)',
    'Time (ເວລາ)',
    'Activity(ies) (ໜ້າວຽກ)',
    'Can Speak? (ເວົ້າໄດ້)',
    'Your Role (ຄວາມຮັບຜິດຊອບ)',
    'Volunteer Info',
    'Status',
    'Capacity',
  ];

  const dataRows = shifts.map((s) => {
    const sortedParticipants = sortShiftParticipants(s.participants);
    const sortedRoles = getSortedDistinctParticipantRoleLabels(
      sortedParticipants,
      'en',
    );
    return [
      s.id,
      s.date,
      s.timeRange,
      s.activities.join(', '),
      Array.from(new Set(sortedParticipants.map((p) => p.languages))).join(
        ' / ',
      ) || 'LA',
      sortedRoles.length > 0
        ? sortedRoles.join(', ')
        : s.leaders.length
          ? `Leads: ${s.leaders.join(', ')}`
          : 'Volunteer',
      sortedParticipants
        .map((p) => {
          const modeLabel =
            p.participationMode === 'online' || s.category === 'online'
              ? 'Online'
              : 'On-Site';
          return `${p.name} (${p.role} · ${modeLabel} · ${p.status}) - ${p.phone}`;
        })
        .join(' | '),
      s.status,
      `${s.participants.length}/${s.maxVolunteers} (Min ${s.minVolunteers})`,
    ];
  });

  const values = [headerRow, ...dataRows];
  const range = `${tabUsed}!A1:I${values.length}`;

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cachedAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ range, values }),
    },
  );
  const out = await res.json();
  if (!res.ok) {
    throw new Error(out.error?.message || 'Failed to update Google Sheet.');
  }

  return {
    updatedRows: dataRows.length,
    tabUsed,
    spreadsheetTitle: meta.title,
  };
}

export async function listDriveFiles(searchQuery?: string): Promise<DriveFileItem[]> {
  if (!cachedAccessToken) {
    throw new Error('Sign in with Google first to browse Google Drive files.');
  }
  const qParts = ['trashed = false'];
  if (searchQuery && searchQuery.trim()) {
    const escaped = searchQuery.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('pageSize', '20');
  url.searchParams.set('fields', 'files(id,name,mimeType,webViewLink,modifiedTime)');
  url.searchParams.set('orderBy', 'modifiedTime desc');
  url.searchParams.set('q', qParts.join(' and '));

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message || 'Failed to list Google Drive files.');
  }
  return Array.isArray(data.files) ? (data.files as DriveFileItem[]) : [];
}

import { initializeApp, getApps, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { DriveFileItem, ShiftSlot } from '../types/volunteer.ts';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.readonly',
];

const configModules = import.meta.glob<{ default?: FirebaseOptions }>(
  '/firebase-applet-config.json',
  { eager: true },
);
const fileConfig =
  configModules['/firebase-applet-config.json']?.default || null;

const envConfig: FirebaseOptions | null =
  import.meta.env.VITE_FIREBASE_API_KEY &&
  import.meta.env.VITE_FIREBASE_PROJECT_ID
    ? {
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
        appId: import.meta.env.VITE_FIREBASE_APP_ID,
        storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      }
    : null;

const firebaseConfig = fileConfig || envConfig;

let auth: ReturnType<typeof getAuth> | null = null;
try {
  if (firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId) {
    const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    auth = getAuth(app);
  }
} catch (err) {
  console.warn('Firebase workspace auth disabled on this host:', err);
}

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));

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
    if (user) {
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

  const dataRows = shifts.map((s) => [
    s.id,
    s.date,
    s.timeRange,
    s.activities.join(', '),
    Array.from(new Set(s.participants.map((p) => p.languages))).join(' / ') || 'LA',
    s.leaders.length ? `Leads: ${s.leaders.join(', ')}` : 'Volunteer',
    s.participants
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
  ]);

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

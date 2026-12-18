import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const MAIN_ADMIN_EMAIL = 'mailokhamsay@gmail.com';

export function isMainAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === MAIN_ADMIN_EMAIL);
}

export function getFirebaseAuthSettingsUrl(): string {
  const projectId = firebaseConfig?.projectId || 'gen-lang-client-0752720402';
  return `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/authentication/settings`;
}

export function createAdminOnlyAuthError(): Error & { code: string } {
  const err = new Error(
    `Google Sign-In is reserved for the Main Admin account (${MAIN_ADMIN_EMAIL}) only. Volunteers should register or log in using phone and password.`,
  ) as Error & { code: string };
  err.code = 'auth/admin-only';
  return err;
}

export interface FormattedAuthError {
  message: string;
  isUnauthorizedDomain?: boolean;
  isAdminOnly?: boolean;
  hostname?: string;
  consoleUrl?: string;
}

export function formatFirebaseAuthError(
  error: unknown,
  lang: 'en' | 'lo' = 'en',
): FormattedAuthError {
  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMsg = error instanceof Error ? error.message : String(error || '');
  const combined = `${rawCode} ${rawMsg}`.toLowerCase();

  if (combined.includes('auth/unauthorized-domain')) {
    const hostname =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'mailokhamsay.github.io';
    const consoleUrl = getFirebaseAuthSettingsUrl();
    return {
      isUnauthorizedDomain: true,
      hostname,
      consoleUrl,
      message:
        lang === 'lo'
          ? `ໂດເມນ "${hostname}" ຍັງບໍ່ໄດ້ຮັບອະນຸຍາດໃນ Firebase Authentication. ກະລຸນາເພີ່ມ "${hostname}" ໃນ Firebase Console → Authentication → Settings → Authorized domains ແລ້ວລອງໃໝ່.`
          : `The domain "${hostname}" is not yet authorized in Firebase Authentication. Add "${hostname}" under Firebase Console → Authentication → Settings → Authorized domains, then try again.`,
    };
  }

  if (combined.includes('auth/admin-only')) {
    return {
      isAdminOnly: true,
      message:
        lang === 'lo'
          ? `ການເຂົ້າລະບົບດ້ວຍ Google ສະຫງວນໄວ້ສະເພາະບັນຊີຜູ້ດູແລຫຼັກ (${MAIN_ADMIN_EMAIL}) ເທົ່ານັ້ນ. ອາສາສະໝັກກະລຸນາລົງທະບຽນ ຫຼື ເຂົ້າລະບົບດ້ວຍເບີໂທ ແລະ ລະຫັດຜ່ານ.`
          : `Google Sign-In is reserved for the Main Admin account (${MAIN_ADMIN_EMAIL}) only. Volunteers should register or log in with phone and password.`,
    };
  }

  if (
    combined.includes('auth/popup-closed-by-user') ||
    combined.includes('auth/cancelled-popup-request')
  ) {
    return {
      message:
        lang === 'lo'
          ? 'ໜ້າຕ່າງເຂົ້າລະບົບ Google ຖືກປິດກ່ອນສຳເລັດ. ກະລຸນາລອງໃໝ່.'
          : 'Google sign-in popup was closed before completing. Please try again.',
    };
  }

  if (combined.includes('auth/popup-blocked')) {
    return {
      message:
        lang === 'lo'
          ? 'ບຣາວເຊີໄດ້ບລັອກໜ້າຕ່າງປັອບອັບ Google. ກະລຸນາອະນຸຍາດປັອບອັບແລ້ວລອງໃໝ່.'
          : 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.',
    };
  }

  return {
    message:
      rawMsg ||
      (lang === 'lo'
        ? 'ເຂົ້າລະບົບດ້ວຍ Google ບໍ່ສຳເລັດ.'
        : 'Google sign-in failed.'),
  };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let app: FirebaseApp | null = null;
let db: Firestore | null = null;
let auth: Auth | null = null;

try {
  if (firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId) {
    app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    db = firebaseConfig.firestoreDatabaseId
      ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
      : getFirestore(app);
    auth = getAuth(app);
  }
} catch (err) {
  console.warn('Firebase initialization skipped:', err);
}

export { app, db, auth, firebaseConfig };

export function isFirebaseReady(): boolean {
  return Boolean(app && db && auth);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({
  prompt: 'select_account',
  login_hint: MAIN_ADMIN_EMAIL,
});

let lastFirebaseGoogleAccessToken: string | null = null;

export function getLastFirebaseGoogleAccessToken(): string | null {
  return lastFirebaseGoogleAccessToken;
}

export async function firebaseGoogleSignIn(): Promise<User> {
  if (!auth) {
    throw new Error('Firebase Auth is not configured on this host.');
  }
  const result = await signInWithPopup(auth, basicGoogleProvider);
  if (!result.user.emailVerified || !isMainAdminEmail(result.user.email)) {
    lastFirebaseGoogleAccessToken = null;
    await signOut(auth).catch(() => undefined);
    throw createAdminOnlyAuthError();
  }
  const credential = GoogleAuthProvider.credentialFromResult(result);
  lastFirebaseGoogleAccessToken = credential?.accessToken || null;
  return result.user;
}

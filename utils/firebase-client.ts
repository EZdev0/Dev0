import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
  Auth,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  getDocFromServer,
  Firestore,
} from 'firebase/firestore';
import { maskEmailAddress } from './free-ai-pool';
import {
  FirebaseWebConfig,
  normalizeFirebaseWebConfig,
  readClientExpoPublicFirebaseConfig,
  formatFirebaseAuthError,
} from './firebase-config';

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
    userId?: string;
    emailMasked?: string;
    emailVerified?: boolean;
    isAnonymous?: boolean;
  };
}

let cachedConfig: FirebaseWebConfig | null = readClientExpoPublicFirebaseConfig();
let configFetchPromise: Promise<FirebaseWebConfig | null> | null = null;
let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

/**
 * Allows runtime/test injection of a validated Firebase config without committing keys to Git.
 */
export function setFirebaseConfigForRuntime(rawConfig: unknown): FirebaseWebConfig | null {
  cachedConfig = normalizeFirebaseWebConfig(rawConfig);
  return cachedConfig;
}

/**
 * Resets cached config and SDK handles (intended for automated tests).
 */
export function resetFirebaseClientForTests(): void {
  cachedConfig = readClientExpoPublicFirebaseConfig();
  configFetchPromise = null;
  appInstance = null;
  authInstance = null;
  dbInstance = null;
}

export function isFirebaseConfigured(): boolean {
  if (!cachedConfig) {
    cachedConfig = readClientExpoPublicFirebaseConfig();
  }
  return Boolean(cachedConfig);
}

/**
 * Resolves Firebase Web SDK configuration from build-time `EXPO_PUBLIC_FIREBASE_*` env vars
 * or, on Web, asynchronously from the server runtime endpoint `/api/firebase-config`.
 */
export async function ensureFirebaseConfig(): Promise<FirebaseWebConfig | null> {
  if (cachedConfig) return cachedConfig;

  const envConfig = readClientExpoPublicFirebaseConfig();
  if (envConfig) {
    cachedConfig = envConfig;
    return cachedConfig;
  }

  // On web runtimes (AI Studio, Netlify, localhost), hydrate from `/api/firebase-config`
  if (typeof fetch !== 'undefined') {
    if (!configFetchPromise) {
      configFetchPromise = (async () => {
        try {
          const url =
            typeof window !== 'undefined' && window.location?.origin
              ? `${window.location.origin}/api/firebase-config`
              : '/api/firebase-config';
          const res = await fetch(url, {
            method: 'GET',
            headers: { Accept: 'application/json' },
          });
          if (!res.ok) return null;
          const payload = (await res.json()) as { configured?: boolean; config?: unknown };
          const normalized = normalizeFirebaseWebConfig(payload?.config);
          if (normalized) {
            cachedConfig = normalized;
          }
          return normalized;
        } catch (err) {
          console.warn('[Firebase] Runtime config fetch failed:', err);
          return null;
        } finally {
          configFetchPromise = null;
        }
      })();
    }
    return configFetchPromise;
  }

  return null;
}

export function getFirebaseClient(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
} | null {
  if (!isFirebaseConfigured() || !cachedConfig) return null;
  try {
    if (!appInstance) {
      appInstance = getApps().length > 0 ? getApp() : initializeApp(cachedConfig);
    }
    if (!authInstance) {
      authInstance = getAuth(appInstance);
    }
    if (!dbInstance) {
      dbInstance = cachedConfig.firestoreDatabaseId
        ? getFirestore(appInstance, cachedConfig.firestoreDatabaseId)
        : getFirestore(appInstance);
    }
    return { app: appInstance, auth: authInstance, db: dbInstance };
  } catch (err) {
    console.warn('[Firebase] Initialization warning:', err);
    return null;
  }
}

export async function ensureFirebaseClient(): Promise<{
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
} | null> {
  const existing = getFirebaseClient();
  if (existing) return existing;
  const resolved = await ensureFirebaseConfig();
  if (!resolved) return null;
  return getFirebaseClient();
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): FirestoreErrorInfo {
  const client = getFirebaseClient();
  const currentUser = client?.auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      emailMasked: currentUser?.email ? maskEmailAddress(currentUser.email) : undefined,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export async function testFirestoreConnection(): Promise<boolean> {
  const client = await ensureFirebaseClient();
  if (!client) return false;
  try {
    await getDocFromServer(doc(client.db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInWithFirebaseGooglePopup(): Promise<{
  uid: string;
  email: string;
  displayName: string;
  idToken: string;
}> {
  const client = await ensureFirebaseClient();
  if (!client) {
    throw new Error(
      'Firebase Auth is not configured. Set FIREBASE_CONFIG_JSON (or EXPO_PUBLIC_FIREBASE_*) in GitHub/Netlify environment secrets or provide a local firebase-applet-config.json.',
    );
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  let user: FirebaseUser;
  try {
    const cred = await signInWithPopup(client.auth, provider);
    user = cred.user;
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }

  const idToken = await user.getIdToken();
  const email = user.email || `${user.uid}@google-auth.user`;
  const displayName = user.displayName || email.split('@')[0];

  // Sync masked user governance record to Firestore
  try {
    const now = Date.now();
    await setDoc(
      doc(client.db, 'users', user.uid),
      {
        id: user.uid,
        maskedEmail: maskEmailAddress(email),
        displayName,
        authProvider: 'google',
        role: 'user',
        status: 'active',
        tokenQuota: 0,
        tokensConsumed: 0,
        createdAt: now,
        lastActiveAt: now,
      },
      { merge: true },
    );
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `users/${user.uid}`);
  }

  return {
    uid: user.uid,
    email,
    displayName,
    idToken,
  };
}

export async function signOutFirebaseUser(): Promise<void> {
  const client = await ensureFirebaseClient();
  if (!client) return;
  await signOut(client.auth);
}

export function subscribeToFirebaseAuth(
  callback: (user: FirebaseUser | null) => void,
): () => void {
  const syncClient = getFirebaseClient();
  if (syncClient) {
    return onAuthStateChanged(syncClient.auth, callback);
  }

  let disposed = false;
  let innerUnsub: (() => void) | null = null;

  ensureFirebaseClient()
    .then(client => {
      if (disposed || !client) return;
      innerUnsub = onAuthStateChanged(client.auth, callback);
    })
    .catch(() => {
      // Non-fatal: app continues in local guest mode until Firebase secrets are configured
    });

  return () => {
    disposed = true;
    if (innerUnsub) {
      innerUnsub();
      innerUnsub = null;
    }
  };
}

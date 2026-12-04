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
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  getDocFromServer,
  Firestore,
} from 'firebase/firestore';
import {
  GovernanceRole,
  NEUTRAL_UNSET_USERNAME,
  enforceSingleOwnerRole,
  isVerifiedOwnerIdentity,
  maskEmailAddress,
  validateUsername,
} from './free-ai-pool';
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

export interface FirestoreUserProfileRecord {
  id: string;
  maskedEmail: string;
  displayName: string;
  username?: string;
  usernameSet: boolean;
  authProvider: 'google' | 'local' | 'guest';
  role: GovernanceRole;
  status: 'active' | 'timeout' | 'suspended';
  tokenQuota: number;
  tokensConsumed: number;
  createdAt: number;
  lastActiveAt: number;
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
          const payload = (await res.json().catch(() => null)) as { configured?: boolean; config?: unknown } | null;
          if (!payload || payload.configured === false) {
            return null;
          }
          const normalized = normalizeFirebaseWebConfig(payload.config);
          if (normalized) {
            cachedConfig = normalized;
          }
          return normalized;
        } catch {
          // Graceful offline / guest-mode fallback when /api/firebase-config is unavailable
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

function parseFirestoreUserDoc(
  uid: string,
  data: Record<string, unknown> | undefined,
  email?: string | null,
  emailVerified: boolean = false,
): FirestoreUserProfileRecord {
  const now = Date.now();
  const rawRole = typeof data?.role === 'string' ? data.role : 'user';
  const role = enforceSingleOwnerRole(rawRole, email, emailVerified, 'google');
  const rawUsername = typeof data?.username === 'string' ? data.username : '';
  const usernameCheck = validateUsername(rawUsername);
  const usernameSet = Boolean(data?.usernameSet && usernameCheck.valid);
  const username = usernameSet ? usernameCheck.normalized : undefined;
  const displayName = username || NEUTRAL_UNSET_USERNAME;
  const status =
    data?.status === 'timeout' || data?.status === 'suspended' ? data.status : 'active';

  return {
    id: uid,
    maskedEmail:
      typeof data?.maskedEmail === 'string' && data.maskedEmail.trim()
        ? data.maskedEmail.trim()
        : maskEmailAddress(email || ''),
    displayName,
    username,
    usernameSet,
    authProvider:
      data?.authProvider === 'google' || data?.authProvider === 'local' || data?.authProvider === 'guest'
        ? data.authProvider
        : 'google',
    role,
    status,
    tokenQuota: typeof data?.tokenQuota === 'number' && data.tokenQuota >= 0 ? data.tokenQuota : 0,
    tokensConsumed:
      typeof data?.tokensConsumed === 'number' && data.tokensConsumed >= 0
        ? data.tokensConsumed
        : 0,
    createdAt: typeof data?.createdAt === 'number' && data.createdAt > 0 ? data.createdAt : now,
    lastActiveAt:
      typeof data?.lastActiveAt === 'number' && data.lastActiveAt > 0 ? data.lastActiveAt : now,
  };
}

/**
 * Fetches the authoritative Firestore user profile (custom username, usernameSet, role, quotas).
 * Enforces the Exclusive Single-Owner Lock and never derives a username from the email prefix.
 */
export async function fetchFirestoreUserProfile(
  uid: string,
  email?: string | null,
  emailVerified: boolean = false,
): Promise<FirestoreUserProfileRecord | null> {
  const client = await ensureFirebaseClient();
  if (!client || !uid) return null;
  try {
    const snap = await getDoc(doc(client.db, 'users', uid));
    if (!snap.exists()) return null;
    return parseFirestoreUserDoc(uid, snap.data(), email, emailVerified);
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `users/${uid}`);
    return null;
  }
}

/**
 * Reads the authoritative governance role for an authenticated Firebase user from Firestore,
 * strictly enforcing the Exclusive Single-Owner Lock.
 */
export async function fetchFirestoreUserRole(
  uid: string,
  email?: string | null,
  emailVerified: boolean = false,
): Promise<GovernanceRole> {
  if (isVerifiedOwnerIdentity(email, emailVerified)) {
    return 'owner';
  }
  const profile = await fetchFirestoreUserProfile(uid, email, emailVerified);
  return enforceSingleOwnerRole(profile?.role, email, emailVerified, 'google');
}

/**
 * Persists a user's chosen custom username in Firestore under `/users/{uid}`.
 * Creates the user profile first if it does not yet exist.
 */
export async function updateFirestoreUsername(
  uid: string,
  rawUsername: string,
  email?: string | null,
  emailVerified: boolean = false,
): Promise<{ success: boolean; username?: string; error?: string }> {
  const check = validateUsername(rawUsername);
  if (!check.valid) {
    return { success: false, error: check.error || 'Invalid username.' };
  }

  const client = await ensureFirebaseClient();
  if (!client || !uid) {
    return { success: true, username: check.normalized };
  }

  const now = Date.now();
  const userRef = doc(client.db, 'users', uid);
  const maskedEmail = maskEmailAddress(email || '').slice(0, 120);
  const isOwner = isVerifiedOwnerIdentity(email, emailVerified);

  try {
    const existingSnap = await getDoc(userRef);
    if (!existingSnap.exists()) {
      await setDoc(userRef, {
        id: uid,
        maskedEmail,
        displayName: check.normalized,
        username: check.normalized,
        usernameSet: true,
        authProvider: 'google',
        role: isOwner ? 'owner' : 'user',
        status: 'active',
        tokenQuota: 0,
        tokensConsumed: 0,
        createdAt: now,
        lastActiveAt: now,
      });
    } else {
      await updateDoc(userRef, {
        displayName: check.normalized,
        username: check.normalized,
        usernameSet: true,
        lastActiveAt: now,
      });
    }
    return { success: true, username: check.normalized };
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${uid}`);
    return {
      success: false,
      error: 'Could not save username to Firestore. Please try again.',
    };
  }
}

/**
 * Updates governance fields (role, status, tokenQuota) for a target user in Firestore.
 * Role changes strictly reject `'owner'` (only `'admin'` or `'user'` may be assigned).
 */
export async function updateFirestoreUserGovernance(
  targetUid: string,
  updates: {
    role?: 'admin' | 'user';
    status?: 'active' | 'timeout' | 'suspended';
    tokenQuota?: number;
  },
): Promise<{ success: boolean; error?: string }> {
  if (!targetUid || targetUid === 'usr_guest_local') {
    return { success: true };
  }
  const client = await ensureFirebaseClient();
  if (!client) {
    return { success: true };
  }

  const payload: Record<string, unknown> = {
    lastActiveAt: Date.now(),
  };
  if (updates.role === 'admin' || updates.role === 'user') {
    payload.role = updates.role;
  }
  if (
    updates.status === 'active' ||
    updates.status === 'timeout' ||
    updates.status === 'suspended'
  ) {
    payload.status = updates.status;
  }
  if (typeof updates.tokenQuota === 'number' && Number.isFinite(updates.tokenQuota)) {
    payload.tokenQuota = Math.max(0, Math.min(1_000_000_000, Math.floor(updates.tokenQuota)));
  }

  try {
    await updateDoc(doc(client.db, 'users', targetUid), payload);
    return { success: true };
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${targetUid}`);
    return {
      success: false,
      error: 'Could not sync governance update to Firestore.',
    };
  }
}

/**
 * Loads all registered user profiles from Firestore for the Exclusive Owner governance view.
 */
export async function fetchFirestoreUsersForOwner(): Promise<FirestoreUserProfileRecord[]> {
  const client = await ensureFirebaseClient();
  if (!client) return [];
  const currentUser = client.auth.currentUser;
  if (!currentUser || !isVerifiedOwnerIdentity(currentUser.email, Boolean(currentUser.emailVerified))) {
    return [];
  }
  try {
    const snap = await getDocs(collection(client.db, 'users'));
    const list: FirestoreUserProfileRecord[] = [];
    snap.forEach(docSnap => {
      const data = docSnap.data() as Record<string, unknown>;
      const uid = docSnap.id;
      const isSelfOwner = uid === currentUser.uid;
      const rawRole = typeof data.role === 'string' ? data.role : 'user';
      const safeRole: GovernanceRole = isSelfOwner
        ? 'owner'
        : rawRole === 'admin'
          ? 'admin'
          : 'user';
      const rawUsername = typeof data.username === 'string' ? data.username : '';
      const check = validateUsername(rawUsername);
      const usernameSet = Boolean(data.usernameSet && check.valid);
      const username = usernameSet ? check.normalized : undefined;
      const fallbackDisplay =
        typeof data.displayName === 'string' &&
        data.displayName.trim() &&
        !data.displayName.includes('@')
          ? data.displayName.trim()
          : NEUTRAL_UNSET_USERNAME;
      list.push({
        id: uid,
        maskedEmail:
          typeof data.maskedEmail === 'string' && data.maskedEmail.trim()
            ? data.maskedEmail.trim()
            : 'user•••@protected',
        displayName: username || fallbackDisplay,
        username,
        usernameSet,
        authProvider:
          data.authProvider === 'google' ||
          data.authProvider === 'local' ||
          data.authProvider === 'guest'
            ? data.authProvider
            : 'google',
        role: safeRole,
        status:
          data.status === 'timeout' || data.status === 'suspended' ? data.status : 'active',
        tokenQuota:
          typeof data.tokenQuota === 'number' && data.tokenQuota >= 0 ? data.tokenQuota : 0,
        tokensConsumed:
          typeof data.tokensConsumed === 'number' && data.tokensConsumed >= 0
            ? data.tokensConsumed
            : 0,
        createdAt:
          typeof data.createdAt === 'number' && data.createdAt > 0 ? data.createdAt : Date.now(),
        lastActiveAt:
          typeof data.lastActiveAt === 'number' && data.lastActiveAt > 0
            ? data.lastActiveAt
            : Date.now(),
      });
    });
    return list;
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'users');
    return [];
  }
}

export async function signInWithFirebaseGooglePopup(): Promise<{
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  usernameSet: boolean;
  emailVerified: boolean;
  role: GovernanceRole;
  idToken: string;
}> {
  const client = await ensureFirebaseClient();
  if (!client) {
    throw new Error(
      'Google Sign-In is not configured for this environment yet. Please check your Firebase configuration.',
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
  const emailVerified = Boolean(user.emailVerified);
  const isExclusiveOwner = isVerifiedOwnerIdentity(email, emailVerified);
  let resolvedRole: GovernanceRole = isExclusiveOwner ? 'owner' : 'user';
  let resolvedUsername: string | undefined;
  let resolvedUsernameSet = false;
  let resolvedDisplayName = NEUTRAL_UNSET_USERNAME;

  // Sync masked user governance record to Firestore without ever naming the user after their email
  try {
    const now = Date.now();
    const userRef = doc(client.db, 'users', user.uid);
    const existingSnap = await getDoc(userRef);
    const maskedEmail = maskEmailAddress(email).slice(0, 120);

    if (!existingSnap.exists()) {
      await setDoc(userRef, {
        id: user.uid,
        maskedEmail,
        displayName: NEUTRAL_UNSET_USERNAME,
        usernameSet: false,
        authProvider: 'google',
        role: resolvedRole,
        status: 'active',
        tokenQuota: 0,
        tokensConsumed: 0,
        createdAt: now,
        lastActiveAt: now,
      });
    } else {
      const existingData = existingSnap.data();
      const parsed = parseFirestoreUserDoc(user.uid, existingData, email, emailVerified);
      resolvedRole = parsed.role;
      resolvedUsername = parsed.username;
      resolvedUsernameSet = parsed.usernameSet;
      resolvedDisplayName = parsed.displayName;

      // Never overwrite a user's saved custom username on sign-in
      if (isExclusiveOwner && existingData?.role !== 'owner') {
        await updateDoc(userRef, {
          maskedEmail,
          lastActiveAt: now,
          role: 'owner',
        });
      } else {
        await updateDoc(userRef, {
          maskedEmail,
          lastActiveAt: now,
        });
      }
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `users/${user.uid}`);
  }

  return {
    uid: user.uid,
    email,
    displayName: resolvedDisplayName,
    username: resolvedUsername,
    usernameSet: resolvedUsernameSet,
    emailVerified,
    role: resolvedRole,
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

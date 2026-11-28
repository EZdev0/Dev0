/**
 * Secret-safe Firebase Web SDK configuration parser & validator.
 *
 * Keeps API keys out of Git by resolving configuration from:
 * 1. Build-time Expo public env vars (`EXPO_PUBLIC_FIREBASE_*`) from GitHub Secrets / Netlify / `.env`
 * 2. Server-side runtime env vars (`FIREBASE_CONFIG_JSON` or `FIREBASE_*`) served via `/api/firebase-config`
 * 3. Local gitignored `firebase-applet-config.json` (read dynamically on the server only)
 */

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  firestoreDatabaseId?: string;
}

const PLACEHOLDER_TOKENS = [
  'placeholder',
  'remixed-project-id',
  'your-api-key',
  'your_api_key',
  'change-me',
  'changeme',
  'dummy',
  'fake',
  'example',
  'insert_',
  'todo',
];

function cleanStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function isPlaceholderValue(val: string): boolean {
  const lower = val.toLowerCase();
  return PLACEHOLDER_TOKENS.some(token => lower.includes(token));
}

/**
 * Normalizes and validates a raw Firebase Web SDK config object,
 * strictly whitelisting only public client SDK fields.
 */
export function normalizeFirebaseWebConfig(raw: unknown): FirebaseWebConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const apiKey = cleanStr(obj.apiKey);
  const projectId = cleanStr(obj.projectId);

  if (!apiKey || apiKey.length <= 10 || isPlaceholderValue(apiKey)) {
    return null;
  }
  if (!projectId || projectId.length <= 2 || isPlaceholderValue(projectId)) {
    return null;
  }

  const authDomain = cleanStr(obj.authDomain) || `${projectId}.firebaseapp.com`;
  const appId = cleanStr(obj.appId) || undefined;
  const storageBucket = cleanStr(obj.storageBucket) || undefined;
  const messagingSenderId = cleanStr(obj.messagingSenderId) || undefined;
  const firestoreDatabaseId =
    cleanStr(obj.firestoreDatabaseId || obj.databaseId) || undefined;

  return {
    apiKey,
    authDomain,
    projectId,
    ...(appId ? { appId } : {}),
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
    ...(firestoreDatabaseId ? { firestoreDatabaseId } : {}),
  };
}

/**
 * Parses a JSON string containing a Firebase Web config object.
 */
export function parseFirebaseConfigJson(rawJson: string | undefined): FirebaseWebConfig | null {
  if (!rawJson || typeof rawJson !== 'string') return null;
  const trimmed = rawJson.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return normalizeFirebaseWebConfig(parsed);
  } catch {
    return null;
  }
}

/**
 * Reads Firebase Web config from a generic environment map (Node server, Netlify Functions, tests).
 */
export function readFirebaseConfigFromEnv(
  env: Record<string, string | undefined> | undefined,
): FirebaseWebConfig | null {
  if (!env) return null;

  const fromJson =
    parseFirebaseConfigJson(env.FIREBASE_CONFIG_JSON) ||
    parseFirebaseConfigJson(env.EXPO_PUBLIC_FIREBASE_CONFIG_JSON);
  if (fromJson) return fromJson;

  const fromServerVars = normalizeFirebaseWebConfig({
    apiKey: env.FIREBASE_API_KEY,
    authDomain: env.FIREBASE_AUTH_DOMAIN,
    projectId: env.FIREBASE_PROJECT_ID,
    storageBucket: env.FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID,
    appId: env.FIREBASE_APP_ID,
    firestoreDatabaseId: env.FIREBASE_DATABASE_ID || env.FIREBASE_FIRESTORE_DATABASE_ID,
  });
  if (fromServerVars) return fromServerVars;

  const fromExpoPublicVars = normalizeFirebaseWebConfig({
    apiKey: env.EXPO_PUBLIC_FIREBASE_API_KEY,
    authDomain: env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.EXPO_PUBLIC_FIREBASE_APP_ID,
    firestoreDatabaseId:
      env.EXPO_PUBLIC_FIREBASE_DATABASE_ID || env.EXPO_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID,
  });
  return fromExpoPublicVars;
}

/**
 * Static `process.env.EXPO_PUBLIC_*` accessor required by Metro/Expo bundler inlining
 * so GitHub Actions / Netlify / local `.env` public vars are embedded cleanly in client bundles.
 */
export function readClientExpoPublicFirebaseConfig(): FirebaseWebConfig | null {
  const fromJson = parseFirebaseConfigJson(process.env.EXPO_PUBLIC_FIREBASE_CONFIG_JSON);
  if (fromJson) return fromJson;

  return normalizeFirebaseWebConfig({
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
    firestoreDatabaseId:
      process.env.EXPO_PUBLIC_FIREBASE_DATABASE_ID ||
      process.env.EXPO_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID,
  });
}

/**
 * Converts raw Firebase Auth errors into clear, actionable messages.
 */
export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error || '');

  if (code === 'auth/unauthorized-domain' || rawMessage.includes('auth/unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'this domain';
    return `Domain "${host}" is not authorized in Firebase Console (Authentication -> Settings -> Authorized domains).`;
  }
  if (
    code === 'auth/api-key-not-valid' ||
    rawMessage.includes('api-key-not-valid') ||
    rawMessage.includes('API key not valid')
  ) {
    return 'Firebase API key is invalid or revoked. Update FIREBASE_CONFIG_JSON or FIREBASE_API_KEY in your environment secrets.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Google Sign-In popup was blocked by the browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google Sign-In popup was closed before completing sign-in.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google Authentication. Please check your connection and try again.';
  }

  return rawMessage || 'Firebase Google Sign-In popup could not complete.';
}

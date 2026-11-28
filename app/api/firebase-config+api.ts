/**
 * Runtime Firebase Web Config Endpoint (`/api/firebase-config`)
 *
 * Serves ONLY public Firebase Web SDK initialization fields (`apiKey`, `authDomain`,
 * `projectId`, `appId`, `storageBucket`, `messagingSenderId`, `firestoreDatabaseId`)
 * resolved at runtime from:
 * 1. Server environment variables (`FIREBASE_CONFIG_JSON`, `FIREBASE_*`, `EXPO_PUBLIC_FIREBASE_*`)
 * 2. Local gitignored `firebase-applet-config.json` (when running in AI Studio or local dev)
 *
 * Keeps all API keys out of Git and out of static client bundles while ensuring
 * Google Sign-In works seamlessly on AI Studio, Netlify, and localhost.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  FirebaseWebConfig,
  normalizeFirebaseWebConfig,
  readFirebaseConfigFromEnv,
} from '@/utils/firebase-config';

function readLocalAppletConfigFile(): FirebaseWebConfig | null {
  try {
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(process.cwd(), '..', 'firebase-applet-config.json'),
    ];
    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        const normalized = normalizeFirebaseWebConfig(parsed);
        if (normalized) return normalized;
      }
    }
  } catch {
    // Missing or unreadable local config is expected in CI / Netlify deployments using env vars
  }
  return null;
}

export async function GET() {
  const config = readFirebaseConfigFromEnv(process.env) || readLocalAppletConfigFile();

  return Response.json(
    {
      configured: Boolean(config),
      config: config || null,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}

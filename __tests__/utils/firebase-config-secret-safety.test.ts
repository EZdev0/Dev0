import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeFirebaseWebConfig,
  parseFirebaseConfigJson,
  readFirebaseConfigFromEnv,
  formatFirebaseAuthError,
} from '../../utils/firebase-config';

describe('Secret-Safe Firebase Config & Git Hygiene', () => {
  it('ignores root firebase-applet-config.json properly in .gitignore', () => {
    const gitignorePath = path.resolve(__dirname, '..', '..', '.gitignore');
    const content = fs.readFileSync(gitignorePath, 'utf8');
    const lines = content.split(/\r?\n/).map(l => l.trim());
    expect(lines).toContain('firebase-applet-config.json');
  });

  it('has zero static import of firebase-applet-config.json in utils/firebase-client.ts', () => {
    const clientPath = path.resolve(__dirname, '..', '..', 'utils', 'firebase-client.ts');
    const content = fs.readFileSync(clientPath, 'utf8');
    expect(content).not.toContain('../firebase-applet-config.json');
    expect(content).toContain('/api/firebase-config');
  });

  it('validates real config, auto-derives authDomain, and strips private/extra fields', () => {
    const normalized = normalizeFirebaseWebConfig({
      apiKey: 'fb_web_client_key_unit_9876543210',
      projectId: 'my-prod-project',
      appId: '1:12345:web:abc',
      firestoreDatabaseId: 'custom-db-id',
      oAuthClientId: 'should-be-stripped.apps.googleusercontent.com',
      privateSecret: 'must-never-leak',
    });

    expect(normalized).toEqual({
      apiKey: 'fb_web_client_key_unit_9876543210',
      authDomain: 'my-prod-project.firebaseapp.com',
      projectId: 'my-prod-project',
      appId: '1:12345:web:abc',
      firestoreDatabaseId: 'custom-db-id',
    });
  });

  it('rejects placeholder, remixed, or dummy API keys and project IDs', () => {
    expect(
      normalizeFirebaseWebConfig({
        apiKey: 'fb_key_PLACEHOLDER_123456',
        projectId: 'my-prod-project',
      }),
    ).toBe(null);

    expect(
      normalizeFirebaseWebConfig({
        apiKey: 'fb_web_valid_length_key_1234567890',
        projectId: 'remixed-project-id',
      }),
    ).toBe(null);

    expect(
      normalizeFirebaseWebConfig({
        apiKey: 'short',
        projectId: 'ab',
      }),
    ).toBe(null);
  });

  it('resolves Firebase config from FIREBASE_CONFIG_JSON, FIREBASE_*, and EXPO_PUBLIC_FIREBASE_* env vars', () => {
    const fromJson = readFirebaseConfigFromEnv({
      FIREBASE_CONFIG_JSON: JSON.stringify({
        apiKey: 'fb_json_env_key_1234567890',
        projectId: 'json-env-proj',
        authDomain: 'json-env-proj.firebaseapp.com',
        firestoreDatabaseId: 'db-json',
      }),
    });
    expect(fromJson?.projectId).toBe('json-env-proj');
    expect(fromJson?.firestoreDatabaseId).toBe('db-json');

    const fromServerVars = readFirebaseConfigFromEnv({
      FIREBASE_API_KEY: 'fb_server_env_key_1234567890',
      FIREBASE_PROJECT_ID: 'server-env-proj',
      FIREBASE_DATABASE_ID: 'db-server',
    });
    expect(fromServerVars?.projectId).toBe('server-env-proj');
    expect(fromServerVars?.firestoreDatabaseId).toBe('db-server');

    const fromExpoPublic = readFirebaseConfigFromEnv({
      EXPO_PUBLIC_FIREBASE_API_KEY: 'fb_public_env_key_1234567890',
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'public-env-proj',
      EXPO_PUBLIC_FIREBASE_DATABASE_ID: 'db-public',
    });
    expect(fromExpoPublic?.projectId).toBe('public-env-proj');
    expect(fromExpoPublic?.firestoreDatabaseId).toBe('db-public');

    expect(parseFirebaseConfigJson('{invalid-json')).toBe(null);
  });

  it('formats actionable Firebase Auth error diagnostics', () => {
    const domainMsg = formatFirebaseAuthError({ code: 'auth/unauthorized-domain' });
    expect(domainMsg).toContain('Authorized domains');

    const keyMsg = formatFirebaseAuthError({ code: 'auth/api-key-not-valid' });
    expect(keyMsg).toContain('FIREBASE_CONFIG_JSON');

    const popupMsg = formatFirebaseAuthError({ code: 'auth/popup-blocked' });
    expect(popupMsg).toContain('allow popups');
  });
});

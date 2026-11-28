/**
 * Dev0 v1.9.2 Security, Identity & Sandbox Isolation Test Suite:
 * 1. Outbound URL & SSRF protection (`utils/url-safety.ts`)
 * 2. Custom Username validation & neutral fallback (`utils/free-ai-pool.ts`)
 * 3. Exclusive Single-Owner Lock & Admin moderation guards (`utils/free-ai-pool.ts`)
 * 4. Sign-out Guest normalization & cached state sanitization (`loadFreePoolState`)
 * 5. Per-User Project Sandbox isolation (`utils/sandbox-workspace.ts`)
 * 6. Firestore Rules static security invariants (`firestore.rules`) & retired `/api/owner-verify`
 */
import fs from 'fs';
import path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { validateOutboundUrl } from '@/utils/url-safety';
import {
  GUEST_USER_ID,
  NEUTRAL_UNSET_USERNAME,
  isVerifiedOwnerIdentity,
  validateUsername,
  getUserDisplayLabel,
  enforceSingleOwnerRole,
  canAssignGovernanceRole,
  canModerateGovernanceUser,
  loadFreePoolState,
  createDefaultFreePoolState,
} from '@/utils/free-ai-pool';
import { resolveSandboxStoragePolicy } from '@/utils/sandbox-workspace';

describe('Security: Outbound URL & SSRF Protection', () => {
  it('allows standard public HTTPS and HTTP URLs', () => {
    const httpsRes = validateOutboundUrl('https://docs.astro.build/en/guides/routing/');
    expect(httpsRes.safe).toBe(true);
    expect(httpsRes.normalizedUrl).toContain('https://docs.astro.build');

    const httpRes = validateOutboundUrl('http://example.com/status');
    expect(httpRes.safe).toBe(true);
  });

  it('blocks loopback, RFC 1918 private networks, CGNAT, and cloud metadata IPs', () => {
    const blockedUrls = [
      'http://127.0.0.1/',
      'http://127.0.0.1:3000/api/pool',
      'http://localhost:3000/',
      'http://localhost.localdomain/',
      'http://0.0.0.0:8000/',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://metadata.goog/',
      'http://10.0.0.1/admin',
      'http://172.16.0.1/internal',
      'http://172.31.255.254/',
      'http://192.168.1.1/router',
      'http://100.64.0.1/cgnat',
      'http://service.local/api',
      'http://db.internal/query',
    ];
    for (const url of blockedUrls) {
      const res = validateOutboundUrl(url);
      expect(res.safe).toBe(false);
    }
  });

  it('blocks IPv6 loopback, ULA, link-local, and IPv4-mapped metadata addresses', () => {
    const blockedIpv6 = [
      'http://[::1]:3000/',
      'http://[::]:80/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/latest/meta-data/',
      'http://[fc00::1]/',
      'http://[fd12:3456:789a::1]/',
      'http://[fe80::1]/',
    ];
    for (const url of blockedIpv6) {
      const res = validateOutboundUrl(url);
      expect(res.safe).toBe(false);
    }
  });

  it('blocks obfuscated numeric/hex/octal IPs, embedded credentials, and non-HTTP(S) schemes', () => {
    const blocked = [
      'http://2130706433/',
      'http://0x7f000001/',
      'http://0177.0.0.1/',
      'https://user:pass@example.com/secret',
      'file:///etc/passwd',
      'ftp://example.com/file.txt',
      'gopher://127.0.0.1:6379/_INFO',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
    ];
    for (const url of blocked) {
      const res = validateOutboundUrl(url);
      expect(res.safe).toBe(false);
    }
  });

  it('permits explicit local LLM server ports ONLY when allowLocalLlmPorts is enabled', () => {
    expect(validateOutboundUrl('http://localhost:11434/v1/models').safe).toBe(false);
    expect(validateOutboundUrl('http://127.0.0.1:1234/v1/models').safe).toBe(false);

    expect(
      validateOutboundUrl('http://localhost:11434/v1/models', { allowLocalLlmPorts: true }).safe,
    ).toBe(true);
    expect(
      validateOutboundUrl('http://127.0.0.1:1234/v1/models', { allowLocalLlmPorts: true }).safe,
    ).toBe(true);
    expect(
      validateOutboundUrl('http://localhost:8080/v1/models', { allowLocalLlmPorts: true }).safe,
    ).toBe(true);

    expect(
      validateOutboundUrl('http://localhost:3000/api/pool', { allowLocalLlmPorts: true }).safe,
    ).toBe(false);
    expect(
      validateOutboundUrl('http://169.254.169.254:1234/latest/meta-data/', {
        allowLocalLlmPorts: true,
      }).safe,
    ).toBe(false);
  });
});

describe('Identity: Custom Usernames & Unique User ID Handling', () => {
  it('accepts freely chosen valid usernames (2–32 chars, incl. umlauts and separators)', () => {
    const validCases = ['Jonas', 'Dev_Master-99', 'Jörg Müller', 'alpha.beta', 'AI Builder 01'];
    for (const name of validCases) {
      const res = validateUsername(name);
      expect(res.valid).toBe(true);
      expect(res.normalized.length).toBeGreaterThanOrEqual(2);
    }
    expect(validateUsername('  Jonas   Dev  ').normalized).toBe('Jonas Dev');
  });

  it('rejects empty names, email addresses, XSS characters, too-short or too-long usernames', () => {
    const invalidCases = [
      '',
      '   ',
      'A',
      'a'.repeat(33),
      'user@gmail.com',
      '<script>alert(1)</script>',
      '...',
      '---',
    ];
    for (const name of invalidCases) {
      expect(validateUsername(name).valid).toBe(false);
    }
  });

  it('never displays raw email addresses in getUserDisplayLabel', () => {
    expect(
      getUserDisplayLabel({
        username: 'PixelForge',
        displayName: 'someone@gmail.com',
        authProvider: 'google',
      }),
    ).toBe('PixelForge');

    expect(
      getUserDisplayLabel({
        username: undefined,
        displayName: 'someone@gmail.com',
        authProvider: 'google',
      }),
    ).toBe(NEUTRAL_UNSET_USERNAME);

    expect(
      getUserDisplayLabel({
        username: undefined,
        displayName: '',
        authProvider: 'guest',
      }),
    ).toBe('Guest');
  });
});

describe('Security: Exclusive Single-Owner Lock & Admin Governance', () => {
  it('rejects unverified or non-owner emails in isVerifiedOwnerIdentity and enforceSingleOwnerRole', () => {
    expect(isVerifiedOwnerIdentity('attacker@gmail.com', true)).toBe(false);
    expect(isVerifiedOwnerIdentity('admin@example.com', true)).toBe(false);
    expect(isVerifiedOwnerIdentity('', true)).toBe(false);
    expect(isVerifiedOwnerIdentity(null, true)).toBe(false);
    expect(isVerifiedOwnerIdentity('user@gmail.com', false)).toBe(false);

    // Non-owners can NEVER hold `'owner'` regardless of input role
    expect(enforceSingleOwnerRole('owner', 'attacker@gmail.com', true, 'google')).toBe('user');
    expect(enforceSingleOwnerRole('owner', 'attacker@gmail.com', true, 'local')).toBe('user');
    expect(enforceSingleOwnerRole('owner', 'guest@dev0.local', false, 'guest')).toBe('user');
    // Promoted Google admins keep `'admin'`
    expect(enforceSingleOwnerRole('admin', 'helper@gmail.com', true, 'google')).toBe('admin');
  });

  it('forbids assigning owner to anyone else while enforcing strict role-change & moderation guards', () => {
    // Non-owner or Admin cannot assign any role
    expect(
      canAssignGovernanceRole({
        callerRole: 'admin',
        callerEmail: 'helper@gmail.com',
        callerAuthProvider: 'google',
        callerUserId: 'uid_admin',
        targetUserId: 'uid_user',
        targetCurrentRole: 'user',
        nextRole: 'admin',
      }),
    ).toBe(false);

    // Even if someone claims role `'owner'` with a non-owner email, role assignment is rejected
    expect(
      canAssignGovernanceRole({
        callerRole: 'owner',
        callerEmail: 'spoof@gmail.com',
        callerAuthProvider: 'google',
        callerUserId: 'uid_spoof',
        targetUserId: 'uid_user',
        targetCurrentRole: 'user',
        nextRole: 'admin',
      }),
    ).toBe(false);

    // Moderation guards: Admins can moderate regular users, NEVER Owner, other Admins, or themselves
    expect(
      canModerateGovernanceUser({
        callerRole: 'admin',
        callerUserId: 'uid_admin',
        targetUserId: 'uid_user',
        targetCurrentRole: 'user',
      }),
    ).toBe(true);
    expect(
      canModerateGovernanceUser({
        callerRole: 'admin',
        callerUserId: 'uid_admin',
        targetUserId: 'uid_owner',
        targetCurrentRole: 'owner',
      }),
    ).toBe(false);
    expect(
      canModerateGovernanceUser({
        callerRole: 'admin',
        callerUserId: 'uid_admin',
        targetUserId: 'uid_admin_2',
        targetCurrentRole: 'admin',
      }),
    ).toBe(false);
    expect(
      canModerateGovernanceUser({
        callerRole: 'admin',
        callerUserId: 'uid_admin',
        targetUserId: 'uid_admin',
        targetCurrentRole: 'admin',
      }),
    ).toBe(false);

    // Owner can moderate both admins and regular users, never self
    expect(
      canModerateGovernanceUser({
        callerRole: 'owner',
        callerUserId: 'uid_owner',
        targetUserId: 'uid_admin',
        targetCurrentRole: 'admin',
      }),
    ).toBe(true);
    expect(
      canModerateGovernanceUser({
        callerRole: 'owner',
        callerUserId: 'uid_owner',
        targetUserId: 'uid_owner',
        targetCurrentRole: 'owner',
      }),
    ).toBe(false);
  });

  it('sanitizes legacy usr_guest_session sign-out state and strips spoofed cached owner roles in loadFreePoolState', async () => {
    const base = createDefaultFreePoolState();
    const tampered = {
      ...base,
      currentUserId: 'usr_guest_session',
      isAuthenticated: false,
      users: [
        {
          id: 'uid_fake_owner',
          email: 'spoofed@example.com',
          displayName: 'spoofed@example.com',
          authProvider: 'google',
          role: 'owner',
          status: 'active',
          timeoutUntil: null,
          tokenQuota: 0,
          tokensConsumed: 0,
          createdAt: 1000,
          lastActiveAt: 1000,
          recentChatExcerpts: [],
        },
      ],
    };
    await AsyncStorage.setItem('ide_free_ai_pool_state_v2', JSON.stringify(tampered));

    const loaded = await loadFreePoolState();
    expect(loaded.currentUserId).toBe(GUEST_USER_ID);
    expect(loaded.isAuthenticated).toBe(false);
    expect(loaded.isAuthenticatedGoogle).toBe(false);
    const activeGuest = loaded.users.find(u => u.id === loaded.currentUserId);
    expect(activeGuest?.role).toBe('user');

    const spoofed = loaded.users.find(u => u.id === 'uid_fake_owner');
    expect(spoofed?.role).toBe('user');
    expect(spoofed?.displayName).toBe(NEUTRAL_UNSET_USERNAME);
  });
});

describe('Security: Per-User Project Sandbox Isolation', () => {
  it('isolates distinct Firebase UIDs and forbids legacy global ide_projects inheritance for authenticated users', () => {
    const guestPolicy = resolveSandboxStoragePolicy(GUEST_USER_ID);
    expect(guestPolicy.isGuestUser).toBe(true);
    expect(guestPolicy.allowOneTimeLegacyMigration).toBe(true);

    const userAPolicy = resolveSandboxStoragePolicy('firebase_uid_alpha_111');
    const userBPolicy = resolveSandboxStoragePolicy('firebase_uid_beta_222');

    expect(userAPolicy.isGuestUser).toBe(false);
    expect(userAPolicy.allowOneTimeLegacyMigration).toBe(false);
    expect(userBPolicy.allowOneTimeLegacyMigration).toBe(false);
    expect(userAPolicy.sandboxKey).not.toBe(userBPolicy.sandboxKey);
    expect(userAPolicy.currentProjectKey).not.toBe(userBPolicy.currentProjectKey);
  });
});

describe('Security: Hardened Firestore Rules & Retired Passphrase Endpoint Invariants', () => {
  const rulesPath = path.resolve(__dirname, '../../firestore.rules');
  const rulesContent = fs.readFileSync(rulesPath, 'utf8');
  const ownerVerifyPath = path.resolve(__dirname, '../../app/api/owner-verify+api.ts');
  const ownerVerifyContent = fs.readFileSync(ownerVerifyPath, 'utf8');

  it('declares default-deny catch-all, email_verified enforcement, ID & username validation', () => {
    expect(rulesContent).toContain('match /{document=**}');
    expect(rulesContent).toContain('allow read, write: if false;');
    expect(rulesContent).toContain('request.auth.token.email_verified == true');
    expect(rulesContent).toContain('function isValidId(id)');
    expect(rulesContent).toContain('function isValidUsername(name)');
  });

  it('locks owner exclusively to single verified Owner email without document-role owner bypass', () => {
    expect(rulesContent).toContain('function isExclusiveOwner()');
    expect(rulesContent).not.toContain(".data.role == 'owner'");
    expect(rulesContent).toContain("incoming().role in ['admin', 'user']");
    expect(rulesContent).toContain("existing().role == 'user'");
  });

  it('prevents null-dereference, inverted ownership checks, and unauthenticated or blanket reads', () => {
    expect(rulesContent).toContain("!('rawKey' in data)");
    expect(rulesContent).toContain("!('encodedSecret' in data)");
    expect(rulesContent).toContain('affectedKeys().hasOnly');
    expect(rulesContent).not.toContain('tokensConsumed == null');
    expect(rulesContent).not.toContain('request.resource.data.ownerUserId == resource.data.ownerUserId');
    expect(rulesContent).not.toContain('allow read: if isAuthenticated();');
  });

  it('permanently disables /api/owner-verify passphrase endpoint with HTTP 410', () => {
    expect(ownerVerifyContent).toContain('status: 410');
    expect(ownerVerifyContent).not.toContain('OWNER_CLAIM_PASSPHRASE');
  });
});

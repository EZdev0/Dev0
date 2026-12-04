/**
 * Server-Only Shared API Key Vault & Hard `max_tokens` Proxy (`/api/pool`)
 *
 * Security Architecture:
 * 1. Raw API keys shared in "AI for Free" are stored in this server-side vault (`SERVER_KEY_VAULT`)
 *    and are NEVER returned in raw plaintext to any client GET/POST response.
 * 2. Every proxy execution request runs:
 *    - `detectAuthOrKeyPlaceholder` to reject dummy/placeholder keys.
 *    - `inspectPromptForKeyJailbreak` to block prompt-injection or tool attempts to exfiltrate keys.
 *    - `clampMaxTokensForPoolKey` to hard-cap `max_tokens` so no single API call can over-bill
 *      past the key's `emergencyCutoffPercent` (default 50% Not-Aus) or `tokenLimit`.
 * 3. When a key reaches `notifyAtPercent` or `emergencyCutoffPercent` (50%), the key is NEVER deleted;
 *    its status transitions to `'warning'` or `'emergency_stop'` (`isActive: false`) and an owner
 *    notification is emitted.
 */

import {
  SharedPoolKey,
  PoolNotification,
  maskApiKey,
  maskEmailAddress,
  detectAuthOrKeyPlaceholder,
  inspectPromptForKeyJailbreak,
  clampMaxTokensForPoolKey,
  evaluatePoolKeyStatus,
  estimateTokensBPE,
  extractActualTokenUsage,
} from '@/utils/free-ai-pool';
import { resolveOpenAIChatCompletionsUrl, safeServerFetch, validateOutboundUrl } from '@/utils/url-safety';
import { enforceApiRateLimit } from '@/utils/server-rate-limit';

interface VaultKeyEntry {
  meta: SharedPoolKey;
  rawSecret: string;
}

const SERVER_KEY_VAULT = new Map<string, VaultKeyEntry>();
const SERVER_NOTIFICATIONS: PoolNotification[] = [];
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function genVaultId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeMetaForClient(meta: SharedPoolKey): SharedPoolKey {
  return {
    ...meta,
    encodedSecret: `vault_ref_${meta.id}`,
    vaultBacked: true,
  };
}

function canCallerMutateKey(
  entry: VaultKeyEntry,
  callerUserId: string,
  callerIsOwner: boolean,
): boolean {
  if (callerIsOwner) return true;
  if (!callerUserId) return false;
  return entry.meta.ownerUserId === callerUserId;
}

function filterNotificationsForCaller(callerUserId?: string, includeAllForOwner?: boolean): PoolNotification[] {
  if (includeAllForOwner) {
    return SERVER_NOTIFICATIONS.slice(0, 50);
  }
  if (!callerUserId) {
    return [];
  }
  return SERVER_NOTIFICATIONS.filter(n => n.ownerUserId === callerUserId).slice(0, 50);
}

export async function GET(req?: Request) {
  let callerUserId = '';
  if (req?.url) {
    try {
      const parsed = new URL(req.url);
      callerUserId = (parsed.searchParams.get('ownerUserId') || '').trim();
    } catch {
      // ignore invalid URL
    }
  }

  const keys = Array.from(SERVER_KEY_VAULT.values()).map(entry => {
    entry.meta.status = evaluatePoolKeyStatus(entry.meta);
    if (entry.meta.status === 'emergency_stop') {
      entry.meta.isActive = false;
    }
    return sanitizeMetaForClient(entry.meta);
  });

  return Response.json(
    {
      ok: true,
      keys,
      notifications: filterNotificationsForCaller(callerUserId, false),
    },
    { headers: NO_STORE_HEADERS },
  );
}

export async function POST(req: Request) {
  const rateLimited = enforceApiRateLimit(req, {
    bucket: 'api_pool',
    maxRequests: 40,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  try {
    const body = await req.json();
    const action = String(body?.action || '').trim();

    if (action === 'register_key') {
      const src = body?.key && typeof body.key === 'object' ? body.key : body;
      const rawKey = String(src?.rawKey || '').trim();
      const placeholderCheck = detectAuthOrKeyPlaceholder(rawKey);
      if (placeholderCheck.isPlaceholder) {
        return Response.json(
          { ok: false, error: placeholderCheck.reason || 'Placeholder API key rejected.' },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }

      const keyId = String(src?.id || genVaultId('pool'));
      const ownerUserId = String(src?.ownerUserId || body?.callerUserId || 'usr_owner').trim();
      const existing = SERVER_KEY_VAULT.get(keyId);
      if (existing && existing.meta.ownerUserId !== ownerUserId && body?.callerIsOwner !== true) {
        return Response.json(
          { ok: false, error: 'Forbidden: cannot overwrite a pool key owned by another user.' },
          { status: 403, headers: NO_STORE_HEADERS },
        );
      }

      const now = Date.now();
      const durationMinutes =
        typeof src?.durationMinutes === 'number' && src.durationMinutes > 0
          ? src.durationMinutes
          : null;
      const expiresAt =
        typeof src?.expiresAt === 'number'
          ? src.expiresAt
          : durationMinutes
            ? now + durationMinutes * 60 * 1000
            : null;
      const notifyAtPercent = Math.min(
        99,
        Math.max(5, Number(src?.notifyAtPercent) || 40),
      );
      const emergencyCutoffEnabled =
        typeof src?.emergencyCutoffEnabled === 'boolean'
          ? src.emergencyCutoffEnabled
          : true;
      const emergencyCutoffPercent = Math.min(
        100,
        Math.max(10, Number(src?.emergencyCutoffPercent) || 50),
      );

      const meta: SharedPoolKey = {
        id: keyId,
        provider: src?.provider || 'groq',
        model: src?.model || 'llama-3.3-70b-versatile',
        maskedKey: maskApiKey(rawKey),
        encodedSecret: `vault_ref_${keyId}`,
        vaultBacked: true,
        ownerUserId,
        ownerLabel: maskEmailAddress(String(src?.ownerEmail || 'owner@dev0.auth')),
        targetUserId: String(src?.targetUserId || '*'),
        tokenLimit: Math.max(0, Number(src?.tokenLimit) || 0),
        tokensUsed: 0,
        promptTokensUsed: 0,
        completionTokensUsed: 0,
        notifyAtPercent,
        emergencyCutoffEnabled,
        emergencyCutoffPercent,
        notifiedWarning: false,
        notifiedEmergency: false,
        notifiedExhausted: false,
        createdAt: now,
        expiresAt,
        isActive: true,
        status: 'active',
      };

      SERVER_KEY_VAULT.set(keyId, { meta, rawSecret: rawKey });
      return Response.json(
        {
          ok: true,
          key: sanitizeMetaForClient(meta),
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === 'update_thresholds' || action === 'update_key_thresholds') {
      const keyId = String(body?.keyId || '');
      const entry = SERVER_KEY_VAULT.get(keyId);
      if (!entry) {
        return Response.json(
          { ok: false, error: 'Key not found in server vault.' },
          { status: 404, headers: NO_STORE_HEADERS },
        );
      }

      const callerUserId = String(body?.callerUserId || '').trim();
      const callerIsOwner = body?.callerIsOwner === true;
      if (callerUserId || body?.callerIsOwner !== undefined) {
        if (!canCallerMutateKey(entry, callerUserId, callerIsOwner)) {
          return Response.json(
            { ok: false, error: 'Forbidden: only the key owner or system Owner can modify thresholds.' },
            { status: 403, headers: NO_STORE_HEADERS },
          );
        }
      }

      if (typeof body?.notifyAtPercent === 'number') {
        entry.meta.notifyAtPercent = Math.min(99, Math.max(5, body.notifyAtPercent));
      }
      if (typeof body?.emergencyCutoffEnabled === 'boolean') {
        entry.meta.emergencyCutoffEnabled = body.emergencyCutoffEnabled;
      }
      if (typeof body?.emergencyCutoffPercent === 'number') {
        entry.meta.emergencyCutoffPercent = Math.min(100, Math.max(10, body.emergencyCutoffPercent));
      }
      if (typeof body?.isActive === 'boolean') {
        entry.meta.isActive = body.isActive;
      }
      entry.meta.status = evaluatePoolKeyStatus(entry.meta);
      return Response.json(
        {
          ok: true,
          key: sanitizeMetaForClient(entry.meta),
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === 'remove_key') {
      const keyId = String(body?.keyId || '').trim();
      if (!keyId) {
        return Response.json(
          { ok: false, error: 'keyId is required.' },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      const entry = SERVER_KEY_VAULT.get(keyId);
      if (!entry) {
        return Response.json(
          { ok: true, removed: false, keyId },
          { status: 200, headers: NO_STORE_HEADERS },
        );
      }

      const callerUserId = String(body?.callerUserId || '').trim();
      const callerIsOwner = body?.callerIsOwner === true;
      if (!canCallerMutateKey(entry, callerUserId, callerIsOwner)) {
        return Response.json(
          { ok: false, error: 'Forbidden: only the key owner or system Owner can remove this key.' },
          { status: 403, headers: NO_STORE_HEADERS },
        );
      }

      SERVER_KEY_VAULT.delete(keyId);
      return Response.json(
        { ok: true, removed: true, keyId },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    if (action === 'proxy_chat') {
      const keyId = String(body?.keyId || '');
      const entry = SERVER_KEY_VAULT.get(keyId);
      if (!entry) {
        return Response.json(
          { ok: false, error: 'Requested pool key is not registered in server vault.' },
          { status: 404, headers: NO_STORE_HEADERS },
        );
      }

      const callerUserId = String(body?.callerUserId || '').trim();
      if (
        entry.meta.targetUserId &&
        entry.meta.targetUserId !== '*' &&
        callerUserId &&
        entry.meta.targetUserId !== callerUserId &&
        entry.meta.ownerUserId !== callerUserId
      ) {
        return Response.json(
          { ok: false, error: 'Forbidden: this shared pool key is scoped to a different User ID.' },
          { status: 403, headers: NO_STORE_HEADERS },
        );
      }

      const serializedMessages = JSON.stringify(body?.messages || []);
      const jailbreakCheck = inspectPromptForKeyJailbreak(serializedMessages);
      if (jailbreakCheck.blocked) {
        return Response.json(
          { ok: false, error: `SECURITY_JAILBREAK_BLOCKED: ${jailbreakCheck.reason}` },
          { status: 403, headers: NO_STORE_HEADERS },
        );
      }

      const estimatedPromptTokens = estimateTokensBPE(serializedMessages);
      const clampResult = clampMaxTokensForPoolKey(
        Number(body?.maxTokens) || 2048,
        entry.meta,
        estimatedPromptTokens,
      );

      if (!clampResult.allowed) {
        entry.meta.isActive = false;
        entry.meta.status = evaluatePoolKeyStatus(entry.meta);
        return Response.json(
          {
            ok: false,
            error: clampResult.reason || 'Key quota or 50% Emergency Auto-Cutoff reached.',
            key: sanitizeMetaForClient(entry.meta),
          },
          { status: 429, headers: NO_STORE_HEADERS },
        );
      }

      const endpointMap: Record<string, string> = {
        openai: 'https://api.openai.com/v1/chat/completions',
        groq: 'https://api.groq.com/openai/v1/chat/completions',
        openrouter: 'https://openrouter.ai/api/v1/chat/completions',
        nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
        deepseek: 'https://api.deepseek.com/v1/chat/completions',
        mistral: 'https://api.mistral.ai/v1/chat/completions',
        xai: 'https://api.x.ai/v1/chat/completions',
        together: 'https://api.together.xyz/v1/chat/completions',
        fireworks: 'https://api.fireworks.ai/inference/v1/chat/completions',
        cerebras: 'https://api.cerebras.ai/v1/chat/completions',
        perplexity: 'https://api.perplexity.ai/chat/completions',
        huggingface: 'https://router.huggingface.co/v1/chat/completions',
        zhipu: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
        moonshot: 'https://api.moonshot.ai/v1/chat/completions',
        siliconflow: 'https://api.siliconflow.com/v1/chat/completions',
      };
      const rawTargetUrl = body?.customEndpoint
        ? resolveOpenAIChatCompletionsUrl(String(body.customEndpoint))
        : endpointMap[entry.meta.provider];
      if (!rawTargetUrl) {
        return Response.json(
          { ok: false, error: `Unsupported vault proxy provider: ${entry.meta.provider}` },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }

      if (body?.customEndpoint) {
        const preCheck = validateOutboundUrl(String(body.customEndpoint), { allowLocalLlmPorts: false });
        if (!preCheck.safe) {
          return Response.json(
            { ok: false, error: preCheck.reason || 'Blocked target endpoint URL.' },
            { status: 400, headers: NO_STORE_HEADERS },
          );
        }
      }

      const urlCheck = validateOutboundUrl(String(rawTargetUrl), { allowLocalLlmPorts: false });
      if (!urlCheck.safe || !urlCheck.normalizedUrl) {
        return Response.json(
          { ok: false, error: urlCheck.reason || 'Blocked target endpoint URL.' },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      const targetUrl = urlCheck.normalizedUrl;

      const upstreamRes = await safeServerFetch(
        targetUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${entry.rawSecret}`,
          },
          body: JSON.stringify({
            model: body?.model || entry.meta.model,
            messages: body?.messages || [],
            max_tokens: clampResult.clampedMaxTokens,
            temperature: typeof body?.temperature === 'number' ? body.temperature : 0.3,
          }),
        },
        { allowLocalLlmPorts: false, maxRedirects: 2 },
      );

      const upstreamJson = await upstreamRes.json();
      const completionText =
        upstreamJson?.choices?.[0]?.message?.content || '';
      const usage = extractActualTokenUsage(
        upstreamJson,
        serializedMessages,
        completionText,
        entry.meta.provider,
        body?.model || entry.meta.model,
      );

      entry.meta.tokensUsed += usage.totalTokens;
      entry.meta.promptTokensUsed += usage.promptTokens;
      entry.meta.completionTokensUsed += usage.completionTokens;
      entry.meta.status = evaluatePoolKeyStatus(entry.meta);

      const now = Date.now();
      if (
        entry.meta.status === 'warning' &&
        !entry.meta.notifiedWarning
      ) {
        entry.meta.notifiedWarning = true;
        SERVER_NOTIFICATIONS.unshift({
          id: genVaultId('notif'),
          level: 'warning',
          title: `Owner Alert: Key Reached ${entry.meta.notifyAtPercent}% Notification Threshold`,
          message: `Shared key ${entry.meta.maskedKey} (${entry.meta.provider.toUpperCase()}) has used ${entry.meta.tokensUsed.toLocaleString()} / ${entry.meta.tokenLimit.toLocaleString()} tokens.`,
          keyId: entry.meta.id,
          ownerUserId: entry.meta.ownerUserId,
          timestamp: now,
          read: false,
        });
      }

      if (
        entry.meta.status === 'emergency_stop' &&
        !entry.meta.notifiedEmergency
      ) {
        entry.meta.notifiedEmergency = true;
        entry.meta.isActive = false;
        SERVER_NOTIFICATIONS.unshift({
          id: genVaultId('notif'),
          level: 'critical',
          title: `Emergency Auto-Cutoff (${entry.meta.emergencyCutoffPercent}%): Key Paused & Protected`,
          message: `Shared key ${entry.meta.maskedKey} (${entry.meta.provider.toUpperCase()}) reached its ${entry.meta.emergencyCutoffPercent}% emergency auto-cutoff (${entry.meta.tokensUsed.toLocaleString()} / ${entry.meta.tokenLimit.toLocaleString()} tokens). Key was automatically paused (not deleted) and traffic rotated to the next pool key.`,
          keyId: entry.meta.id,
          ownerUserId: entry.meta.ownerUserId,
          timestamp: now,
          read: false,
        });
      }

      return Response.json(
        {
          ok: upstreamRes.ok,
          status: upstreamRes.status,
          data: upstreamJson,
          tokenUsage: usage,
          clampedMaxTokens: clampResult.clampedMaxTokens,
          key: sanitizeMetaForClient(entry.meta),
          notifications: filterNotificationsForCaller(entry.meta.ownerUserId, false).slice(0, 20),
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    return Response.json(
      { ok: false, error: `Unknown action: ${action}` },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  } catch (err: any) {
    return Response.json(
      { ok: false, error: err?.message || 'Vault proxy error' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

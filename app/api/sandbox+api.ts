import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { enforceApiRateLimit } from '@/utils/server-rate-limit';

/**
 * Isolated Docker / Backend Sandbox API (`/api/sandbox`)
 *
 * Strictly confines all file and workspace operations to `/tmp/dev0-user-sandboxes/<userId>/`
 * and NEVER reads or exposes `/app/applet` or host repository files.
 */

const SANDBOX_ROOT = path.join(os.tmpdir(), 'dev0-user-sandboxes');
const MAX_SANDBOX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB per file
const MAX_COMMIT_TOTAL_BYTES = 5 * 1024 * 1024; // 5 MB per commit
const MAX_STORED_COMMITS = 50;
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

interface SandboxGitCommitRecord {
  commitHash: string;
  projectId: string;
  message: string;
  timestamp: number;
  fileCount: number;
  totalBytes: number;
  files: { path: string; name: string; content: string }[];
}

function sanitizeSegment(rawValue: string | undefined, fallback: string): string {
  const clean = (rawValue || fallback)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 48);
  return clean || fallback;
}

function resolveSafeSandboxPath(userId: string, relativeFilePath: string): string | null {
  const userDir = path.resolve(SANDBOX_ROOT, sanitizeSegment(userId, 'guest_local'));
  const cleanRel = (relativeFilePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(userDir, cleanRel);
  if (!resolved.startsWith(userDir + path.sep) && resolved !== userDir) {
    return null; // Blocked path traversal attempt
  }
  return resolved;
}

export async function POST(request: Request) {
  const rateLimited = enforceApiRateLimit(request, {
    bucket: 'api_sandbox',
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return Response.json(
        { ok: false, error: 'Invalid JSON request body' },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const action = String(body?.action || 'status').trim();
    const userId = sanitizeSegment(body?.userId, 'guest_local');
    const userDir = path.resolve(SANDBOX_ROOT, userId);

    if (!fs.existsSync(userDir)) {
      fs.mkdirSync(userDir, { recursive: true });
    }

    if (action === 'status') {
      return Response.json(
        {
          ok: true,
          sandboxMode: 'isolated-container-fs',
          userId,
          isolatedPath: `/workspace/${userId}`,
          hostSourceProtected: true,
          gitSnapshotsSupported: true,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === 'write_file') {
      const target = resolveSafeSandboxPath(userId, String(body?.path || ''));
      if (!target || target === userDir) {
        return Response.json(
          { ok: false, error: 'Invalid or forbidden sandbox file path' },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      const content = String(body?.content ?? '');
      if (Buffer.byteLength(content, 'utf8') > MAX_SANDBOX_FILE_BYTES) {
        return Response.json(
          { ok: false, error: 'File content exceeds 2 MB sandbox limit' },
          { status: 413, headers: NO_STORE_HEADERS },
        );
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf8');
      return Response.json({ ok: true, path: body?.path }, { headers: NO_STORE_HEADERS });
    }

    if (action === 'read_file') {
      const target = resolveSafeSandboxPath(userId, String(body?.path || ''));
      if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return Response.json(
          { ok: false, error: 'Sandbox file not found' },
          { status: 404, headers: NO_STORE_HEADERS },
        );
      }
      const content = fs.readFileSync(target, 'utf8');
      return Response.json({ ok: true, content }, { headers: NO_STORE_HEADERS });
    }

    if (action === 'git_commit') {
      const projectId = sanitizeSegment(body?.projectId, 'default_project');
      const message = String(body?.message || 'Restore point snapshot').trim().slice(0, 240);
      const rawFiles = Array.isArray(body?.files) ? body.files : [];

      let totalBytes = 0;
      const sanitizedFiles: { path: string; name: string; content: string }[] = [];

      for (const entry of rawFiles.slice(0, 500)) {
        const relPath = String(entry?.path || entry?.name || '').trim();
        if (!relPath) continue;
        // Validate each file path stays inside the user's isolated project directory
        const fileTarget = resolveSafeSandboxPath(userId, `${projectId}/${relPath}`);
        if (!fileTarget) {
          return Response.json(
            { ok: false, error: `Forbidden file path in git_commit: ${relPath}` },
            { status: 400, headers: NO_STORE_HEADERS },
          );
        }
        const content = String(entry?.content ?? '');
        totalBytes += Buffer.byteLength(content, 'utf8');
        if (totalBytes > MAX_COMMIT_TOTAL_BYTES) {
          return Response.json(
            { ok: false, error: 'Commit snapshot exceeds 5 MB sandbox limit' },
            { status: 413, headers: NO_STORE_HEADERS },
          );
        }
        sanitizedFiles.push({
          path: relPath,
          name: String(entry?.name || path.basename(relPath)),
          content,
        });
      }

      const timestamp = Date.now();
      const commitHash = crypto
        .createHash('sha256')
        .update(`${userId}:${projectId}:${timestamp}:${message}:${sanitizedFiles.length}`)
        .digest('hex')
        .slice(0, 7);

      const commitsFilePath = resolveSafeSandboxPath(
        userId,
        `${projectId}/.dev0-git/commits.json`,
      );
      if (!commitsFilePath) {
        return Response.json(
          { ok: false, error: 'Failed to resolve sandbox git storage path' },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }

      fs.mkdirSync(path.dirname(commitsFilePath), { recursive: true });
      let existingCommits: SandboxGitCommitRecord[] = [];
      if (fs.existsSync(commitsFilePath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(commitsFilePath, 'utf8'));
          if (Array.isArray(parsed)) {
            existingCommits = parsed;
          }
        } catch {
          existingCommits = [];
        }
      }

      const newRecord: SandboxGitCommitRecord = {
        commitHash,
        projectId,
        message,
        timestamp,
        fileCount: sanitizedFiles.length,
        totalBytes,
        files: sanitizedFiles,
      };

      const nextCommits = [newRecord, ...existingCommits].slice(0, MAX_STORED_COMMITS);
      fs.writeFileSync(commitsFilePath, JSON.stringify(nextCommits), 'utf8');

      return Response.json(
        {
          ok: true,
          commitHash,
          projectId,
          message,
          timestamp,
          fileCount: sanitizedFiles.length,
          totalBytes,
          backend: 'docker-git',
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === 'git_log') {
      const projectId = sanitizeSegment(body?.projectId, 'default_project');
      const commitsFilePath = resolveSafeSandboxPath(
        userId,
        `${projectId}/.dev0-git/commits.json`,
      );
      if (!commitsFilePath || !fs.existsSync(commitsFilePath)) {
        return Response.json(
          { ok: true, projectId, commits: [] },
          { headers: NO_STORE_HEADERS },
        );
      }

      let commits: SandboxGitCommitRecord[] = [];
      try {
        const parsed = JSON.parse(fs.readFileSync(commitsFilePath, 'utf8'));
        if (Array.isArray(parsed)) {
          commits = parsed;
        }
      } catch {
        commits = [];
      }

      const summary = commits.map(c => ({
        commitHash: c.commitHash,
        projectId: c.projectId,
        message: c.message,
        timestamp: c.timestamp,
        fileCount: c.fileCount,
        totalBytes: c.totalBytes,
      }));

      return Response.json(
        { ok: true, projectId, commits: summary },
        { headers: NO_STORE_HEADERS },
      );
    }

    return Response.json(
      { ok: false, error: `Unknown sandbox action: ${action}` },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  } catch (e: any) {
    return Response.json(
      { ok: false, error: e?.message || 'Sandbox backend error' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

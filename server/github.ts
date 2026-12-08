import type { FetchedFile, LanguageStat, OpenIssue, RepoMetadata, TreeItem } from '../src/types/repo.ts';
import { TtlLruCache } from './cache.ts';

const fileCache = new TtlLruCache<FetchedFile>(200, 30 * 60 * 1000);

export class GitHubApiError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'GitHubApiError';
    this.statusCode = statusCode;
  }
}

const VALID_SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;

export function parseGitHubRepoUrl(rawInput: string): { owner: string; repo: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new GitHubApiError('Please enter a public GitHub repository URL.', 400);
  }

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    if (/^github\.com\//i.test(normalized)) {
      normalized = `https://${normalized}`;
    } else if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/.test(normalized)) {
      normalized = `https://github.com/${normalized}`;
    } else {
      throw new GitHubApiError(
        'Invalid GitHub repository URL. Example: https://github.com/vercel/next.js or owner/repo',
        400,
      );
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new GitHubApiError('Invalid URL format. Please enter a valid GitHub repository URL.', 400);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new GitHubApiError('Only HTTP/HTTPS GitHub URLs are supported.', 400);
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    throw new GitHubApiError('Only public github.com repositories are supported.', 400);
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new GitHubApiError('URL must include both owner and repository name (e.g. https://github.com/owner/repo).', 400);
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');

  if (
    !VALID_SEGMENT_RE.test(owner) ||
    !VALID_SEGMENT_RE.test(repo) ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..'
  ) {
    throw new GitHubApiError('Repository owner or name contains invalid characters.', 400);
  }

  return { owner, repo };
}

function getOptionalGitHubToken(): string | null {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (
    !token ||
    token === 'MY_GITHUB_TOKEN' ||
    token === 'your_github_token_here' ||
    token === 'ghp_xxx'
  ) {
    return null;
  }
  return token;
}

function getGitHubHeaders(includeAuth = true): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'RepoPilot-AI',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  if (includeAuth) {
    const token = getOptionalGitHubToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  return headers;
}

async function githubFetchJson<T>(url: string, allow404 = false): Promise<T | null> {
  const fetchOnce = async (includeAuth: boolean): Promise<Response> => {
    try {
      return await fetch(url, {
        headers: getGitHubHeaders(includeAuth),
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      throw new GitHubApiError(`Failed to reach GitHub API: ${message}`, 502);
    }
  };

  let response = await fetchOnce(true);

  // If an optional GITHUB_TOKEN is expired/invalid, seamlessly fall back to unauthenticated public access
  if (response.status === 401 && getOptionalGitHubToken()) {
    response = await fetchOnce(false);
  }

  if (allow404 && response.status === 404) {
    return null;
  }

  const remaining = response.headers.get('x-ratelimit-remaining');
  const resetHeader = response.headers.get('x-ratelimit-reset');

  if ((response.status === 403 || response.status === 429) && remaining === '0') {
    let resetText = 'shortly';
    if (resetHeader) {
      const resetMs = Number(resetHeader) * 1000;
      if (!Number.isNaN(resetMs)) {
        const mins = Math.max(1, Math.ceil((resetMs - Date.now()) / 60000));
        resetText = `in about ${mins} minute${mins === 1 ? '' : 's'}`;
      }
    }
    throw new GitHubApiError(
      `GitHub API rate limit exceeded. Please try again ${resetText} or configure a GITHUB_TOKEN on the server.`,
      429,
    );
  }

  if (response.status === 404) {
    throw new GitHubApiError(
      'Repository not found or is private. RepoPilot AI can only analyze public GitHub repositories.',
      404,
    );
  }

  if (response.status === 409) {
    throw new GitHubApiError('This repository appears to be empty (no commits found).', 400);
  }

  if (!response.ok) {
    let details = response.statusText;
    try {
      const errBody = (await response.json()) as { message?: string };
      if (errBody?.message) {
        details = errBody.message;
      }
    } catch {
      // ignore json parse error
    }
    throw new GitHubApiError(`GitHub API error (${response.status}): ${details}`, response.status >= 500 ? 502 : response.status);
  }

  return (await response.json()) as T;
}

const IGNORED_PATH_SEGMENTS = [
  'node_modules/',
  'vendor/',
  '.git/',
  'dist/',
  'build/',
  '.next/',
  'out/',
  'target/',
  'coverage/',
  '__pycache__/',
  '.venv/',
  'venv/',
  '.idea/',
  '.vscode/',
];

const IGNORED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'Cargo.lock',
  'poetry.lock',
  'Pipfile.lock',
  'composer.lock',
  'Gemfile.lock',
  'go.sum',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.pdf', '.zip', '.tar', '.gz', '.7z', '.rar',
  '.wasm', '.exe', '.dll', '.so', '.dylib', '.bin',
  '.mp4', '.webm', '.mp3', '.wav', '.ogg',
  '.db', '.sqlite', '.sqlite3', '.lock', '.map',
]);

const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java', '.kt', '.swift',
  '.rb', '.php', '.cs', '.cpp', '.cc', '.c', '.h', '.hpp',
  '.vue', '.svelte', '.astro', '.sql', '.graphql', '.prisma',
  '.yaml', '.yml', '.toml', '.json', '.md', '.sh',
]);

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

const DEPRIORITIZED_SEGMENTS = [
  'examples/',
  'example/',
  'demo/',
  'demos/',
  'samples/',
  'sample/',
  'fixtures/',
  'fixture/',
  'bench/',
  'benchmarks/',
  'docs/',
  'doc/',
  '.github/',
  'scripts/',
  '__tests__/',
  '__mocks__/',
  'test/',
  'tests/',
  'spec/',
  'specs/',
  'e2e/',
];

const CORE_SOURCE_SEGMENTS = [
  'src/',
  'lib/',
  'app/',
  'server/',
  'api/',
  'core/',
  'pkg/',
  'internal/',
  'cmd/',
];

function isCoreSourcePath(lowerPath: string): boolean {
  if (CORE_SOURCE_SEGMENTS.some((seg) => lowerPath.startsWith(seg))) {
    return true;
  }
  return /^packages\/[^/]+\/(src|lib|app|server)\//.test(lowerPath);
}

function isDeprioritizedPath(lowerPath: string): boolean {
  if (DEPRIORITIZED_SEGMENTS.some((seg) => lowerPath.startsWith(seg) || lowerPath.includes(`/${seg}`))) {
    return true;
  }
  const base = lowerPath.split('/').pop() ?? '';
  return (
    base.includes('.test.') ||
    base.includes('.spec.') ||
    base.includes('.stories.') ||
    base.endsWith('_test.go') ||
    base.endsWith('_test.py') ||
    base.startsWith('test_')
  );
}

function scoreFilePriority(item: TreeItem): number {
  const p = item.path;
  const lower = p.toLowerCase();
  const base = lower.split('/').pop() ?? '';
  const depth = p.split('/').length;
  const ext = getExtension(p);

  if (item.type !== 'blob') return -1;
  if (IGNORED_PATH_SEGMENTS.some((seg) => lower.includes(seg))) return -1;
  if (IGNORED_FILES.has(p.split('/').pop() ?? '')) return -1;
  if (BINARY_EXTENSIONS.has(ext)) return -1;
  if (lower.endsWith('.min.js') || lower.endsWith('.min.css')) return -1;
  if (item.size && item.size > 160_000) return -1;

  // Top-level overview & dependency manifests
  if (lower === 'readme.md' || lower === 'readme') return 1000;

  const manifests = new Set([
    'package.json', 'pyproject.toml', 'requirements.txt', 'cargo.toml',
    'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'gemfile',
    'composer.json',
  ]);
  if (depth <= 2 && manifests.has(base)) return 940 - depth * 10;

  // Strongly deprioritize examples, tests, docs, benchmarks, and scripts
  if (isDeprioritizedPath(lower)) {
    return CODE_EXTENSIONS.has(ext) ? Math.max(10, 45 - depth * 5) : -1;
  }

  if (!CODE_EXTENSIONS.has(ext)) return -1;

  const inCoreDir = isCoreSourcePath(lower);

  // Entry points (boosted further if inside src/, lib/, app/, or server/)
  const entryNames = new Set([
    'app.tsx', 'app.jsx', 'app.ts', 'app.js', 'app.py',
    'main.tsx', 'main.ts', 'main.js', 'main.py', 'main.go', 'main.rs',
    'index.tsx', 'index.ts', 'index.js', 'server.ts', 'server.js',
    'lib.rs', 'mod.rs', 'page.tsx', 'layout.tsx', 'routes.ts', 'router.ts',
    'hono.ts', 'cli.ts', 'cli.js', 'init.py', '__init__.py',
  ]);
  if (entryNames.has(base)) {
    return (inCoreDir ? 910 : 780) - depth * 12;
  }

  if (
    depth <= 2 &&
    (base.startsWith('vite.config') ||
      base.startsWith('next.config') ||
      base.startsWith('astro.config') ||
      base.startsWith('svelte.config') ||
      base.startsWith('tailwind.config') ||
      base === 'tsconfig.json' ||
      base === 'dockerfile')
  ) {
    return 720;
  }

  if (lower === 'contributing.md') return 320;

  // Core source code folders prioritized well above root misc files
  let score = inCoreDir ? 820 - depth * 18 : 540 - depth * 25;
  return Math.max(80, score);
}

export function selectManageableFiles(tree: TreeItem[], maxFiles = 12): TreeItem[] {
  const scored = tree
    .map((item) => ({ item, score: scoreFilePriority(item) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.path.localeCompare(b.item.path));

  return scored.slice(0, maxFiles).map((entry) => entry.item);
}

const STOP_WORDS = new Set([
  'what', 'which', 'where', 'when', 'how', 'does', 'this', 'that', 'with', 'from',
  'about', 'into', 'your', 'repo', 'repository', 'file', 'files', 'code', 'explain',
  'show', 'tell', 'work', 'works', 'working', 'used', 'using', 'there', 'their',
  'have', 'here', 'been', 'could', 'would', 'should', 'please', 'help', 'understand',
  'and', 'for', 'are', 'can', 'use', 'all', 'not', 'but', 'you', 'any', 'why', 'who',
  'answer', 'briefly', 'cite', 'give', 'make', 'get', 'set', 'find', 'check', 'look',
  'read', 'write', 'include', 'short', 'example', 'snippet', 'function', 'method',
  'class', 'module', 'line', 'lines', 'part', 'doesnt', 'only', 'also', 'more', 'some',
]);

export function findRelevantMissingFiles(
  question: string,
  treePaths: string[],
  loadedPaths: Set<string>,
  maxFetch = 4,
): string[] {
  const lowerQ = question.toLowerCase();
  const tokens = Array.from(
    new Set(
      lowerQ
        .split(/[^a-z0-9_./-]+/)
        .map((t) => t.replace(/^[./]+|[./]+$/g, ''))
        .filter((t) => (t.includes('/') || t.includes('.') ? t.length >= 3 : t.length >= 4) && !STOP_WORDS.has(t)),
    ),
  );

  if (tokens.length === 0) return [];

  const candidates: Array<{ path: string; score: number }> = [];

  for (const rawPath of treePaths) {
    if (loadedPaths.has(rawPath)) continue;
    const lowerPath = rawPath.toLowerCase();
    if (IGNORED_PATH_SEGMENTS.some((seg) => lowerPath.includes(seg))) continue;
    const base = lowerPath.split('/').pop() ?? '';
    if (IGNORED_FILES.has(rawPath.split('/').pop() ?? '')) continue;
    const ext = getExtension(rawPath);
    if (BINARY_EXTENSIONS.has(ext) || !CODE_EXTENSIONS.has(ext)) continue;

    let score = 0;

    // Direct path mention in the question
    if (lowerQ.includes(lowerPath)) {
      score += 1200;
    } else if (base.length >= 5 && lowerQ.includes(base)) {
      score += 700;
    }

    const baseNoExt = base.replace(/\.[^.]+$/, '');
    for (const token of tokens) {
      if (token.includes('/') && lowerPath.includes(token)) {
        score += 450;
      } else if (baseNoExt === token) {
        score += 360;
      } else if (token.length >= 4 && base.includes(token)) {
        score += 180;
      } else if (token.length >= 5 && lowerPath.includes(token)) {
        score += 90;
      }
    }

    if (score > 0) {
      if (isCoreSourcePath(lowerPath)) score += 120;
      if (isDeprioritizedPath(lowerPath)) score -= 220;
      if (score >= 120) {
        candidates.push({ path: rawPath, score });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  // If the user explicitly named exact file(s), return only those high-confidence matches
  const exactMatches = candidates.filter((c) => c.score >= 700);
  if (exactMatches.length > 0) {
    return exactMatches.slice(0, maxFetch).map((c) => c.path);
  }

  return candidates.slice(0, maxFetch).map((c) => c.path);
}

export async function fetchSingleFile(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
  maxChars = 14000,
): Promise<FetchedFile | null> {
  if (!VALID_SEGMENT_RE.test(owner) || !VALID_SEGMENT_RE.test(repo)) {
    throw new GitHubApiError('Invalid repository identifier.', 400);
  }
  const cleanPath = filePath.replace(/^\/+/, '');
  if (!cleanPath || cleanPath.includes('..')) {
    throw new GitHubApiError('Invalid file path.', 400);
  }

  const cacheKey = `${owner.toLowerCase()}/${repo.toLowerCase()}@${branch}:${cleanPath}:${maxChars}`;
  const cached = fileCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const encodedPath = cleanPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  let decoded: string | null = null;
  let byteSize = 0;

  // Prefer raw.githubusercontent.com for public files so REST API rate limits (60 req/hr unauthenticated) are preserved
  const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encodedPath}`;
  try {
    const rawRes = await fetch(rawUrl, {
      headers: { 'User-Agent': 'RepoPilot-AI' },
      signal: AbortSignal.timeout(12000),
    });
    if (rawRes.ok) {
      const contentType = rawRes.headers.get('content-type') ?? '';
      if (!contentType.startsWith('image/') && !contentType.startsWith('application/octet-stream')) {
        decoded = await rawRes.text();
        byteSize = Buffer.byteLength(decoded, 'utf8');
      }
    }
  } catch {
    // Fall back to GitHub REST contents API below
  }

  if (decoded === null) {
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;

    interface ContentPayload {
      type: string;
      size: number;
      content?: string;
      encoding?: string;
    }

    const data = await githubFetchJson<ContentPayload>(url, true);
    if (!data || data.type !== 'file' || !data.content) {
      return null;
    }

    if (data.encoding === 'base64') {
      decoded = Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
    } else {
      decoded = data.content;
    }
    byteSize = data.size;
  }

  // Skip files that look binary after decoding
  if (decoded.includes('\u0000')) {
    return null;
  }

  const truncated = decoded.length > maxChars;
  const result: FetchedFile = {
    path: cleanPath,
    size: byteSize,
    content: truncated ? decoded.slice(0, maxChars) + '\n... [truncated for analysis]' : decoded,
    truncated,
  };

  fileCache.set(cacheKey, result);
  return result;
}

export interface GitHubBundle {
  repo: RepoMetadata;
  languages: LanguageStat[];
  tree: TreeItem[];
  treeTruncated: boolean;
  analyzedFiles: FetchedFile[];
  openIssues: OpenIssue[];
}

export async function fetchGitHubRepository(rawUrl: string): Promise<GitHubBundle> {
  const { owner, repo } = parseGitHubRepoUrl(rawUrl);
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  interface RawRepo {
    owner: { login: string; avatar_url: string };
    name: string;
    full_name: string;
    description: string | null;
    html_url: string;
    stargazers_count: number;
    forks_count: number;
    open_issues_count: number;
    subscribers_count: number;
    default_branch: string;
    language: string | null;
    license: { spdx_id?: string; name?: string } | null;
    topics?: string[];
    updated_at: string;
    size: number;
  }

  const rawRepo = await githubFetchJson<RawRepo>(baseUrl);
  if (!rawRepo) {
    throw new GitHubApiError('Repository not found.', 404);
  }

  const repoMeta: RepoMetadata = {
    owner: rawRepo.owner.login,
    name: rawRepo.name,
    fullName: rawRepo.full_name,
    description: rawRepo.description,
    htmlUrl: rawRepo.html_url,
    stars: rawRepo.stargazers_count,
    forks: rawRepo.forks_count,
    openIssues: rawRepo.open_issues_count,
    watchers: rawRepo.subscribers_count ?? rawRepo.stargazers_count,
    defaultBranch: rawRepo.default_branch,
    primaryLanguage: rawRepo.language,
    license: rawRepo.license?.spdx_id && rawRepo.license.spdx_id !== 'NOASSERTION' ? rawRepo.license.spdx_id : rawRepo.license?.name ?? null,
    topics: Array.isArray(rawRepo.topics) ? rawRepo.topics : [],
    updatedAt: rawRepo.updated_at,
    ownerAvatarUrl: rawRepo.owner.avatar_url,
    sizeKb: rawRepo.size,
  };

  interface RawTree {
    truncated?: boolean;
    tree?: Array<{ path: string; type: 'blob' | 'tree'; size?: number }>;
  }

  interface RawIssue {
    number: number;
    title: string;
    html_url: string;
    pull_request?: unknown;
    labels: Array<{ name: string }>;
    created_at: string;
  }

  const [rawLanguages, rawTree, rawIssues] = await Promise.all([
    githubFetchJson<Record<string, number>>(`${baseUrl}/languages`, true),
    githubFetchJson<RawTree>(`${baseUrl}/git/trees/${encodeURIComponent(repoMeta.defaultBranch)}?recursive=1`, true),
    githubFetchJson<RawIssue[]>(`${baseUrl}/issues?state=open&per_page=10`, true),
  ]);

  const langEntries = Object.entries(rawLanguages ?? {});
  const totalBytes = langEntries.reduce((sum, [, bytes]) => sum + bytes, 0);
  const languages: LanguageStat[] = langEntries
    .map(([name, bytes]) => ({
      name,
      bytes,
      percentage: totalBytes > 0 ? Math.round((bytes / totalBytes) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes);

  const fullTree: TreeItem[] = (rawTree?.tree ?? [])
    .filter((t) => t.type === 'blob' || t.type === 'tree')
    .slice(0, 600)
    .map((t) => ({ path: t.path, type: t.type, size: t.size }));

  const openIssues: OpenIssue[] = (rawIssues ?? [])
    .filter((issue) => !issue.pull_request)
    .slice(0, 6)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      htmlUrl: issue.html_url,
      labels: issue.labels.map((l) => l.name),
      createdAt: issue.created_at,
    }));

  const selectedItems = selectManageableFiles(fullTree, 12);
  const analyzedFiles: FetchedFile[] = [];
  let totalChars = 0;
  const MAX_TOTAL_CHARS = 55_000;

  // Fetch in batches of 4 to keep latency low and avoid burst limits
  for (let i = 0; i < selectedItems.length; i += 4) {
    if (totalChars >= MAX_TOTAL_CHARS) break;
    const batch = selectedItems.slice(i, i + 4);
    const results = await Promise.all(
      batch.map((item) => fetchSingleFile(repoMeta.owner, repoMeta.name, repoMeta.defaultBranch, item.path, 7000)),
    );
    for (const file of results) {
      if (!file) continue;
      if (totalChars + file.content.length > MAX_TOTAL_CHARS && analyzedFiles.length >= 4) {
        continue;
      }
      analyzedFiles.push(file);
      totalChars += file.content.length;
    }
  }

  return {
    repo: repoMeta,
    languages,
    tree: fullTree,
    treeTruncated: Boolean(rawTree?.truncated),
    analyzedFiles,
    openIssues,
  };
}

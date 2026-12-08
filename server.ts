import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { SlidingWindowLimiter, TtlLruCache } from './server/cache.ts';
import { analyzeRepositoryWithGemini, GeminiServiceError, streamRepoChat, type ChatContextInput } from './server/gemini.ts';
import { fetchGitHubRepository, fetchSingleFile, findRelevantMissingFiles, GitHubApiError, parseGitHubRepoUrl } from './server/github.ts';
import type { AnalyzeResponse, ChatMessage, FetchedFile } from './src/types/repo.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Server-side caches and request limiters to protect GitHub & Gemini quotas
const analysisCache = new TtlLruCache<AnalyzeResponse>(40, 20 * 60 * 1000);
const inFlightAnalyses = new Map<string, Promise<AnalyzeResponse>>();

const analyzeLimiter = new SlidingWindowLimiter(25, 10 * 60 * 1000);
const fileLimiter = new SlidingWindowLimiter(120, 10 * 60 * 1000);
const chatLimiter = new SlidingWindowLimiter(60, 10 * 60 * 1000);

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

// Health endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Analyze public GitHub repository (cached & deduplicated)
app.post('/api/analyze', async (req: Request, res: Response) => {
  try {
    const body = req.body as { url?: unknown };
    if (typeof body?.url !== 'string' || body.url.trim().length === 0) {
      res.status(400).json({ error: 'Please provide a GitHub repository URL.' });
      return;
    }

    if (body.url.length > 300) {
      res.status(400).json({ error: 'Repository URL is too long.' });
      return;
    }

    const { owner, repo } = parseGitHubRepoUrl(body.url);
    const cacheKey = `${owner.toLowerCase()}/${repo.toLowerCase()}`;

    const cached = analysisCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      res.json(cached);
      return;
    }

    const rateCheck = analyzeLimiter.check(getClientIp(req));
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      res.status(429).json({
        error: `Too many analysis requests. Please wait ${rateCheck.retryAfterSeconds} seconds before analyzing another repository.`,
      });
      return;
    }

    let pending = inFlightAnalyses.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const bundle = await fetchGitHubRepository(body.url as string);
        const analysis = await analyzeRepositoryWithGemini(bundle);
        const fullResult: AnalyzeResponse = { ...bundle, analysis };
        analysisCache.set(cacheKey, fullResult);
        return fullResult;
      })().finally(() => {
        inFlightAnalyses.delete(cacheKey);
      });
      inFlightAnalyses.set(cacheKey, pending);
    }

    const result = await pending;
    res.setHeader('X-Cache', 'MISS');
    res.json(result);
  } catch (err) {
    if (err instanceof GitHubApiError || err instanceof GeminiServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'Unexpected server error while analyzing repository.';
    res.status(500).json({ error: message });
  }
});

// Fetch a single source file on demand for the interactive code inspector
app.get('/api/file', async (req: Request, res: Response) => {
  try {
    const rateCheck = fileLimiter.check(getClientIp(req));
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      res.status(429).json({
        error: `Too many file requests. Please wait ${rateCheck.retryAfterSeconds} seconds.`,
      });
      return;
    }

    const owner = typeof req.query.owner === 'string' ? req.query.owner : '';
    const repo = typeof req.query.repo === 'string' ? req.query.repo : '';
    const branch = typeof req.query.branch === 'string' ? req.query.branch : 'main';
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';

    if (!owner || !repo || !filePath) {
      res.status(400).json({ error: 'Missing required parameters: owner, repo, and path.' });
      return;
    }

    const file = await fetchSingleFile(owner, repo, branch, filePath, 40000);
    if (!file) {
      res.status(404).json({ error: 'File could not be read or appears to be binary.' });
      return;
    }

    res.json({ file });
  } catch (err) {
    if (err instanceof GitHubApiError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'Failed to load file content.';
    res.status(500).json({ error: message });
  }
});

// Stream Q&A about the repository via Server-Sent Events
app.post('/api/chat', async (req: Request, res: Response) => {
  const rateCheck = chatLimiter.check(getClientIp(req));
  if (!rateCheck.allowed) {
    res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
    res.status(429).json({
      error: `Too many chat requests. Please wait ${rateCheck.retryAfterSeconds} seconds.`,
    });
    return;
  }

  const body = req.body as {
    context?: ChatContextInput;
    history?: ChatMessage[];
    question?: unknown;
  };

  if (typeof body?.question !== 'string' || !body.question.trim()) {
    res.status(400).json({ error: 'Please enter a question about the repository.' });
    return;
  }

  if (body.question.length > 2000) {
    res.status(400).json({ error: 'Question is too long (maximum 2,000 characters).' });
    return;
  }

  if (!body.context || typeof body.context.fullName !== 'string' || !Array.isArray(body.context.files)) {
    res.status(400).json({ error: 'Repository context is missing. Please analyze a repository first.' });
    return;
  }

  const safeHistory: ChatMessage[] = Array.isArray(body.history)
    ? body.history
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-10)
    : [];

  let clientDisconnected = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
    }
  });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const loadedSet = new Set(
      body.context.files
        .filter((f) => f && typeof f.path === 'string')
        .map((f) => f.path),
    );
    const treePaths = Array.isArray(body.context.treeSample)
      ? body.context.treeSample.filter((p): p is string => typeof p === 'string')
      : [];

    let owner = typeof body.context.owner === 'string' ? body.context.owner : '';
    let repoName = typeof body.context.repo === 'string' ? body.context.repo : '';
    if ((!owner || !repoName) && body.context.fullName.includes('/')) {
      const parts = body.context.fullName.split('/');
      owner = parts[0] ?? '';
      repoName = parts[1] ?? '';
    }
    const branch = typeof body.context.defaultBranch === 'string' && body.context.defaultBranch ? body.context.defaultBranch : 'main';

    const newlyFetchedFiles: FetchedFile[] = [];
    if (owner && repoName && treePaths.length > 0) {
      const missingCandidates = findRelevantMissingFiles(body.question.trim(), treePaths, loadedSet, 4);
      if (missingCandidates.length > 0) {
        const fetchedResults = await Promise.all(
          missingCandidates.map((filePath) =>
            fetchSingleFile(owner, repoName, branch, filePath, 7000).catch(() => null),
          ),
        );
        for (const f of fetchedResults) {
          if (f) newlyFetchedFiles.push(f);
        }
      }
    }

    const effectiveContext: ChatContextInput = {
      ...body.context,
      files: [
        ...body.context.files,
        ...newlyFetchedFiles.map((f) => ({ path: f.path, content: f.content })),
      ],
    };

    if (!clientDisconnected && !res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({
          type: 'meta',
          fetchedFiles: newlyFetchedFiles,
          totalFilesRead: effectiveContext.files.length,
        })}\n\n`,
      );
    }

    await streamRepoChat(effectiveContext, safeHistory, body.question.trim(), (chunkText) => {
      if (!clientDisconnected && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'chunk', text: chunkText })}\n\n`);
      }
    });
    if (!clientDisconnected && !res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    }
  } catch (err) {
    const message =
      err instanceof GeminiServiceError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Failed to generate response.';
    if (!clientDisconnected && !res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RepoPilot AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

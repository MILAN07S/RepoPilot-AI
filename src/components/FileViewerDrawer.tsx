import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, FileCode2, Loader2, X } from 'lucide-react';
import type { FetchedFile, RepoMetadata } from '../types/repo.ts';
import { highlightCodeLine } from './CodeHighlighter.tsx';

interface FileViewerDrawerProps {
  repo: RepoMetadata;
  filePath: string | null;
  cachedFiles: FetchedFile[];
  onClose: () => void;
}

export function FileViewerDrawer({ repo, filePath, cachedFiles, onClose }: FileViewerDrawerProps) {
  const [fileData, setFileData] = useState<FetchedFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!filePath) {
      setFileData(null);
      setError(null);
      return;
    }

    const cached = cachedFiles.find((f) => f.path === filePath);
    if (cached) {
      setFileData(cached);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      owner: repo.owner,
      repo: repo.name,
      branch: repo.defaultBranch,
      path: filePath,
    });

    fetch(`/api/file?${params.toString()}`)
      .then(async (res) => {
        const text = await res.text();
        let data: { file?: FetchedFile; error?: string } = {};
        try {
          data = JSON.parse(text) as { file?: FetchedFile; error?: string };
        } catch {
          throw new Error(`Unexpected response from server (${res.status}).`);
        }
        if (!res.ok || !data.file) {
          throw new Error(data.error || 'Could not load file contents.');
        }
        if (!cancelled) {
          setFileData(data.file);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load file.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [filePath, cachedFiles, repo.owner, repo.name, repo.defaultBranch]);

  useEffect(() => {
    if (!filePath) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [filePath, onClose]);

  if (!filePath) return null;

  const githubBlobUrl = `${repo.htmlUrl}/blob/${encodeURIComponent(repo.defaultBranch)}/${filePath
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/')}`;

  const handleCopy = async () => {
    if (!fileData) return;
    try {
      await navigator.clipboard.writeText(fileData.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const lines = fileData?.content.split('\n') ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Source code viewer for ${filePath}`}
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-3xl flex-col border-l border-white/10 bg-[#090b10] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <FileCode2 className="h-4 w-4 shrink-0 text-violet-400" />
            <span className="truncate font-mono text-sm font-medium text-zinc-100">{filePath}</span>
            {fileData && (
              <span className="hidden shrink-0 text-xs text-zinc-500 tabular-nums sm:inline">
                {lines.length} lines · {(fileData.size / 1024).toFixed(1)} KB
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {fileData && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}
            <a
              href={githubBlobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close file viewer"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-[#06070a]">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2.5 text-sm text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
              <span>Fetching source file from GitHub...</span>
            </div>
          ) : error ? (
            <div className="m-6 rounded-lg border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-200">
              {error}
            </div>
          ) : fileData ? (
            <div className="py-3 font-mono text-[12.5px] leading-6">
              {lines.map((lineText, idx) => {
                const ext = filePath.includes('.') ? filePath.split('.').pop()?.toLowerCase() : filePath.toLowerCase();
                return (
                  <div key={idx} className="flex px-4 hover:bg-white/[0.025]">
                    <span className="w-11 shrink-0 select-none pr-4 text-right text-zinc-600 tabular-nums">
                      {idx + 1}
                    </span>
                    <pre className="whitespace-pre text-zinc-200">
                      {highlightCodeLine(lineText, ext)}
                    </pre>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

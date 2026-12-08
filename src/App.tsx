import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  FileCode2,
  FolderGit2,
  GitFork,
  Loader2,
  Search,
  Star,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { BugsView, ContributionsView, OverviewView } from './components/AnalysisViews.tsx';
import { ArchitectureDiagram } from './components/ArchitectureDiagram.tsx';
import { FileViewerDrawer } from './components/FileViewerDrawer.tsx';
import { RepoChatPanel } from './components/RepoChatPanel.tsx';
import type { AnalyzeResponse, FetchedFile } from './types/repo.ts';

type DashboardTab = 'overview' | 'architecture' | 'bugs' | 'contribute' | 'chat';

const SAMPLE_REPOS = [
  { label: 'colinhacks/zod', url: 'https://github.com/colinhacks/zod' },
  { label: 'pallets/flask', url: 'https://github.com/pallets/flask' },
  { label: 'expressjs/express', url: 'https://github.com/expressjs/express' },
  { label: 'honojs/hono', url: 'https://github.com/honojs/hono' },
];

const LOADING_STEPS = [
  'Connecting to GitHub REST API and fetching repository tree',
  'Selecting high-signal manifests, entry points, and source files',
  'Analyzing architecture, potential bugs, and contribution paths with Gemini',
];

function formatCompactCount(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}m`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

export default function App() {
  const [repoUrl, setRepoUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AnalyzeResponse | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [inspectedFile, setInspectedFile] = useState<string | null>(null);
  const [fileFilter, setFileFilter] = useState('');
  const [showAllTreeFiles, setShowAllTreeFiles] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!loading) {
      setLoadingStep(0);
      return;
    }
    const t1 = setTimeout(() => setLoadingStep(1), 1600);
    const t2 = setTimeout(() => setLoadingStep(2), 3800);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [loading]);

  const analyzeRepository = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setError('Please enter a public GitHub repository URL or owner/repo.');
      inputRef.current?.focus();
      return;
    }

    setRepoUrl(trimmed);
    setLoading(true);
    setError(null);
    setInspectedFile(null);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });

      const rawText = await response.text();
      let payload: (AnalyzeResponse & { error?: string }) | null = null;
      try {
        payload = JSON.parse(rawText) as AnalyzeResponse & { error?: string };
      } catch {
        throw new Error(`Server returned an unexpected response (${response.status}).`);
      }

      if (!response.ok || !payload) {
        throw new Error(payload?.error || `Analysis failed (${response.status}).`);
      }

      setData(payload);
      setFileFilter('');
      setShowAllTreeFiles(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze this repository.');
    } finally {
      setLoading(false);
    }
  };

  const analyzedPathSet = useMemo(() => {
    const set = new Set<string>();
    if (data) {
      for (const f of data.analyzedFiles) set.add(f.path);
    }
    return set;
  }, [data]);

  const sidebarFiles = useMemo(() => {
    if (!data) return [];
    const query = fileFilter.trim().toLowerCase();
    const sourceList = showAllTreeFiles
      ? data.tree.filter((t) => t.type === 'blob').map((t) => t.path)
      : data.analyzedFiles.map((f) => f.path);

    if (!query) return sourceList.slice(0, 80);
    return data.tree
      .filter((t) => t.type === 'blob' && t.path.toLowerCase().includes(query))
      .map((t) => t.path)
      .slice(0, 80);
  }, [data, fileFilter, showAllTreeFiles]);

  const totalBlobFiles = useMemo(
    () => (data ? data.tree.filter((t) => t.type === 'blob').length : 0),
    [data],
  );

  const handleFilesFetched = (newFiles: FetchedFile[]) => {
    if (newFiles.length === 0) return;
    setData((prev) => {
      if (!prev) return prev;
      const existing = new Set(prev.analyzedFiles.map((f) => f.path));
      const added = newFiles.filter((f) => !existing.has(f.path));
      if (added.length === 0) return prev;
      return {
        ...prev,
        analyzedFiles: [...prev.analyzedFiles, ...added],
      };
    });
  };

  const handleResetToHome = () => {
    setData(null);
    setError(null);
    setInspectedFile(null);
    setActiveTab('overview');
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  return (
    <div className="min-h-screen bg-[#06070a] text-zinc-100">
      {/* Subtle top atmospheric glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] opacity-60"
        style={{
          background:
            'radial-gradient(ellipse 65% 50% at 50% -10%, rgba(139, 92, 246, 0.16), rgba(59, 130, 246, 0.08) 45%, transparent 75%)',
        }}
      />

      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#06070a]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8 lg:px-8">
          {/* Zone 1: Single-line wordmark */}
          <button
            type="button"
            onClick={handleResetToHome}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-85"
          >
            RepoPilot AI
          </button>

          {/* Zone 2: 5 single-line workspace tabs always visible */}
          <nav
            className="hidden items-center gap-4 text-sm font-medium md:flex lg:gap-6"
            aria-label="Analysis sections"
          >
            {(
              [
                ['overview', 'Overview'],
                ['architecture', 'Architecture'],
                ['bugs', 'Bugs & Fixes'],
                ['contribute', 'Contribute'],
                ['chat', 'Ask AI'],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`relative py-5 whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === tabId ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
                {activeTab === tabId && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-violet-500" />
                )}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            {data ? (
              <button
                type="button"
                onClick={handleResetToHome}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-4 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-white/10"
              >
                <span>Analyze Another</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={() => analyzeRepository(SAMPLE_REPOS[0].url)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-violet-600 px-4 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-violet-500 disabled:opacity-50"
              >
                <span>Run Sample</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8">
        {/* Persistent Mobile Tab Bar so Ask AI and all tabs are visible on phones */}
        <div className="pt-4 md:hidden">
          <div
            className="flex flex-wrap gap-1 rounded-lg border border-white/[0.08] bg-[#0c0e14] p-1"
            role="tablist"
            aria-label="Analysis sections"
          >
            {(
              [
                ['overview', 'Overview'],
                ['architecture', 'Architecture'],
                ['bugs', 'Bugs & Fixes'],
                ['contribute', 'Contribute'],
                ['chat', 'Ask AI'],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={activeTab === tabId}
                onClick={() => setActiveTab(tabId)}
                className={`flex-1 rounded-md px-2.5 py-2 text-center text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === tabId
                    ? 'bg-violet-600/25 text-white ring-1 ring-violet-500/40'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          /* Multi-Stage Real Progress Loader */
          <div className="mx-auto max-w-2xl py-20">
            <div className="rounded-xl border border-white/[0.08] bg-[#0c0e14] p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <Loader2 className="h-5 w-5 animate-spin text-violet-400" />
                <h2 className="text-lg font-semibold text-zinc-100">
                  Analyzing <span className="font-mono text-violet-300">{repoUrl}</span>
                </h2>
              </div>

              <div className="mt-6 space-y-3.5">
                {LOADING_STEPS.map((label, idx) => {
                  const done = idx < loadingStep;
                  const active = idx === loadingStep;
                  return (
                    <div
                      key={label}
                      className={`flex items-center gap-3 text-sm transition-opacity ${
                        done || active ? 'opacity-100' : 'opacity-40'
                      }`}
                    >
                      {done ? (
                        <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : active ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-400" />
                      ) : (
                        <span className="h-4 w-4 shrink-0 rounded-full border border-white/20" />
                      )}
                      <span className={active ? 'font-medium text-zinc-100' : 'text-zinc-400'}>
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Matching Skeleton Bars */}
              <div className="mt-8 space-y-3 border-t border-white/[0.07] pt-6">
                <div className="h-4 w-2/3 animate-pulse rounded bg-white/[0.06]" />
                <div className="h-4 w-full animate-pulse rounded bg-white/[0.04]" />
                <div className="h-4 w-5/6 animate-pulse rounded bg-white/[0.04]" />
              </div>
            </div>
          </div>
        ) : !data ? (
          /* Landing / Repository Input View */
          <div className="py-12 sm:py-20">
            <div className="mx-auto max-w-3xl text-center">
              <div className="text-xs font-medium text-violet-300">
                Powered by Google Gemini & GitHub REST API
              </div>
              <h1 className="mx-auto mt-3 max-w-2xl text-4xl font-bold tracking-tight text-white text-balance sm:text-5xl">
                {activeTab === 'chat'
                  ? 'Ask Gemini about any GitHub repository'
                  : activeTab === 'architecture'
                    ? 'Map any repository architecture'
                    : activeTab === 'bugs'
                      ? 'Audit code for bugs & improvements'
                      : activeTab === 'contribute'
                        ? 'Find beginner-friendly contributions'
                        : 'Understand any GitHub repository in seconds'}
              </h1>
              <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-zinc-400">
                {activeTab === 'chat'
                  ? 'Enter a public repository URL below or pick a sample repo to launch the interactive Gemini chat grounded in real source files with clickable file references.'
                  : 'Paste a public repository URL to inspect real source code, map module architecture, spot potential bugs, and find beginner-friendly open-source contributions.'}
              </p>

              {/* URL Input Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  analyzeRepository(repoUrl);
                }}
                className="mx-auto mt-8 max-w-2xl"
              >
                <div className="flex flex-col gap-2.5 rounded-xl border border-white/[0.12] bg-[#0c0e14] p-2 shadow-2xl sm:flex-row sm:items-center">
                  <div className="flex flex-1 items-center gap-2.5 px-3">
                    <FolderGit2 className="h-4 w-4 shrink-0 text-zinc-500" />
                    <input
                      ref={inputRef}
                      type="text"
                      value={repoUrl}
                      onChange={(e) => {
                        setRepoUrl(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="https://github.com/owner/repository or owner/repo"
                      aria-label="GitHub repository URL"
                      className="h-10 w-full bg-transparent font-mono text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-violet-600 px-5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-violet-500"
                  >
                    <span>Analyze Repo</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-3 flex items-center gap-2 rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-left text-xs text-red-200"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                    <span>{error}</span>
                  </div>
                )}
              </form>

              {/* Quick Sample Repos */}
              <div id="examples" className="mt-6 flex flex-wrap items-center justify-center gap-2 text-xs">
                <span className="text-zinc-500">Try a public repository:</span>
                {SAMPLE_REPOS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => analyzeRepository(sample.url)}
                    className="rounded-md border border-white/[0.08] bg-[#0c0e14] px-2.5 py-1.5 font-mono text-zinc-300 transition-colors hover:border-violet-400/40 hover:bg-violet-500/10 hover:text-white"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 4-column Capability Strip */}
            <section
              id="capabilities"
              className="mx-auto mt-20 grid max-w-6xl grid-cols-1 gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-2 lg:grid-cols-4"
            >
              {[
                {
                  index: '01',
                  title: 'Plain-English Breakdown',
                  desc: 'Summarizes purpose, capabilities, languages, and setup commands straight from README and manifests.',
                },
                {
                  index: '02',
                  title: 'Interactive Architecture',
                  desc: 'Generates a layered module-dependency map with clickable nodes, file links, and Mermaid export.',
                },
                {
                  index: '03',
                  title: 'Bug & Quality Audit',
                  desc: 'Flags potential edge-case bugs, error-handling gaps, and code improvements tied to exact files.',
                },
                {
                  index: '04',
                  title: 'First-PR Guidance & Q&A',
                  desc: 'Recommends beginner-friendly open-source tasks and streams answers grounded in real source files.',
                },
              ].map((item) => (
                <div key={item.index} className="bg-[#080a0f] p-6">
                  <div className="font-mono text-xs text-violet-400">{item.index}</div>
                  <h3 className="mt-3 text-base font-semibold text-zinc-100">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">{item.desc}</p>
                </div>
              ))}
            </section>

            {/* Workflow Summary */}
            <section id="workflow" className="mx-auto mt-16 max-w-4xl border-t border-white/[0.08] pt-12">
              <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
                <div>
                  <div className="text-xs font-medium text-blue-400">Step 1 · Fetch</div>
                  <h4 className="mt-1.5 text-sm font-semibold text-zinc-100">
                    Real GitHub Tree & Files
                  </h4>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                    Retrieves repository metadata, open issues, language stats, and prioritizes up to 14 core source files.
                  </p>
                </div>
                <div>
                  <div className="text-xs font-medium text-violet-400">Step 2 · Reason</div>
                  <h4 className="mt-1.5 text-sm font-semibold text-zinc-100">
                    Server-Side Gemini Analysis
                  </h4>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                    Produces structured architecture graphs, stack roles, bug audits, and starter tasks without client key exposure.
                  </p>
                </div>
                <div>
                  <div className="text-xs font-medium text-emerald-400">Step 3 · Explore</div>
                  <h4 className="mt-1.5 text-sm font-semibold text-zinc-100">
                    Inspect & Ask Follow-Ups
                  </h4>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                    Click any file path to read real code on demand or ask streaming questions in the repository chat.
                  </p>
                </div>
              </div>
            </section>
          </div>
        ) : (
          /* Populated Workspace Dashboard */
          <div className="py-6">

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[270px_minmax(0,1fr)]">
              {/* Left Sidebar: Repo Metadata & File Explorer */}
              <aside className="space-y-6 lg:border-r lg:border-white/[0.08] lg:pr-6">
                {/* Repo Identity */}
                <div className="space-y-3 border-b border-white/[0.08] pb-5">
                  <div className="flex items-center gap-3">
                    <img
                      src={data.repo.ownerAvatarUrl}
                      alt={`${data.repo.owner} avatar`}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 rounded-lg border border-white/10 bg-white/5 object-cover"
                    />
                    <div className="min-w-0">
                      <a
                        href={data.repo.htmlUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1 font-display text-sm font-semibold text-white hover:text-violet-300"
                      >
                        <span className="truncate">{data.repo.fullName}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      </a>
                      <div className="text-xs text-zinc-500">
                        Branch: <span className="font-mono text-zinc-400">{data.repo.defaultBranch}</span>
                      </div>
                    </div>
                  </div>

                  {data.repo.description && (
                    <p className="text-xs leading-relaxed text-zinc-400">{data.repo.description}</p>
                  )}

                  {/* Unboxed Tabular Stats */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Star className="h-3.5 w-3.5 text-amber-400/90" />
                      {formatCompactCount(data.repo.stars)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <GitFork className="h-3.5 w-3.5 text-zinc-500" />
                      {formatCompactCount(data.repo.forks)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{data.repo.openIssues} issues</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-violet-300">
                      {data.analyzedFiles.length} analyzed
                    </span>
                  </div>
                </div>

                {/* File Explorer */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-200 tabular-nums">
                      {showAllTreeFiles || fileFilter
                        ? `Repository Files (${totalBlobFiles})`
                        : `Analyzed (${data.analyzedFiles.length}/${totalBlobFiles})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllTreeFiles((v) => !v)}
                      className="text-[11px] font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
                    >
                      {showAllTreeFiles ? 'Analyzed only' : `All (${totalBlobFiles})`}
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      value={fileFilter}
                      onChange={(e) => setFileFilter(e.target.value)}
                      placeholder="Filter repository files..."
                      className="h-8 w-full rounded-md border border-white/[0.08] bg-[#0c0e14] pr-3 pl-8 font-mono text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-violet-400/50 focus:outline-none"
                    />
                  </div>

                  <div className="max-h-[420px] space-y-0.5 overflow-y-auto pr-1">
                    {sidebarFiles.length === 0 ? (
                      <div className="py-4 text-center text-xs text-zinc-500">
                        No matching files found.
                      </div>
                    ) : (
                      sidebarFiles.map((filePath) => {
                        const isAnalyzed = analyzedPathSet.has(filePath);
                        return (
                          <button
                            key={filePath}
                            type="button"
                            onClick={() => setInspectedFile(filePath)}
                            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left font-mono text-[11.5px] text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white"
                            title={filePath}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <FileCode2
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isAnalyzed ? 'text-violet-400' : 'text-zinc-600'
                                }`}
                              />
                              <span className="truncate">{filePath}</span>
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </aside>

              {/* Main Analysis Viewport */}
              <div className="min-w-0">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeTab}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  >
                    {activeTab === 'overview' && (
                      <OverviewView
                        repo={data.repo}
                        languages={data.languages}
                        analysis={data.analysis}
                        analyzedFileCount={data.analyzedFiles.length}
                        totalFileCount={totalBlobFiles}
                      />
                    )}

                    {activeTab === 'architecture' && (
                      <ArchitectureDiagram
                        pattern={data.analysis.architecture.pattern}
                        overview={data.analysis.architecture.overview}
                        nodes={data.analysis.architecture.nodes}
                        edges={data.analysis.architecture.edges}
                        onSelectFile={setInspectedFile}
                      />
                    )}

                    {activeTab === 'bugs' && (
                      <BugsView
                        findings={data.analysis.findings}
                        onSelectFile={setInspectedFile}
                      />
                    )}

                    {activeTab === 'contribute' && (
                      <ContributionsView
                        contributions={data.analysis.contributions}
                        openIssues={data.openIssues}
                        repoUrl={data.repo.htmlUrl}
                        onSelectFile={setInspectedFile}
                      />
                    )}

                    {activeTab === 'chat' && (
                      <RepoChatPanel
                        data={data}
                        onSelectFile={setInspectedFile}
                        onFilesFetched={handleFilesFetched}
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Slide-over Source Code Viewer */}
      {data && (
        <FileViewerDrawer
          repo={data.repo}
          filePath={inspectedFile}
          cachedFiles={data.analyzedFiles}
          onClose={() => setInspectedFile(null)}
        />
      )}
    </div>
  );
}

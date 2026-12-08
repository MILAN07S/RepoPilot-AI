import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileCode2,
  Info,
  Lightbulb,
  Terminal,
} from 'lucide-react';
import type {
  CodeFinding,
  ContributionIdea,
  LanguageStat,
  OpenIssue,
  RepoAnalysis,
  RepoMetadata,
} from '../types/repo.ts';

interface OverviewViewProps {
  repo: RepoMetadata;
  languages: LanguageStat[];
  analysis: RepoAnalysis;
  analyzedFileCount: number;
  totalFileCount: number;
}

const LANG_COLORS = [
  'bg-violet-500',
  'bg-blue-500',
  'bg-sky-400',
  'bg-indigo-400',
  'bg-emerald-400',
  'bg-zinc-500',
];

export function OverviewView({
  repo,
  languages,
  analysis,
  analyzedFileCount,
  totalFileCount,
}: OverviewViewProps) {
  const { summary, techStack } = analysis;

  return (
    <div className="space-y-8">
      {/* Project Explanation */}
      <section className="space-y-4 border-b border-white/[0.08] pb-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-blue-400">Project Summary</span>
          <span className="text-xs text-zinc-400 tabular-nums">
            {analyzedFileCount} of {totalFileCount} files fetched & analyzed
          </span>
        </div>
        <h2 className="text-2xl font-semibold tracking-tight text-zinc-50 text-balance">
          {summary.elevatorPitch}
        </h2>
        <div className="max-w-3xl space-y-3 text-[15px] leading-7 text-zinc-300">
          {summary.detailedOverview
            .split('\n\n')
            .filter(Boolean)
            .map((para, idx) => (
              <p key={idx}>{para}</p>
            ))}
        </div>
      </section>

      {/* Capabilities + Getting Started */}
      <section className="grid grid-cols-1 gap-8 border-b border-white/[0.08] pb-8 lg:grid-cols-2">
        <div>
          <h3 className="text-base font-semibold text-zinc-100">Core Capabilities</h3>
          <ul className="mt-4 space-y-3">
            {summary.keyCapabilities.map((cap, idx) => (
              <li key={idx} className="flex items-start gap-3 text-sm leading-relaxed text-zinc-300">
                <span className="mt-1 font-mono text-xs text-violet-400 tabular-nums">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span>{cap}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#0c0e14] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Terminal className="h-4 w-4 text-blue-400" />
            <span>Getting Started</span>
          </div>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-zinc-300">
            {summary.gettingStarted}
          </p>
          <div className="mt-4 border-t border-white/[0.07] pt-3 text-xs text-zinc-500 tabular-nums">
            Default branch: <span className="font-mono text-zinc-300">{repo.defaultBranch}</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>{analyzedFileCount} source files analyzed</span>
            {repo.license ? (
              <>
                <span className="mx-2" aria-hidden="true">·</span>
                <span>License: {repo.license}</span>
              </>
            ) : null}
          </div>
        </div>
      </section>

      {/* Language Breakdown */}
      {languages.length > 0 && (
        <section className="space-y-4 border-b border-white/[0.08] pb-8">
          <div className="flex items-baseline justify-between">
            <h3 className="text-base font-semibold text-zinc-100">Language Distribution</h3>
            <span className="text-xs text-zinc-500 tabular-nums">{languages.length} detected</span>
          </div>

          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
            {languages.slice(0, 6).map((lang, idx) => (
              <div
                key={lang.name}
                style={{ width: `${Math.max(lang.percentage, 1)}%` }}
                className={LANG_COLORS[idx % LANG_COLORS.length]}
                title={`${lang.name}: ${lang.percentage}%`}
              />
            ))}
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-2 pt-1 sm:grid-cols-3 md:grid-cols-4">
            {languages.slice(0, 8).map((lang, idx) => (
              <div key={lang.name} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 truncate">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${LANG_COLORS[idx % LANG_COLORS.length]}`} />
                  <span className="truncate text-zinc-300">{lang.name}</span>
                </div>
                <span className="font-mono text-zinc-400 tabular-nums">{lang.percentage}%</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Languages & Frameworks Table */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h3 className="text-base font-semibold text-zinc-100">Languages, Frameworks & Tooling</h3>
          <span className="text-xs text-zinc-500 tabular-nums">{techStack.length} technologies</span>
        </div>

        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0c0e14]">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-zinc-400">
                <th className="px-4 py-3">Technology</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Role in Repository</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {techStack.map((item, idx) => (
                <tr key={`${item.name}-${idx}`} className="transition-colors hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-medium text-zinc-100 whitespace-nowrap">
                    {item.name}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-400 whitespace-nowrap">
                    {item.category}
                  </td>
                  <td className="px-4 py-3 text-zinc-300">{item.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface BugsViewProps {
  findings: CodeFinding[];
  onSelectFile: (path: string) => void;
}

const SEVERITY_META: Record<
  CodeFinding['severity'],
  { label: string; colorClass: string; Icon: typeof AlertCircle }
> = {
  high: { label: 'High Risk', colorClass: 'text-red-400', Icon: AlertCircle },
  medium: { label: 'Medium Risk', colorClass: 'text-amber-400', Icon: AlertTriangle },
  low: { label: 'Low Risk', colorClass: 'text-blue-400', Icon: Info },
  improvement: { label: 'Improvement', colorClass: 'text-violet-400', Icon: Lightbulb },
};

export function BugsView({ findings, onSelectFile }: BugsViewProps) {
  const [filter, setFilter] = useState<'all' | CodeFinding['severity']>('all');

  const counts = useMemo(() => {
    const map = { all: findings.length, high: 0, medium: 0, low: 0, improvement: 0 };
    for (const f of findings) {
      if (f.severity in map) map[f.severity]++;
    }
    return map;
  }, [findings]);

  const filtered = useMemo(
    () => (filter === 'all' ? findings : findings.filter((f) => f.severity === filter)),
    [findings, filter],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-100">
            Code Audit & Improvement Suggestions
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Potential bugs, edge-case gaps, and actionable refactors detected across analyzed files.
          </p>
        </div>

        {/* Segmented Filter */}
        <div className="inline-flex flex-wrap gap-1 rounded-lg border border-white/[0.08] bg-[#0c0e14] p-1">
          {(
            [
              ['all', 'All'],
              ['high', 'High'],
              ['medium', 'Medium'],
              ['low', 'Low'],
              ['improvement', 'Improvements'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors tabular-nums ${
                filter === key
                  ? 'bg-white/10 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label} ({counts[key]})
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#0c0e14] p-8 text-center text-sm text-zinc-400">
          No findings match the selected severity filter.
        </div>
      ) : (
        <div className="divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#0c0e14]">
          {filtered.map((finding, idx) => {
            const meta = SEVERITY_META[finding.severity] ?? SEVERITY_META.improvement;
            const SeverityIcon = meta.Icon;

            return (
              <div key={`${finding.id}-${idx}`} className="p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-medium">
                    <SeverityIcon className={`h-4 w-4 ${meta.colorClass}`} />
                    <span className={meta.colorClass}>{meta.label}</span>
                    <span className="text-zinc-600" aria-hidden="true">·</span>
                    <span className="font-mono text-zinc-400">{finding.lineHint}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectFile(finding.filePath)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-xs text-zinc-300 transition-colors hover:border-violet-400/40 hover:bg-violet-500/10 hover:text-white"
                  >
                    <FileCode2 className="h-3.5 w-3.5 text-violet-400" />
                    <span className="max-w-[240px] truncate">{finding.filePath}</span>
                  </button>
                </div>

                <h3 className="mt-3 text-base font-semibold text-zinc-100">{finding.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-300">{finding.explanation}</p>

                <div className="mt-4 rounded-lg border border-white/[0.07] bg-[#080a0f] p-3.5">
                  <div className="text-xs font-medium text-emerald-400">Suggested Fix</div>
                  <p className="mt-1 text-sm leading-relaxed text-zinc-300">{finding.suggestion}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ContributionsViewProps {
  contributions: ContributionIdea[];
  openIssues: OpenIssue[];
  repoUrl: string;
  onSelectFile: (path: string) => void;
}

export function ContributionsView({
  contributions,
  openIssues,
  repoUrl,
  onSelectFile,
}: ContributionsViewProps) {
  const [difficulty, setDifficulty] = useState<'all' | 'Starter' | 'Moderate'>('all');

  const filtered = useMemo(
    () =>
      difficulty === 'all'
        ? contributions
        : contributions.filter((c) => c.difficulty === difficulty),
    [contributions, difficulty],
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-100">
            Beginner-Friendly Contribution Guide
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Tailored first pull-request ideas grounded in actual repository files and open issues.
          </p>
        </div>

        <div className="inline-flex gap-1 rounded-lg border border-white/[0.08] bg-[#0c0e14] p-1">
          {(['all', 'Starter', 'Moderate'] as const).map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => setDifficulty(level)}
              className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                difficulty === level
                  ? 'bg-white/10 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {level === 'all' ? 'All Levels' : level}
            </button>
          ))}
        </div>
      </div>

      {/* Contribution Cards */}
      <div className="space-y-4">
        {filtered.map((item, idx) => (
          <div
            key={`${item.title}-${idx}`}
            className="rounded-xl border border-white/[0.08] bg-[#0c0e14] p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
              <div className="flex items-center gap-2">
                <span
                  className={
                    item.difficulty === 'Starter'
                      ? 'font-medium text-emerald-400'
                      : 'font-medium text-blue-400'
                  }
                >
                  {item.difficulty}
                </span>
                <span aria-hidden="true">·</span>
                <span>{item.category}</span>
                {item.relatedIssueNumber ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <a
                      href={`${repoUrl}/issues/${item.relatedIssueNumber}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-violet-300 hover:underline"
                    >
                      <span>Issue #{item.relatedIssueNumber}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </>
                ) : null}
              </div>
            </div>

            <h3 className="mt-2.5 text-base font-semibold text-zinc-100">{item.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">
              {item.whyBeginnerFriendly}
            </p>

            {/* Step-by-step */}
            <div className="mt-4 space-y-2 border-t border-white/[0.07] pt-4">
              <div className="text-xs font-medium text-zinc-400">Recommended Steps</div>
              <ul className="space-y-1.5">
                {item.actionSteps.map((step, sIdx) => (
                  <li key={sIdx} className="flex items-start gap-2.5 text-sm text-zinc-300">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-violet-400/80" />
                    <span>{step}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Target Files */}
            {item.targetFiles.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-4">
                <span className="text-xs text-zinc-500">Target files:</span>
                {item.targetFiles.map((filePath) => (
                  <button
                    key={filePath}
                    type="button"
                    onClick={() => onSelectFile(filePath)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-xs text-zinc-300 transition-colors hover:border-violet-400/40 hover:bg-violet-500/10 hover:text-white"
                  >
                    <FileCode2 className="h-3 w-3 text-violet-400" />
                    <span>{filePath}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Live Open Issues from GitHub */}
      {openIssues.length > 0 && (
        <div className="space-y-3 border-t border-white/[0.08] pt-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-zinc-100">Recent Open GitHub Issues</h3>
            <a
              href={`${repoUrl}/issues`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              <span>View all on GitHub</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-[#0c0e14]">
            {openIssues.map((issue) => (
              <a
                key={issue.number}
                href={issue.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-4 px-4 py-3 text-sm transition-colors hover:bg-white/[0.025]"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-zinc-200">
                    <span className="mr-2 font-mono text-xs text-zinc-500 tabular-nums">
                      #{issue.number}
                    </span>
                    {issue.title}
                  </div>
                  {issue.labels.length > 0 && (
                    <div className="mt-0.5 truncate text-xs text-zinc-500">
                      {issue.labels.join(' · ')}
                    </div>
                  )}
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-zinc-500" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

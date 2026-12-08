import React, { useState } from 'react';
import { Check, Copy, FileCode2 } from 'lucide-react';
import { HighlightedCodeLines } from './CodeHighlighter.tsx';

interface SafeMarkdownProps {
  content: string;
  onSelectFile?: (path: string) => void;
  knownFiles?: Set<string>;
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function resolveKnownPath(rawToken: string, knownFiles?: Set<string>): string | null {
  if (!knownFiles) return null;
  const cleaned = rawToken.trim().replace(/^\.\//, '').replace(/^\/+/, '');
  if (knownFiles.has(cleaned)) return cleaned;
  // Strip optional line suffix e.g. src/index.ts:42 or src/index.ts#L42
  const withoutLine = cleaned.replace(/(:\d+(-\d+)?|#L\d+(-L\d+)?)$/i, '');
  if (withoutLine !== cleaned && knownFiles.has(withoutLine)) return withoutLine;
  return null;
}

function renderInline(
  text: string,
  onSelectFile?: (path: string) => void,
  knownFiles?: Set<string>,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches **bold**, *italic*, `code`, or [label](url)
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={keyIdx++} className="font-semibold text-zinc-100">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={keyIdx++} className="italic text-zinc-200">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      const codeText = token.slice(1, -1);
      const matchedPath = resolveKnownPath(codeText, knownFiles);
      if (matchedPath && onSelectFile) {
        nodes.push(
          <button
            key={keyIdx++}
            type="button"
            onClick={() => onSelectFile(matchedPath)}
            className="mx-0.5 inline-flex items-center gap-1 rounded border border-violet-500/30 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[12px] text-violet-200 transition-colors hover:border-violet-400/60 hover:bg-violet-500/25 hover:text-white"
            title={`Open ${matchedPath}`}
          >
            <FileCode2 className="h-3 w-3 shrink-0 text-violet-300" />
            <span>{codeText}</span>
          </button>,
        );
      } else {
        nodes.push(
          <code
            key={keyIdx++}
            className="mx-0.5 rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[12px] text-blue-200"
          >
            {codeText}
          </code>,
        );
      }
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && isSafeHttpsUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={keyIdx++}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-400 underline decoration-blue-400/40 underline-offset-2 hover:text-blue-300"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-white/10 bg-[#06070b]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#0b0d13] px-3 py-1.5 text-xs text-zinc-400">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <div className="overflow-x-auto p-3.5">
        <HighlightedCodeLines code={code} language={language} />
      </div>
    </div>
  );
}

export function SafeMarkdown({ content, onSelectFile, knownFiles }: SafeMarkdownProps) {
  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code blocks (handles unclosed fences gracefully while streaming)
    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trimStart().startsWith('```')) {
        i++; // skip closing fence if present
      }
      elements.push(<CodeBlock key={`code-${i}`} language={lang} code={codeLines.join('\n')} />);
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_]){3,}\s*$/.test(line)) {
      elements.push(<hr key={`hr-${i}`} className="my-4 border-white/[0.08]" />);
      i++;
      continue;
    }

    // Headings
    if (line.startsWith('#### ')) {
      elements.push(
        <h5 key={`h4-${i}`} className="mt-3 mb-1 text-xs font-semibold tracking-wide text-zinc-200">
          {renderInline(line.slice(5), onSelectFile, knownFiles)}
        </h5>,
      );
      i++;
      continue;
    }
    if (line.startsWith('### ')) {
      elements.push(
        <h4 key={`h3-${i}`} className="mt-4 mb-1.5 text-sm font-semibold text-zinc-100">
          {renderInline(line.slice(4), onSelectFile, knownFiles)}
        </h4>,
      );
      i++;
      continue;
    }
    if (line.startsWith('## ')) {
      elements.push(
        <h3 key={`h2-${i}`} className="mt-4 mb-2 text-base font-semibold text-zinc-100">
          {renderInline(line.slice(3), onSelectFile, knownFiles)}
        </h3>,
      );
      i++;
      continue;
    }
    if (line.startsWith('# ')) {
      elements.push(
        <h3 key={`h1-${i}`} className="mt-4 mb-2 text-base font-semibold text-zinc-100">
          {renderInline(line.slice(2), onSelectFile, knownFiles)}
        </h3>,
      );
      i++;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('> ')) {
        quoteLines.push(lines[i].trimStart().slice(2));
        i++;
      }
      elements.push(
        <blockquote
          key={`bq-${i}`}
          className="my-2.5 rounded-r-md border border-white/[0.08] bg-white/[0.02] px-3.5 py-2 text-sm text-zinc-300"
        >
          {renderInline(quoteLines.join(' '), onSelectFile, knownFiles)}
        </blockquote>,
      );
      continue;
    }

    // Bullet lists
    if (/^\s*[-*]\s+/.test(line)) {
      const listItems: React.ReactNode[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*[-*]\s+/, '');
        listItems.push(
          <li key={`li-${i}`} className="leading-relaxed text-zinc-300">
            {renderInline(itemText, onSelectFile, knownFiles)}
          </li>,
        );
        i++;
      }
      elements.push(
        <ul key={`ul-${i}`} className="my-2 ml-4 list-disc space-y-1.5 marker:text-violet-400/70">
          {listItems}
        </ul>,
      );
      continue;
    }

    // Numbered lists
    if (/^\s*\d+\.\s+/.test(line)) {
      const listItems: React.ReactNode[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*\d+\.\s+/, '');
        listItems.push(
          <li key={`oli-${i}`} className="leading-relaxed text-zinc-300">
            {renderInline(itemText, onSelectFile, knownFiles)}
          </li>,
        );
        i++;
      }
      elements.push(
        <ol key={`ol-${i}`} className="my-2 ml-4 list-decimal space-y-1.5 marker:text-zinc-500">
          {listItems}
        </ol>,
      );
      continue;
    }

    // Blank lines
    if (!line.trim()) {
      i++;
      continue;
    }

    // Paragraphs
    elements.push(
      <p key={`p-${i}`} className="my-2 leading-relaxed text-zinc-300">
        {renderInline(line, onSelectFile, knownFiles)}
      </p>,
    );
    i++;
  }

  return <div className="text-[14px] leading-relaxed">{elements}</div>;
}

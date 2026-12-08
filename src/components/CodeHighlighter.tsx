import React from 'react';

const KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'as', 'const', 'let', 'var', 'function',
  'async', 'await', 'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case',
  'break', 'continue', 'try', 'catch', 'finally', 'throw', 'new', 'class', 'extends',
  'implements', 'interface', 'type', 'enum', 'public', 'private', 'protected',
  'readonly', 'static', 'typeof', 'instanceof', 'in', 'of', 'void', 'null',
  'undefined', 'true', 'false', 'def', 'elif', 'pass', 'with', 'yield', 'lambda',
  'None', 'True', 'False', 'and', 'or', 'not', 'is', 'package', 'func', 'struct',
  'go', 'defer', 'chan', 'select', 'range', 'fn', 'pub', 'use', 'mod', 'impl',
  'trait', 'match', 'mut', 'where', 'self', 'Self', 'SELECT', 'FROM', 'WHERE',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'DELETE', 'CREATE', 'TABLE', 'JOIN',
]);

const HASH_COMMENT_LANGS = new Set([
  'py', 'python', 'sh', 'bash', 'zsh', 'yaml', 'yml', 'toml', 'rb', 'ruby', 'dockerfile', 'env',
]);

function inferLang(lang?: string, filePath?: string): string {
  if (lang && lang.trim()) return lang.trim().toLowerCase();
  if (!filePath) return '';
  const base = filePath.split('/').pop()?.toLowerCase() ?? '';
  if (base === 'dockerfile') return 'dockerfile';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1) : '';
}

export function highlightCodeLine(line: string, langHint?: string): React.ReactNode[] {
  if (!line) return [' '];

  const lang = langHint?.toLowerCase() ?? '';
  const supportsHashComment = HASH_COMMENT_LANGS.has(lang);

  // Regex matching comments, strings, numbers, identifiers/keywords, and punctuation
  const tokenRe = supportsHashComment
    ? /(#.*$|\/\/.*$|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/gm
    : /(\/\/.*$|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/gm;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }

    const token = match[0];
    const after = line.slice(match.index + token.length);

    if (token.startsWith('//') || token.startsWith('/*') || (supportsHashComment && token.startsWith('#'))) {
      nodes.push(
        <span key={keyIdx++} className="italic text-zinc-500">
          {token}
        </span>,
      );
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
      // JSON property key detection
      const isJsonKey = token.startsWith('"') && /^\s*:/.test(after);
      nodes.push(
        <span key={keyIdx++} className={isJsonKey ? 'text-sky-300' : 'text-emerald-300'}>
          {token}
        </span>,
      );
    } else if (/^\d/.test(token)) {
      nodes.push(
        <span key={keyIdx++} className="text-amber-300">
          {token}
        </span>,
      );
    } else if (KEYWORDS.has(token)) {
      nodes.push(
        <span key={keyIdx++} className="font-medium text-violet-300">
          {token}
        </span>,
      );
    } else if (/^[A-Z][A-Za-z0-9_]*$/.test(token)) {
      nodes.push(
        <span key={keyIdx++} className="text-sky-300">
          {token}
        </span>,
      );
    } else if (/^\s*\(/.test(after)) {
      nodes.push(
        <span key={keyIdx++} className="text-blue-300">
          {token}
        </span>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes;
}

interface CodeBlockProps {
  code: string;
  language?: string;
  filePath?: string;
}

export function HighlightedCodeLines({ code, language, filePath }: CodeBlockProps) {
  const lang = inferLang(language, filePath);
  const lines = code.split('\n');

  return (
    <div className="font-mono text-[12.5px] leading-6 text-zinc-200">
      {lines.map((line, idx) => (
        <div key={idx} className="whitespace-pre">
          {highlightCodeLine(line, lang)}
        </div>
      ))}
    </div>
  );
}

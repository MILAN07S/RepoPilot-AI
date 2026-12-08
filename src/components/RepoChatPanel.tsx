import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, FileCode2, Loader2, MessageSquare, RotateCcw, Send } from 'lucide-react';
import type { AnalyzeResponse, ChatMessage, FetchedFile } from '../types/repo.ts';
import { SafeMarkdown } from './SafeMarkdown.tsx';

interface RepoChatPanelProps {
  data: AnalyzeResponse;
  onSelectFile: (path: string) => void;
  onFilesFetched?: (files: FetchedFile[]) => void;
}

function extractReferencedFiles(content: string, knownFileList: string[]): string[] {
  if (!content) return [];
  const normalizedContent = content.replace(/`\.\/([^`]+)`/g, '`$1`').replace(/`\/([^`]+)`/g, '`$1`');
  const matches: string[] = [];
  const seen = new Set<string>();

  for (const filePath of knownFileList) {
    if (filePath.length >= 3 && (normalizedContent.includes(filePath) || content.includes(filePath))) {
      if (!seen.has(filePath)) {
        seen.add(filePath);
        matches.push(filePath);
      }
    }
  }
  return matches.slice(0, 8);
}

export function RepoChatPanel({ data, onSelectFile, onFilesFetched }: RepoChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [fetchedByMsg, setFetchedByMsg] = useState<Record<string, string[]>>({});
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [showPrompts, setShowPrompts] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const { knownFiles, knownFileList, totalBlobCount, allBlobPaths } = useMemo(() => {
    const set = new Set<string>();
    for (const f of data.analyzedFiles) set.add(f.path);
    const blobs: string[] = [];
    for (const t of data.tree) {
      if (t.type === 'blob') {
        set.add(t.path);
        blobs.push(t.path);
      }
    }
    const list = Array.from(set).sort((a, b) => b.length - a.length);
    return {
      knownFiles: set,
      knownFileList: list,
      totalBlobCount: blobs.length,
      allBlobPaths: blobs,
    };
  }, [data.analyzedFiles, data.tree]);

  const starterQuestions = useMemo(() => {
    const repoQuestions = Array.isArray(data.analysis.suggestedQuestions)
      ? data.analysis.suggestedQuestions.filter((q) => typeof q === 'string' && q.trim())
      : [];
    const beginnerDefaults = [
      `How is ${data.repo.name} structured, and which file should a beginner read first?`,
      `What does the main entry point of ${data.repo.name} do?`,
      `How are dependencies, configuration, and scripts set up in this repository?`,
      `Which area of the codebase is easiest for a first open-source contribution?`,
    ];
    const combined = [...repoQuestions];
    for (const fallback of beginnerDefaults) {
      if (combined.length >= 4) break;
      if (!combined.some((q) => q.toLowerCase() === fallback.toLowerCase())) {
        combined.push(fallback);
      }
    }
    return combined.slice(0, 4);
  }, [data.analysis.suggestedQuestions, data.repo.name]);

  useEffect(() => {
    setMessages([]);
    setFetchedByMsg({});
    setError(null);
    setLastFailedQuestion(null);
    setInput('');
    setShowPrompts(false);
  }, [data.repo.fullName]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, streaming]);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || streaming) return;

    setError(null);
    setLastFailedQuestion(null);
    setShowPrompts(false);
    setInput('');

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: question,
      timestamp: Date.now(),
    };

    const assistantId = `assistant-${Date.now() + 1}`;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: Date.now() + 1,
    };

    const priorHistory = messages;
    setMessages([...priorHistory, userMsg, assistantMsg]);
    setStreaming(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            owner: data.repo.owner,
            repo: data.repo.name,
            fullName: data.repo.fullName,
            description: data.repo.description,
            defaultBranch: data.repo.defaultBranch,
            primaryLanguage: data.repo.primaryLanguage,
            treeSample: allBlobPaths.slice(0, 400),
            files: data.analyzedFiles.map((f) => ({ path: f.path, content: f.content })),
          },
          history: priorHistory,
          question,
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        let errMessage = `Chat request failed (${response.status})`;
        try {
          const errPayload = JSON.parse(errText) as { error?: string };
          if (errPayload.error) errMessage = errPayload.error;
        } catch {
          // non-JSON response
        }
        throw new Error(errMessage);
      }

      if (!response.body) {
        throw new Error('Streaming response body unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      const processEvent = (evt: string) => {
        for (const rawLine of evt.split('\n')) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          let parsed: {
            type?: string;
            text?: string;
            error?: string;
            fetchedFiles?: FetchedFile[];
          };
          try {
            parsed = JSON.parse(jsonStr) as {
              type?: string;
              text?: string;
              error?: string;
              fetchedFiles?: FetchedFile[];
            };
          } catch {
            continue;
          }

          if (parsed.type === 'meta' && Array.isArray(parsed.fetchedFiles) && parsed.fetchedFiles.length > 0) {
            const newlyFetched = parsed.fetchedFiles;
            setFetchedByMsg((prev) => ({
              ...prev,
              [assistantId]: newlyFetched.map((f) => f.path),
            }));
            onFilesFetched?.(newlyFetched);
          }

          if (parsed.type === 'error') {
            throw new Error(parsed.error || 'Gemini failed to respond.');
          }
          if (parsed.type === 'chunk' && parsed.text) {
            accumulated += parsed.text;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m)),
            );
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          if (buffer.trim()) {
            processEvent(buffer);
          }
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const evt of events) {
          processEvent(evt);
        }
      }

      if (!accumulated.trim()) {
        throw new Error('Gemini returned an empty answer. Please try asking again.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Gemini.';
      setError(msg);
      setLastFailedQuestion(question);
      setMessages((prev) => prev.filter((m) => !(m.id === assistantId && !m.content)));
    } finally {
      setStreaming(false);
    }
  };

  const buildGitHubFileUrl = (filePath: string) =>
    `${data.repo.htmlUrl}/blob/${encodeURIComponent(data.repo.defaultBranch)}/${filePath
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/')}`;

  return (
    <div className="flex h-[calc(100vh-220px)] min-h-[520px] max-h-[760px] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0c0e14]">
      {/* Chat Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <MessageSquare className="h-4 w-4 shrink-0 text-violet-400" />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-zinc-100">
              Ask AI about <span className="font-mono text-violet-300">{data.repo.name}</span>
            </h2>
            <div className="text-[11px] text-zinc-400 tabular-nums">
              {data.analyzedFiles.length} of {totalBlobCount} repository files fetched & analyzed
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setShowPrompts((v) => !v)}
                className="inline-flex items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                {showPrompts ? 'Hide Prompts' : 'Beginner Prompts'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setFetchedByMsg({});
                  setError(null);
                  setLastFailedQuestion(null);
                  setShowPrompts(false);
                }}
                disabled={streaming}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Toggleable Beginner Prompts Drawer inside active chat */}
      {messages.length > 0 && showPrompts && (
        <div className="grid grid-cols-1 gap-2 border-b border-white/[0.08] bg-[#080a0f] px-5 py-3 sm:grid-cols-2">
          {starterQuestions.map((q, idx) => (
            <button
              key={idx}
              type="button"
              disabled={streaming}
              onClick={() => sendQuestion(q)}
              className="rounded-md border border-white/[0.08] bg-[#0c0e14] px-3 py-2 text-left text-xs text-zinc-300 transition-colors hover:border-violet-400/40 hover:bg-violet-500/10 hover:text-white disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Messages Viewport */}
      <div className="flex-1 overflow-y-auto p-5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col justify-center">
            <div className="mx-auto max-w-xl text-center">
              <h3 className="text-lg font-semibold text-zinc-100">
                Ask anything about this codebase
              </h3>
              <p className="mt-1.5 text-sm text-zinc-400">
                Grounded in <span className="tabular-nums text-zinc-200">{data.analyzedFiles.length}</span> fetched
                source files (out of <span className="tabular-nums">{totalBlobCount}</span> in the repo). Asking
                about another file automatically fetches it from GitHub first.
              </p>

              <div className="mt-6 grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                {starterQuestions.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => sendQuestion(q)}
                    className="rounded-lg border border-white/[0.08] bg-[#080a0f] p-3 text-xs leading-relaxed text-zinc-300 transition-colors hover:border-violet-400/40 hover:bg-violet-500/10 hover:text-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6">
            {messages.map((msg, idx) => {
              const isLast = idx === messages.length - 1;
              const referencedFiles =
                msg.role === 'assistant' && msg.content
                  ? extractReferencedFiles(msg.content, knownFileList)
                  : [];
              const extraFetched = fetchedByMsg[msg.id] ?? [];

              return (
                <div
                  key={msg.id}
                  className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] rounded-xl border border-violet-500/30 bg-violet-500/15 px-4 py-2.5 text-sm text-zinc-100">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full rounded-xl border border-white/[0.07] bg-[#080a0f] px-5 py-4">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-violet-300">RepoPilot AI</span>
                        {streaming && isLast && msg.content && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                            <Loader2 className="h-3 w-3 animate-spin text-violet-400" />
                            <span>Streaming response...</span>
                          </span>
                        )}
                      </div>

                      {extraFetched.length > 0 && (
                        <div className="mb-3 rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-xs text-blue-200">
                          <span className="font-medium">
                            Fetched {extraFetched.length} additional source {extraFetched.length === 1 ? 'file' : 'files'} for this question:
                          </span>{' '}
                          <span className="font-mono text-blue-300">{extraFetched.join(', ')}</span>
                        </div>
                      )}

                      {msg.content ? (
                        <>
                          <SafeMarkdown
                            content={msg.content}
                            onSelectFile={onSelectFile}
                            knownFiles={knownFiles}
                          />

                          {referencedFiles.length > 0 && !(streaming && isLast) && (
                            <div className="mt-4 space-y-2 border-t border-white/[0.07] pt-3">
                              <div className="text-xs font-medium text-zinc-400">
                                Source File References
                              </div>
                              <div className="flex flex-col gap-1.5">
                                {referencedFiles.map((filePath) => (
                                  <div
                                    key={filePath}
                                    className="flex items-center justify-between gap-3 rounded-md border border-white/[0.07] bg-white/[0.02] px-3 py-1.5"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onSelectFile(filePath)}
                                      className="inline-flex min-w-0 items-center gap-2 text-left font-mono text-xs text-violet-300 transition-colors hover:text-white"
                                    >
                                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                                      <span className="truncate underline decoration-violet-400/40 underline-offset-2">
                                        {filePath}
                                      </span>
                                    </button>
                                    <a
                                      href={buildGitHubFileUrl(filePath)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex shrink-0 items-center gap-1 text-[11px] text-zinc-400 transition-colors hover:text-zinc-200"
                                      title={`View ${filePath} on GitHub`}
                                    >
                                      <span>GitHub</span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="flex items-center gap-2 text-sm text-zinc-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
                          <span>Fetching relevant files & reading codebase with Gemini...</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mx-5 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-xs text-red-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
          {lastFailedQuestion && !streaming && (
            <button
              type="button"
              onClick={() => sendQuestion(lastFailedQuestion)}
              className="rounded border border-red-400/30 bg-red-500/15 px-2.5 py-1 font-medium text-red-100 transition-colors hover:bg-red-500/25"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(input);
        }}
        className="border-t border-white/[0.08] bg-[#090b10] p-4"
      >
        <div className="mx-auto flex max-w-3xl items-center gap-2.5">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask a question about ${data.repo.fullName}...`}
            disabled={streaming}
            className="h-11 flex-1 rounded-lg border border-white/10 bg-[#06070a] px-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-violet-400/60 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!input.trim() || streaming}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>Ask</span>
          </button>
        </div>
      </form>
    </div>
  );
}

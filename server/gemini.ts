import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { ChatMessage, RepoAnalysis } from '../src/types/repo.ts';
import type { GitHubBundle } from './github.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

export class GeminiServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.',
      503,
    );
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapGeminiError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) return err;

  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();

  if (lower.includes('permission_denied') || lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('403')) {
    return new GeminiServiceError(
      'Gemini API authentication failed. Please verify your GEMINI_API_KEY in Settings > Secrets.',
      403,
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new GeminiServiceError(
      'Gemini API rate limit or quota reached. Please wait a moment and try again.',
      429,
    );
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand') || lower.includes('overloaded')) {
    return new GeminiServiceError(
      'Gemini is temporarily experiencing high demand. Please try again in a few seconds.',
      503,
    );
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return new GeminiServiceError(
      'Configured Gemini model was unavailable. Please check the model configuration.',
      502,
    );
  }
  return new GeminiServiceError(`Gemini analysis error: ${message}`, 502);
}

async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const isTransient = msg.includes('503') || msg.includes('500') || msg.includes('timeout') || msg.includes('econnreset') || msg.includes('unavailable');
      if (!isTransient || attempt === retries) {
        throw mapGeminiError(err);
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw mapGeminiError(lastErr);
}

function buildRepoContextPrompt(bundle: GitHubBundle): string {
  const { repo, languages, tree, analyzedFiles, openIssues } = bundle;

  const treePreview = tree
    .slice(0, 180)
    .map((t) => `${t.type === 'tree' ? '[DIR]' : '[FILE]'} ${t.path}`)
    .join('\n');

  const filesSection = analyzedFiles
    .map((f) => `--- FILE: ${f.path} (${f.size} bytes) ---\n${f.content}`)
    .join('\n\n');

  const issuesSection =
    openIssues.length > 0
      ? openIssues
          .map((i) => `#${i.number}: ${i.title} [labels: ${i.labels.join(', ') || 'none'}]`)
          .join('\n')
      : 'No open issues fetched.';

  const langSection =
    languages.length > 0
      ? languages.map((l) => `${l.name}: ${l.percentage}%`).join(', ')
      : repo.primaryLanguage ?? 'Unknown';

  const fetchedPathList = analyzedFiles.map((f) => `- ${f.path}`).join('\n');

  return `
REPOSITORY METADATA:
- Full Name: ${repo.fullName}
- Description: ${repo.description ?? 'No description provided'}
- Primary Language: ${repo.primaryLanguage ?? 'Unknown'}
- Languages: ${langSection}
- Topics: ${repo.topics.join(', ') || 'None'}
- Default Branch: ${repo.defaultBranch}
- Stars: ${repo.stars} | Forks: ${repo.forks} | Open Issues: ${repo.openIssues}

OPEN ISSUES SAMPLE:
${issuesSection}

REPOSITORY FILE TREE (sample of ${Math.min(tree.length, 180)} of ${tree.length} entries):
${treePreview}

EXACT FETCHED FILE PATHS (${analyzedFiles.length} files actually read):
${fetchedPathList}

FETCHED SOURCE FILES (${analyzedFiles.length} key files):
${filesSection}
`.trim();
}

export async function analyzeRepositoryWithGemini(bundle: GitHubBundle): Promise<RepoAnalysis> {
  const ai = getGeminiClient();
  const repoContext = buildRepoContextPrompt(bundle);

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Analyze this public GitHub repository thoroughly based strictly on the provided metadata, file tree, open issues, and actual source files.\n\n${repoContext}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You are RepoPilot AI, a senior software architect and welcoming open-source mentor.
Your task is to analyze real GitHub repository source code and return a clear, accurate, beginner-accessible yet technically rigorous JSON report.
Rules:
1. STRICT GROUNDING: Only cite code behavior, bugs, and implementation details from the files listed under FETCHED SOURCE FILES. Never claim to have read any file that was not fetched, and never invent file paths or dependencies not present in the repository.
2. Summary: Explain what the project does in plain English so a developer new to the repo understands it immediately, plus key capabilities and practical getting-started guidance based on README/manifests.
3. Tech Stack: Identify real languages, frameworks, libraries, tooling, runtimes, and databases found in manifests/imports.
4. Architecture Diagram: Produce 5 to 8 clean architectural nodes across layers ('entry', 'ui', 'logic', 'data', 'external') and 5 to 12 directed edges showing real data/control flow between modules. Every node must reference real file paths from the repository.
5. Bug Detection & Improvements: Identify 4 to 7 concrete, real code findings (potential bugs, missing error handling, edge cases, performance/security/type-safety improvements) referencing exact file paths and concise line/symbol hints with actionable code-level suggestions.
6. Beginner-Friendly Contributions: Recommend 3 to 5 realistic, well-scoped open-source contributions tailored to newcomers, referencing real target files and (when relevant) open issue numbers from the sample.
7. Suggested Questions: Provide 4 crisp, insightful questions a developer might ask about this codebase.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.OBJECT,
              properties: {
                elevatorPitch: { type: Type.STRING, description: 'Two-sentence plain-English summary of the repository.' },
                detailedOverview: { type: Type.STRING, description: 'Clear 2-3 paragraph explanation of how the project works and how its pieces fit together.' },
                keyCapabilities: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '4 to 6 core features or capabilities found in the codebase.',
                },
                gettingStarted: { type: Type.STRING, description: 'Concise setup and run instructions inferred from package.json/README/manifests.' },
              },
              required: ['elevatorPitch', 'detailedOverview', 'keyCapabilities', 'gettingStarted'],
            },
            techStack: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  category: {
                    type: Type.STRING,
                    description: 'One of: Language, Framework, Library, Tooling, Runtime, Database',
                  },
                  role: { type: Type.STRING, description: 'Brief explanation of how this technology is used in the repo.' },
                },
                required: ['name', 'category', 'role'],
              },
            },
            architecture: {
              type: Type.OBJECT,
              properties: {
                pattern: { type: Type.STRING, description: 'Short label for the architectural style, e.g. Modular Express + React SPA.' },
                overview: { type: Type.STRING, description: 'Two-sentence explanation of how requests, state, or data flow through the system.' },
                nodes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING, description: 'Short alphanumeric id like node_ui or node_api.' },
                      label: { type: Type.STRING, description: 'Concise component or module name (2-4 words).' },
                      layer: { type: Type.STRING, description: 'One of: entry, ui, logic, data, external' },
                      description: { type: Type.STRING, description: 'What this component is responsible for.' },
                      files: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description: 'Real file paths from the repository belonging to this node.',
                      },
                    },
                    required: ['id', 'label', 'layer', 'description', 'files'],
                  },
                },
                edges: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      from: { type: Type.STRING, description: 'Source node id.' },
                      to: { type: Type.STRING, description: 'Target node id.' },
                      label: { type: Type.STRING, description: 'Short relationship label (2-4 words).' },
                    },
                    required: ['from', 'to', 'label'],
                  },
                },
              },
              required: ['pattern', 'overview', 'nodes', 'edges'],
            },
            findings: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  severity: { type: Type.STRING, description: 'One of: high, medium, low, improvement' },
                  title: { type: Type.STRING },
                  filePath: { type: Type.STRING },
                  lineHint: { type: Type.STRING, description: 'Function name, symbol, or approximate area in the file.' },
                  explanation: { type: Type.STRING, description: 'Why this matters or could cause an issue.' },
                  suggestion: { type: Type.STRING, description: 'Concrete fix or refactoring recommendation.' },
                },
                required: ['id', 'severity', 'title', 'filePath', 'lineHint', 'explanation', 'suggestion'],
              },
            },
            contributions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  difficulty: { type: Type.STRING, description: 'One of: Starter, Moderate' },
                  category: { type: Type.STRING, description: 'One of: Documentation, Tests, Bug Fix, Feature, Refactor' },
                  targetFiles: { type: Type.ARRAY, items: { type: Type.STRING } },
                  whyBeginnerFriendly: { type: Type.STRING },
                  actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  relatedIssueNumber: { type: Type.INTEGER },
                },
                required: ['title', 'difficulty', 'category', 'targetFiles', 'whyBeginnerFriendly', 'actionSteps'],
              },
            },
            suggestedQuestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['summary', 'techStack', 'architecture', 'findings', 'contributions', 'suggestedQuestions'],
        },
      },
    }),
  );

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new GeminiServiceError('Gemini returned an empty response. Please try analyzing again.', 502);
  }

  let parsed: Partial<RepoAnalysis>;
  try {
    parsed = JSON.parse(rawText) as Partial<RepoAnalysis>;
  } catch {
    throw new GeminiServiceError('Failed to parse structured analysis from Gemini. Please try again.', 502);
  }

  return normalizeRepoAnalysis(parsed);
}

const VALID_LAYERS = new Set(['entry', 'ui', 'logic', 'data', 'external']);
const VALID_SEVERITIES = new Set(['high', 'medium', 'low', 'improvement']);
const VALID_CATEGORIES = new Set(['Language', 'Framework', 'Library', 'Tooling', 'Runtime', 'Database']);
const VALID_DIFFICULTIES = new Set(['Starter', 'Moderate']);
const VALID_CONTRIB_CATEGORIES = new Set(['Documentation', 'Tests', 'Bug Fix', 'Feature', 'Refactor']);

function normalizeRepoAnalysis(raw: Partial<RepoAnalysis>): RepoAnalysis {
  const rawNodes = Array.isArray(raw.architecture?.nodes) ? raw.architecture.nodes : [];
  const nodes = rawNodes
    .filter((n) => n && typeof n.id === 'string' && typeof n.label === 'string')
    .map((n, idx) => ({
      id: n.id.trim() || `node_${idx}`,
      label: n.label.trim(),
      layer: (VALID_LAYERS.has(n.layer) ? n.layer : 'logic') as RepoAnalysis['architecture']['nodes'][number]['layer'],
      description: typeof n.description === 'string' ? n.description : '',
      files: Array.isArray(n.files) ? n.files.filter((f): f is string => typeof f === 'string') : [],
    }));

  const nodeIdSet = new Set(nodes.map((n) => n.id));
  const rawEdges = Array.isArray(raw.architecture?.edges) ? raw.architecture.edges : [];
  const edges = rawEdges.filter(
    (e) =>
      e &&
      typeof e.from === 'string' &&
      typeof e.to === 'string' &&
      nodeIdSet.has(e.from) &&
      nodeIdSet.has(e.to),
  ).map((e) => ({
    from: e.from,
    to: e.to,
    label: typeof e.label === 'string' ? e.label : '',
  }));

  const rawFindings = Array.isArray(raw.findings) ? raw.findings : [];
  const findings = rawFindings
    .filter((f) => f && typeof f.title === 'string')
    .map((f, idx) => ({
      id: typeof f.id === 'string' && f.id ? f.id : `finding_${idx + 1}`,
      severity: (VALID_SEVERITIES.has(f.severity) ? f.severity : 'improvement') as RepoAnalysis['findings'][number]['severity'],
      title: f.title,
      filePath: typeof f.filePath === 'string' ? f.filePath : 'README.md',
      lineHint: typeof f.lineHint === 'string' ? f.lineHint : 'General',
      explanation: typeof f.explanation === 'string' ? f.explanation : '',
      suggestion: typeof f.suggestion === 'string' ? f.suggestion : '',
    }));

  const rawContributions = Array.isArray(raw.contributions) ? raw.contributions : [];
  const contributions = rawContributions
    .filter((c) => c && typeof c.title === 'string')
    .map((c) => ({
      title: c.title,
      difficulty: (VALID_DIFFICULTIES.has(c.difficulty) ? c.difficulty : 'Starter') as 'Starter' | 'Moderate',
      category: (VALID_CONTRIB_CATEGORIES.has(c.category) ? c.category : 'Feature') as RepoAnalysis['contributions'][number]['category'],
      targetFiles: Array.isArray(c.targetFiles) ? c.targetFiles.filter((f): f is string => typeof f === 'string') : [],
      whyBeginnerFriendly: typeof c.whyBeginnerFriendly === 'string' ? c.whyBeginnerFriendly : '',
      actionSteps: Array.isArray(c.actionSteps) ? c.actionSteps.filter((s): s is string => typeof s === 'string') : [],
      ...(typeof c.relatedIssueNumber === 'number' && Number.isInteger(c.relatedIssueNumber)
        ? { relatedIssueNumber: c.relatedIssueNumber }
        : {}),
    }));

  const rawTech = Array.isArray(raw.techStack) ? raw.techStack : [];
  const techStack = rawTech
    .filter((t) => t && typeof t.name === 'string')
    .map((t) => ({
      name: t.name,
      category: (VALID_CATEGORIES.has(t.category) ? t.category : 'Library') as RepoAnalysis['techStack'][number]['category'],
      role: typeof t.role === 'string' ? t.role : '',
    }));

  return {
    summary: {
      elevatorPitch: typeof raw.summary?.elevatorPitch === 'string' ? raw.summary.elevatorPitch : 'Repository summary generated.',
      detailedOverview: typeof raw.summary?.detailedOverview === 'string' ? raw.summary.detailedOverview : '',
      keyCapabilities: Array.isArray(raw.summary?.keyCapabilities)
        ? raw.summary.keyCapabilities.filter((s): s is string => typeof s === 'string')
        : [],
      gettingStarted: typeof raw.summary?.gettingStarted === 'string' ? raw.summary.gettingStarted : '',
    },
    techStack,
    architecture: {
      pattern: typeof raw.architecture?.pattern === 'string' ? raw.architecture.pattern : 'Modular Architecture',
      overview: typeof raw.architecture?.overview === 'string' ? raw.architecture.overview : '',
      nodes,
      edges,
    },
    findings,
    contributions,
    suggestedQuestions: Array.isArray(raw.suggestedQuestions)
      ? raw.suggestedQuestions.filter((q): q is string => typeof q === 'string')
      : [],
  };
}

export interface ChatContextInput {
  owner?: string;
  repo?: string;
  fullName: string;
  description: string | null;
  defaultBranch: string;
  primaryLanguage: string | null;
  treeSample: string[];
  files: Array<{ path: string; content: string }>;
}

export async function streamRepoChat(
  context: ChatContextInput,
  history: ChatMessage[],
  question: string,
  onChunk: (text: string) => void,
): Promise<void> {
  const ai = getGeminiClient();

  const usedFiles = context.files.slice(0, 16);
  const fetchedList = usedFiles.map((f) => `- ${f.path}`).join('\n');

  const filesText = usedFiles
    .map((f) => `--- FILE: ${f.path} ---\n${f.content.slice(0, 7500)}`)
    .join('\n\n');

  const historyText = history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'Developer' : 'RepoPilot AI'}: ${m.content}`)
    .join('\n\n');

  const prompt = `
REPOSITORY: ${context.fullName}
DESCRIPTION: ${context.description ?? 'None'}
PRIMARY LANGUAGE: ${context.primaryLanguage ?? 'Unknown'}
DEFAULT BRANCH: ${context.defaultBranch}

REPOSITORY FILE TREE SAMPLE (${context.treeSample.length} paths):
${context.treeSample.slice(0, 220).join('\n')}

EXACT FETCHED FILES READ (${usedFiles.length} files):
${fetchedList}

FETCHED SOURCE FILES:
${filesText}

${historyText ? `CONVERSATION SO FAR:\n${historyText}\n` : ''}
DEVELOPER QUESTION:
${question}
`.trim();

  const systemInstruction = `You are RepoPilot AI, an expert code guide helping a developer understand the GitHub repository "${context.fullName}".
STRICT GROUNDING RULES:
1. You have ONLY read the ${usedFiles.length} files listed under EXACT FETCHED FILES READ.
2. NEVER claim or imply that you read, checked, or saw the contents of any file that is NOT in FETCHED SOURCE FILES.
3. If the user asks about a file whose path appears in the repository tree but NOT in FETCHED SOURCE FILES, explicitly state that its contents were not fetched, and answer only from the files you actually read (or explain what you can infer strictly from the fetched files).
4. Always wrap exact file paths in inline code backticks (for example \`src/index.ts\`) so the interface renders them as clickable source links.
5. Format code examples in fenced Markdown blocks with the appropriate language tag (e.g. \`\`\`ts, \`\`\`py, \`\`\`json).
6. COMPLETENESS: Always complete your final sentence cleanly with proper punctuation and ensure every code block is closed. Never stop mid-sentence.`;

  try {
    const stream = await withRetry(() =>
      ai.models.generateContentStream({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction,
        },
      }),
    );

    let fullAnswer = '';
    let lastFinishReason: string | undefined;

    for await (const chunk of stream) {
      const candidateReason = chunk.candidates?.[0]?.finishReason;
      if (candidateReason) {
        lastFinishReason = String(candidateReason);
      }
      if (chunk.text) {
        fullAnswer += chunk.text;
        onChunk(chunk.text);
      }
    }

    // If the model stopped due to token limit mid-sentence, seamlessly continue once
    if (lastFinishReason === 'MAX_TOKENS' && fullAnswer.trim()) {
      const continuationStream = await withRetry(() =>
        ai.models.generateContentStream({
          model: GEMINI_MODEL,
          contents: `${prompt}\n\nPARTIAL ASSISTANT ANSWER SO FAR:\n${fullAnswer.slice(-3000)}\n\nContinue seamlessly from the exact point where the partial answer stopped, finishing the thought cleanly without repeating earlier text.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction,
          },
        }),
      );

      for await (const chunk of continuationStream) {
        if (chunk.text) {
          onChunk(chunk.text);
        }
      }
    }
  } catch (err) {
    throw mapGeminiError(err);
  }
}

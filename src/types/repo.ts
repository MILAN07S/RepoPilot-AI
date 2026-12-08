export interface RepoMetadata {
  owner: string;
  name: string;
  fullName: string;
  description: string | null;
  htmlUrl: string;
  stars: number;
  forks: number;
  openIssues: number;
  watchers: number;
  defaultBranch: string;
  primaryLanguage: string | null;
  license: string | null;
  topics: string[];
  updatedAt: string;
  ownerAvatarUrl: string;
  sizeKb: number;
}

export interface LanguageStat {
  name: string;
  bytes: number;
  percentage: number;
}

export interface TreeItem {
  path: string;
  type: 'blob' | 'tree';
  size?: number;
}

export interface FetchedFile {
  path: string;
  size: number;
  content: string;
  truncated: boolean;
}

export interface OpenIssue {
  number: number;
  title: string;
  htmlUrl: string;
  labels: string[];
  createdAt: string;
}

export interface TechStackItem {
  name: string;
  category: 'Language' | 'Framework' | 'Library' | 'Tooling' | 'Runtime' | 'Database';
  role: string;
}

export interface ArchitectureNode {
  id: string;
  label: string;
  layer: 'entry' | 'ui' | 'logic' | 'data' | 'external';
  description: string;
  files: string[];
}

export interface ArchitectureEdge {
  from: string;
  to: string;
  label: string;
}

export interface CodeFinding {
  id: string;
  severity: 'high' | 'medium' | 'low' | 'improvement';
  title: string;
  filePath: string;
  lineHint: string;
  explanation: string;
  suggestion: string;
}

export interface ContributionIdea {
  title: string;
  difficulty: 'Starter' | 'Moderate';
  category: 'Documentation' | 'Tests' | 'Bug Fix' | 'Feature' | 'Refactor';
  targetFiles: string[];
  whyBeginnerFriendly: string;
  actionSteps: string[];
  relatedIssueNumber?: number;
}

export interface RepoAnalysis {
  summary: {
    elevatorPitch: string;
    detailedOverview: string;
    keyCapabilities: string[];
    gettingStarted: string;
  };
  techStack: TechStackItem[];
  architecture: {
    pattern: string;
    overview: string;
    nodes: ArchitectureNode[];
    edges: ArchitectureEdge[];
  };
  findings: CodeFinding[];
  contributions: ContributionIdea[];
  suggestedQuestions: string[];
}

export interface AnalyzeResponse {
  repo: RepoMetadata;
  languages: LanguageStat[];
  tree: TreeItem[];
  treeTruncated: boolean;
  analyzedFiles: FetchedFile[];
  openIssues: OpenIssue[];
  analysis: RepoAnalysis;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

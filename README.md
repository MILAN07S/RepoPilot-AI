# RepoPilot AI

**RepoPilot AI** is an AI-powered developer dashboard built for the **MLH Best Use of Gemini API** hackathon challenge. Paste any public GitHub repository URL to inspect real source code, generate a plain-English project overview, visualize an interactive architecture diagram, audit potential bugs, discover beginner-friendly open-source contribution ideas, and ask streaming questions about the codebase.

## Features

- **Real GitHub REST API Ingestion**: Fetches live repository metadata, language statistics, recursive file trees, open issues, and up to 14 prioritized source files (manifests, READMEs, entry points, and core modules).
- **Server-Side Gemini Analysis (`@google/genai`)**: Uses `gemini-4-hydrogen` with structured JSON schemas to produce grounded project explanations, tech stack breakdowns, code audit findings, and starter contribution guides.
- **Interactive Architecture Map**: Layered, pan-and-zoom node-link diagram showing entry points, presentation, core logic, data layers, and external integrations, complete with clickable file inspection and Mermaid export.
- **Streaming Repository Q&A**: Real-time Server-Sent Events (SSE) chat grounded in the repository's fetched files and file tree, with clickable file citations.
- **On-Demand Source Code Inspector**: Slide-over code viewer for browsing analyzed files or fetching any file from the repository tree.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Motion, Lucide React
- **Backend**: Node.js, Express, TypeScript (`tsx`)
- **AI**: Google Gemini API (`@google/genai`)
- **Data Source**: GitHub REST API

## Prerequisites

- Node.js 20+
- A Google Gemini API key (`GEMINI_API_KEY`)
- *(Optional)* A GitHub Personal Access Token (`GITHUB_TOKEN`) to raise GitHub API rate limits from 60 to 5,000 requests/hour

## Setup Instructions

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` (or configure secrets in your hosting environment):
   ```env
   GEMINI_API_KEY="your_gemini_api_key_here"
   GITHUB_TOKEN=""
   APP_URL="http://localhost:3000"
   ```

3. **Run the development server**:
   ```bash
   npm run dev
   ```
   The full-stack Express + Vite application will be available at `http://localhost:3000`.

4. **Type-check and build for production**:
   ```bash
   npm run lint
   npm run build
   NODE_ENV=production npm start
   ```

## Security & Architecture Notes

- `GEMINI_API_KEY` and `GITHUB_TOKEN` are accessed strictly on the Express backend (`server.ts`, `server/gemini.ts`, `server/github.ts`) and never exposed to the browser.
- User-provided repository URLs are strictly validated to allow only public `github.com` repositories and prevent arbitrary outbound requests.
- Markdown output in the Q&A panel is rendered with safe React elements (no `dangerouslySetInnerHTML`).

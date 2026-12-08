import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FileCode2, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { ArchitectureEdge, ArchitectureNode } from '../types/repo.ts';

interface ArchitectureDiagramProps {
  pattern: string;
  overview: string;
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  onSelectFile: (path: string) => void;
}

const LAYER_ORDER: Array<ArchitectureNode['layer']> = ['entry', 'ui', 'logic', 'data', 'external'];

const LAYER_META: Record<
  ArchitectureNode['layer'],
  { label: string; accentBorder: string; accentText: string; dotColor: string }
> = {
  entry: {
    label: 'Entry & Routing',
    accentBorder: 'border-blue-500/35',
    accentText: 'text-blue-300',
    dotColor: 'bg-blue-400',
  },
  ui: {
    label: 'Presentation',
    accentBorder: 'border-violet-500/35',
    accentText: 'text-violet-300',
    dotColor: 'bg-violet-400',
  },
  logic: {
    label: 'Core Logic',
    accentBorder: 'border-indigo-500/35',
    accentText: 'text-indigo-300',
    dotColor: 'bg-indigo-400',
  },
  data: {
    label: 'Data & State',
    accentBorder: 'border-sky-500/35',
    accentText: 'text-sky-300',
    dotColor: 'bg-sky-400',
  },
  external: {
    label: 'External Services',
    accentBorder: 'border-purple-500/35',
    accentText: 'text-purple-300',
    dotColor: 'bg-purple-400',
  },
};

const NODE_WIDTH = 216;
const NODE_HEIGHT = 86;
const COL_GAP = 72;
const ROW_GAP = 32;
const CANVAS_PAD_X = 36;
const CANVAS_PAD_Y = 56;

interface PositionedNode {
  node: ArchitectureNode;
  x: number;
  y: number;
}

function buildMermaidString(nodes: ArchitectureNode[], edges: ArchitectureEdge[]): string {
  const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_]/g, '_');
  const lines = ['flowchart LR'];
  for (const n of nodes) {
    const cleanLabel = n.label.replace(/"/g, "'");
    lines.push(`  ${safeId(n.id)}["${cleanLabel}"]`);
  }
  for (const e of edges) {
    const cleanEdge = e.label.replace(/"/g, "'");
    lines.push(`  ${safeId(e.from)} -->|"${cleanEdge}"| ${safeId(e.to)}`);
  }
  return lines.join('\n');
}

export function ArchitectureDiagram({
  pattern,
  overview,
  nodes,
  edges,
  onSelectFile,
}: ArchitectureDiagramProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(nodes[0]?.id ?? null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'mermaid'>('canvas');
  const [copiedMermaid, setCopiedMermaid] = useState(false);

  useEffect(() => {
    setSelectedNodeId(nodes[0]?.id ?? null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [nodes]);

  const layout = useMemo(() => {
    const grouped = new Map<ArchitectureNode['layer'], ArchitectureNode[]>();
    for (const layer of LAYER_ORDER) {
      grouped.set(layer, []);
    }
    for (const n of nodes) {
      const layer = LAYER_ORDER.includes(n.layer) ? n.layer : 'logic';
      grouped.get(layer)!.push(n);
    }

    const activeLayers = LAYER_ORDER.filter((l) => (grouped.get(l)?.length ?? 0) > 0);
    const maxRows = Math.max(1, ...activeLayers.map((l) => grouped.get(l)!.length));

    const contentHeight = maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * ROW_GAP;
    const totalWidth =
      CANVAS_PAD_X * 2 +
      activeLayers.length * NODE_WIDTH +
      Math.max(0, activeLayers.length - 1) * COL_GAP;
    const totalHeight = CANVAS_PAD_Y * 2 + contentHeight;

    const positioned: PositionedNode[] = [];
    const posById = new Map<string, PositionedNode>();
    const columnHeaders: Array<{ layer: ArchitectureNode['layer']; x: number }> = [];

    activeLayers.forEach((layer, colIdx) => {
      const colNodes = grouped.get(layer)!;
      const x = CANVAS_PAD_X + colIdx * (NODE_WIDTH + COL_GAP);
      columnHeaders.push({ layer, x });

      const colHeight = colNodes.length * NODE_HEIGHT + Math.max(0, colNodes.length - 1) * ROW_GAP;
      const startY = CANVAS_PAD_Y + (contentHeight - colHeight) / 2;

      colNodes.forEach((node, rowIdx) => {
        const y = startY + rowIdx * (NODE_HEIGHT + ROW_GAP);
        const entry = { node, x, y };
        positioned.push(entry);
        posById.set(node.id, entry);
      });
    });

    return { positioned, posById, columnHeaders, totalWidth, totalHeight };
  }, [nodes]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0] ?? null,
    [nodes, selectedNodeId],
  );

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return { incoming: [], outgoing: [] };
    return {
      incoming: edges.filter((e) => e.to === selectedNode.id),
      outgoing: edges.filter((e) => e.from === selectedNode.id),
    };
  }, [edges, selectedNode]);

  const mermaidCode = useMemo(() => buildMermaidString(nodes, edges), [nodes, edges]);

  const handleCopyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(mermaidCode);
      setCopiedMermaid(true);
      setTimeout(() => setCopiedMermaid(false), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const resetViewport = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col justify-between gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-end">
        <div className="max-w-2xl">
          <div className="text-xs font-medium text-violet-300">{pattern}</div>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-zinc-100">
            System Architecture Map
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{overview}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#0c0e14] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('canvas')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                viewMode === 'canvas'
                  ? 'bg-white/10 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Interactive Map
            </button>
            <button
              type="button"
              onClick={() => setViewMode('mermaid')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                viewMode === 'mermaid'
                  ? 'bg-white/10 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Mermaid Spec
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'mermaid' ? (
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0a0c11]">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-2.5">
            <span className="font-mono text-xs text-zinc-400">architecture.mmd</span>
            <button
              type="button"
              onClick={handleCopyMermaid}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              {copiedMermaid ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedMermaid ? 'Copied' : 'Copy Mermaid'}</span>
            </button>
          </div>
          <pre className="overflow-x-auto p-5 font-mono text-xs leading-6 text-zinc-200">
            <code>{mermaidCode}</code>
          </pre>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          {/* Interactive Pan & Zoom Canvas */}
          <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#080a0f] xl:col-span-2">
            {/* Subtle engineering dot grid */}
            <div
              className="pointer-events-none absolute inset-0 opacity-30"
              style={{
                backgroundImage: 'radial-gradient(rgba(255,255,255,0.12) 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
            />

            {/* Canvas Controls */}
            <div className="relative z-10 flex items-center justify-between border-b border-white/[0.07] bg-[#090b10]/80 px-4 py-2.5 backdrop-blur-xs">
              <span className="text-xs text-zinc-400">
                Click any module to inspect files and data flow · Drag canvas to pan
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.65, Math.round((z - 0.1) * 10) / 10))}
                  aria-label="Zoom out"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-white/[0.08] bg-white/[0.03] text-zinc-300 transition-colors hover:bg-white/[0.08]"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="w-11 text-center font-mono text-xs text-zinc-400 tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(1.4, Math.round((z + 0.1) * 10) / 10))}
                  aria-label="Zoom in"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-white/[0.08] bg-white/[0.03] text-zinc-300 transition-colors hover:bg-white/[0.08]"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetViewport}
                  aria-label="Reset view"
                  title="Reset zoom and position"
                  className="ml-1 inline-flex h-7 items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-2 text-xs text-zinc-300 transition-colors hover:bg-white/[0.08]"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            {/* Interactive SVG + Node Layer */}
            <div
              className={`relative h-[440px] w-full overflow-auto select-none ${
                dragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button[data-node]')) return;
                setDragging({
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                });
              }}
              onPointerMove={(e) => {
                if (!dragging) return;
                setPan({
                  x: dragging.origX + (e.clientX - dragging.startX),
                  y: dragging.origY + (e.clientY - dragging.startY),
                });
              }}
              onPointerUp={() => setDragging(null)}
              onPointerLeave={() => setDragging(null)}
              onPointerCancel={() => setDragging(null)}
            >
              <div
                className="relative origin-top-left transition-transform duration-75"
                style={{
                  width: layout.totalWidth,
                  height: layout.totalHeight,
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }}
              >
                {/* Column Layer Headers */}
                {layout.columnHeaders.map(({ layer, x }) => (
                  <div
                    key={layer}
                    className="absolute top-3 flex items-center gap-2 text-[11px] font-medium text-zinc-400"
                    style={{ left: x, width: NODE_WIDTH }}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${LAYER_META[layer].dotColor}`} />
                    <span>{LAYER_META[layer].label}</span>
                  </div>
                ))}

                {/* Edges SVG */}
                <svg
                  width={layout.totalWidth}
                  height={layout.totalHeight}
                  className="pointer-events-none absolute inset-0"
                >
                  <defs>
                    <marker
                      id="arrow-muted"
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="rgba(161,161,170,0.45)" />
                    </marker>
                    <marker
                      id="arrow-active"
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#a78bfa" />
                    </marker>
                  </defs>

                  {edges.map((edge, idx) => {
                    const source = layout.posById.get(edge.from);
                    const target = layout.posById.get(edge.to);
                    if (!source || !target) return null;

                    const isSameCol = Math.abs(source.x - target.x) < 10;
                    const x1 = isSameCol ? source.x + NODE_WIDTH / 2 : source.x + NODE_WIDTH;
                    const y1 = isSameCol
                      ? source.y + (source.y < target.y ? NODE_HEIGHT : 0)
                      : source.y + NODE_HEIGHT / 2;
                    const x2 = isSameCol ? target.x + NODE_WIDTH / 2 : target.x;
                    const y2 = isSameCol
                      ? target.y + (source.y < target.y ? 0 : NODE_HEIGHT)
                      : target.y + NODE_HEIGHT / 2;

                    const dx = Math.abs(x2 - x1) * 0.45;
                    const pathD = isSameCol
                      ? `M ${x1} ${y1} C ${x1 + 36} ${(y1 + y2) / 2}, ${x2 + 36} ${(y1 + y2) / 2}, ${x2} ${y2}`
                      : `M ${x1} ${y1} C ${x1 + (x2 >= x1 ? dx : -dx)} ${y1}, ${x2 - (x2 >= x1 ? dx : -dx)} ${y2}, ${x2} ${y2}`;

                    const isHighlighted =
                      selectedNode && (edge.from === selectedNode.id || edge.to === selectedNode.id);

                    const midX = isSameCol ? x1 + 26 : (x1 + x2) / 2;
                    const midY = (y1 + y2) / 2 - 6;

                    return (
                      <g key={`${edge.from}-${edge.to}-${idx}`}>
                        <path
                          d={pathD}
                          fill="none"
                          stroke={isHighlighted ? '#8b5cf6' : 'rgba(255,255,255,0.14)'}
                          strokeWidth={isHighlighted ? 2 : 1.25}
                          markerEnd={isHighlighted ? 'url(#arrow-active)' : 'url(#arrow-muted)'}
                        />
                        {isHighlighted && edge.label && (
                          <g transform={`translate(${midX}, ${midY})`}>
                            <rect
                              x={-Math.min(75, edge.label.length * 3.4 + 8)}
                              y={-9}
                              width={Math.min(150, edge.label.length * 6.8 + 16)}
                              height={18}
                              rx={4}
                              fill="#12141d"
                              stroke="rgba(139,92,246,0.45)"
                              strokeWidth={1}
                            />
                            <text
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#ddd6fe"
                              fontSize="10"
                              fontFamily="DM Sans, sans-serif"
                            >
                              {edge.label.length > 22 ? `${edge.label.slice(0, 20)}…` : edge.label}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {/* Node Cards */}
                {layout.positioned.map(({ node, x, y }) => {
                  const layer = LAYER_ORDER.includes(node.layer) ? node.layer : 'logic';
                  const meta = LAYER_META[layer];
                  const isSelected = selectedNode?.id === node.id;
                  const isConnected =
                    selectedNode &&
                    edges.some(
                      (e) =>
                        (e.from === selectedNode.id && e.to === node.id) ||
                        (e.to === selectedNode.id && e.from === node.id),
                    );

                  return (
                    <button
                      key={node.id}
                      type="button"
                      data-node="true"
                      onClick={() => setSelectedNodeId(node.id)}
                      style={{ left: x, top: y, width: NODE_WIDTH, height: NODE_HEIGHT }}
                      className={`absolute flex flex-col justify-between rounded-lg border p-3 text-left transition-all duration-150 ${
                        isSelected
                          ? 'border-violet-400/70 bg-[#141624] shadow-[0_0_0_1px_rgba(167,139,250,0.25)]'
                          : isConnected
                            ? `${meta.accentBorder} bg-[#0f111a]`
                            : 'border-white/[0.09] bg-[#0c0e14] hover:border-white/20 hover:bg-[#11131c]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[11px] font-medium ${meta.accentText}`}>
                          {meta.label}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                          {node.files.length} {node.files.length === 1 ? 'file' : 'files'}
                        </span>
                      </div>
                      <div className="truncate font-display text-sm font-semibold text-zinc-100">
                        {node.label}
                      </div>
                      <div className="truncate font-mono text-[11px] text-zinc-500">
                        {node.files[0] ?? 'Module'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Node Details Inspector */}
          <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0c0e14] p-5">
            {selectedNode ? (
              <div className="space-y-5">
                <div>
                  <div className="text-xs font-medium text-violet-300">
                    {LAYER_META[LAYER_ORDER.includes(selectedNode.layer) ? selectedNode.layer : 'logic'].label}
                  </div>
                  <h3 className="mt-1 text-lg font-semibold text-zinc-100">{selectedNode.label}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                    {selectedNode.description}
                  </p>
                </div>

                <div className="border-t border-white/[0.07] pt-4">
                  <div className="text-xs font-medium text-zinc-400">Mapped Repository Files</div>
                  <div className="mt-2.5 space-y-1.5">
                    {selectedNode.files.length > 0 ? (
                      selectedNode.files.map((filePath) => (
                        <button
                          key={filePath}
                          type="button"
                          onClick={() => onSelectFile(filePath)}
                          className="flex w-full items-center gap-2 rounded-md border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-left font-mono text-xs text-zinc-200 transition-colors hover:border-violet-400/40 hover:bg-violet-500/10 hover:text-white"
                        >
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                          <span className="truncate">{filePath}</span>
                        </button>
                      ))
                    ) : (
                      <div className="text-xs text-zinc-500">No direct files mapped.</div>
                    )}
                  </div>
                </div>

                {(connectedEdges.incoming.length > 0 || connectedEdges.outgoing.length > 0) && (
                  <div className="border-t border-white/[0.07] pt-4">
                    <div className="text-xs font-medium text-zinc-400">Connections</div>
                    <div className="mt-2 space-y-1.5 text-xs">
                      {connectedEdges.incoming.map((edge, i) => {
                        const fromNode = nodes.find((n) => n.id === edge.from);
                        return (
                          <div key={`in-${i}`} className="flex items-center justify-between gap-2 text-zinc-400">
                            <span className="truncate">
                              From <span className="text-zinc-200">{fromNode?.label ?? edge.from}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-blue-300">{edge.label}</span>
                          </div>
                        );
                      })}
                      {connectedEdges.outgoing.map((edge, i) => {
                        const toNode = nodes.find((n) => n.id === edge.to);
                        return (
                          <div key={`out-${i}`} className="flex items-center justify-between gap-2 text-zinc-400">
                            <span className="truncate">
                              To <span className="text-zinc-200">{toNode?.label ?? edge.to}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-violet-300">{edge.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-sm text-zinc-500">Select a module node on the map to inspect details.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

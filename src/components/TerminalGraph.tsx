import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Terminal } from '@xterm/xterm';
import { t as tr } from '../i18n';
import type { SessionInfo } from '../types';
import { canLinkTerminal, connectTerminalGraph, layoutTerminalGraph, readTerminalMapPositions, saveTerminalMapPositions, TERMINAL_MAP_CARD, type GraphDirection, type TerminalLinks } from '../lib/terminalLinks';
import type { TerminalPreviewStore } from '../lib/terminalPreview';
import type { TerminalType } from '../lib/terminalType';
import { LiveTerminalPreview } from './LiveTerminalPreview';

interface Props {
  sessions: SessionInfo[];
  links: TerminalLinks;
  activeId: string | null;
  selectedIds: string[];
  titleFor: (session: SessionInfo) => string;
  typeFor: (session: SessionInfo) => TerminalType;
  previews: TerminalPreviewStore;
  onSelect: (id: string, additive: boolean) => void;
  onPreviewFocus: (id: string) => void;
  onInput: (id: string, input: string) => void;
  onPaste: (id: string, text: string) => void;
  onStop: (id: string) => void;
  onLink: (child: string, parent: string | null) => void;
  onContextMenu: (event: React.MouseEvent, session: SessionInfo, preview?: Terminal) => void;
}

export function TerminalGraph({ sessions, links, activeId, selectedIds, titleFor, typeFor, previews, onSelect, onPreviewFocus, onInput, onPaste, onStop, onLink, onContextMenu }: Props) {
  const [direction, setDirection] = useState<GraphDirection>(() => {
    try { return localStorage.getItem('clx-terminal-graph-direction') === 'vertical' ? 'vertical' : 'horizontal'; } catch { return 'horizontal'; }
  });
  const [positions, setPositions] = useState(readTerminalMapPositions);
  const [expanded, setExpanded] = useState(true);
  const [maximized, setMaximized] = useState(false);
  const [zoom, setZoom] = useState(0.85);
  const [arrange, setArrange] = useState<'links' | 'type'>(() => {
    try { return localStorage.getItem('clx-terminal-map-arrange') === 'type' ? 'type' : 'links'; } catch { return 'links'; }
  });
  const viewport = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  const [normalHeight, setNormalHeight] = useState(0);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const moved = useRef(false);
  const drag = useRef<{ id: string; x: number; y: number; left: number; top: number } | null>(null);
  const marker = useId().replace(/:/g, '');
  const graph = useMemo(() => {
    const base = layoutTerminalGraph(sessions.map(s => s.id), links, direction);
    const types = [...new Set(sessions.map(s => typeFor(s).id))];
    const counts = new Map<string, number>();
    const nodes = base.nodes.map(node => {
      if (arrange !== 'type') return positions[node.id] ? { ...node, ...positions[node.id] } : node;
      const kind = typeFor(sessions.find(s => s.id === node.id)!).id;
      const index = counts.get(kind) ?? 0;
      counts.set(kind, index + 1);
      const lane = types.indexOf(kind);
      return { id: node.id,
        x: positions[node.id]?.x ?? 24 + (direction === 'horizontal' ? index * 376 : lane * 344),
        y: positions[node.id]?.y ?? 24 + (direction === 'horizontal' ? lane * 232 : index * 264) };
    });
    return connectTerminalGraph(nodes, Object.fromEntries(base.edges.map(e => [e.child, e.parent])), direction);
  }, [sessions, links, direction, positions, arrange, typeFor]);
  useEffect(() => { saveTerminalMapPositions(positions); }, [positions]);
  useEffect(() => { try { localStorage.setItem('clx-terminal-map-arrange', arrange); } catch { /* Optional preference. */ } }, [arrange]);
  useEffect(() => {
    try { localStorage.setItem('clx-terminal-graph-direction', direction); } catch { /* Optional preference. */ }
  }, [direction]);
  useEffect(() => {
    const node = graph.nodes.find(n => n.id === activeId), area = viewport.current;
    if (!node || !area) return;
    const left = node.x * zoom, top = node.y * zoom;
    const width = TERMINAL_MAP_CARD.width * zoom, height = TERMINAL_MAP_CARD.height * zoom;
    if (left >= area.scrollLeft && top >= area.scrollTop &&
        left + width <= area.scrollLeft + area.clientWidth && top + height <= area.scrollTop + area.clientHeight) return;
    // Keep pointer focus stable when the user clicks a partially visible preview.
    if (area.contains(document.activeElement)) return;
    area.scrollTo({ left: Math.max(0, left - (area.clientWidth - width) / 2), top: Math.max(0, top - (area.clientHeight - height) / 2) });
  }, [activeId, expanded, maximized, direction]);
  if (!sessions.length) return null;
  const activeRunning = sessions.some(s => s.id === activeId && s.status === 'running');
  const parentId = activeId && sessions.some(s => s.id === links[activeId]) ? links[activeId] : '';
  const fit = () => {
    const area = viewport.current;
    if (area) { setZoom(Math.max(0.35, Math.min(1.25, area.clientWidth / graph.width, area.clientHeight / graph.height))); area.scrollTo(0, 0); }
  };
  return <div className="shrink-0" style={{ height: maximized ? normalHeight : undefined }}><section ref={root} data-terminal-graph={direction} data-terminal-map className={`${maximized ? 'fixed bottom-3 left-[68px] right-3 top-3 z-50 rounded-xl shadow-2xl' : 'relative shrink-0'} flex flex-col overflow-hidden border border-cyber-line/60 bg-cyber-base text-slate-300`}>
    <div className="flex flex-wrap items-center gap-2 border-b border-cyber-line/50 bg-cyber-panel px-3 py-2 text-[11px]">
      <button type="button" data-terminal-graph-toggle aria-expanded={expanded} onClick={() => { setExpanded(!expanded); setMaximized(false); }} className="mr-auto flex items-center gap-2 font-semibold text-cyber-electric hover:text-white">
        <img src="/clx-octopus.png" alt="" className="h-5 w-5 object-contain" />{expanded ? '▾ ' : '▸ '}{tr('Live terminal map')}
        <span className="rounded bg-cyber-electric/10 px-1.5 text-[10px]">{sessions.length}</span>
      </button>
      {expanded && <>
        <label className="flex items-center gap-1"><span>{tr('Parent terminal')}</span>
          <select data-terminal-graph-parent value={parentId} disabled={!activeRunning} onChange={e => activeId && onLink(activeId, e.target.value || null)} className="max-w-32 rounded border border-cyber-line bg-cyber-base p-1">
            <option value="">{tr('No link')}</option>
            {sessions.filter(s => activeId && (s.id === parentId || (s.status === 'running' && canLinkTerminal(links, activeId, s.id))))
              .map(s => <option key={s.id} value={s.id} disabled={s.status !== 'running'}>{titleFor(s)}</option>)}
          </select>
        </label>
        <select aria-label={tr('Arrange terminals')} data-terminal-map-arrange value={arrange} onChange={e => { setArrange(e.target.value as 'links' | 'type'); setPositions({}); }} className="rounded border border-cyber-line bg-cyber-base p-1">
          <option value="links">{tr('By links')}</option><option value="type">{tr('By terminal type')}</option>
        </select>
        <select aria-label={tr('Direction')} data-terminal-graph-direction value={direction} onChange={e => { setDirection(e.target.value as GraphDirection); setPositions({}); }} className="rounded border border-cyber-line bg-cyber-base p-1">
          <option value="horizontal">{tr('Horizontal')}</option><option value="vertical">{tr('Vertical')}</option>
        </select>
        <div className="flex items-center gap-1 rounded border border-cyber-line bg-cyber-base">
          <button type="button" aria-label={tr('Zoom out')} onClick={() => setZoom(v => Math.max(0.35, v - 0.15))} className="px-2 py-1">−</button>
          <span className="w-8 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label={tr('Zoom in')} onClick={() => setZoom(v => Math.min(1.8, v + 0.15))} className="px-2 py-1">+</button>
        </div>
        <button type="button" data-terminal-map-fit onClick={fit} className="rounded border border-cyber-line px-2 py-1">{tr('Fit map')}</button>
        <button type="button" data-terminal-map-reset onClick={() => { setPositions({}); setZoom(0.85); }} className="rounded border border-cyber-line px-2 py-1">{tr('Reset layout')}</button>
        <button type="button" data-terminal-map-maximize aria-label={maximized ? tr('Restore map') : tr('Expand map')} onClick={() => { if (!maximized) setNormalHeight(root.current?.offsetHeight ?? 400); setMaximized(!maximized); }} className="rounded border border-cyber-line px-2 py-1">{maximized ? '↙' : '⛶'}</button>
      </>}
    </div>
    {expanded && <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-cyber-line/30 px-3 py-1 text-[10px] text-slate-400">
        <span className="mr-auto">{tr('Click a preview to type. Scroll over it for history. Ctrl+click titles to group.')}</span>
        {[...new Map(sessions.map(s => { const kind = typeFor(s); return [kind.id, kind]; })).values()].map(kind => <span key={kind.id} className="flex items-center gap-1" style={{ color: kind.color }}><span className="h-1.5 w-1.5 rounded-full bg-current" />{kind.label}</span>)}
      </div>
      <div ref={viewport} data-terminal-graph-canvas className="relative min-h-0 overflow-auto scrollbar-thin" style={{ height: maximized ? '100%' : 'min(320px, 40vh)', minHeight: 150, backgroundImage: 'radial-gradient(#26364b 1px, transparent 1px)', backgroundSize: '20px 20px' }}
        onPointerDown={e => { if (e.button !== 0 || (e.target as Element).closest('[data-terminal-graph-node]')) return; pan.current = { x: e.clientX, y: e.clientY, left: e.currentTarget.scrollLeft, top: e.currentTarget.scrollTop }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}
        onPointerMove={e => { if (!pan.current) return; e.currentTarget.scrollLeft = pan.current.left - (e.clientX - pan.current.x); e.currentTarget.scrollTop = pan.current.top - (e.clientY - pan.current.y); }}
        onPointerUp={() => { pan.current = null; }} onPointerCancel={() => { pan.current = null; }}>
        <div className="overflow-clip" style={{ width: graph.width * zoom, height: graph.height * zoom }}>
          <div className="relative origin-top-left" style={{ width: graph.width, height: graph.height, transform: `scale(${zoom})` }}>
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible" width={graph.width} height={graph.height}>
              <defs><marker id={marker} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7" fill="rgb(var(--cyber-electric))" /></marker></defs>
              {graph.edges.map(edge => <path key={edge.child} data-terminal-link-child={edge.child} data-terminal-link-parent={edge.parent} d={edge.path} fill="none" stroke={edge.child === activeId || edge.parent === activeId ? 'rgb(var(--cyber-electric))' : '#527b91'} strokeWidth={edge.child === activeId || edge.parent === activeId ? 2.5 : 1.7} markerEnd={`url(#${marker})`} />)}
            </svg>
            {graph.nodes.map(node => {
              const session = sessions.find(s => s.id === node.id)!, kind = typeFor(session), title = titleFor(session);
              const selected = selectedIds.includes(node.id), active = node.id === activeId, running = session.status === 'running';
              return <div key={node.id} role="group" tabIndex={0} data-terminal-graph-node={node.id} data-terminal-map-type={kind.id}
                data-terminal-map-selected={selected || (!selectedIds.length && active)} aria-current={active} aria-label={title} title={title}
                onClick={event => { if (!moved.current) onSelect(node.id, event.ctrlKey || event.metaKey); }}
                onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(node.id, e.ctrlKey || e.metaKey); } }}
                onContextMenu={e => onContextMenu(e, session)}
                style={{ left: node.x, top: node.y, ...TERMINAL_MAP_CARD, borderColor: active ? '#5eead4' : selected && selectedIds.length > 1 ? '#67e8f9' : '#2b3b53' }}
                className={`absolute flex flex-col overflow-hidden rounded-lg border bg-[#0b1424] shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-cyber-electric ${active ? 'shadow-cyan-950/60' : ''}`}>
                <div data-terminal-map-drag-handle className="flex h-10 shrink-0 cursor-grab items-center gap-2 border-b border-slate-700/50 px-2 active:cursor-grabbing"
                  onPointerDown={e => { if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return; moved.current = false; drag.current = { id: node.id, x: e.clientX, y: e.clientY, left: node.x, top: node.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
                  onPointerMove={e => { const d = drag.current; if (!d || d.id !== node.id) return; const dx = (e.clientX - d.x) / zoom, dy = (e.clientY - d.y) / zoom; if (Math.abs(dx) + Math.abs(dy) < 4) return; moved.current = true; setPositions(current => ({ ...current, [node.id]: { x: Math.max(8, d.left + dx), y: Math.max(8, d.top + dy) } })); }}
                  onPointerUp={() => { drag.current = null; window.setTimeout(() => { moved.current = false; }, 0); }} onPointerCancel={() => { drag.current = null; moved.current = false; }}>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border bg-[#101b2e] font-mono text-xs" style={{ color: kind.color, borderColor: `${kind.color}55` }}>{kind.glyph}</span>
                  <div className="min-w-0 flex-1"><span className="block truncate font-mono text-[11px] font-semibold text-[#f1f5f9]" title={title}>{title}</span><span className="block text-[9px]" style={{ color: kind.color }}>{kind.label}</span></div>
                  {selected && selectedIds.length > 1 && <span className="text-xs text-cyan-300">✓</span>}
                  <button type="button" onClick={e => { e.stopPropagation(); onStop(node.id); }} aria-label={tr('Stop / Close Session')} className="flex h-5 w-5 items-center justify-center rounded text-[#94a3b8] hover:bg-rose-500/20 hover:text-rose-300">×</button>
                </div>
                <LiveTerminalPreview sessionId={node.id} title={title} store={previews} running={running}
                  onFocus={() => onPreviewFocus(node.id)} onInput={data => onInput(node.id, data)} onPaste={text => onPaste(node.id, text)}
                  onContextMenu={(event, preview) => onContextMenu(event, session, preview)} />
                <div className="flex min-h-0 flex-1 items-center gap-2 border-t border-slate-700/40 px-2 text-[9px] text-[#94a3b8]">
                  <span className="min-w-0 flex-1 truncate" title={session.workingDir}>{session.workingDir || session.cliName}</span>
                  <span className={running ? 'text-emerald-300' : 'text-slate-400'}>{running ? tr('Live') : tr('Stopped')}</span>
                </div>
              </div>;
            })}
          </div>
        </div>
      </div>
    </>}
  </section></div>;
}

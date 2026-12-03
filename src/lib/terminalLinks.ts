export type TerminalLinks = Record<string, string>;
export type GraphDirection = 'horizontal' | 'vertical';
export const TERMINAL_MAP_CARD = { width: 304, height: 192 };
export type TerminalMapPositions = Record<string, { x: number; y: number }>;
const STORAGE_KEY = 'clx-terminal-links';

export function canLinkTerminal(links: TerminalLinks, child: string, parent: string): boolean {
  const seen = new Set([child]);
  let id: string | undefined = parent;
  while (id) {
    if (seen.has(id)) return false;
    seen.add(id);
    id = links[id];
  }
  return true;
}

export function readTerminalLinks(): TerminalLinks {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    const links: TerminalLinks = Object.create(null);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [child, parent] of Object.entries(raw).slice(-500)) {
        if (typeof parent === 'string' && child && parent && canLinkTerminal(links, child, parent)) links[child] = parent;
      }
    }
    return links;
  } catch { return {}; }
}

export function saveTerminalLinks(links: TerminalLinks): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(Object.entries(links).slice(-500)))); } catch { /* Usable without storage. */ }
}

// A forest: each terminal has at most one parent. Missing parents become roots.
export function layoutTerminalGraph(ids: readonly string[], links: TerminalLinks, direction: GraphDirection) {
  const live = new Set(ids);
  const parents: TerminalLinks = Object.create(null);
  for (const id of ids) {
    const parent = links[id];
    if (live.has(parent) && canLinkTerminal(parents, id, parent)) parents[id] = parent;
  }
  const children = new Map(ids.map(id => [id, [] as string[]]));
  for (const id of ids) if (parents[id]) children.get(parents[id])!.push(id);
  const positions = new Map<string, { depth: number; slot: number }>();
  let slot = 0;
  for (const root of ids.filter(id => !parents[id])) {
    const stack: Array<{ id: string; depth: number; visited: boolean }> = [{ id: root, depth: 0, visited: false }];
    while (stack.length) {
      const item = stack.pop()!;
      const descendants = children.get(item.id)!;
      if (!item.visited && descendants.length) {
        stack.push({ ...item, visited: true });
        for (const id of [...descendants].reverse()) stack.push({ id, depth: item.depth + 1, visited: false });
      } else {
        const center = descendants.length
          ? (positions.get(descendants[0])!.slot + positions.get(descendants[descendants.length - 1])!.slot) / 2
          : slot++;
        positions.set(item.id, { depth: item.depth, slot: center });
      }
    }
  }
  const nodes = ids.map(id => {
    const pos = positions.get(id)!;
    return { id, x: 24 + (direction === 'horizontal' ? pos.depth * 376 : pos.slot * 344), y: 24 + (direction === 'horizontal' ? pos.slot * 232 : pos.depth * 264) };
  });
  return connectTerminalGraph(nodes, parents, direction);
}

export function connectTerminalGraph(nodes: Array<{ id: string; x: number; y: number }>, parents: TerminalLinks, direction: GraphDirection) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const edges = Object.entries(parents).map(([child, parent]) => {
    const a = byId.get(parent)!, b = byId.get(child)!;
    if (!a || !b) return null;
    const path = direction === 'horizontal'
      ? `M ${a.x + 304} ${a.y + 96} C ${a.x + 344} ${a.y + 96}, ${b.x - 40} ${b.y + 96}, ${b.x} ${b.y + 96}`
      : `M ${a.x + 152} ${a.y + 192} C ${a.x + 152} ${a.y + 232}, ${b.x + 152} ${b.y - 40}, ${b.x + 152} ${b.y}`;
    return { child, parent, path };
  }).filter((edge): edge is NonNullable<typeof edge> => edge !== null);
  return { nodes, edges, width: Math.max(360, ...nodes.map(n => n.x + 328)), height: Math.max(240, ...nodes.map(n => n.y + 216)) };
}

export function readTerminalMapPositions(): TerminalMapPositions {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem('clx-terminal-map-positions') ?? '{}');
    const positions: TerminalMapPositions = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [id, value] of Object.entries(raw).slice(-500)) {
        if (!value || typeof value !== 'object') continue;
        const pos = value as { x?: unknown; y?: unknown };
        if (typeof pos.x === 'number' && Number.isFinite(pos.x) && pos.x >= 0 && typeof pos.y === 'number' && Number.isFinite(pos.y) && pos.y >= 0) positions[id] = { x: pos.x, y: pos.y };
      }
    }
    return positions;
  } catch { return {}; }
}

export function saveTerminalMapPositions(positions: TerminalMapPositions): void {
  try { localStorage.setItem('clx-terminal-map-positions', JSON.stringify(Object.fromEntries(Object.entries(positions).slice(-500)))); } catch { /* Optional layout persistence. */ }
}

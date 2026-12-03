import type { Terminal } from '@xterm/xterm';

export interface TerminalPreviewFrame {
  cols: number;
  rows: number;
  cursorX: number;
  cursorY: number;
  historyOffset: number;
  historyLimit: number;
  data: string;
}

// Read the parsed PTY screen, never feed raw history back into a second parser.
// The map is a readable window around the cursor; it never resizes the real PTY.
export function terminalPreviewFrame(term: Terminal, offset = 0): TerminalPreviewFrame {
  const buffer = term.buffer.active;
  const rows = Math.min(9, term.rows);
  const cursorLine = buffer.baseY + buffer.cursorY;
  const historyLimit = Math.max(buffer.baseY, cursorLine - rows + 1);
  const historyOffset = Math.min(historyLimit, Math.max(0, offset));
  const start = historyLimit - historyOffset;
  const cursorY = Math.max(0, Math.min(rows - 1, cursorLine - start));
  let data = '\x1b[?25l\x1b[0m\x1b[2J';
  for (let row = 0; row < rows; row++) {
    data += `\x1b[${row + 1};1H${buffer.getLine(start + row)?.translateToString(true) ?? ''}`;
  }
  if (!historyOffset) data += `\x1b[${cursorY + 1};${buffer.cursorX + 1}H\x1b[?25h`;
  return { cols: term.cols, rows, cursorX: buffer.cursorX, cursorY, historyOffset, historyLimit, data };
}

type Listener = (frame: TerminalPreviewFrame) => void;

export class TerminalPreviewStore {
  private listeners = new Map<string, Set<Listener>>();
  private dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(readonly readFrame: (id: string, offset?: number) => TerminalPreviewFrame | null) {}

  subscribe(id: string, listener: Listener): () => void {
    const set = this.listeners.get(id) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(id, set);
    const frame = this.readFrame(id);
    if (frame) listener(frame);
    return () => {
      set.delete(listener);
      if (!set.size) { this.listeners.delete(id); this.dirty.delete(id); }
    };
  }

  publish(id: string): void {
    if (!this.listeners.has(id)) return;
    this.dirty.add(id);
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const ids = [...this.dirty];
      this.dirty.clear();
      for (const key of ids) {
        const frame = this.readFrame(key);
        if (frame) this.listeners.get(key)?.forEach(listener => listener(frame));
      }
    }, 40);
  }

  remove(id: string): void { this.listeners.delete(id); this.dirty.delete(id); }
  dispose(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.listeners.clear();
    this.dirty.clear();
  }
}

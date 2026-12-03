import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { t as tr } from '../i18n';
import { TerminalInputAddon } from '../lib/terminalBroadcast';
import { copyTerminalSelection } from '../lib/terminalClipboard';
import { TerminalMouseZoomAddon } from '../lib/terminalResize';
import type { TerminalPreviewFrame, TerminalPreviewStore } from '../lib/terminalPreview';

interface Props {
  sessionId: string;
  title: string;
  store: TerminalPreviewStore;
  running: boolean;
  onFocus: () => void;
  onInput: (data: string) => void;
  onPaste: (text: string) => void;
  onContextMenu: (event: React.MouseEvent, terminal: Terminal) => void;
}

export function LiveTerminalPreview({ sessionId, title, store, running, onFocus, onInput, onPaste, onContextMenu }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const resumeLive = useRef<() => void>(() => {});
  const [browsingHistory, setBrowsingHistory] = useState(false);
  const callbacks = useRef({ running, onInput, onPaste });
  callbacks.current = { running, onInput, onPaste };
  useEffect(() => {
    const element = host.current;
    const scroller = viewport.current;
    if (!element || !scroller) return;
    const term = new Terminal({ cols: 80, rows: 9, fontSize: 11, lineHeight: 1.05, fontFamily: 'Cascadia Mono, Consolas, monospace',
      cursorBlink: true, cursorStyle: 'bar', cursorInactiveStyle: 'none', scrollback: 0,
      macOptionClickForcesSelection: true, overviewRuler: { width: 0 },
      scrollOnUserInput: false, theme: { background: '#080e1b', foreground: '#cbd5e1', cursor: '#5eead4', selectionBackground: '#164e63' } });
    term.loadAddon(new TerminalMouseZoomAddon());
    let latest: TerminalPreviewFrame | null = null;
    let rendered: TerminalPreviewFrame | null = null;
    let historyOffset = 0;
    let selecting = false;
    let wheelDelta = 0;
    const renderFrame = (frame: TerminalPreviewFrame) => {
      const followCursor = !frame.historyOffset && (!rendered || rendered.historyOffset || frame.cols !== rendered.cols || frame.cursorX !== rendered.cursorX);
      rendered = frame;
      if (term.cols !== frame.cols || term.rows !== frame.rows) term.resize(frame.cols, frame.rows);
      term.write(frame.data, () => {
        if (!followCursor || rendered !== frame) return;
        const screen = element.querySelector<HTMLElement>('.xterm-screen');
        const cursorPixel = frame.cursorX * (screen ? screen.offsetWidth / frame.cols : 6.7);
        if (cursorPixel < scroller.scrollLeft) scroller.scrollLeft = Math.max(0, cursorPixel - 12);
        else if (cursorPixel > scroller.scrollLeft + scroller.clientWidth - 24) {
          scroller.scrollLeft = cursorPixel - scroller.clientWidth + 40;
        }
      });
    };
    const updateLive = () => {
      if (!historyOffset && !selecting && !term.hasSelection() && latest && latest !== rendered) renderFrame(latest);
    };
    const browse = (frame: TerminalPreviewFrame) => {
      historyOffset = frame.historyOffset;
      setBrowsingHistory(historyOffset > 0);
      term.clearSelection();
      if (!historyOffset) latest = frame;
      if (rendered !== frame) renderFrame(frame);
    };
    resumeLive.current = () => {
      const live = store.readFrame(sessionId);
      if (live) browse(live);
    };
    const send = (data: string) => {
      if (!callbacks.current.running) return;
      if (historyOffset) resumeLive.current();
      callbacks.current.onInput(data);
    };
    const scrollHistory = (rows: number) => {
      const frame = store.readFrame(sessionId, historyOffset + rows);
      if (frame && frame.historyOffset !== historyOffset) browse(frame);
    };
    term.loadAddon(new TerminalInputAddon((data, userInput) => { if (userInput) send(data); }));
    term.attachCustomKeyEventHandler(event => {
      if (event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey &&
          (event.key === 'PageUp' || event.key === 'PageDown')) {
        if (event.type === 'keydown') scrollHistory(event.key === 'PageUp' ? 8 : -8);
        event.preventDefault();
        return false;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (
        ['p', 'f', '=', '+', '-', '_', '0'].includes(event.key.toLowerCase()) ||
        (!event.shiftKey && event.key.toLowerCase() === 'n') || event.code === 'Space'
      )) return false;
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === 'v') return false;
      if (event.shiftKey && event.key === 'Enter') {
        if (event.type === 'keydown') send('\n');
        return false;
      }
      if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'c' && term.hasSelection()) {
        if (event.type === 'keydown') void copyTerminalSelection(term, event.shiftKey ? 'code' : 'exact');
        event.preventDefault();
        return false;
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'c') return false;
      return true;
    });
    term.open(element);
    terminal.current = term;
    const selection = term.onSelectionChange(updateLive);
    const startSelection = (event: MouseEvent) => { if (event.button === 0) selecting = true; };
    const endSelection = () => {
      if (!selecting) return;
      selecting = false;
      updateLive();
    };
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY || event.shiftKey || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const direction = Math.sign(event.deltaY);
      if (direction > 0 ? !historyOffset : historyOffset >= (latest?.historyLimit ?? 0)) return;
      event.preventDefault();
      event.stopPropagation();
      if (Math.sign(wheelDelta) !== direction) wheelDelta = 0;
      wheelDelta += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientHeight : 1);
      const rows = Math.trunc(wheelDelta / 16);
      if (!rows) return;
      wheelDelta -= rows * 16;
      scrollHistory(-rows);
    };
    const paste = (event: ClipboardEvent) => {
      if (!event.clipboardData) return;
      event.preventDefault();
      event.stopPropagation();
      if (!callbacks.current.running) return;
      if (historyOffset) resumeLive.current();
      term.clearSelection();
      callbacks.current.onPaste(event.clipboardData.getData('text/plain'));
    };
    element.addEventListener('mousedown', startSelection, true);
    window.addEventListener('mouseup', endSelection);
    window.addEventListener('blur', endSelection);
    scroller.addEventListener('wheel', wheel, { capture: true, passive: false });
    element.addEventListener('paste', paste, true);
    const cleanup = store.subscribe(sessionId, frame => {
      latest = frame;
      updateLive();
    });
    return () => {
      cleanup();
      selection.dispose();
      element.removeEventListener('mousedown', startSelection, true);
      window.removeEventListener('mouseup', endSelection);
      window.removeEventListener('blur', endSelection);
      scroller.removeEventListener('wheel', wheel, true);
      element.removeEventListener('paste', paste, true);
      terminal.current = null;
      term.dispose();
    };
  }, [sessionId, store]);
  const label = tr('Live terminal: {title}', { title });
  useEffect(() => { terminal.current?.textarea?.setAttribute('aria-label', label); }, [label, sessionId, store]);
  return <div className="relative shrink-0 focus-within:ring-1 focus-within:ring-inset focus-within:ring-cyan-400/70"
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
    <div ref={viewport} data-live-terminal-preview={sessionId} className="h-[126px] overflow-x-auto overflow-y-hidden bg-[#080e1b] px-2 py-1 scrollbar-thin"
      onMouseDown={event => { if (event.button === 0) terminal.current?.textarea?.focus({ preventScroll: true }); }}
      onFocusCapture={onFocus}
      onContextMenu={event => { if (terminal.current) onContextMenu(event, terminal.current); }}>
      <div ref={host} className="w-max min-w-full" />
    </div>
    {browsingHistory && <button type="button" data-terminal-preview-resume
      onClick={() => { resumeLive.current(); terminal.current?.textarea?.focus({ preventScroll: true }); }}
      className="absolute bottom-2 right-3 rounded border border-cyan-600 bg-slate-900 px-2 py-1 text-[10px] text-cyan-200">
      {tr('Return to live output')}
    </button>}
  </div>;
}

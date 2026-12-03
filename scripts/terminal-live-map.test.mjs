import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const load = async entry => {
  const bundle = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
};
const { terminalPreviewFrame, TerminalPreviewStore } = await load('src/lib/terminalPreview.ts');
const { terminalType } = await load('src/lib/terminalType.ts');
const { layoutTerminalGraph, readTerminalMapPositions, saveTerminalMapPositions, connectTerminalGraph } = await load('src/lib/terminalLinks.ts');

test('map mirrors the parsed cursor window without changing source grid or sending data', () => {
  const source = { cols: 140, rows: 34, buffer: { active: { baseY: 100, cursorX: 12, cursorY: 30, getLine: row => ({ translateToString: () => `parsed row ${row}` }) } } };
  const frame = terminalPreviewFrame(source);
  assert.equal(frame.cols, 140);
  assert.equal(frame.rows, 9);
  assert.equal(frame.cursorY, 8);
  assert.ok(frame.data.includes('parsed row 122'));
  assert.ok(frame.data.includes('parsed row 130'));
  assert.ok(!frame.data.includes('parsed row 121'));
  assert.ok(frame.data.endsWith('\x1b[9;13H\x1b[?25h'));
  assert.deepEqual([source.cols, source.rows], [140, 34]);
});

test('live store coalesces bursts and stops reading after unsubscribe/collapse', async () => {
  const reads = [], received = [];
  const store = new TerminalPreviewStore(id => { reads.push(id); return { data: id, cols: 80, rows: 9 }; });
  store.publish('hidden');
  const unsubscribe = store.subscribe('visible', frame => received.push(frame.data));
  for (let i = 0; i < 100; i++) store.publish('visible');
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.deepEqual(reads, ['visible', 'visible']);
  assert.deepEqual(received, ['visible', 'visible']);
  store.publish('visible');
  unsubscribe();
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.equal(reads.length, 2);
  store.dispose();
});

test('history windows read older parsed rows and hide the live cursor', () => {
  const source = { cols: 80, rows: 12, buffer: { active: { baseY: 20, cursorX: 4, cursorY: 10, getLine: row => ({ translateToString: () => `row:${row}.` }) } } };
  const older = terminalPreviewFrame(source, 4);
  assert.equal(older.historyOffset, 4);
  assert.equal(older.historyLimit, 22);
  assert.match(older.data, /row:18\./);
  assert.doesNotMatch(older.data, /row:27\.|\x1b\[\?25h/);
  assert.equal(terminalPreviewFrame(source, 100).historyOffset, 22);
  assert.equal(terminalPreviewFrame(source, -2).historyOffset, 0);
});

test('type badges prefer SSH and explicit agents, detect actual shell titles and preserve custom CLI names', () => {
  const session = (cliName, agent) => ({ id: 's', cliName, status: 'running', agent });
  assert.equal(terminalType(session('SSH: alpha', 'codex')).id, 'ssh');
  assert.equal(terminalType(session('Quick - shell'), 'cmd.exe', 'hermes').id, 'hermes');
  assert.equal(terminalType(session('Quick - shell'), 'Windows PowerShell').id, 'powershell');
  assert.equal(terminalType(session('Quick - shell'), 'C:\\Windows\\System32\\cmd.exe').id, 'cmd');
  assert.equal(terminalType(session('Quick - shell'), '/usr/bin/bash').id, 'bash');
  assert.equal(terminalType(session('codex')).id, 'codex');
  assert.equal(terminalType(session('My local utility')).label, 'My local utility');
});

test('live cards have room between nodes; moving cards changes connectors while retaining relationships', () => {
  const graph = layoutTerminalGraph(['a', 'b', 'c'], { b: 'a', c: 'a' }, 'horizontal');
  const b = graph.nodes.find(n => n.id === 'b'), a = graph.nodes.find(n => n.id === 'a');
  assert.ok(b.x - a.x > 304);
  const moved = connectTerminalGraph(graph.nodes.map(n => n.id === 'b' ? { ...n, x: n.x + 80, y: n.y + 60 } : n), { b: 'a', c: 'a' }, 'horizontal');
  assert.equal(moved.edges.length, 2);
  assert.notEqual(moved.edges.find(e => e.child === 'b').path, graph.edges.find(e => e.child === 'b').path);
});

test('manual positions persist, and corrupt positions cannot enter the map', () => {
  let value = '{"a":{"x":24,"y":40},"b":{"x":-1,"y":7},"c":null,"d":{"x":"text","y":4}}';
  globalThis.localStorage = { getItem: () => value, setItem: (_, next) => { value = next; } };
  assert.deepEqual(readTerminalMapPositions(), { a: { x: 24, y: 40 } });
  saveTerminalMapPositions({ b: { x: 80, y: 20 } });
  assert.deepEqual(readTerminalMapPositions(), { b: { x: 80, y: 20 } });
  delete globalThis.localStorage;
});

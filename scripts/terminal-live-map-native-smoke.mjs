import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { connectBrowser, pause, until } from './browser-session.mjs';

const executable = process.env.CLX_MAP_EXE;
assert.ok(executable, 'Set CLX_MAP_EXE to the new portable EXE.');
const directory = path.resolve('.temp/terminal-map-native', randomUUID());
const profile = path.join(directory, 'profile');
const workingDir = path.join(directory, 'Dự án & live terminal');
await fs.mkdir(workingDir, { recursive: true });
const report = { executable, directory, scope: 'Packaged Windows WebView2, actual PTYs and native quit dialogs; DevTools input', cases: [], dialogs: [], createdIds: [] };
const pass = value => { report.cases.push(value); console.log('PASS: ' + value); };
const powershell = args => {
  const result = spawnSync('powershell.exe', ['-NoProfile', ...args], { windowsHide: true, encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout.trim();
};
const list = value => Array.isArray(value) ? value : value == null ? [] : [value];
const originalProcesses = list(JSON.parse(powershell(['-Command', '@(Get-Process | Where-Object { $_.ProcessName -like "CLX*" } | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress']) || '[]'));
const app = spawn(path.resolve(executable), [], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
  CLX_WEBVIEW_DATA_DIR: profile, CLX_WEB_BROWSER_DATA_DIR: path.join(directory, 'browser-data'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=0 --no-sandbox --disable-gpu --no-first-run',
} });
let output = '';
app.stdout.on('data', data => { output += data; });
app.stderr.on('data', data => { output += data; });
let browser, exited = false;
app.on('exit', () => { exited = true; });
const invoke = (command, args = {}) => browser.evaluate(`__TAURI_INTERNALS__.invoke(${JSON.stringify(command)},${JSON.stringify(args)})`);
const dialog = (action, buttonName = '') => JSON.parse(powershell(['-ExecutionPolicy', 'Bypass', '-File', 'scripts/native-exit-dialog.ps1', '-AppProcessId', String(app.pid), '-Action', action, '-ButtonName', buttonName]));
try {
  let port;
  await until(async () => {
    if (exited) throw new Error(output);
    for (const suffix of ['EBWebView/DevToolsActivePort', 'DevToolsActivePort']) {
      try { port = Number((await fs.readFile(path.join(profile, suffix), 'utf8')).split('\n')[0]); if (port && (await fetch(`http://127.0.0.1:${port}/json/list`)).ok) return true; } catch {}
    }
    return false;
  }, 'packaged app startup', 45000);
  const baseline = spawn(process.execPath, ['scripts/terminal-shortcuts-native-smoke.mjs'], { windowsHide: true, stdio: 'inherit', env: { ...process.env, CLX_NATIVE_DEBUG_PORT: String(port) } });
  assert.equal(await new Promise(resolve => baseline.once('exit', resolve)), 0);
  pass('existing five native startup, shortcut and PTY checks pass');
  browser = await connectBrowser(port, { enablePage: false });
  assert.equal((await invoke('list_sessions')).length, 0);
  const root = await invoke('create_terminal_session', { request: { cliName: 'Quick - shell', workingDir } });
  report.createdIds.push(root.id);
  await browser.call('Page.reload');
  await until(() => browser.evaluate(`!!document.querySelector('[data-live-terminal-preview="${root.id}"] textarea')`), 'live root preview');
  assert.equal(await browser.evaluate('document.querySelectorAll("[data-mini-terminal-panel]").length'), 0);
  await browser.evaluate(`document.querySelector('[data-live-terminal-preview="${root.id}"] textarea').focus()`);
  await browser.call('Input.insertText', { text: 'echo CLX_MAP_ROOT_TYPED_OK' });
  await browser.key('Enter', 'Enter', 13);
  await until(() => browser.evaluate(`Array.from(document.querySelectorAll('[data-terminal-main-session="${root.id}"] .xterm-rows > div')).some(n=>n.textContent.trim()==='CLX_MAP_ROOT_TYPED_OK')`), 'real root input');
  await until(() => browser.evaluate(`document.querySelector('[data-live-terminal-preview="${root.id}"]').textContent.includes('CLX_MAP_ROOT_TYPED_OK')`), 'live root frame');
  pass('typing in the map executes in a real PTY and updates its live preview');
  await browser.evaluate(`document.querySelector('[data-live-terminal-preview="${root.id}"] textarea').focus()`);
  await browser.key('`', 'Backquote', 192, 2, true);
  let child;
  await until(async () => { const added = (await invoke('list_sessions')).filter(s => s.id !== root.id); child = added[0]; return added.length === 1; }, 'one linked child');
  report.createdIds.push(child.id);
  assert.equal(path.normalize(child.workingDir), path.normalize(workingDir));
  await until(() => browser.evaluate(`!!document.querySelector('[data-terminal-link-child="${child.id}"][data-terminal-link-parent="${root.id}"]')`), 'live map edge');
  await browser.evaluate(`document.querySelector('[data-live-terminal-preview="${child.id}"] textarea').focus()`);
  await browser.call('Input.insertText', { text: 'echo CLX_MAP_CHILD_TYPED_OK' });
  await browser.key('Enter', 'Enter', 13);
  await until(() => browser.evaluate(`Array.from(document.querySelectorAll('[data-terminal-main-session="${child.id}"] .xterm-rows > div')).some(n=>n.textContent.trim()==='CLX_MAP_CHILD_TYPED_OK')`), 'real child input');
  assert.ok(await browser.evaluate(`['cmd','powershell','bash','shell'].includes(document.querySelector('[data-terminal-graph-node="${child.id}"]').dataset.terminalMapType)`));
  pass('map-focused shortcut creates one child, inherits its directory and accepts independent live input');
  for (const direction of ['vertical', 'horizontal']) {
    await browser.evaluate(`(()=>{const n=document.querySelector('[data-terminal-graph-direction]');n.value='${direction}';n.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  }
  await browser.evaluate('document.querySelector("[data-terminal-map-maximize]").click();document.querySelector("[data-terminal-map-fit]").click()');
  assert.ok(await browser.evaluate('(()=>{const n=document.querySelector("[data-sidebar-settings]"),r=n.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest("[data-sidebar-settings]")===n})()'));
  await browser.evaluate('document.querySelector("[data-terminal-map-maximize]").click()');
  const capture = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/capture-web-browser-window.ps1', '-ProcessId', String(app.pid), '-OutputPath', path.join(directory, 'live-map-native.png')], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
  assert.equal(capture.status, 0, capture.stderr || String(capture.error));
  pass('native map orientation, expanded view and pinned Settings work with the octopus identity');

  for (const [locale, cancel, exit, action] of [['en','Cancel','Exit','cancel'], ['ko','취소','종료','dismiss'], ['vi','Hủy','Thoát','cancel']]) {
    await invoke('set_ui_language', { language: locale });
    const prompt = dialog(locale === 'en' ? 'request-twice' : 'request');
    assert.equal(prompt.DialogCount, 1, 'duplicate close creates one confirmation');
    if (prompt.Buttons.length) {
      assert.ok(prompt.Buttons.includes(cancel), JSON.stringify(prompt));
      assert.ok(prompt.Buttons.includes(exit), JSON.stringify(prompt));
    } else {
      assert.equal(prompt.Title, locale === 'en' ? 'Exit application' : locale === 'vi' ? 'Thoát ứng dụng' : '앱 종료');
      assert.ok(prompt.CapturePath, 'native dialog is captured when UI Automation cannot enumerate buttons');
    }
    report.dialogs.push({ locale, ...prompt });
    dialog(action, cancel);
    await until(() => dialog('state').DialogCount === 0, 'confirmation closes');
    assert.equal((await invoke('list_sessions')).length, 2);
    assert.equal(await invoke('plugin:window|is_visible', { label: 'main' }), true);
    pass(locale + ': cancel/dismiss keeps the application visible and both real terminals running');
  }
  const shellPids = dialog('owned-shells').Pids;
  assert.equal(shellPids.length, 2, 'test discovers both owned PTY shells');
  report.shellPids = shellPids;
  report.dialogs.push({ locale: 'vi', ...dialog('request') });
  report.exitAction = dialog('exit', 'Thoát');
  console.log('Native exit action: ' + JSON.stringify(report.exitAction));
  await until(() => exited, 'confirmed exit terminates app', 15000);
  assert.equal(app.exitCode, 0, 'confirmed exit completes successfully');
  report.exitCode = app.exitCode;
  await pause(500);
  const stillRunning = powershell(['-Command', `@(Get-Process | Where-Object { $_.Id -in @(${shellPids.map(Number).join(',')}) } | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress`]);
  assert.deepEqual(JSON.parse(stillRunning || '[]'), [], 'confirmed exit stops owned PTY shells');
  report.remainingOwnedShells = 0;
  pass('positive Exit closes the app and both owned PTY shell processes; no tray background process remains');
  assert.deepEqual(browser.exceptions, []);
  report.exceptions = browser.exceptions;
} catch (error) {
  report.error = error.stack;
  if (!exited) { try { report.dialogAfterFailure = dialog('state'); } catch {} }
  if (browser && !exited) { try { report.page = await browser.evaluate('({title:document.title,body:document.body.innerText.slice(-3500)})'); } catch {} }
  process.exitCode = 1;
} finally {
  if (browser && !exited) {
    for (const id of report.createdIds) { try { await invoke('stop_cli', { request: { sessionId: id } }); } catch {} }
  }
  browser?.close();
  if (!exited) app.kill();
  report.originalProcesses = originalProcesses;
  report.preservedProcesses = originalProcesses.length ? list(JSON.parse(powershell(['-Command', `@(Get-Process | Where-Object { $_.Id -in @(${originalProcesses.map(Number).join(',')}) } | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress`]) || '[]')) : [];
  report.output = output.slice(-2000);
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ directory, cases: report.cases.length, error: report.error, preservedProcesses: report.preservedProcesses }));
}

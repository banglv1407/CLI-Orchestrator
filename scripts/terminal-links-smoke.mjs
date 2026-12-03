import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { connectBrowser, pause, until } from './browser-session.mjs';

const directory = path.resolve('.temp/terminal-links');
await fs.mkdir(directory, { recursive: true });
const profile = await fs.mkdtemp(path.join(directory, 'profile-'));
const processes = [];
const report = { scope: 'Production React/xterm, trusted shortcut; simulated Tauri IPC', cases: [] };
let browser;
try {
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5196', '--strictPort'], { windowsHide: true, stdio: 'pipe' });
  processes.push(vite);
  let log = '';
  vite.stdout.on('data', data => { log += data; });
  vite.stderr.on('data', data => { log += data; });
  await until(async () => { if (vite.exitCode !== null) throw new Error(log); try { return (await fetch('http://127.0.0.1:5196')).ok; } catch { return false; } }, 'preview');
  const executable = process.env.CLX_SHORTCUT_BROWSER ?? 'C:\\Users\\july1\\AppData\\Local\\ms-playwright\\chromium-1223\\chrome-win64\\chrome.exe';
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--remote-allow-origins=http://localhost', '--user-data-dir=' + profile, '--window-size=1440,1000', 'about:blank'];
  if (process.env.CLX_SHORTCUT_BROWSER_NO_SANDBOX === '1') args.push('--no-sandbox');
  const processBrowser = spawn(executable, args, { windowsHide: true, stdio: 'ignore' });
  processes.push(processBrowser);
  let port;
  await until(async () => { if (processBrowser.exitCode !== null) throw new Error('Browser exited'); try { port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; return port && (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).some(t => t.type === 'page'); } catch { return false; } }, 'browser');
  browser = await connectBrowser(port);
  const { call, evaluate, key } = browser;
  const source = await fs.readFile('scripts/i18n-smoke.mjs', 'utf8');
  const match = source.match(/await call\('Page.addScriptToEvaluateOnNewDocument', \{ source: `([\s\S]*?)` \}\);/);
  assert.ok(match);
  const shim = vm.runInNewContext('`' + match[1] + '`');
  await call('Page.addScriptToEvaluateOnNewDocument', { source: shim + `
    localStorage.setItem('clx-ui-language', sessionStorage.getItem('links-locale') ?? 'en');
    if (!sessionStorage.getItem('links-seeded')) {
      __smokeTerminalSessions = [
        {id:'root-a',cliName:'Agent Alpha',agent:'codex',status:'running',workingDir:'D:/Dự án & tools',title:'Alpha'},
        {id:'root-b',cliName:'Agent Beta',agent:'claude',status:'running',workingDir:'D:/other',title:'Beta'},
        {id:'root-ssh',cliName:'SSH: Fixture',status:'running',workingDir:'/srv/remote'}
      ];
      sessionStorage.setItem('clx-smoke-terminal-sessions', JSON.stringify(__smokeTerminalSessions));
      sessionStorage.setItem('links-seeded','true');
    }
    const originalInvoke = __TAURI_INTERNALS__.invoke;
    window.__linkCreates = [];
    window.__editorOpens = [];
    window.__linkDialogs = [];
    __TAURI_INTERNALS__.invoke = async (command,args) => {
      if (command === 'create_terminal_session') {
        __linkCreates.push(structuredClone(args.request));
        if (window.__failNextCreate) { window.__failNextCreate = false; throw new Error('fixture launch failed'); }
        const count = Number(sessionStorage.getItem('links-created') ?? 0) + 1;
        sessionStorage.setItem('links-created', String(count));
        const session = {id:'child-'+count,cliName:'Quick - shell',status:'running',workingDir:args.request.workingDir ?? 'D:/home',title:'Shell '+count};
        __smokeTerminalSessions.push(session);
        sessionStorage.setItem('clx-smoke-terminal-sessions',JSON.stringify(__smokeTerminalSessions));
        return structuredClone(session);
      }
      if (command === 'open_in_vscode') {
        __editorOpens.push(args.path);
        if (window.__failEditor) throw new Error('fixture VS Code missing');
        return null;
      }
      if (command === 'plugin:dialog|message') { __linkDialogs.push(args); return null; }
      if (command === 'list_directory_files') return [{name:'draft.txt',path:'D:/Dự án & tools/draft.txt',isDir:false}];
      return originalInvoke(command,args);
    };
  ` });
  const navigate = async () => {
    await call('Page.navigate', { url: 'http://127.0.0.1:5196' });
    await until(() => evaluate('document.querySelectorAll("[data-terminal-graph-node]").length >= 3'), 'terminal cards');
    await pause(250);
  };
  await navigate();
  const graphNode = id => `[data-terminal-graph-node="${id}"]`;
  const context = async selector => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:700,clientY:400}))`);
    await until(() => evaluate('!!document.querySelector("[data-context-menu-source]")'), 'context menu');
  };
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const select = async (selector, value) => {
    await evaluate(`(() => {const n=document.querySelector(${JSON.stringify(selector)});n.value=${JSON.stringify(value)};n.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await pause(100);
  };
  const edge = (child, parent) => evaluate(`!!document.querySelector('[data-terminal-link-child="${child}"][data-terminal-link-parent="${parent}"]')`);

  await click(graphNode('root-b'));
  await context(graphNode('root-a'));
  await click('[data-terminal-context-action="linked"]');
  await until(() => edge('child-1', 'root-a'), 'inactive context parent link');
  await until(() => evaluate('document.activeElement?.classList.contains("xterm-helper-textarea")'), 'context child focused');
  assert.equal(await evaluate('__linkCreates[0].workingDir'), 'D:/Dự án & tools');
  assert.equal(await evaluate('document.querySelectorAll("[data-mini-terminal-panel]").length'), 0);
  report.cases.push('inactive map context creates a linked child with the clicked parent directory');

  const inputs = await evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input").length');
  await key('`', 'Backquote', 192, 2, true);
  await until(() => edge('child-2', 'child-1'), 'shortcut child');
  assert.equal(await evaluate('__linkCreates.length'), 2);
  assert.equal(await evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input").length'), inputs);
  report.cases.push('held Ctrl+Backquote creates exactly one linked child without PTY bytes');

  // Every node owns a live parsed-screen mirror. Only actual user input is forwarded.
  const inputCount = await evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input").length');
  await evaluate(`for (const id of ['root-a','root-b','child-1','child-2']) __smokeEmit('cli-output',{sessionId:id,cliName:'fixture',chunk:'LIVE '+id+'\\r\\nready> ',stream:'stdout'})`);
  await until(() => evaluate('Array.from(document.querySelectorAll("[data-live-terminal-preview]")).filter(n=>n.textContent.includes("LIVE")).length===4'), 'all live mirrors update');
  assert.equal(await evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input").length'), inputCount, 'mirror output sends no PTY input');
  assert.equal(await evaluate('document.querySelector("[data-terminal-graph-node=root-a]").dataset.terminalMapType'), 'codex');
  assert.equal(await evaluate('document.querySelector("[data-terminal-graph-node=root-b]").dataset.terminalMapType'), 'claude');
  assert.equal(await evaluate('document.querySelector("[data-terminal-graph-node=root-ssh]").dataset.terminalMapType'), 'ssh');
  await evaluate('document.querySelector("[data-live-terminal-preview=root-a] textarea").focus()');
  await call('Input.insertText', { text: 'map-direct-input' });
  await key('Enter', 'Enter', 13);
  await key('Enter', 'Enter', 13, 8);
  await until(() => evaluate(`__languageSmokeCalls.filter(c=>c.command==='send_cli_input').length>${inputCount}`), 'map input received');
  await pause(120);
  assert.equal(await evaluate(`__languageSmokeCalls.filter(c=>c.command==='send_cli_input').slice(${inputCount}).map(c=>c.args.request.input).join('')`), 'map-direct-input\r\n');
  assert.deepEqual(await evaluate(`Array.from(new Set(__languageSmokeCalls.filter(c=>c.command==='send_cli_input').slice(${inputCount}).map(c=>c.args.request.sessionId)))`), ['root-a']);
  report.cases.push('all linked previews update live, show terminal types and accept trusted typing without implicit fanout');
  const pasteCount = await evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input").length');
  await evaluate(`__smokeEmit('cli-output',{sessionId:'root-a',cliName:'fixture',chunk:'\\x1b[?2004h',stream:'stdout'})`);
  await pause(100);
  await evaluate(`(()=>{const data=new DataTransfer();data.setData('text/plain','Dòng 1\\nDòng 2');document.querySelector('[data-live-terminal-preview=root-a] textarea').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));})()`);
  await until(() => evaluate(`__languageSmokeCalls.filter(c=>c.command==='send_cli_input').length>${pasteCount}`), 'map paste');
  assert.deepEqual(await evaluate(`__languageSmokeCalls.filter(c=>c.command==='send_cli_input').slice(${pasteCount}).map(c=>c.args.request)`), [{ sessionId: 'root-a', input: '\x1b[200~Dòng 1\rDòng 2\x1b[201~' }]);
  report.cases.push('map paste preserves Unicode and main-terminal bracketed-paste mode exactly once');

  const preview = '[data-live-terminal-preview=root-a]';
  await evaluate("Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.__copiedMapText = value; }, readText: async () => 'menu paste\\nnext line' } })");
  await evaluate("__smokeEmit('cli-output',{sessionId:'root-a',cliName:'fixture',chunk:'\\r\\n' + Array.from({length:48},(_,i) => 'history-row-' + i).join('\\r\\n') + '\\r\\nCURSOR COPY_ME end',stream:'stdout'});");
  await until(() => evaluate('document.querySelector("[data-live-terminal-preview=root-a]").textContent.includes("CURSOR COPY_ME end")'), 'latest live row');
  const outputRow = await evaluate(`(() => {
    const preview = document.querySelector('[data-live-terminal-preview=root-a]');
    const row = [...preview.querySelectorAll('.xterm-rows > div')].find(node => node.textContent.includes('CURSOR COPY_ME end'));
    row.scrollIntoView({block:'nearest',inline:'nearest'});
    preview.scrollLeft = 0;
    const range = document.createRange();
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let node;
    while (node = walker.nextNode()) {
      const start = node.textContent.indexOf('COPY_ME');
      if (start < 0) continue;
      range.setStart(node, start);
      range.setEnd(node, start + 7);
      const rect = range.getBoundingClientRect();
      return { start: rect.left + 1, end: rect.right - 1, y: rect.top + rect.height / 2 };
    }
  })()`);
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: outputRow.start, y: outputRow.y, button: 'left', buttons: 1, clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: outputRow.end, y: outputRow.y, button: 'left', buttons: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: outputRow.end, y: outputRow.y, button: 'left', clickCount: 1 });
  await context(preview + ' .xterm-screen');
  await click('[data-terminal-context-action=copy]');
  await until(() => evaluate('window.__copiedMapText === "COPY_ME"'), 'copied mouse selection at a non-100% map zoom');

  await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: outputRow.start, y: outputRow.y, deltaX: 0, deltaY: -320 });
  await until(() => evaluate('!!document.querySelector("[data-terminal-preview-resume]") && !document.querySelector("[data-live-terminal-preview=root-a]").textContent.includes("CURSOR COPY_ME end")'), 'wheel browses preview history');
  await evaluate("window.__historyText = document.querySelector('[data-live-terminal-preview=root-a]').textContent; __smokeEmit('cli-output',{sessionId:'root-a',cliName:'fixture',chunk:'\\r\\nLATEST_AFTER_HISTORY',stream:'stdout'});");
  await until(() => evaluate('document.querySelector("[data-terminal-main-session=root-a]").textContent.includes("LATEST_AFTER_HISTORY")'), 'main receives output during history review');
  await pause(100);
  assert.equal(await evaluate('document.querySelector("[data-live-terminal-preview=root-a]").textContent'), await evaluate('window.__historyText'));
  await click('[data-terminal-preview-resume]');
  await until(() => evaluate('document.querySelector("[data-live-terminal-preview=root-a]").textContent.includes("LATEST_AFTER_HISTORY")'), 'resuming displays latest output');

  await context(preview + ' .xterm-screen');
  await click('[data-terminal-context-action=paste]');
  await until(() => evaluate('__languageSmokeCalls.some(c=>c.command==="send_cli_input" && c.args.request.sessionId==="root-a" && c.args.request.input==="\\x1b[200~menu paste\\rnext line\\x1b[201~")'), 'map context paste keeps session and paste mode');
  report.cases.push('trusted drag selects exact text under zoom, wheel browses static history, and map context copy/paste target the preview');

  await pause(250);
  const resizes = await evaluate('__languageSmokeCalls.filter(c=>c.command==="resize_cli").length');
  await click('[data-terminal-map-maximize]');
  await click('[data-terminal-map-fit]');
  await select('[data-terminal-map-arrange]', 'type');
  await click('[data-terminal-map-fit]');
  await pause(250);
  assert.equal(await evaluate('__languageSmokeCalls.filter(c=>c.command==="resize_cli").length'), resizes, 'map actions never resize authoritative PTYs');
  await browser.screenshot(path.join(directory, 'live-map-types.png'));
  await click('[data-terminal-map-maximize]');
  await select('[data-terminal-map-arrange]', 'links');
  await click('[data-terminal-map-reset]');
  report.cases.push('expanded live map, fit and arrangement preserve authoritative PTY dimensions');

  for (const direction of ['vertical', 'horizontal']) {
    await select('[data-terminal-graph-direction]', direction);
    assert.equal(await evaluate('document.querySelector("[data-terminal-graph]").dataset.terminalGraph'), direction);
    assert.ok(await edge('child-2', 'child-1'));
    await browser.screenshot(path.join(directory, `graph-${direction}.png`));
  }
  await click(graphNode('root-a'));
  await until(() => evaluate('document.activeElement?.classList.contains("xterm-helper-textarea")'), 'graph selection focuses terminal');
  await evaluate(`__smokeEmit('cli-output',{sessionId:'root-a',cliName:'Agent Alpha',chunk:'retained-root-a\\r\\n',stream:'stdout'});window.__graphTerminalElement=document.querySelector('[data-terminal-main-session="root-a"] .xterm')`);
  await until(() => evaluate('document.querySelector("[data-terminal-main-session=root-a]").textContent.includes("retained-root-a")'), 'fixture output rendered');
  await click('[data-terminal-graph-toggle]');
  assert.equal(await evaluate('!!document.querySelector("[data-terminal-graph-canvas]")'), false);
  await click('[data-terminal-graph-toggle]');
  await until(() => evaluate('document.querySelector("[data-live-terminal-preview=root-a]")?.textContent.includes("retained-root-a")'), 'reopened map mirrors the current buffer');
  assert.ok(await evaluate('document.querySelector("[data-terminal-main-session=root-a] .xterm")===__graphTerminalElement'));
  report.cases.push('collapsing and reopening the map preserves the mounted terminal and restores the current output');
  assert.equal(await evaluate('document.querySelector("[data-terminal-graph-parent] option[value=child-2]")'), null, 'cycle target unavailable');
  await click(graphNode('child-2'));
  await select('[data-terminal-graph-parent]', 'root-b');
  assert.ok(await edge('child-2', 'root-b'));
  await select('[data-terminal-graph-parent]', '');
  assert.equal(await edge('child-2', 'root-b'), false);
  await select('[data-terminal-graph-parent]', 'child-1');
  assert.ok(await edge('child-2', 'child-1'));
  report.cases.push('graph selects sessions, switches direction, prevents cycles, reconnects and unlinks');

  await click(graphNode('child-1'));
  await evaluate('__smokeTerminalSessions.find(s=>s.id==="root-a").status="completed";__smokeEmit("cli-status",{sessionId:"root-a",status:"completed",cliName:"Agent Alpha"})');
  await until(() => evaluate('document.querySelector("[data-terminal-graph-parent] option[value=root-a]")?.disabled'), 'completed parent remains visible');
  assert.equal(await evaluate('document.querySelector("[data-terminal-graph-parent]").value'), 'root-a');
  assert.ok(await edge('child-1', 'root-a'));
  const beforeStoppedInput = await evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input").length');
  await evaluate('document.querySelector("[data-live-terminal-preview=root-a] textarea").focus()');
  await call('Input.insertText', { text: 'should-not-send' });
  await pause(100);
  assert.equal(await evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input").length'), beforeStoppedInput);
  assert.ok(await evaluate('document.querySelector("[data-live-terminal-preview=root-a]").textContent.includes("retained-root-a")'));
  await evaluate('__smokeTerminalSessions.find(s=>s.id==="root-a").status="running";__smokeEmit("cli-status",{sessionId:"root-a",status:"started",cliName:"Agent Alpha"})');
  await until(() => evaluate('document.querySelector("[data-terminal-graph-node=root-a]").textContent.includes("Live")'), 'fixture session restored');
  report.cases.push('completed cards retain output and links without sending input');

  await click(graphNode('root-a'));
  await evaluate(`document.querySelector('[data-terminal-graph-node="child-1"]').dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}));document.querySelector('[data-live-terminal-preview=child-1] textarea').focus()`);
  await until(() => evaluate('!!document.querySelector("[data-terminal-broadcast]") && document.activeElement?.classList.contains("xterm-helper-textarea")'), 'group input focused');
  await call('Input.insertText', { text: 'linked-group-test' });
  await until(() => evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input" && c.args.request.input==="linked-group-test").length===2'), 'group receives input');
  assert.deepEqual(await evaluate('__languageSmokeCalls.filter(c=>c.command==="send_cli_input" && c.args.request.input==="linked-group-test").map(c=>c.args.request.sessionId).sort()'), ['child-1', 'root-a']);
  await click(graphNode('root-a'));
  report.cases.push('typing from a live card broadcasts exactly once to selected map cards');

  await context(graphNode('root-a'));
  await click('[data-terminal-context-action="vscode"]');
  assert.deepEqual(await evaluate('__editorOpens'), ['D:/Dự án & tools']);
  await click(graphNode('root-a'));
  await context('[data-terminal-main-session="root-a"]');
  await click('[data-terminal-context-action="vscode"]');
  assert.equal(await evaluate('__editorOpens.length'), 2);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(n => n.textContent.trim() === 'draft.txt').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:150,clientY:240}))`);
  await until(() => evaluate('!!document.querySelector("[data-file-context-action=vscode]")'), 'Explorer VS Code action');
  await click('[data-file-context-action=vscode]');
  assert.equal(await evaluate('__editorOpens[2]'), 'D:/Dự án & tools/draft.txt');
  await context(graphNode('root-ssh'));
  assert.equal(await evaluate('!!document.querySelector("[data-terminal-context-action=vscode]")'), false);
  await click('[data-terminal-context-action="linked"]');
  await until(() => edge('child-3', 'root-ssh'), 'SSH navigation link');
  assert.equal(await evaluate('__linkCreates[2].workingDir'), undefined);
  await click(graphNode('root-ssh'));
  await until(() => evaluate('Array.from(document.querySelectorAll("button")).some(n=>n.textContent.trim()==="draft.txt")'), 'SSH Explorer tree');
  await evaluate(`Array.from(document.querySelectorAll('button')).find(n => n.textContent.trim() === 'draft.txt').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:150,clientY:240}))`);
  assert.equal(await evaluate('!!document.querySelector("[data-file-context-action=vscode]")'), false, 'unresolved SSH connection never exposes a local editor action');
  await evaluate('document.body.click()');
  report.cases.push('main and map VS Code actions target local path; SSH paths excluded and local child uses default directory');

  await evaluate('document.querySelector("[data-live-terminal-preview=child-1] textarea").focus()');
  await key('`', 'Backquote', 192, 2);
  await until(() => edge('child-4', 'child-1'), 'map-focused shortcut parent');
  report.cases.push('Ctrl+Backquote from a live map preview creates a child of that exact preview session');

  await context(graphNode('root-a'));
  await evaluate('window.__failEditor=true');
  await click('[data-terminal-context-action="vscode"]');
  await until(() => evaluate('__linkDialogs.length===1'), 'editor error surfaced');
  report.cases.push('VS Code launch errors surface in a dialog');

  await click(graphNode('root-a'));
  await evaluate('window.__failNextCreate=true');
  await key('`', 'Backquote', 192, 2);
  await until(() => evaluate('document.querySelector("[data-terminal-graph-node=root-a]")?.getAttribute("aria-current")==="true"'), 'failed child returns parent');
  assert.equal(await evaluate('document.querySelectorAll("[data-terminal-graph-node]").length'), 7);
  assert.equal(await evaluate('document.querySelectorAll("[data-terminal-link-child]").length'), 4);
  report.cases.push('failed shell creation removes pending node and keeps the source session');

  await select('[data-terminal-graph-direction]', 'vertical');
  // Move a real map tab with trusted pointer events and check saved layout after reload.
  await evaluate('document.querySelector("[data-terminal-graph-node=root-b]").scrollIntoView({block:"nearest",inline:"nearest"})');
  const handle = await evaluate('(()=>{const r=document.querySelector("[data-terminal-graph-node=root-b] [data-terminal-map-drag-handle]").getBoundingClientRect();return {x:r.left+60,y:r.top+15}})()');
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:handle.x,y:handle.y});
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:handle.x,y:handle.y,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:handle.x+75,y:handle.y+35,button:'left',buttons:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:handle.x+75,y:handle.y+35,button:'left',clickCount:1});
  await until(() => evaluate('!!JSON.parse(localStorage.getItem("clx-terminal-map-positions"))["root-b"]'), 'drag position saved');
  const movedPosition = await evaluate('JSON.parse(localStorage.getItem("clx-terminal-map-positions"))["root-b"]');
  await navigate();
  assert.ok(Math.abs(await evaluate('parseFloat(document.querySelector("[data-terminal-graph-node=root-b]").style.left)') - movedPosition.x) < 0.01, 'CSS rounding preserves the saved subpixel position');
  report.cases.push('dragging a live terminal tab persists its map position after reload');
  assert.ok(await edge('child-2', 'child-1'));
  assert.equal(await evaluate('document.querySelector("[data-terminal-graph]").dataset.terminalGraph'), 'vertical');
  await context(graphNode('root-a'));
  await click('[data-terminal-context-action=close]');
  await until(() => evaluate('!document.querySelector("[data-terminal-graph-node=root-a]")'), 'parent closes');
  assert.ok(await evaluate('!!document.querySelector("[data-terminal-graph-node=child-1]")'));
  assert.ok(await edge('child-2', 'child-1'));
  assert.equal(await edge('child-1', 'root-a'), false);
  report.cases.push('reload retains links and direction; closing a parent preserves descendant sessions');

  const catalog = JSON.parse(await fs.readFile('src/i18n/messages.json', 'utf8'));
  for (const [index, language] of ['en', 'vi', 'ko'].entries()) {
    await evaluate(`sessionStorage.setItem('links-locale',${JSON.stringify(language)})`);
    await navigate();
    assert.equal(await evaluate('document.documentElement.lang'), language);
    assert.ok((await evaluate('document.querySelector("[data-terminal-graph]").textContent')).includes(catalog['Live terminal map'][index]));
    await context(graphNode('child-1'));
    assert.equal(await evaluate('document.querySelector("[data-terminal-context-action=vscode]").textContent.trim()'), catalog['Open in VS Code'][index]);
    await browser.screenshot(path.join(directory, `menu-${language}.png`));
    await evaluate('document.body.click()');
  }
  report.cases.push('en/vi/ko graph and context actions rendered with localized copy');
  await call('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  await context(graphNode('child-1'));
  assert.ok(await evaluate('(()=>{const r=document.querySelector("[data-context-menu-source]").getBoundingClientRect();return r.right<=innerWidth&&r.bottom<=innerHeight&&r.top>=0})()'));
  await browser.screenshot(path.join(directory, 'compact-ko.png'));
  await evaluate('document.body.click();localStorage.setItem("ai-cli-sidebar-visible-tabs",JSON.stringify(["cli-manager","agent-sessions","ai-chat","web","dashboard","quickapps","buzz","game","apiclient"]))');
  await navigate();
  await call('Emulation.setDeviceMetricsOverride', { width: 1024, height: 500, deviceScaleFactor: 1, mobile: false });
  assert.ok(await evaluate('(()=>{const n=document.querySelector("[data-sidebar-settings]"),r=n.getBoundingClientRect();return n.closest("[data-sidebar-pinned]")&&r.bottom<=innerHeight&&r.top>=0})()'));
  await click('[data-terminal-map-maximize]');
  assert.ok(await evaluate('(()=>{const n=document.querySelector("[data-sidebar-settings]"),r=n.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2).closest("[data-sidebar-settings]")===n})()'));
  await click('[data-sidebar-settings]');
  await until(() => evaluate('!!document.querySelector("#interface-language")'), 'pinned Settings usable from expanded map');
  await browser.screenshot(path.join(directory, 'settings-pinned-short-ko.png'));
  report.cases.push('Settings survives hidden preferences, stays at the bottom of overflowing navigation, and remains usable over the expanded map');
  await evaluate('localStorage.setItem("ai-cli-theme","light")');
  await navigate();
  assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-terminal-map-drag-handle] [title]")).color'), 'rgb(241, 245, 249)');
  await browser.screenshot(path.join(directory, 'live-map-light-ko.png'));
  report.cases.push('dark live terminal cards keep readable titles and controls inside the light application theme');
  report.cases.push('context menu stays inside the compact 1024x768 viewport');
  assert.deepEqual(browser.exceptions, []);
  report.exceptions = browser.exceptions;
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} catch (error) {
  report.error = error.stack;
  if (browser) {
    try { report.page = await browser.evaluate('({body:document.body.innerText.slice(-6000),creates:window.__linkCreates,dialogs:window.__linkDialogs,inputs:__languageSmokeCalls.filter(c=>c.command==="send_cli_input").map(c=>c.args.request)})'); await browser.screenshot(path.join(directory, 'failure.png')); } catch {}
  }
  await fs.writeFile(path.join(directory, 'failure.json'), JSON.stringify(report, null, 2));
  throw error;
} finally {
  browser?.close();
  for (const child of processes.reverse()) child.kill();
}

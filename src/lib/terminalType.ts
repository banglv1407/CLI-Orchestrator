import type { SessionInfo } from '../types';

export type TerminalTypeId = 'ssh' | 'powershell' | 'cmd' | 'bash' | 'codex' | 'claude' | 'gemini' | 'hermes' | 'opencode' | 'aider' | 'shell' | 'custom';
export interface TerminalType { id: TerminalTypeId | `custom:${string}`; label: string; color: string; glyph: string }
const TYPES: Record<Exclude<TerminalTypeId, 'custom'>, TerminalType> = {
  ssh: { id: 'ssh', label: 'SSH', color: '#c4b5fd', glyph: '↗' },
  powershell: { id: 'powershell', label: 'PowerShell', color: '#60a5fa', glyph: '>_' },
  cmd: { id: 'cmd', label: 'CMD', color: '#94a3b8', glyph: '>_' },
  bash: { id: 'bash', label: 'Bash', color: '#86efac', glyph: '$' },
  codex: { id: 'codex', label: 'Codex', color: '#5eead4', glyph: '✳' },
  claude: { id: 'claude', label: 'Claude', color: '#fdba74', glyph: '✳' },
  gemini: { id: 'gemini', label: 'Gemini', color: '#93c5fd', glyph: '✦' },
  hermes: { id: 'hermes', label: 'Hermes', color: '#f9a8d4', glyph: '◆' },
  opencode: { id: 'opencode', label: 'OpenCode', color: '#a5b4fc', glyph: '>_' },
  aider: { id: 'aider', label: 'Aider', color: '#bef264', glyph: '+' },
  shell: { id: 'shell', label: 'Shell', color: '#67e8f9', glyph: '>_' },
};

export function terminalType(session: SessionInfo, liveTitle = '', liveAgent = ''): TerminalType {
  if (session.cliName.startsWith('SSH: ')) return TYPES.ssh;
  const agent = `${liveAgent} ${session.agent ?? ''} ${session.cliName}`.toLowerCase();
  for (const id of ['codex', 'claude', 'gemini', 'hermes', 'opencode', 'aider'] as const) {
    if (new RegExp(`\\b${id}\\b`).test(agent) || (id === 'hermes' && /^hm$/i.test(session.cliName))) return TYPES[id];
  }
  const shell = `${session.cliName} ${liveTitle}`.toLowerCase();
  if (/powershell|\bpwsh(?:\.exe)?\b/.test(shell)) return TYPES.powershell;
  if (/\bcmd(?:\.exe)?\b|command prompt/.test(shell)) return TYPES.cmd;
  if (/\b(?:bash|zsh|wsl|sh)(?:\.exe)?\b/.test(shell)) return TYPES.bash;
  if (session.cliName === 'Quick - shell') return TYPES.shell;
  return { id: `custom:${session.cliName.toLowerCase()}`, label: session.cliName, color: '#67e8f9', glyph: '>_' };
}

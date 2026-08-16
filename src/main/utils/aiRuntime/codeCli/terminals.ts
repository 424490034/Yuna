// info 终端列表与可用性探测（三平台，5 分钟缓存）

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { TerminalApp, type TerminalConfig, type TerminalInfo } from '../../../../shared/types/codeCli';

// info Windows 终端（按优先顺序）
export const WINDOWS_TERMINALS: TerminalConfig[] = [
  { id: TerminalApp.CMD, name: 'Command Prompt' },
  { id: TerminalApp.POWERSHELL, name: 'PowerShell' },
  { id: TerminalApp.WINDOWS_TERMINAL, name: 'Windows Terminal' },
  { id: TerminalApp.WSL, name: 'WSL' },
  { id: TerminalApp.ALACRITTY, name: 'Alacritty' },
  { id: TerminalApp.WEZTERM, name: 'WezTerm' },
];

// info macOS 终端（bundleId 用于 osascript 探测）
export const MACOS_TERMINALS: TerminalConfig[] = [
  { id: TerminalApp.SYSTEM_DEFAULT, name: 'Terminal', bundleId: 'com.apple.Terminal' },
  { id: TerminalApp.ITERM2, name: 'iTerm2', bundleId: 'com.googlecode.iterm2' },
  { id: TerminalApp.KITTY, name: 'kitty', bundleId: 'net.kovidgoyal.kitty' },
  { id: TerminalApp.ALACRITTY, name: 'Alacritty', bundleId: 'org.alacritty' },
  { id: TerminalApp.WEZTERM, name: 'WezTerm', bundleId: 'com.github.wez.wezterm' },
  { id: TerminalApp.GHOSTTY, name: 'Ghostty', bundleId: 'com.mitchellh.ghostty' },
  { id: TerminalApp.TABBY, name: 'Tabby', bundleId: 'org.tabby' },
];

// info Linux 终端（探测二进制可用性）
export const LINUX_TERMINALS: TerminalConfig[] = [
  { id: 'xdg-terminal-exec', name: 'xdg-terminal-exec' },
  { id: 'gnome-terminal', name: 'GNOME Terminal' },
  { id: 'konsole', name: 'Konsole' },
  { id: 'deepin-terminal', name: 'Deepin Terminal' },
  { id: 'x-terminal-emulator', name: 'X Terminal Emulator' },
  { id: 'xterm', name: 'XTerm' },
  { id: 'alacritty', name: 'Alacritty' },
];

const TERMINALS_CACHE_DURATION = 5 * 60 * 1000;
const TERMINAL_PROBE_TIMEOUT = 5_000;

const execFileAsync = promisify(execFile);

interface TerminalsCache {
  terminals: TerminalInfo[]
  timestamp: number
}

let terminalsCache: TerminalsCache | null = null;

/** Windows 探测：CMD 恒可用，PowerShell 探测 powershell/pwsh，其余执行 --version/--status */
async function checkWindowsTerminal(terminal: TerminalConfig): Promise<boolean> {
  switch (terminal.id) {
    case TerminalApp.CMD:
      return true;
    case TerminalApp.POWERSHELL:
      for (const cmd of ['powershell', 'pwsh']) {
        try {
          await execFileAsync(cmd, ['-Command', 'Get-Host'], { timeout: TERMINAL_PROBE_TIMEOUT });
          return true;
        } catch {
          // 尝试下一个
        }
      }
      return false;
    case TerminalApp.WINDOWS_TERMINAL:
      try {
        await execFileAsync('where', ['wt'], { timeout: TERMINAL_PROBE_TIMEOUT });
        return true;
      } catch {
        return false;
      }
    case TerminalApp.WSL:
      try {
        await execFileAsync('wsl', ['--status'], { timeout: TERMINAL_PROBE_TIMEOUT });
        return true;
      } catch {
        return false;
      }
    default:
      try {
        await execFileAsync(terminal.id, ['--version'], { timeout: TERMINAL_PROBE_TIMEOUT });
        return true;
      } catch {
        return false;
      }
  }
}

/** macOS 探测：系统终端恒可用，其余按 bundleId 查已安装应用 */
async function checkMacTerminal(terminal: TerminalConfig): Promise<boolean> {
  if (terminal.id === TerminalApp.SYSTEM_DEFAULT) return true;
  if (!terminal.bundleId) return false;
  try {
    const { stdout } = await execFileAsync(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', `Application('System Events').applicationProcesses.whose({bundleIdentifier:'${terminal.bundleId}'}).count()`],
      { timeout: TERMINAL_PROBE_TIMEOUT }
    );
    return stdout.trim() !== '0';
  } catch {
    return false;
  }
}

/** Linux 探测：which 检查二进制 */
async function checkLinuxTerminal(terminal: TerminalConfig): Promise<boolean> {
  try {
    await execFileAsync('which', [terminal.id], { timeout: TERMINAL_PROBE_TIMEOUT });
    return true;
  } catch {
    return false;
  }
}

/** 清空终端缓存（供测试与终端环境变化后主动刷新） */
export function resetTerminalsCache(): void {
  terminalsCache = null;
}

/**
 * 获取当前平台可用终端列表（结果缓存 5 分钟）
 * 探测全部失败时回退上次缓存，避免列表闪断
 */
export async function getAvailableTerminals(): Promise<TerminalInfo[]> {
  const now = Date.now();
  if (terminalsCache && now - terminalsCache.timestamp < TERMINALS_CACHE_DURATION) {
    return terminalsCache.terminals;
  }
  const platform = process.platform;
  const candidates = platform === 'win32' ? WINDOWS_TERMINALS : platform === 'darwin' ? MACOS_TERMINALS : LINUX_TERMINALS;
  const check =
    platform === 'win32' ? checkWindowsTerminal : platform === 'darwin' ? checkMacTerminal : checkLinuxTerminal;

  const results = await Promise.allSettled(
    candidates.map((terminal) => check(terminal).then((ok) => ({ terminal, ok })))
  );

  const available: TerminalInfo[] = [];
  let hasFailure = false;
  results.forEach((result) => {
    if (result.status === 'fulfilled') {
      if (result.value.ok) available.push({ id: result.value.terminal.id, name: result.value.terminal.name });
    } else {
      hasFailure = true;
    }
  });

  if (hasFailure && terminalsCache) {
    return terminalsCache.terminals;
  }
  terminalsCache = { terminals: available, timestamp: now };
  return available;
}

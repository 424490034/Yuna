// info 内置终端提供方规格：按平台声明可执行候选与无 Shell 拼接的参数构造

import type { TerminalProviderSpec } from './terminalLaunchTypes'

/** tmux 复用会话名 */
const TMUX_SESSION_NAME = 'yuan'

/** 内置终端提供方规格（按自动选择优先级排序） */
export const BUILTIN_TERMINAL_PROVIDER_SPECS: readonly TerminalProviderSpec[] = [
  {
    id: 'wt',
    platforms: ['win32'],
    executables: ['wt'],
    buildArgs: (cwd: string) => ['-d', cwd],
  },
  {
    id: 'powershell',
    platforms: ['win32'],
    executables: ['powershell', 'pwsh'],
    buildArgs: () => ['-NoLogo', '-NoProfile', '-NoExit'],
  },
  {
    id: 'cmd',
    platforms: ['win32'],
    executables: ['cmd'],
    buildArgs: () => ['/Q', '/K'],
  },
  {
    id: 'bash',
    platforms: ['posix'],
    executables: ['bash'],
    buildArgs: () => ['-i'],
  },
  {
    id: 'zsh',
    platforms: ['posix'],
    executables: ['zsh'],
    buildArgs: () => ['-i'],
  },
  {
    id: 'sh',
    platforms: ['posix'],
    executables: ['sh'],
    buildArgs: () => ['-i'],
  },
  {
    id: 'tmux',
    platforms: ['posix'],
    executables: ['tmux'],
    buildArgs: (cwd: string) => [
      'new-session',
      '-A',
      '-s',
      TMUX_SESSION_NAME,
      '-c',
      cwd,
    ],
  },
]

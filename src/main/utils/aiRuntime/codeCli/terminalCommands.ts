// info 三平台终端启动命令拼装（env 前缀 / bat 启动 / macOS AppleScript / Linux 终端）

import { posixQuote, escapeBatchText } from './shellQuote';
import { TerminalApp } from '../../../../shared/types/codeCli';

/** 生成环境变量注入命令块（win32 用 set，POSIX 用 export） */
// info clearAmbientMise：仅托管安装的 POSIX 终端生效，先清空用户 shell 重新导出的 ambient MISE_*，
// info 再 export 注入值，防止用户自己的 mise 配置干扰平台隔离安装目录
export function buildEnvPrefix(
  env: Record<string, string>,
  isWindows: boolean,
  clearAmbientMise = false,
): string {
  if (isWindows) {
    const lines = Object.entries(env).map(([key, value]) => `set "${key}=${escapeBatchText(value)}"`);
    return `${lines.join('\r\n')}\r\n`;
  }
  const lines = Object.entries(env).map(([key, value]) => `export ${key}=${posixQuote(value)}`);
  const clearBlock = clearAmbientMise
    ? 'for _yuan_mise_key in $(env | sed -n \'s/^\\(MISE_[A-Za-z0-9_]*\\)=.*/\\1/p\'); do unset "$_yuan_mise_key"; done'
    : '';
  return `${[clearBlock, lines.join('\n')].filter(Boolean).join('\n')}\n`;
}

/** antigravity 启动附加参数（--gemini_dir 隔离数据目录 + --model，model 已通过 isShellSafeModelId 校验） */
// info v1.1.22 实测：agy 不支持 --skip_update_check（unknown flag 直接退出），仅 --gemini_dir（隐藏 flag）+ --model
export function buildAntigravityParams(modelId?: string, geminiDir?: string): string[] {
  const params: string[] = [];
  if (geminiDir) params.push(`--gemini_dir=${geminiDir}`);
  if (modelId) params.push('--model', modelId);
  return params;
}

// info 转义 bash 双引号上下文内的字符串（反斜杠/双引号/美元符/反引号）
// info Windows 路径含反斜杠，若不经转义会被 bash 双引号规则部分改写；$ 与反引号可被命令替换注入
function escapeBashDoubleQuote(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/`/g, '\\`');
}

/** 解析终端命令（win32，bat 文件方式启动） */
export function getWindowsTerminalCommand(
  terminal: string,
  batPath: string,
  directory: string
): { command: string; args: string[] } {
  switch (terminal) {
    case TerminalApp.POWERSHELL:
      return { command: 'powershell.exe', args: ['-NoExit', '-ExecutionPolicy', 'Bypass', '-File', batPath] };
    case TerminalApp.WINDOWS_TERMINAL:
      return { command: 'wt.exe', args: ['-d', directory, 'cmd.exe', '/k', batPath] };
    case TerminalApp.WSL:
      // info WSL 内经 cmd.exe interop 执行 Windows bat（bash 无法直接执行 .bat），执行后停留等待退出
      // info P2-3: bat 路径处于 bash 双引号内，需转义反斜杠/引号/美元符/反引号，防止路径被改写或注入
      return {
        command: 'wsl.exe',
        args: ['--cd', directory, '--', 'bash', '-lc', `cmd.exe /c "${escapeBashDoubleQuote(batPath)}" ; read -p 'Press Enter to exit'`],
      };
    case TerminalApp.ALACRITTY:
      return { command: 'alacritty.exe', args: ['-e', 'cmd.exe', '/k', batPath] };
    case TerminalApp.WEZTERM:
      return { command: 'wezterm.exe', args: ['start', '--', 'cmd.exe', '/k', batPath] };
    default:
      return { command: 'cmd.exe', args: ['/k', batPath] };
  }
}

/** macOS AppleScript 字符串字面量三层转义（反斜杠/双引号/单引号，兼容 sh -c 包裹 osascript -e） */
function escapeAppleScriptLiteral(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/'/g, `'\\''`);
}

/** 内联脚本多行 env 声明转单行（export A=x\n → export A=x && ...），供 AppleScript write text 单行场景 */
function inlineEnvScript(envPrefix: string): string {
  const trimmed = envPrefix.trim();
  if (!trimmed) return '';
  return trimmed.split('\n').filter(Boolean).join(' && ');
}

/** 解析终端命令（macOS，完整命令内联脚本执行） */
export function getMacTerminalCommand(
  terminal: string,
  directory: string,
  command: string,
  envPrefix: string
): { command: string; args: string[] } {
  // info 多行版本供 zsh -lc 等内联执行；单行版本供 AppleScript write text / 剪贴板场景
  const script = `${envPrefix}cd ${posixQuote(directory)} && ${command}`;
  const envInline = inlineEnvScript(envPrefix);
  const scriptInline = `${envInline ? `${envInline} && ` : ''}cd ${posixQuote(directory)} && ${command}`;
  switch (terminal) {
    case TerminalApp.ITERM2:
      // info iTerm2：open 唤醒后 osascript 等待进程并新建窗口/tab，write text 执行脚本
      return {
        command: '/bin/sh',
        args: [
          '-c',
          `open -na iTerm && sleep 0.8 && osascript -e 'on waitUntilRunning()\n  repeat 50 times\n    tell application "System Events"\n      if (exists process "iTerm2") then exit repeat\n    end tell\n    delay 0.1\n  end repeat\nend waitUntilRunning\n\nwaitUntilRunning()\n\ntell application "iTerm2"\n  if (count of windows) = 0 then\n    create window with default profile\n    delay 0.3\n  else\n    tell current window\n      create tab with default profile\n    end tell\n    delay 0.3\n  end if\n  tell current session of current window to write text "${escapeAppleScriptLiteral(scriptInline)}"\n  activate\nend tell'`,
        ],
      };
    case TerminalApp.KITTY:
      return { command: 'kitty', args: ['-d', directory, 'zsh', '-lc', script] };
    case TerminalApp.ALACRITTY:
      return { command: 'alacritty', args: ['-d', directory, '-e', 'zsh', '-lc', script] };
    case TerminalApp.WEZTERM:
      return { command: 'wezterm', args: ['start', '--cwd', directory, '--', 'zsh', '-lc', script] };
    case TerminalApp.GHOSTTY:
      return { command: 'ghostty', args: ['-d', directory, '-e', 'zsh', '-lc', script] };
    case TerminalApp.TABBY:
      // info Tabby 无命令式启动参数，改用 tabby run 直接执行脚本（--working-dir 指定工作目录）
      return { command: 'tabby', args: ['run', '--working-dir', directory, '--', 'zsh', '-lc', script] };
    case TerminalApp.SYSTEM_DEFAULT:
    default:
      // info macOS 默认 Terminal：open 唤醒后 osascript do script 在活动窗口执行脚本
      return {
        command: '/bin/sh',
        args: [
          '-c',
          `open -na Terminal && sleep 0.5 && osascript -e 'tell application "Terminal" to activate' -e 'tell application "Terminal" to do script "${escapeAppleScriptLiteral(scriptInline)}" in front window'`,
        ],
      };
  }
}

/** 解析终端命令（Linux，bash -lc 执行脚本） */
export function getLinuxTerminalCommand(
  terminal: string,
  directory: string,
  script: string
): { command: string; args: string[] } {
  const cmd = `cd ${posixQuote(directory)} && ${script}`;
  switch (terminal) {
    case 'gnome-terminal':
      return { command: 'gnome-terminal', args: ['--', 'bash', '-lc', cmd] };
    case 'konsole':
      return { command: 'konsole', args: ['-e', 'bash', '-lc', cmd] };
    case 'deepin-terminal':
      return { command: 'deepin-terminal', args: ['-e', 'bash', '-lc', cmd] };
    case 'x-terminal-emulator':
      return { command: 'x-terminal-emulator', args: ['-e', 'bash', '-lc', cmd] };
    case 'xterm':
      return { command: 'xterm', args: ['-e', 'bash', '-lc', cmd] };
    case 'alacritty':
      return { command: 'alacritty', args: ['-e', 'bash', '-lc', cmd] };
    default:
      return { command: 'xdg-terminal-exec', args: ['bash', '-lc', cmd] };
  }
}

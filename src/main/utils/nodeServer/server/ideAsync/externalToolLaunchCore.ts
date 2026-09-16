import { spawn } from 'node:child_process';

/** 外部编辑器工具 → CLI 命令候选（取首个 PATH 内可用的命令；trae 走独立 exe 检测分支） */
export const EDITOR_CLI_CANDIDATES: Record<string, string[]> = {
  vscode: ['code'],
  cursor: ['cursor'],
  antigravity: ['antigravity'],
};

/**
 * Windows shell 模式下为含空格/引号的值包裹引号
 * cmd /d /s /c 会在首个空格处截断命令，含空格的命令（如 "...\Trae CN\Trae CN.exe"）
 * 必须整体加引号，否则启动失败
 */
function quoteForCmdIfNeeded(value: string): string {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '')}"` : value;
}

/** 检测命令在 PATH 内是否可用（Windows 用 where，POSIX 用 which） */
export function commandExists(command: string): Promise<boolean> {
  return new Promise((resolve) => {
    const checker = process.platform === 'win32' ? 'where' : 'which';
    const child = spawn(checker, [command], {
      windowsHide: true,
      shell: process.platform === 'win32',
    });
    child.on('close', (code) => resolve(code === 0));
    child.on('error', () => resolve(false));
  });
}

/**
 * 以分离进程启动外部命令，返回是否成功启动（不再静默假成功）
 * - Windows 经 shell 启动：命令与含空格参数均加引号，防止 cmd 分词截断
 * - POSIX 直传 argv：无需引号转义
 * - 监听 error 事件，避免未处理的 error 导致主进程崩溃
 */
export function spawnDetached(command: string, args: string[], cwd: string): Promise<boolean> {
  const useShell = process.platform === 'win32';
  const safeCommand = useShell ? quoteForCmdIfNeeded(command) : command;
  const safeArgs = useShell ? args.map(quoteForCmdIfNeeded) : args;
  return new Promise((resolve) => {
    const child = spawn(safeCommand, safeArgs, {
      cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      shell: useShell,
    });
    child.once('error', () => resolve(false));
    child.once('spawn', () => {
      child.unref();
      resolve(true);
    });
  });
}

/** 在外部终端打开工作区目录（Windows: wt→PowerShell 回退；macOS/Linux 按平台候选） */
export async function launchExternalTerminal(root: string): Promise<boolean> {
  if (process.platform === 'win32') {
    if (await commandExists('wt')) {
      return await spawnDetached('wt', ['-d', root], root);
    }
    return await spawnDetached(
      'powershell.exe',
      ['-NoExit', '-Command', `Set-Location -LiteralPath '${root.replace(/'/g, "''")}'`],
      root,
    );
  }
  if (process.platform === 'darwin') {
    return await spawnDetached('open', ['-a', 'Terminal', root], root);
  }
  const candidates: Array<{ command: string; args: string[] }> = [
    { command: 'x-terminal-emulator', args: ['--working-directory', root] },
    { command: 'gnome-terminal', args: [`--working-directory=${root}`] },
    { command: 'konsole', args: ['--workdir', root] },
    { command: 'xfce4-terminal', args: ['--working-directory', root] },
  ];
  for (const candidate of candidates) {
    if (await commandExists(candidate.command)) {
      return await spawnDetached(candidate.command, candidate.args, root);
    }
  }
  return false;
}

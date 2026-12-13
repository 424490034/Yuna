/**
 * ptyTerminalShellPath — 发送给 shell 的路径转义/引用（VS Code 1:1 移植）。
 *
 * 上游参考：
 * - workbench/contrib/terminal/common/terminalEnvironment.ts `preparePathForShell`
 * - platform/terminal/common/terminalEnvironment.ts `escapeNonWindowsPath` / `collapseTildePath`
 *
 * 与上游的差异（数据源缺失，行为保持等价）：
 * - WSL 路径换算（backend.getWslPath）在渲染层不可用：按上游 `|| originalPath` 兜底直通；
 * - PowerShell / GitBash / WSL 判定改为按会话 shell 名（sessionInfo.session.shell）近似，
 *   上游按 shellLaunchConfig.executable basename + title 判定，语义一致。
 */

/** 渲染层平台标识（与 documentElement data-platform 对应） */
export type TerminalShellPlatform = 'windows' | 'mac' | 'linux' | 'unknown';

/** 从元素平台标识解析（缺省 unknown） */
export function resolveTerminalShellPlatform(rendererPlatform: string | null | undefined): TerminalShellPlatform {
  if (rendererPlatform === 'windows' || rendererPlatform === 'darwin' || rendererPlatform === 'linux') {
    return rendererPlatform === 'darwin' ? 'mac' : rendererPlatform;
  }
  return 'unknown';
}

/**
 * 激进转义非 Windows 路径（上游 escapeNonWindowsPath 1:1）：
 * 反斜杠双写 + 剔除可注入字符后单引号包裹，防 `/foo/file$(echo evil)` 类注入。
 */
export function escapeNonWindowsPath(path: string): string {
  let newPath = path;
  if (newPath.includes('\\')) {
    newPath = newPath.replace(/\\/g, '\\\\');
  }
  const bannedChars = /[`$|&>~#!^*;<"']/g;
  newPath = newPath.replace(bannedChars, '');
  return `'${newPath}'`;
}

/** shell 名是否为 PowerShell（上游按 executable basename / title 判定的 shell 名等价分支） */
function isPowerShellShell(shell: string | undefined): boolean {
  if (!shell) {
    return false;
  }
  const base = shell.toLowerCase().replace(/\.exe$/, '');
  return base === 'pwsh' || base === 'powershell' || base.endsWith('\\pwsh') || base.endsWith('\\powershell');
}

/** shell 名是否为 Git Bash（上游 WindowsShellType.GitBash 分支的 shell 名等价分支） */
function isGitBashShell(shell: string | undefined): boolean {
  if (!shell) {
    return false;
  }
  const lower = shell.toLowerCase();
  return lower.includes('git') && lower.includes('bash');
}

/** shell 名是否为 WSL（上游 lowerExecutable.includes('wsl') 分支的 shell 名等价分支） */
function isWslShell(shell: string | undefined): boolean {
  if (!shell) {
    return false;
  }
  const lower = shell.toLowerCase();
  return lower.includes('wsl') || (lower.includes('bash.exe') && !lower.includes('git'));
}

/**
 * 把路径转义为可直接发给 shell 的形态（上游 preparePathForShell 1:1 移植）：
 * Windows 分支按 shell 名分流 GitBash / WSL / 带空格双引号；PowerShell 用 `& 'path'` 调用符；
 * 非 Windows 一律 escapeNonWindowsPath。
 */
export function preparePathForShell(
  originalPath: string,
  opts: { platform: TerminalShellPlatform; shell?: string },
): string {
  const { platform, shell } = opts;
  const hasSpace = originalPath.includes(' ');
  const hasParens = originalPath.includes('(') || originalPath.includes(')');

  const isPowerShell = isPowerShellShell(shell);

  if (platform === 'windows') {
    // PowerShell：含空格或单引号时用 `& 'path'`（内部单引号双写）；含括号时同样用调用符
    if (isPowerShell && (hasSpace || originalPath.includes("'"))) {
      return `& '${originalPath.replace(/'/g, "''")}'`;
    }
    if (hasParens && isPowerShell) {
      return `& '${originalPath}'`;
    }
    // Git Bash：反斜杠转斜杠后按 POSIX 转义（上游 GitBash 分支）
    if (isGitBashShell(shell)) {
      return escapeNonWindowsPath(originalPath.replace(/\\/g, '/'));
    }
    // WSL：路径换算后端不可用，按上游 `|| originalPath` 兜底直通
    if (isWslShell(shell)) {
      return originalPath;
    }
    // 其余（cmd 等）：带空格双引号包裹
    if (hasSpace) {
      return `"${originalPath}"`;
    }
    return originalPath;
  }

  // 非 Windows（含 unknown 平台）：POSIX 激进转义
  return escapeNonWindowsPath(originalPath);
}

/**
 * 用户主目录折叠为 `~`（上游 collapseTildePath 1:1）：供最近命令/目录的描述展示缩短。
 * userHome 缺失时原样返回。
 */
export function collapseTildePath(
  path: string | undefined,
  userHome: string | undefined,
  separator: string,
): string {
  if (!path) {
    return '';
  }
  if (!userHome) {
    return path;
  }
  // 去掉主目录尾部分隔符
  if (userHome.match(/[/\\]$/)) {
    userHome = userHome.slice(0, userHome.length - 1);
  }
  const normalizedPath = path.replace(/\\/g, '/').toLowerCase();
  const normalizedUserHome = userHome.replace(/\\/g, '/').toLowerCase();
  if (!normalizedPath.includes(normalizedUserHome)) {
    return path;
  }
  return `~${separator}${path.slice(userHome.length + 1)}`;
}

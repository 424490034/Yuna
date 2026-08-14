/**
 * OpenClaw CLI utilities — cross-platform auto-install
 * 支持 dev 和 packaged 模式，通过 ~/.openclaw/bin/ shim 实现
 * Windows PATH 更新统一使用 update-user-path.ps1 脚本（包含 WM_SETTINGCHANGE 广播）
 */
import { app } from 'electron';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { spawn, type ForkOptions } from 'node:child_process';
import { homedir } from 'node:os';
import { delimiter, join, dirname } from 'node:path';
import { getOpenClawDir, getOpenClawEntryPath } from './paths';
import { logger } from './logger';
import { UPDATE_USER_PATH_SCRIPT_PATH } from '../../../config/config';

// ── Quoting helpers ──────────────────────────────────────────────────────────

/* 转义双引号内的特殊字符 */
function escapeForDoubleQuotes(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/* POSIX 风格引号包裹 */
function quoteForPosix(value: string): string {
  return `"${escapeForDoubleQuotes(value)}"`;
}

/* PowerShell 风格引号包裹 */
function quoteForPowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/* 获取打包模式下 Windows Node.exe 路径 */
function getPackagedWindowsNodePath(): string | null {
  if (!app.isPackaged || process.platform !== 'win32') return null;
  const nodePath = join(process.resourcesPath, 'bin', 'node.exe');
  return existsSync(nodePath) ? nodePath : null;
}

/**
 * 内置 Node 完整路径（dev 与打包双模式）。
 * - 打包：resourcesPath/bin/node[.exe]
 * - 开发：appPath/resources/bin/<platform>-<arch>/node[.exe]
 * 内置 node 版本固定且满足 openclaw 运行时门槛，优先于系统 node。
 */
function getBundledNodePath(): string | null {
  const binName = process.platform === 'win32' ? 'node.exe' : 'node';
  const nodePath = app.isPackaged
    ? join(process.resourcesPath, 'bin', binName)
    : join(
        app.getAppPath(),
        'resources',
        'bin',
        `${process.platform}-${process.arch}`,
        binName,
      );
  return existsSync(nodePath) ? nodePath : null;
}

// ── CLI command string (for display / copy) ──────────────────────────────────

/* 获取 OpenClaw CLI 命令字符串（用于展示或复制） */
export function getOpenClawCliCommand(): string {
  const shimDir = getShimDir();
  const platform = process.platform;

  /* 优先检查 shim 是否已安装 */
  const shimBinName = platform === 'win32' ? 'openclaw.cmd' : 'openclaw';
  const shimPath = join(shimDir, shimBinName);
  if (existsSync(shimPath)) {
    if (platform === 'win32') {
      return `& ${quoteForPowerShell(shimPath)}`;
    }
    return quoteForPosix(shimPath);
  }

  if (app.isPackaged && platform === 'win32') {
    const cliDir = join(process.resourcesPath, 'cli');
    const cmdPath = join(cliDir, 'openclaw.cmd');
    if (existsSync(cmdPath)) {
      return `& ${quoteForPowerShell(cmdPath)}`;
    }

    const bundledNode = getPackagedWindowsNodePath();
    if (bundledNode) {
      return `& ${quoteForPowerShell(bundledNode)} ${quoteForPowerShell(getOpenClawEntryPath())}`;
    }

    const execPath = process.execPath;
    const entryPath = getOpenClawEntryPath();
    return `$env:ELECTRON_RUN_AS_NODE=1; & ${quoteForPowerShell(execPath)} ${quoteForPowerShell(entryPath)}`;
  }

  /* macOS/Linux 检查 ~/.local/bin/openclaw */
  if (platform === 'darwin' || platform === 'linux') {
    const localBinPath = join(homedir(), '.local', 'bin', 'openclaw');
    if (existsSync(localBinPath)) {
      return quoteForPosix(localBinPath);
    }
  }

  /* Linux 检查 /usr/local/bin/openclaw */
  if (platform === 'linux') {
    if (existsSync('/usr/local/bin/openclaw')) {
      return '/usr/local/bin/openclaw';
    }
  }

  /* 开发模式：使用 node_modules/.bin 下的 openclaw */
  if (!app.isPackaged) {
    const openclawDir = getOpenClawDir();
    const nodeModulesDir = dirname(openclawDir);
    const binName = platform === 'win32' ? 'openclaw.cmd' : 'openclaw';
    const binPath = join(nodeModulesDir, '.bin', binName);

    if (existsSync(binPath)) {
      if (platform === 'win32') {
        return `& ${quoteForPowerShell(binPath)}`;
      }
      return quoteForPosix(binPath);
    }
  }

  /* 打包模式：使用 resources/cli 下的 openclaw */
  if (app.isPackaged) {
    if (platform === 'win32') {
      const cliDir = join(process.resourcesPath, 'cli');
      const cmdPath = join(cliDir, 'openclaw.cmd');
      if (existsSync(cmdPath)) {
        return `& ${quoteForPowerShell(cmdPath)}`;
      }

      const bundledNode = getPackagedWindowsNodePath();
      if (bundledNode) {
        return `& ${quoteForPowerShell(bundledNode)} ${quoteForPowerShell(getOpenClawEntryPath())}`;
      }
    }

    const execPath = process.execPath;
    const entryPath = getOpenClawEntryPath();
    if (platform === 'win32') {
      return `$env:ELECTRON_RUN_AS_NODE=1; & ${quoteForPowerShell(execPath)} ${quoteForPowerShell(entryPath)}`;
    }
    return `ELECTRON_RUN_AS_NODE=1 ${quoteForPosix(execPath)} ${quoteForPosix(entryPath)}`;
  }

  /* 兜底：使用 node 直接执行入口文件 */
  const entryPath = getOpenClawEntryPath();
  if (platform === 'win32') {
    return `node ${quoteForPowerShell(entryPath)}`;
  }

  return `node ${quoteForPosix(entryPath)}`;
}

// ── Embedded spawn/fork spec ────────────────────────────────────────────────

export type OpenClawCliSpawnSpec = {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
  shell?: boolean;
};

/**
 * 解析「执行 OpenClaw CLI」的 spawn 规格（参考 ClawX openclaw-cli.ts）。
 * 优先级：
 *  ① 内置 node（resources/bin，版本固定且满足 openclaw 门槛）
 *  ② Electron 运行时（ELECTRON_RUN_AS_NODE=1，Electron 自带 Node 满足门槛）
 *  ③ 系统 node（兜底）
 */
export function getOpenClawCliSpawnSpec(): OpenClawCliSpawnSpec {
  const entryPath = getOpenClawEntryPath();

  const bundledNode = getBundledNodePath();
  if (bundledNode) {
    return { command: bundledNode, args: [entryPath] };
  }

  if (process.versions?.electron) {
    return {
      command: process.execPath,
      args: [entryPath],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    };
  }

  return { command: 'node', args: [entryPath] };
}

type OpenClawEmbeddedForkOptions = ForkOptions & { windowsHide?: boolean };

export type OpenClawEmbeddedForkSpec = {
  modulePath: string;
  args: string[];
  options: OpenClawEmbeddedForkOptions;
};

function fileExists(path: string): boolean {
  return existsSync(path);
}

function getExecutableFromPath(command: string): string | null {
  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, command);
    if (fileExists(candidate)) return candidate;
  }
  return null;
}

function getDevNodeExecPath(): string | null {
  const nodeCommand = process.platform === 'win32' ? 'node.exe' : 'node';
  return getExecutableFromPath(nodeCommand);
}

/**
 * 解析嵌入式启动 OpenClaw 时使用的可执行文件路径。
 *
 * - 开发模式：从 PATH 解析独立的 node 可执行文件；纯 Node 环境回退到 process.execPath。
 * - 打包模式 + Windows：优先使用打包的 node.exe。
 * - 打包模式 + macOS：使用 ClawX Helper（ELECTRON_RUN_AS_NODE=1）。
 * - 其他：回退到当前进程的可执行文件（Electron 需要 ELECTRON_RUN_AS_NODE=1）。
 */
function getOpenClawEmbeddedExecPath(): { execPath: string; electronRunAsNode: boolean } {
  if (!app.isPackaged) {
    const nodeExecPath = getDevNodeExecPath();
    if (nodeExecPath) return { execPath: nodeExecPath, electronRunAsNode: false };
    if (process.versions?.electron) {
      throw new Error('Node executable not found on PATH for embedded OpenClaw launch');
    }
  }

  if (app.isPackaged && process.platform === 'win32') {
    const bundledNode = getPackagedWindowsNodePath();
    if (bundledNode) return { execPath: bundledNode, electronRunAsNode: false };
  }

  if (app.isPackaged && process.platform === 'darwin') {
    const helperPath = getPackagedMacOSHelperPath();
    if (!helperPath) {
      throw new Error('Yuna Helper executable not found for embedded OpenClaw launch');
    }
    return { execPath: helperPath, electronRunAsNode: true };
  }

  return { execPath: process.execPath, electronRunAsNode: Boolean(process.versions?.electron) };
}

/**
 * 构造嵌入式启动 OpenClaw（child_process.fork）所需的参数。
 *
 * 用于 ACP 等需要在主进程内 fork 一个 OpenClaw 子会话的场景。
 * 自动设置 OPENCLAW_NO_RESPAWN / OPENCLAW_EMBEDDED_IN / OPENCLAW_EXEC_SHELL_SNAPSHOT
 * 等环境变量，并根据 execPath 决定是否启用 ELECTRON_RUN_AS_NODE。
 */
export function getOpenClawEmbeddedForkSpec(args: string[] = []): OpenClawEmbeddedForkSpec {
  const { execPath, electronRunAsNode } = getOpenClawEmbeddedExecPath();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    OPENCLAW_NO_RESPAWN: '1',
    OPENCLAW_EMBEDDED_IN: 'YunaPlatform',
    OPENCLAW_EXEC_SHELL_SNAPSHOT: '0',
  };

  if (electronRunAsNode) {
    env.ELECTRON_RUN_AS_NODE = '1';
  } else {
    delete env.ELECTRON_RUN_AS_NODE;
  }

  return {
    modulePath: getOpenClawEntryPath(),
    args,
    options: {
      cwd: getOpenClawDir(),
      env,
      execPath,
      execArgv: [],
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    },
  };
}

// ── Shim-based CLI install (方案 C) ─────────────────────────────────────────

/* shim 目录：~/.openclaw/bin */
function getShimDir(): string {
  return join(homedir(), '.openclaw', 'bin');
}

/* 获取 node 可执行文件路径（用于 shim 脚本） */
function getNodeExecPath(): string {
  if (app.isPackaged) {
    const bundledNode = getPackagedWindowsNodePath();
    if (bundledNode) return bundledNode;

    /* macOS/Linux 打包模式使用 Electron Helper */
    if (process.platform === 'darwin') {
      const appName = app.getName();
      const helperName = `${appName} Helper`;
      const helperPath = join(
        dirname(process.execPath),
        '../Frameworks',
        `${helperName}.app`,
        'Contents/MacOS',
        helperName,
      );
      if (existsSync(helperPath)) return helperPath;
    }
  }
  return process.execPath;
}

/* 创建 Windows shim 脚本 (~/.openclaw/bin/openclaw.cmd) */
function createWindowsShim(): string {
  const shimDir = getShimDir();
  const shimPath = join(shimDir, 'openclaw.cmd');
  const nodeExec = getNodeExecPath();
  const entryPath = getOpenClawEntryPath();
  mkdirSync(shimDir, { recursive: true });

  /* 记录关键路径便于排查 */
  logger.info(
    `Creating Windows shim: nodeExec=${nodeExec}, entryPath=${entryPath}`,
  );
  logger.info(
    `nodeExec exists: ${existsSync(nodeExec)}, entryPath exists: ${existsSync(entryPath)}`,
  );

  /* Windows cmd 脚本内容 */
  const content = [
    '@echo off',
    'setlocal',
    `set ELECTRON_RUN_AS_NODE=1`,
    `set OPENCLAW_NO_RESPAWN=1`,
    `set OPENCLAW_EMBEDDED_IN=YunaPlatform`,
    `set "_NODE_EXEC=${nodeExec}"`,
    `set "_ENTRY_PATH=${entryPath}"`,
    '"%_NODE_EXEC%" "%_ENTRY_PATH%" %*',
    'set _EXIT=%ERRORLEVEL%',
    'endlocal & exit /b %_EXIT%',
    '',
  ].join('\r\n');

  writeFileSync(shimPath, content, 'utf-8');
  logger.info(`Windows shim created: ${shimPath}`);
  return shimPath;
}

/* 创建 Unix shim 脚本 (~/.openclaw/bin/openclaw) */
function createUnixShim(): string {
  const shimDir = getShimDir();
  const shimPath = join(shimDir, 'openclaw');
  const nodeExec = getNodeExecPath();
  const entryPath = getOpenClawEntryPath();

  mkdirSync(shimDir, { recursive: true });

  const envLine =
    'export ELECTRON_RUN_AS_NODE=1\nexport OPENCLAW_NO_RESPAWN=1\nexport OPENCLAW_EMBEDDED_IN=YunaPlatform\n';
  const content = [
    '#!/bin/bash',
    envLine,
    `exec "${nodeExec}" "${entryPath}" "$@"`,
    '',
  ].join('\n');

  writeFileSync(shimPath, content, 'utf-8');
  chmodSync(shimPath, 0o755);
  logger.info(`Unix shim created: ${shimPath}`);
  return shimPath;
}

// ── Windows PATH management via update-user-path.ps1 ─────────────────────────

/* 获取 Windows PowerShell 路径 */
function getWindowsPowerShellPath(): string {
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  return join(
    systemRoot,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
}

/* 获取打包模式下 macOS Helper 可执行文件路径（用于以 ELECTRON_RUN_AS_NODE 方式启动 OpenClaw） */
function getPackagedMacOSHelperPath(): string | null {
  if (process.platform !== 'darwin' || !app.isPackaged) return null;
  const appName = app.getName();
  const helperName = `${appName} Helper`;
  const helperPath = join(
    dirname(process.execPath),
    '../Frameworks',
    `${helperName}.app`,
    'Contents/MacOS',
    helperName,
  );
  return existsSync(helperPath) ? helperPath : null;
}

/* 调用 update-user-path.ps1 脚本的安全封装（同步等待完成，确保 WM_SETTINGCHANGE 广播生效） */
function callUpdateUserPathScript(
  scriptPath: string,
  action: 'add' | 'remove',
  cliDir: string,
): Promise<'updated' | 'already-present'> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      getWindowsPowerShellPath(),
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-Action',
        action,
        '-CliDir',
        cliDir,
      ],
      {
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on('error', reject);

    child.on('close', (code) => {
      if (code !== 0) {
        reject(
          new Error(
            stderr.trim() || `update-user-path.ps1 exited with code ${code}`,
          ),
        );
        return;
      }

      const status = stdout.trim();
      if (status === 'updated' || status === 'already-present') {
        resolve(status);
        return;
      }

      reject(
        new Error(
          `Unexpected update-user-path.ps1 output: ${status || '(empty)'}`,
        ),
      );
    });
  });
}

/* 将 shim 目录加入用户 PATH（Windows：统一使用 update-user-path.ps1） */
async function ensureShimDirInPathWindows(): Promise<
  'updated' | 'already-present'
> {
  const shimDir = getShimDir();
  const normalizedShimDir = shimDir.replace(/\\+$/, '').toLowerCase();

  /* 验证 update-user-path.ps1 脚本存在 */
  if (!existsSync(UPDATE_USER_PATH_SCRIPT_PATH)) {
    throw new Error(
      `update-user-path.ps1 脚本未找到: ${UPDATE_USER_PATH_SCRIPT_PATH}`,
    );
  }

  logger.info(`Using update-user-path.ps1: ${UPDATE_USER_PATH_SCRIPT_PATH}`);

  /* 调用脚本更新 PATH（脚本内包含注册表写入 + WM_SETTINGCHANGE 广播） */
  const result = await callUpdateUserPathScript(
    UPDATE_USER_PATH_SCRIPT_PATH,
    'add',
    shimDir,
  );
  logger.info(`update-user-path.ps1 result: ${result}`);

  /* 同步更新当前进程 PATH */
  const processPath = process.env.Path || process.env.PATH || '';
  if (
    !processPath
      .split(';')
      .some(
        (e) => e.trim().replace(/\\+$/, '').toLowerCase() === normalizedShimDir,
      )
  ) {
    process.env.Path = `${shimDir};${processPath}`;
  }

  return result;
}

/* 将 shim 目录加入用户 PATH（Unix：追加到 shell profile） */
function ensureShimDirInPathUnix(): void {
  const shimDir = getShimDir();
  const pathEnv = process.env.PATH || '';
  if (pathEnv.split(':').includes(shimDir)) return;

  const shell = process.env.SHELL || '/bin/zsh';
  const profileFile = shell.includes('zsh')
    ? join(homedir(), '.zshrc')
    : shell.includes('fish')
      ? join(homedir(), '.config', 'fish', 'config.fish')
      : join(homedir(), '.bashrc');

  try {
    const marker = '.openclaw/bin';
    let content = '';
    try {
      content = readFileSync(profileFile, 'utf-8');
    } catch {
      /* profile 文件不存在 */
    }

    if (content.includes(marker)) return;

    const line = shell.includes('fish')
      ? `\n# Added by YuanX\nfish_add_path "$HOME/.openclaw/bin"\n`
      : `\n# Added by YuanX\nexport PATH="$HOME/.openclaw/bin:$PATH"\n`;

    appendFileSync(profileFile, line);
    logger.info(`Added ~/.openclaw/bin to PATH in ${profileFile}`);
  } catch (error) {
    logger.warn('Failed to add ~/.openclaw/bin to PATH:', error);
  }
}

// ── Packaged CLI wrapper path ────────────────────────────────────────────────

/* 获取打包模式下的 CLI wrapper 路径 */
function getPackagedCliWrapperPath(): string | null {
  if (!app.isPackaged) return null;
  const platform = process.platform;

  if (platform === 'darwin' || platform === 'linux') {
    const wrapper = join(process.resourcesPath, 'cli', 'openclaw');
    return existsSync(wrapper) ? wrapper : null;
  }
  if (platform === 'win32') {
    const wrapper = join(process.resourcesPath, 'cli', 'openclaw.cmd');
    return existsSync(wrapper) ? wrapper : null;
  }
  return null;
}

// ── macOS / Linux legacy install ─────────────────────────────────────────────

/* 获取 CLI symlink 目标路径（macOS/Linux） */
function getCliTargetPath(): string {
  return join(homedir(), '.local', 'bin', 'openclaw');
}

/* 安装 OpenClaw CLI 到 ~/.local/bin（macOS/Linux 打包模式） */
export async function installOpenClawCli(): Promise<{
  success: boolean;
  path?: string;
  error?: string;
}> {
  const platform = process.platform;

  if (platform === 'win32') {
    return {
      success: false,
      error: 'Windows CLI is configured by the installer.',
    };
  }

  if (!app.isPackaged) {
    return {
      success: false,
      error: 'CLI install is only available in packaged builds.',
    };
  }

  const wrapperSrc = getPackagedCliWrapperPath();
  if (!wrapperSrc) {
    return { success: false, error: 'CLI wrapper not found in app resources.' };
  }

  const targetDir = join(homedir(), '.local', 'bin');
  const target = getCliTargetPath();

  try {
    mkdirSync(targetDir, { recursive: true });

    if (existsSync(target)) {
      unlinkSync(target);
    }

    symlinkSync(wrapperSrc, target);
    chmodSync(wrapperSrc, 0o755);
    logger.info(`OpenClaw CLI symlink created: ${target} -> ${wrapperSrc}`);
    return { success: true, path: target };
  } catch (error) {
    logger.error('Failed to install OpenClaw CLI:', error);
    return { success: false, error: String(error) };
  }
}

// ── Auto-install on first launch ─────────────────────────────────────────────

/* 检查 CLI 是否已安装（shim 或 symlink） */
function isCliInstalled(): boolean {
  const platform = process.platform;

  /* 检查 shim 文件是否已存在 */
  const shimBinName = platform === 'win32' ? 'openclaw.cmd' : 'openclaw';
  const shimPath = join(getShimDir(), shimBinName);
  if (existsSync(shimPath)) return true;

  /* macOS/Linux: 检查 ~/.local/bin/openclaw 或 /usr/local/bin/openclaw */
  const target = getCliTargetPath();
  if (existsSync(target)) return true;

  if (platform === 'linux' && existsSync('/usr/local/bin/openclaw'))
    return true;

  return false;
}

/* 打包模式 + Windows：将 packaged CLI 目录加入 PATH */
function ensureWindowsCliOnPath(): Promise<'updated' | 'already-present'> {
  const cliWrapper = getPackagedCliWrapperPath();
  if (!cliWrapper) {
    return Promise.reject(new Error('CLI wrapper not found in app resources.'));
  }

  const cliDir = dirname(cliWrapper);
  if (!existsSync(UPDATE_USER_PATH_SCRIPT_PATH)) {
    return Promise.reject(new Error('update-user-path.ps1 not found'));
  }

  return callUpdateUserPathScript(UPDATE_USER_PATH_SCRIPT_PATH, 'add', cliDir);
}

/* 将 ~/.local/bin 加入 PATH（Unix shell profile） */
function ensureLocalBinInPath(): void {
  if (process.platform === 'win32') return;

  const localBin = join(homedir(), '.local', 'bin');
  const pathEnv = process.env.PATH || '';
  if (pathEnv.split(':').includes(localBin)) return;

  const shell = process.env.SHELL || '/bin/zsh';
  const profileFile = shell.includes('zsh')
    ? join(homedir(), '.zshrc')
    : shell.includes('fish')
      ? join(homedir(), '.config', 'fish', 'config.fish')
      : join(homedir(), '.bashrc');

  try {
    const marker = '.local/bin';
    let content = '';
    try {
      content = readFileSync(profileFile, 'utf-8');
    } catch {
      /* profile 文件不存在 */
    }

    if (content.includes(marker)) return;

    const line = shell.includes('fish')
      ? '\n# Added by YuanX\nfish_add_path "$HOME/.local/bin"\n'
      : '\n# Added by YuanX\nexport PATH="$HOME/.local/bin:$PATH"\n';

    appendFileSync(profileFile, line);
    logger.info(`Added ~/.local/bin to PATH in ${profileFile}`);
  } catch (error) {
    logger.warn('Failed to add ~/.local/bin to PATH:', error);
  }
}

/**
 * 自动安装 CLI（方案 B+C）
 * 打包模式：先尝试 A（packaged CLI wrapper），回退到 C（shim）
 * 开发模式：直接使用 C（shim）
 * Windows PATH 更新统一通过 update-user-path.ps1 完成（含 WM_SETTINGCHANGE 广播）
 */
export async function autoInstallCliIfNeeded(
  notify?: (path: string) => void,
): Promise<{
  shimCreated: boolean;
  pathUpdated: boolean;
  shimPath?: string;
  error?: string;
}> {
  const platform = process.platform;
  const result = {
    shimCreated: false,
    pathUpdated: false,
    shimPath: undefined as string | undefined,
    error: undefined as string | undefined,
  };

  /* 打包模式 + Windows：刷新 shim，并将 shim 目录加入 PATH */
  if (app.isPackaged && platform === 'win32') {
    try {
      const shimPath = createWindowsShim();
      result.shimCreated = true;
      result.shimPath = shimPath;

      const pathResult = await ensureShimDirInPathWindows();
      if (pathResult === 'updated') {
        result.pathUpdated = true;
        logger.info('Added Windows CLI shim directory to user PATH (packaged).');
      }

      notify?.(shimPath);
    } catch (error) {
      logger.warn('Failed to install Windows CLI shim:', error);
      result.error = `Windows CLI 安装失败: ${String(error)}`;

      try {
        const pathResult = await ensureWindowsCliOnPath();
        result.pathUpdated = pathResult === 'updated';
        const cliWrapper = getPackagedCliWrapperPath();
        if (cliWrapper) {
          result.shimPath = cliWrapper;
          notify?.(cliWrapper);
        }
      } catch (fallbackError) {
        logger.warn('Failed to ensure Windows CLI is on PATH:', fallbackError);
        result.error = `PATH 更新失败: ${String(fallbackError)}`;
      }
    }
    return result;
  }

  /* 打包模式 + macOS/Linux：先尝试 symlink 安装 */
  if (app.isPackaged && platform !== 'win32') {
    const target = getCliTargetPath();
    const wrapperSrc = getPackagedCliWrapperPath();

    if (isCliInstalled()) {
      if (target && wrapperSrc && existsSync(target)) {
        try {
          unlinkSync(target);
          symlinkSync(wrapperSrc, target);
          logger.debug(`Refreshed CLI symlink: ${target} -> ${wrapperSrc}`);
        } catch {
          /* 非关键错误 */
        }
      }
    } else {
      logger.info('Auto-installing openclaw CLI...');
      const installResult = await installOpenClawCli();
      if (installResult.success) {
        logger.info(`CLI auto-installed at ${installResult.path}`);
        ensureLocalBinInPath();
        if (installResult.path) notify?.(installResult.path);
      } else {
        logger.warn(`CLI auto-install failed: ${installResult.error}`);
      }
    }
  }

  /* 方案 C：始终创建 shim（打包和开发模式通用） */
  try {
    const shimPath =
      platform === 'win32' ? createWindowsShim() : createUnixShim();
    result.shimCreated = true;
    result.shimPath = shimPath;
    logger.info(`CLI shim created at ${shimPath}`);

    /* 将 shim 目录加入 PATH */
    if (platform === 'win32') {
      try {
        const pathResult = await ensureShimDirInPathWindows();
        result.pathUpdated = pathResult === 'updated' || result.pathUpdated;
      } catch (pathError) {
        logger.error('Failed to update Windows PATH:', pathError);
        result.error = `PATH 更新失败: ${String(pathError)}`;
      }
    } else {
      ensureShimDirInPathUnix();
      result.pathUpdated = true;
    }

    notify?.(shimPath);
  } catch (error) {
    logger.warn('Failed to create CLI shim:', error);
    result.error = `Shim 创建失败: ${String(error)}`;
  }

  return result;
}

// ── Completion helpers ───────────────────────────────────────────────────────

/* 获取用于 CLI 执行的 Node 可执行文件路径 */
function getNodeExecForCli(): string {
  const helperPath = getPackagedMacOSHelperPath();
  if (helperPath) return helperPath;
  return process.execPath;
}

/* 生成 completion 缓存（后台执行，不阻塞主流程） */
export function generateCompletionCache(): void {
  const entryPath = getOpenClawEntryPath();
  if (!existsSync(entryPath)) return;

  const execPath = getNodeExecForCli();

  const child = spawn(execPath, [entryPath, 'completion', '--write-state'], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      OPENCLAW_NO_RESPAWN: '1',
      OPENCLAW_EMBEDDED_IN: 'YunaPlatform',
    },
    stdio: 'ignore',
    detached: false,
    windowsHide: true,
  });

  child.on('close', (code) => {
    if (code === 0) {
      logger.info('OpenClaw completion cache generated');
    } else {
      logger.warn(
        `OpenClaw completion cache generation exited with code ${code}`,
      );
    }
  });

  child.on('error', (err) => {
    logger.warn('Failed to generate completion cache:', err);
  });
}

/* 安装 completion 到 shell profile（后台执行，不阻塞主流程） */
export function installCompletionToProfile(): void {
  if (process.platform === 'win32') return;

  const entryPath = getOpenClawEntryPath();
  if (!existsSync(entryPath)) return;

  const execPath = getNodeExecForCli();

  const child = spawn(execPath, [entryPath, 'completion', '--install', '-y'], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      OPENCLAW_NO_RESPAWN: '1',
      OPENCLAW_EMBEDDED_IN: 'YunaPlatform',
    },
    stdio: 'ignore',
    detached: false,
    windowsHide: true,
  });

  child.on('close', (code) => {
    if (code === 0) {
      logger.info('OpenClaw completion installed to shell profile');
    } else {
      logger.warn(`OpenClaw completion install exited with code ${code}`);
    }
  });

  child.on('error', (err) => {
    logger.warn('Failed to install completion to shell profile:', err);
  });
}

/**
 * OpenClaw CLI 终端执行器
 * 每次执行命令时创建新进程
 */
import { spawn, ChildProcess, execFile, execSync } from 'child_process';
import { BrowserWindow } from 'electron';
import { existsSync } from 'fs';
import { getOpenClawEntryPath } from '../openclawPaths';
import { getOpenClawCliSpawnSpecAsync } from './utils/openclaw-cli';
import { IpcMainKey } from '../../consts';
import { logger } from './utils/logger';

/** 环境检测结果 */
export interface OpenClawEnvStatus {
  available: boolean;
  cliPath: string | null;
  version: string | null;
  error?: string;
  checkedAt: number;
}

/** CLI 输出类型 */
export type CliOutputType = 'stdout' | 'stderr';

/** CLI 输出事件 */
export interface CliOutputEvent {
  sessionId: string;
  type: CliOutputType;
  content: string;
}

/** CLI 退出事件 */
export interface CliExitEvent {
  sessionId: string;
  code: number | null;
  signal: string | null;
}

/** 命令执行超时时间（5 分钟） */
const COMMAND_TIMEOUT_MS = 5 * 60 * 1000;

/** 活跃的命令进程 */
const activeProcesses = new Map<string, { process: ChildProcess; timer: NodeJS.Timeout | null }>();

/**
 * 检测 OpenClaw CLI 环境
 */
export async function detectOpenClawEnv(): Promise<OpenClawEnvStatus> {
  try {
    const entryPath = getOpenClawEntryPath();

    if (!existsSync(entryPath)) {
      return {
        available: false,
        cliPath: null,
        version: null,
        error: 'OpenClaw CLI 未找到，请重新安装应用',
        checkedAt: Date.now(),
      };
    }

    // 等待 mise node 就绪后使用托管 node 执行，避免依赖系统 node 版本
    const spec = await getOpenClawCliSpawnSpecAsync();
    const version = await new Promise<string>((resolve, reject) => {
      execFile(
        spec.command,
        [...spec.args, '--version'],
        { env: spec.env, encoding: 'utf-8', timeout: 10000, windowsHide: true },
        (err, stdout) => {
          if (err) {
            reject(err);
          } else {
            resolve(stdout.trim());
          }
        },
      );
    });

    return {
      available: true,
      cliPath: entryPath,
      version,
      checkedAt: Date.now(),
    };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    // openclaw.mjs 的 Node 版本守卫特征：给出版本升级指引，避免误判为安装损坏
    const versionHint = raw.includes('is required (current:')
      ? '\nNode.js 版本不满足 OpenClaw 要求，请升级系统 Node 至 >=24.15.0（或 22.22.3–22.x）：nvm install 24 && nvm use 24 && nvm alias default 24'
      : '';
    return {
      available: false,
      cliPath: null,
      version: null,
      error: `环境检测失败: ${raw}${versionHint}`,
      checkedAt: Date.now(),
    };
  }
}

/** Windows 强制终止进程树 */
function forceKillProcessTree(pid: number): void {
  if (process.platform === 'win32') {
    try {
      execSync(`taskkill /F /T /PID ${pid}`, { windowsHide: true, timeout: 5000 });
    } catch {
      try { process.kill(pid); } catch { /* ignore */ }
    }
  } else {
    try { process.kill(pid, 'SIGKILL'); } catch { /* ignore */ }
  }
}

/**
 * 执行 OpenClaw 命令
 * @param mainWindow 主窗口
 * @param sessionId 会话 ID
 * @param command 命令参数（如 "config list"）
 */
export async function executeCommand(
  mainWindow: BrowserWindow,
  sessionId: string,
  command: string,
): Promise<void> {
  // 等待 mise node 就绪（下载失败时向终端反馈明确错误，不静默回退 Electron node）
  const spec = await getOpenClawCliSpawnSpecAsync().catch((error) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcMainKey.OpenClawCliSessionOutput, {
        sessionId,
        type: 'stderr',
        content: `Error: ${error instanceof Error ? error.message : String(error)}\n`,
      } as CliOutputEvent);
    }
    return null;
  });
  if (!spec) return;

  const commandArgs = command.trim().split(/\s+/);
  const fullArgs = [...spec.args, ...commandArgs];

  const childProcess = spawn(spec.command, fullArgs, {
    env: spec.env ?? process.env,
    windowsHide: true,
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const timer = setTimeout(() => {
    if (childProcess.pid) {
      forceKillProcessTree(childProcess.pid);
    } else {
      try { childProcess.kill(); } catch { /* ignore */ }
    }
    activeProcesses.delete(sessionId);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcMainKey.OpenClawCliSessionOutput, {
        sessionId,
        type: 'stderr',
        content: `Command timed out after ${COMMAND_TIMEOUT_MS / 1000}s\n`,
      } as CliOutputEvent);
      mainWindow.webContents.send(IpcMainKey.OpenClawCliSessionExit, {
        sessionId,
        code: null,
        signal: 'SIGKILL',
      } as CliExitEvent);
    }
  }, COMMAND_TIMEOUT_MS);

  activeProcesses.set(sessionId, { process: childProcess, timer });

  childProcess.stdout?.on('data', (data: Buffer) => {
    const content = data.toString();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcMainKey.OpenClawCliSessionOutput, {
        sessionId,
        type: 'stdout',
        content,
      } as CliOutputEvent);
    }
  });

  childProcess.stderr?.on('data', (data: Buffer) => {
    const content = data.toString();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcMainKey.OpenClawCliSessionOutput, {
        sessionId,
        type: 'stderr',
        content,
      } as CliOutputEvent);
    }
  });

  childProcess.on('close', (code, signal) => {
    const entry = activeProcesses.get(sessionId);
    if (entry?.timer) clearTimeout(entry.timer);
    activeProcesses.delete(sessionId);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcMainKey.OpenClawCliSessionExit, {
        sessionId,
        code,
        signal,
      } as CliExitEvent);
    }
  });

  childProcess.on('error', (error) => {
    const entry = activeProcesses.get(sessionId);
    if (entry?.timer) clearTimeout(entry.timer);
    logger.error(`[CliTerminal] Command error:`, error);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcMainKey.OpenClawCliSessionOutput, {
        sessionId,
        type: 'stderr',
        content: `Error: ${error.message}\n`,
      } as CliOutputEvent);
    }
  });
}

/**
 * 终止命令执行
 * @param sessionId 会话 ID
 */
export function abortCommand(sessionId: string): void {
  const entry = activeProcesses.get(sessionId);
  if (entry) {
    if (entry.timer) clearTimeout(entry.timer);
    if (entry.process.pid) {
      forceKillProcessTree(entry.process.pid);
    } else {
      try { entry.process.kill(); } catch { /* ignore */ }
    }
    activeProcesses.delete(sessionId);
  }
}

/**
 * 销毁所有进程
 */
export function destroyAllProcesses(): void {
  for (const [sessionId, entry] of activeProcesses) {
    try {
      if (entry.timer) clearTimeout(entry.timer);
      if (entry.process.pid) {
        forceKillProcessTree(entry.process.pid);
      } else {
        entry.process.kill();
      }
    } catch (error) {
      logger.error(`[CliTerminal] Failed to kill process ${sessionId}:`, error);
    }
  }
  activeProcesses.clear();
}

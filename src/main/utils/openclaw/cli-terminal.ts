/**
 * OpenClaw CLI 终端执行器
 * 每次执行命令时创建新进程
 */
import { spawn, ChildProcess, execFile, execSync } from 'child_process';
import { BrowserWindow } from 'electron';
import { existsSync } from 'fs';
import { getOpenClawEntryPath } from '../openclawPaths';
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

/** 获取 OpenClaw CLI 执行命令 */
function getCliExecCommand(): string[] {
  const entryPath = getOpenClawEntryPath();

  if (!existsSync(entryPath)) {
    throw new Error(`OpenClaw CLI not found at: ${entryPath}`);
  }

  return ['node', entryPath];
}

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

    const cliCommand = getCliExecCommand();
    const version = await new Promise<string>((resolve, reject) => {
      execFile(
        cliCommand[0],
        [cliCommand[1], '--version'],
        { encoding: 'utf-8', timeout: 10000, windowsHide: true },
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
    return {
      available: false,
      cliPath: null,
      version: null,
      error: `环境检测失败: ${error instanceof Error ? error.message : String(error)}`,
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
export function executeCommand(
  mainWindow: BrowserWindow,
  sessionId: string,
  command: string,
): void {
  const cliCommand = getCliExecCommand();
  const args = cliCommand.slice(1);

  const commandArgs = command.trim().split(/\s+/);
  const fullArgs = [...args, ...commandArgs];

  const childProcess = spawn(cliCommand[0], fullArgs, {
    env: process.env,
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

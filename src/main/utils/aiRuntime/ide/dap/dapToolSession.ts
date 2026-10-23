/**
 * 调试会话工具动作
 *
 * 口径：
 * - 每个会话线程最多一个调试会话；
 * - 动作：start / breakpoints / continue / stack / stop；
 * - 程序路径限制在工作区内，适配器来自内置登记表。
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { startDapSession, type DapHostSession } from './dapHost';
import { findDapAdapter, inferDapAdapter, listDapAdapters } from './dapAdapters';

/** 动作输入 */
export interface DapToolActionInput {
  /** 会话线程 */
  threadId: string;
  /** 工作区根 */
  workspaceRoot: string;
  /** 动作 */
  action: 'start' | 'breakpoints' | 'continue' | 'stack' | 'stop';
  /** 程序路径（start） */
  program?: string;
  /** 适配器标识（start，可选） */
  adapter?: string;
  /** 源文件路径（breakpoints） */
  file?: string;
  /** 断点行号（breakpoints） */
  lines?: readonly number[];
  /** 调试线程号（continue / stack） */
  dapThreadId?: number;
}

/** 活跃调试会话 */
interface ActiveDapSession {
  /** 会话 */
  session: DapHostSession;
  /** 适配器标识 */
  adapter: string;
  /** 程序路径 */
  program: string;
}

/** 线程 → 调试会话 */
const sessionsByThread = new Map<string, ActiveDapSession>();

/** 解析工作区内路径 */
function resolveInsideWorkspace(workspaceRoot: string, input: string): string {
  const normalized = input.replace(/\\/g, '/');
  const absolute = path.isAbsolute(normalized)
    ? path.normalize(normalized)
    : path.resolve(workspaceRoot, normalized);
  const relative = path.relative(workspaceRoot, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('调试程序必须在工作区内。');
  }
  return absolute;
}

/** 启动调试会话 */
async function startSession(input: DapToolActionInput): Promise<string> {
  if (!input.program) {
    return 'error: start 需要 program 参数。';
  }
  if (sessionsByThread.has(input.threadId)) {
    return 'error: 当前线程已有调试会话，请先执行 stop。';
  }
  const programPath = resolveInsideWorkspace(input.workspaceRoot, input.program);
  const stat = await fs.stat(programPath).catch(() => null);
  if (!stat?.isFile()) {
    return `error: 程序不存在：${input.program}`;
  }
  const definition = input.adapter
    ? findDapAdapter(input.adapter)
    : inferDapAdapter(programPath);
  if (!definition) {
    return `error: 无法推断调试适配器，请显式指定（${listDapAdapters().map((item) => item.id).join(' / ')}）。`;
  }
  const session = await startDapSession({
    command: definition.command,
    args: definition.args,
    program: programPath,
    cwd: input.workspaceRoot,
    ...(definition.launchDefaults ? { launch: definition.launchDefaults } : {}),
  });
  sessionsByThread.set(input.threadId, {
    session,
    adapter: definition.id,
    program: programPath,
  });
  return `已启动调试会话：adapter=${definition.id} program=${path.relative(input.workspaceRoot, programPath)}`;
}

/** 执行调试动作 */
export async function runDapToolAction(input: DapToolActionInput): Promise<string> {
  if (input.action === 'start') {
    try {
      return await startSession(input);
    } catch (error) {
      return `error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  const active = sessionsByThread.get(input.threadId);
  if (!active) {
    return 'error: 当前线程没有调试会话，请先执行 start。';
  }
  if (!active.session.alive) {
    sessionsByThread.delete(input.threadId);
    return 'error: 调试会话已断开，请重新 start。';
  }
  try {
    if (input.action === 'stop') {
      active.session.dispose();
      sessionsByThread.delete(input.threadId);
      return '调试会话已关闭。';
    }
    if (input.action === 'breakpoints') {
      if (!input.file || !input.lines || input.lines.length === 0) {
        return 'error: breakpoints 需要 file 与 lines。';
      }
      const filePath = resolveInsideWorkspace(input.workspaceRoot, input.file);
      const body = await active.session.setBreakpoints(filePath, input.lines);
      const breakpoints = Array.isArray(body?.breakpoints) ? body.breakpoints : [];
      const verified = breakpoints.filter(
        (item) => (item as { verified?: boolean }).verified === true,
      ).length;
      return `已设置 ${input.lines.length} 个断点（已验证 ${verified} 个）。`;
    }
    if (input.action === 'continue') {
      const stoppedPromise = active.session.waitForEvent('stopped', 5000);
      await active.session.continue(input.dapThreadId ?? 1);
      const stopped = await stoppedPromise;
      if (!stopped) {
        return '已继续执行，5 秒内未收到停止事件。';
      }
      const reason =
        stopped.body && typeof stopped.body.reason === 'string'
          ? stopped.body.reason
          : 'unknown';
      return `程序已停止：reason=${reason}`;
    }
    const frames = await active.session.stackTrace(input.dapThreadId ?? 1);
    if (frames.length === 0) {
      return '调用栈为空。';
    }
    const lines = frames.slice(0, 20).map((frame) => {
      const name = typeof frame.name === 'string' ? frame.name : '<anonymous>';
      const line = typeof frame.line === 'number' ? frame.line : 0;
      return `- ${name} (line ${line})`;
    });
    return `调用栈（前 ${lines.length} 帧）：\n${lines.join('\n')}`;
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** 清理线程调试会话（线程删除时调用） */
export function disposeDapSession(threadId: string): void {
  const active = sessionsByThread.get(threadId);
  if (!active) {
    return;
  }
  active.session.dispose();
  sessionsByThread.delete(threadId);
}

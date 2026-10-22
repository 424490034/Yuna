/**
 * 暂停边界驻留（动作边界接入）
 *
 * 驻留点仅两个（与设计文档一致）：
 * 1. 每次**模型调用之前**；
 * 2. 每个**工具启动之前**。
 *
 * 驻留语义：
 * - 在途 provider 流自然跑完（不 abort）、已启动工具自然结束（不 kill）；
 * - 驻留期间不发起新的模型调用与新的工具；
 * - 驻留不占用工具并发调度槽位（包装位于调度器外层）；
 * - 单运行 abort 立即解除本次驻留（全局门保持暂停）。
 */
import { agentPauseGate, type AgentPauseGate } from './agentPauseGate';

/** 边界驻留入参 */
export interface PauseBoundaryOptions {
  /** 会话标识 */
  threadId?: string;
  /** 单运行中止信号 */
  signal?: AbortSignal;
}

/**
 * 模型调用前驻留
 *
 * @param options 边界上下文（会话标识与单运行中止信号）
 */
export async function waitBeforeModelCall(options: PauseBoundaryOptions = {}): Promise<void> {
  if (!agentPauseGate.paused) {
    return;
  }
  await agentPauseGate.waitUntilResumed({
    boundary: 'model-call',
    threadId: options.threadId,
    signal: options.signal,
  });
}

/**
 * 工具启动前驻留
 *
 * @param options 边界上下文（会话标识与单运行中止信号）
 */
export async function waitBeforeToolStart(options: PauseBoundaryOptions = {}): Promise<void> {
  if (!agentPauseGate.paused) {
    return;
  }
  await agentPauseGate.waitUntilResumed({
    boundary: 'tool-start',
    threadId: options.threadId,
    signal: options.signal,
  });
}

/** 可包装的工具条目（仅要求存在 execute） */
interface PausableToolEntry {
  execute?: unknown;
}

/**
 * 为工具集套上「启动前驻留」包装
 *
 * 包装位于并发调度器与 steering 竞速之外层：驻留期间不占用 shared 槽位，
 * 避免冻结把整个工具面卡死。
 *
 * @param toolSet 原始工具集
 * @param options 边界上下文（会话标识与单运行中止信号）
 * @returns 包装后的工具集（浅拷贝，不改原对象）
 */
export function wrapToolSetWithPauseBoundary<T extends Record<string, unknown>>(
  toolSet: T,
  options: PauseBoundaryOptions = {},
): T {
  const wrapped: Record<string, unknown> = {};
  for (const [name, tool] of Object.entries(toolSet)) {
    const entry = tool as PausableToolEntry | null;
    if (!entry || typeof entry.execute !== 'function') {
      wrapped[name] = tool;
      continue;
    }
    const originalExecute = entry.execute as (...args: unknown[]) => unknown;
    wrapped[name] = {
      ...entry,
      execute: async (...args: unknown[]): Promise<unknown> => {
        await waitBeforeToolStart(options);
        return originalExecute(...args);
      },
    };
  }
  return wrapped as T;
}

/** 暴露门实例（供测试与多实例场景注入） */
export function getAgentPauseGate(): AgentPauseGate {
  return agentPauseGate;
}

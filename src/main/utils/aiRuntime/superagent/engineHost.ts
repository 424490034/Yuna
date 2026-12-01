// info Engine 宿主：把 Super-agent 的存活从窗口生命周期上解耦
// info 窗口只是消费者；关掉全部窗口时只要还有在推进的工作或启用的来源，宿主就继续驻留

import type { SuperAgentRuntime } from './runtime';

/** 驻留判定所需的运行时快照 */
export interface EngineLivenessInput {
  /** 是否已初始化运行时 */
  running: boolean;
  /** 开启中的工单数 */
  openTickets: number;
  /** 启用的来源数 */
  enabledSources: number;
  /** 是否已暂停（暂停时不再需要驻留推进） */
  paused: boolean;
}

/**
 * 判断关掉全部窗口后是否仍应保持宿主存活。
 * 依据：有开启中的工单需要推进，或有启用的来源可能随时送来新触发。
 * 已暂停且没有开启工单时不驻留，避免无意义常驻。
 * @param input 运行时快照
 * @returns 是否驻留
 */
export function shouldKeepEngineRunning(input: EngineLivenessInput): boolean {
  if (!input.running) {
    return false;
  }
  if (input.openTickets > 0) {
    return true;
  }
  return !input.paused && input.enabledSources > 0;
}

/**
 * 从运行时取出驻留判定快照。
 * @param runtime 运行时句柄
 * @returns 快照
 */
export function livenessOf(runtime: SuperAgentRuntime): EngineLivenessInput {
  return {
    running: true,
    openTickets: runtime.domain.listOpenTickets().length,
    enabledSources: runtime.viewHost().sources.length,
    paused: runtime.isPaused(),
  };
}

/**
 * 判断当前进程是否应因关掉全部窗口而驻留。
 * 未初始化运行时（用户从未用过 Super-agent）时返回 false，行为与改造前一致。
 * @param peek 取当前运行时（未初始化返回 undefined）
 * @returns 是否驻留
 */
export function shouldKeepRunningOnAllWindowsClosed(
  peek: () => SuperAgentRuntime | undefined,
): boolean {
  const runtime = peek();
  if (!runtime) {
    return false;
  }
  try {
    return shouldKeepEngineRunning(livenessOf(runtime));
  } catch {
    // info 运行时读取异常时按不驻留处理，避免应用无法退出
    return false;
  }
}

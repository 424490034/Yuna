/**
 * prewalkObservationCore — 工具结果到实现判定观测的归一（纯函数）。
 *
 * 口径：
 * - 观测字段与判定核心一一对应：工具名、入参、失败标记、未触碰文件、xd 派发元数据；
 * - xd 元数据按 toolCallId 读取一次（派发点固化、判定点消费）；
 * - 失败判定与派发读取由调用方注入，保持本模块无 IO。
 */

import {
  derivePrewalkTouchesNoFiles,
  type PrewalkToolObservation,
  type PrewalkXdevMeta,
} from './prewalkImplementationGateCore';

/** 原始工具结果最小形状（AI SDK step 结果子集） */
export interface PrewalkRawToolResult {
  /** 工具调用 id */
  toolCallId?: string;
  /** 工具名 */
  toolName?: string;
  /** 工具入参 */
  input?: unknown;
  /** 工具输出（仅用于失败判定） */
  output?: unknown;
}

/**
 * 把一批工具结果归一为实现判定观测。
 * @param results 原始工具结果
 * @param options 失败判定与 xd 派发读取
 * @returns 与输入等长的观测列表
 */
export function buildPrewalkObservations(
  results: readonly PrewalkRawToolResult[],
  options: {
    /** 判断工具结果是否失败 */
    isError: (output: unknown) => boolean;
    /** 读取并消费 xd 派发元数据 */
    takeXdev?: (toolCallId: string) => PrewalkXdevMeta | undefined;
  },
): PrewalkToolObservation[] {
  return results.map((result) => {
    const toolName = result.toolName ?? '';
    const input =
      result.input && typeof result.input === 'object' && !Array.isArray(result.input)
        ? (result.input as Record<string, unknown>)
        : undefined;
    const source: { toolName: string; input?: Record<string, unknown> } = {
      toolName,
      ...(input ? { input } : {}),
    };
    const xdev = result.toolCallId && options.takeXdev
      ? options.takeXdev(result.toolCallId)
      : undefined;
    return {
      toolName,
      ...(result.toolCallId ? { toolCallId: result.toolCallId } : {}),
      ...(input ? { input } : {}),
      // info 计划/协调类工具与 agent/proc 目标不落文件，显式标记避免误判为实现
      touchesNoFiles: derivePrewalkTouchesNoFiles(source),
      isError: options.isError(result.output),
      ...(xdev ? { xdev } : {}),
    };
  });
}

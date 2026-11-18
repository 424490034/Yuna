/**
 * subagentStorageBoundary — subagent 存储边界等价语义锚定（#30）
 *
 * 口径（蓝本 agent-storage.ts remote mirror + wire.rs subagent_event 独立路由）：
 * - mirror 单连接：worker 侧永不打开第二存储连接，settings/存储读取经 RPC call
 *   转回主线程已打开的存储（workerRpcCore 的 call 通道 + 主线程 storage.* handler）；
 * - 事件独立路由：subagent 事件以独立通知类型（note/subagent_event）携带自身 id
 *   与嵌套事件（双判别字段）外发，不与主会话事件流混流；解码回 id + 嵌套事件。
 *
 * 本文件提供独立路由帧的构造/解码纯函数；mirror 单连接语义由 workerRpcCore call
 * 通道承载（见 __tests__/subagentStorageBoundary.test.ts 的等价判据锚定）。
 */

import type { WorkerRpcFrame } from './workerRpcCore';

/** subagent 独立路由通知方法名 */
export const SUBAGENT_EVENT_METHOD = 'subagent_event';

/** subagent 嵌套事件（与主会话 WorkerTurnEvent 同形，按子代理 id 隔离） */
export type SubagentNestedEvent = {
  type: string;
} & Record<string, unknown>;

/** 独立路由通知载荷（id + 嵌套事件双判别字段） */
export interface SubagentEventPayload {
  /** 子代理实例 id（事件归属标识） */
  id: string;
  /** 嵌套事件本体 */
  event: SubagentNestedEvent;
}

/**
 * 构造 subagent 独立路由帧（note/subagent_event，载荷携带 id + 嵌套事件）。
 * @param subagentId 子代理实例 id
 * @param event 嵌套事件
 * @returns RPC 通知帧
 */
export function buildSubagentEventFrame(subagentId: string, event: SubagentNestedEvent): WorkerRpcFrame {
  return { t: 'note', m: SUBAGENT_EVENT_METHOD, a: [{ id: subagentId, event }] };
}

/**
 * 解码独立路由帧：非本类帧（主会话 event 流/其他通知）返回 undefined 不误判。
 * @param frame RPC 帧
 * @returns 载荷（id + 嵌套事件）；非 subagent_event 帧为 undefined
 */
export function parseSubagentEventFrame(frame: WorkerRpcFrame): SubagentEventPayload | undefined {
  if (frame.t !== 'note' || frame.m !== SUBAGENT_EVENT_METHOD) {
    return undefined;
  }
  const payload = frame.a[0];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.event || typeof record.event !== 'object') {
    return undefined;
  }
  return { id: record.id, event: record.event as SubagentNestedEvent };
}

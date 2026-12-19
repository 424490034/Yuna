/** 宿主与插件共用的事件日志公开结构。 */

import type { DshStreamChunk } from './dshAssistantStreamTypes';

/** 可无损写入事件日志的 JSON 值。 */
export type DshJsonValue = null | boolean | number | string | readonly DshJsonValue[] | DshJsonObject;

/** 事件数据使用的 JSON 对象。 */
export interface DshJsonObject {
  readonly [key: string]: DshJsonValue;
}

/** 会话事件信封允许携带的表面操作。 */
export type DshSurfaceOp =
  | 'append'
  | { readonly op: 'replace'; readonly startSeq: number; readonly endSeq: number };

/** 一条通过持久边界校验的会话事件。 */
export interface DshSessionEvent {
  readonly type: string;
  readonly seq: number;
  readonly time: number;
  readonly data: DshJsonValue;
  readonly surfaceOp?: DshSurfaceOp;
  readonly sourceEventSeqs?: readonly number[];
  readonly ignorable?: true;
}

/** 一次模型调用的官方计数字段；输入计数不含缓存命中。 */
export interface DshTokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens?: number;
  readonly cacheReadTokens?: number;
  readonly cacheWriteTokens?: number;
  readonly reasoningTokens?: number;
}

/** 客户端展示的实时助手片段。 */
export interface DshAssistantLiveChunkEvent {
  readonly type: 'assistant/live-chunk';
  readonly seq: number;
  readonly time: number;
  readonly data: {
    readonly attemptId: string;
    readonly turn: number;
    readonly step: number;
    readonly chunk: DshStreamChunk;
  };
}

/** 一条事件窗口记录。 */
export type DshSessionEventEntry =
  | { readonly type: 'event'; readonly event: DshSessionEvent }
  | { readonly type: 'transient'; readonly event: DshAssistantLiveChunkEvent };

/** 助手实时片段被持久终态原子替换的条目。 */
export interface DshAssistantSettlementEntry {
  readonly type: 'event';
  readonly event: DshSessionEvent;
}

/** 事件窗口的一次同步变化。 */
export type DshEventWindowChange =
  | { readonly kind: 'replace'; readonly entries: readonly DshSessionEventEntry[] }
  | { readonly kind: 'prepend'; readonly entries: readonly DshSessionEventEntry[] }
  | { readonly kind: 'append'; readonly entries: readonly DshSessionEventEntry[] }
  | {
    readonly kind: 'settle-assistant';
    readonly attemptId: string;
    readonly entry?: DshAssistantSettlementEntry;
  };

/** 插件可观察的连续事件窗口。 */
export interface DshEventWindowSnapshot {
  readonly entries: readonly DshSessionEventEntry[];
  readonly hasMore: boolean;
  readonly revision: number;
  readonly change: DshEventWindowChange;
}

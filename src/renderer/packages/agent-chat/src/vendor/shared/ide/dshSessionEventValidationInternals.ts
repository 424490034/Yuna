/** 事件校验模块内部使用的窄化记录。 */
export type DshInternalRecord = Record<string, unknown>;

/** 校验过程中的可写事件表示。 */
export interface DshInternalEvent {
  type: string;
  seq: number;
  time: number;
  data: import('./dshSessionEventTypes').DshJsonValue;
  surfaceOp?: unknown;
  sourceEventSeqs?: unknown;
  ignorable?: true;
}

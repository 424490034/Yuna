/** 会话日志连续追加与表面折叠校验。 */
import { cloneDshJsonValue, isDshRecord, isEqualDshJsonValue } from './dshSessionEventJson';
import { parseDshSessionEvent, parseDshSessionEventLog } from './dshSessionEventValidation';
import type { DshJsonValue, DshSessionEvent, DshSurfaceOp } from './dshSessionEventTypes';

/** 新事件由日志长度分配序号，调用者必须提供真实时间与数据。 */
export interface DshSessionEventDraft {
  readonly type: string;
  readonly time: number;
  readonly data?: unknown;
  readonly surfaceOp?: DshSurfaceOp;
  readonly sourceEventSeqs?: readonly number[];
  readonly ignorable?: true;
}

/** 一次替换实际遮蔽的表面节点。 */
export interface DshSurfaceReplacement {
  readonly seq: number;
  readonly start: number;
  readonly end: number;
  readonly shadowedSeqs: readonly number[];
}

/** 完整日志折叠后的模型可见节点与替换历史。 */
export interface DshSurfaceFoldResult {
  readonly nodes: readonly number[];
  readonly replacements: readonly DshSurfaceReplacement[];
}

/** 复制工具结果并把内容替换为比较哨兵。 */
function toolResultComparable(value: DshJsonValue): DshJsonValue {
  if (!isDshRecord(value) || !isDshRecord(value.message)) throw new Error('tool/result data is malformed');
  const message: Record<string, unknown> = { ...value.message, content: null };
  return { ...value, message } as DshJsonValue;
}

/** 检查工具结果替换只允许修改消息内容。 */
function assertToolRewrite(event: DshSessionEvent, originals: readonly DshSessionEvent[]): void {
  if (event.type !== 'tool/result') return;
  if (originals.length !== 1 || originals[0]?.type !== 'tool/result') throw new Error('tool/result replacement must rewrite one tool result');
  if (!isEqualDshJsonValue(toolResultComparable(event.data), toolResultComparable(originals[0].data))) {
    throw new Error('tool/result replacement may only change message content');
  }
}

/** 检查替换操作只覆盖当前表面中的连续节点并引用全部被遮蔽节点。 */
function applyReplacement(params: {
  event: DshSessionEvent;
  operation: Extract<DshSurfaceOp, { op: 'replace' }>;
  nodes: number[];
  events: readonly DshSessionEvent[];
}): DshSurfaceReplacement {
  const { event, operation, nodes, events } = params;
  const startIndex = nodes.indexOf(operation.startSeq);
  const endIndex = nodes.indexOf(operation.endSeq);
  if (startIndex < 0 || endIndex < 0 || startIndex > endIndex) throw new Error('surface replacement range is not on current surface');
  const shadowedSeqs = nodes.slice(startIndex, endIndex + 1);
  const sources = new Set(event.sourceEventSeqs ?? []);
  if (shadowedSeqs.some(seq => !sources.has(seq))) throw new Error('surface replacement must cite every shadowed node');
  const originals = shadowedSeqs.map(seq => events[seq] as DshSessionEvent);
  assertToolRewrite(event, originals);
  if (startIndex === 0 && originals[0]?.type === 'system/message'
    && (event.type !== 'system/message' || shadowedSeqs.length !== 1)) {
    throw new Error('system head may only be replaced by one system/message');
  }
  nodes.splice(startIndex, endIndex - startIndex + 1, event.seq);
  return { seq: event.seq, start: operation.startSeq, end: operation.endSeq, shadowedSeqs };
}

/** 校验整段日志并折叠当前模型可见表面。 */
export function foldDshSessionSurface(value: unknown): DshSurfaceFoldResult {
  const events = parseDshSessionEventLog(value);
  const nodes: number[] = [];
  const replacements: DshSurfaceReplacement[] = [];
  for (const event of events) {
    if (event.surfaceOp === undefined) continue;
    if (event.surfaceOp === 'append') nodes.push(event.seq);
    else replacements.push(applyReplacement({ event, operation: event.surfaceOp, nodes, events }));
  }
  return { nodes, replacements };
}

/** 严格校验续写结果为从零连续的日志。 */
export function validateDshSessionEventLog(value: unknown): DshSessionEvent[] {
  const events = parseDshSessionEventLog(value);
  foldDshSessionSurface(events);
  return events;
}

/** 以真实日志长度为新事件分配 seq，并返回追加后的独立日志。 */
export function appendDshSessionEvent(
  log: readonly DshSessionEvent[],
  draft: DshSessionEventDraft,
): { readonly log: readonly DshSessionEvent[]; readonly event: DshSessionEvent } {
  const current = validateDshSessionEventLog(log);
  const event = parseDshSessionEvent({
    type: draft.type,
    seq: current.length,
    time: draft.time,
    data: cloneDshJsonValue(draft.data),
    ...(draft.surfaceOp === undefined ? {} : { surfaceOp: draft.surfaceOp }),
    ...(draft.sourceEventSeqs === undefined ? {} : { sourceEventSeqs: draft.sourceEventSeqs }),
    ...(draft.ignorable === undefined ? {} : { ignorable: draft.ignorable }),
  }, current.length);
  const next = [...current, event];
  validateDshSessionEventLog(next);
  return { log: next, event };
}

/** 会话事件的持久边界校验。 */
import { parseDshAssistantStream } from './dshAssistantStream';
import { cloneDshJsonValue, isDshRecord } from './dshSessionEventJson';
import type { DshInternalEvent, DshInternalRecord } from './dshSessionEventValidationInternals';
import type { DshJsonValue, DshSessionEvent, DshSurfaceOp } from './dshSessionEventTypes';

/** 当前构建能够解释的官方与内置事件名称。 */
const KNOWN_EVENT_TYPES = new Set<string>([
  'action-cards/decision', 'agent-preset/selected', 'agent/inbox/spliced', 'approval/asked',
  'approval/decided', 'approval/policy', 'assistant/attempt', 'assistant/message', 'command/done',
  'command/run', 'compaction/end', 'compaction/prune', 'compaction/start', 'compaction/summary',
  'deliverables/presented', 'developer/message', 'feedback/message-delete', 'feedback/message-put',
  'feedback/record', 'goal/change', 'hook/invoked', 'hook/result', 'image/offload', 'job/registered',
  'job/settled', 'llm/retry', 'llm/retry-started', 'model/selection', 'permission/preset', 'plan/mode',
  'request/context', 'request/header', 'sandbox/mode', 'schedule/change',
  'session-log-deepseek/delivery-accepted', 'session/end-seed', 'session/title',
  'session/title-llm-request', 'step/end', 'step/start', 'subagent/catalog', 'subagent/descriptor',
  'subagent/model-selection-policy', 'system/message', 'team/member', 'team/message/delivered',
  'team/message/queued', 'team/mode', 'team/task', 'todo/write', 'tool-workflow/agent-end',
  'tool-workflow/agent-start', 'tool-workflow/run-end', 'tool-workflow/run-start', 'tool/call',
  'tool/ptc-dispatch', 'tool/ptc-dispatch-start', 'tool/result', 'turn/end', 'turn/start',
  'user/message', 'web/deepseek-search-llm-request', 'working-directory/change',
  'workspace-root/change', 'workspace/changes',
]);

/** 可进入模型可见表面的五类事件。 */
const SURFACE_TYPES = new Set<string>([
  'system/message', 'developer/message', 'user/message', 'assistant/message', 'tool/result',
]);

/** 信封唯一允许出现的字段。 */
const ENVELOPE_FIELDS = new Set<string>([
  'type', 'seq', 'time', 'data', 'surfaceOp', 'sourceEventSeqs', 'ignorable',
]);

/** 官方扩展插件记录的命名规则。 */
const PLUGIN_RECORD_TYPE = /^plugin:[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/u;

/** 判断是否为合法的扩展插件记录类型。 */
function isDshPluginRecordType(type: string): boolean {
  return PLUGIN_RECORD_TYPE.test(type);
}

/** 判断是否为非负安全事件序号。 */
function isEventSeq(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
}

/** 判断数据是否有对象形态。 */
function asRecord(value: unknown, label: string): DshInternalRecord {
  if (!isDshRecord(value)) throw new Error(`${label} must be an object`);
  return value;
}

/** 校验非空字符串。 */
function assertNonEmptyString(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${label} must be a non-empty string`);
}

/** 校验可选的非负整数计数。 */
function assertCount(value: unknown, label: string, required: boolean): void {
  if (value === undefined && !required) return;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) {
    throw new Error(`${label} must be a non-negative safe integer`);
  }
}

/** 校验消息的公共身份、来源与内容外形。 */
function validateMessage(message: unknown, role: string, label: string): DshInternalRecord {
  const record = asRecord(message, label);
  assertNonEmptyString(record.id, `${label}.id`);
  if (record.role !== role) throw new Error(`${label}.role must be ${role}`);
  const source = asRecord(record.source, `${label}.source`);
  assertNonEmptyString(source.kind, `${label}.source.kind`);
  if (!Array.isArray(record.content)) throw new Error(`${label}.content must be an array`);
  for (const [index, block] of record.content.entries()) {
    asRecord(block, `${label}.content[${index}]`);
    assertNonEmptyString((block as DshInternalRecord).type, `${label}.content[${index}].type`);
  }
  return record;
}

/** 校验对象只包含契约允许的字段。 */
function assertAllowedKeys(record: DshInternalRecord, allowed: ReadonlySet<string>, label: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw new Error(`${label} has invalid field "${key}"`);
  }
}

/** 校验官方计数字段；输入计数不包含缓存命中。 */
function validateUsage(value: unknown, label: string): void {
  const usage = asRecord(value, label);
  assertAllowedKeys(usage, new Set(['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']), label);
  assertCount(usage.inputTokens, `${label}.inputTokens`, true);
  assertCount(usage.outputTokens, `${label}.outputTokens`, true);
  for (const key of ['totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']) {
    assertCount(usage[key], `${label}.${key}`, false);
  }
}

/** 校验无表面消息的模型尝试，不能混入消息、usage 或中断标记。 */
function validateAssistantAttempt(value: DshJsonValue, label: string): void {
  const data = asRecord(value, label);
  assertAllowedKeys(data, new Set(['turn', 'step', 'stream']), label);
  assertCount(data.turn, `${label}.turn`, true);
  assertCount(data.step, `${label}.step`, true);
  parseDshAssistantStream(data.stream);
}

/** 校验已结算助手消息及其精确模型流。 */
function validateAssistantMessage(value: DshJsonValue, label: string): void {
  const data = asRecord(value, label);
  assertAllowedKeys(data, new Set(['turn', 'step', 'message', 'stream', 'usage', 'interrupted']), label);
  const message = validateMessage(data.message, 'assistant', `${label}.message`);
  const source = message.source as DshInternalRecord;
  if (source.kind !== 'model') throw new Error('assistant message source must be model');
  assertNonEmptyString(source.provider, 'assistant source provider');
  assertNonEmptyString(source.model, 'assistant source model');
  assertCount(data.turn, `${label}.turn`, true);
  assertCount(data.step, `${label}.step`, true);
  parseDshAssistantStream(data.stream);
  if (data.usage !== undefined) validateUsage(data.usage, `${label}.usage`);
  if (data.interrupted !== undefined && data.interrupted !== true) {
    throw new Error(`${label}.interrupted may only be true`);
  }
}

/** 校验与 IDE 写入直接相关的官方事件载荷。 */
function validateKnownData(type: string, value: DshJsonValue): void {
  const label = `${type} data`;
  if (type === 'user/message') {
    validateMessage(value, 'user', label);
    return;
  }
  if (type === 'system/message' || type === 'developer/message' || type === 'tool/result') {
    const data = asRecord(value, label);
    validateMessage(data.message, type.slice(0, -8), `${label}.message`);
    return;
  }
  if (type === 'assistant/attempt') {
    validateAssistantAttempt(value, label);
    return;
  }
  if (type === 'assistant/message') {
    validateAssistantMessage(value, label);
    return;
  }
  if (type === 'session/title') {
    const data = asRecord(value, label);
    if (typeof data.title !== 'string') throw new Error('session title must be a string');
    if (!Array.isArray(data.messageSeqs) || !data.messageSeqs.every(isEventSeq)) throw new Error('invalid title messageSeqs');
    const source = asRecord(data.source, `${label}.source`);
    assertNonEmptyString(source.kind, 'title source kind');
  }
}

/** 校验事件局部表面元数据并提取合法操作。 */
function validateSurfaceMetadata(event: DshInternalEvent): DshSurfaceOp | undefined {
  const known = KNOWN_EVENT_TYPES.has(event.type);
  const pluginNamespace = event.type.startsWith('plugin:');
  if (pluginNamespace) {
    if (!isDshPluginRecordType(event.type)) {
      throw new Error(`plugin record type "${event.type}" has invalid syntax`);
    }
    if (event.ignorable !== true) {
      throw new Error(`plugin record "${event.type}" must be ignorable`);
    }
    if (event.surfaceOp !== undefined || event.sourceEventSeqs !== undefined) {
      throw new Error(`plugin record "${event.type}" cannot carry surface metadata`);
    }
    return undefined;
  }
  // 第三方包可以通过 SessionEventMap 模块增强声明 required 事件。IDE 宿主无法在
  // 重启前枚举所有包的类型，因此按不透明 required 事件保留，永不投影到模型表面。
  if (!known) {
    if (event.ignorable === true) {
      throw new Error(`ignorable session event "${event.type}" must use the plugin: namespace`);
    }
    if (event.surfaceOp !== undefined || event.sourceEventSeqs !== undefined) {
      throw new Error(`unknown session event "${event.type}" cannot carry surface metadata`);
    }
    return undefined;
  }
  if (!SURFACE_TYPES.has(event.type)) {
    if (event.surfaceOp !== undefined || event.sourceEventSeqs !== undefined) {
      throw new Error(`session event "${event.type}" cannot carry surface metadata`);
    }
    return undefined;
  }
  if (event.surfaceOp === undefined) throw new Error(`${event.type} requires surfaceOp`);
  let operation: DshSurfaceOp;
  if (event.surfaceOp === 'append') operation = event.surfaceOp;
  else {
    const record = asRecord(event.surfaceOp, 'surfaceOp');
    if (Object.keys(record).length !== 3 || record.op !== 'replace'
      || !isEventSeq(record.startSeq) || !isEventSeq(record.endSeq)) throw new Error('invalid replace surfaceOp');
    if (record.startSeq >= event.seq || record.endSeq >= event.seq) throw new Error('replace must target earlier seqs');
    operation = { op: 'replace', startSeq: record.startSeq, endSeq: record.endSeq };
  }
  if (event.type === 'assistant/message' && event.sourceEventSeqs !== undefined) {
    throw new Error('assistant/message cannot carry sourceEventSeqs');
  }
  if (event.sourceEventSeqs !== undefined) {
    if (!Array.isArray(event.sourceEventSeqs) || event.sourceEventSeqs.length === 0) throw new Error('sourceEventSeqs must be non-empty');
    const unique = new Set<number>();
    for (const source of event.sourceEventSeqs) {
      if (!isEventSeq(source) || source >= event.seq || unique.has(source)) throw new Error('sourceEventSeqs must uniquely cite earlier events');
      unique.add(source);
    }
  }
  return operation;
}

/** 校验单个事件信封、JSON、事件类型及局部表面规则。 */
export function parseDshSessionEvent(value: unknown, expectedSeq?: number): DshSessionEvent {
  const record = asRecord(value, 'session event');
  for (const key of Object.keys(record)) {
    if (!ENVELOPE_FIELDS.has(key)) throw new Error(`session event has invalid field "${key}"`);
  }
  assertNonEmptyString(record.type, 'event.type');
  if (!isEventSeq(record.seq)) throw new Error('event.seq must be a non-negative safe integer');
  if (expectedSeq !== undefined && record.seq !== expectedSeq) throw new Error(`event seq ${record.seq} does not match ${expectedSeq}`);
  if (typeof record.time !== 'number' || !Number.isSafeInteger(record.time)) throw new Error('event.time must be a safe integer');
  if (!Object.hasOwn(record, 'data') || record.data === undefined) throw new Error('event.data is required');
  if (record.ignorable !== undefined && record.ignorable !== true) throw new Error('event.ignorable may only be true');
  const data = cloneDshJsonValue(record.data, new Set());
  validateKnownData(record.type, data);
  const event: DshInternalEvent = {
    type: record.type, seq: record.seq, time: record.time, data,
    ...(record.surfaceOp === undefined ? {} : { surfaceOp: record.surfaceOp }),
    ...(record.sourceEventSeqs === undefined ? {} : { sourceEventSeqs: record.sourceEventSeqs }),
    ...(record.ignorable === true ? { ignorable: true } : {}),
  };
  const operation = validateSurfaceMetadata(event);
  return {
    type: event.type, seq: event.seq, time: event.time, data: event.data,
    ...(operation === undefined ? {} : { surfaceOp: operation }),
    ...(event.sourceEventSeqs === undefined ? {} : { sourceEventSeqs: [...(event.sourceEventSeqs as readonly number[])] }),
    ...(event.ignorable === true ? { ignorable: true } : {}),
  };
}

/** 将完整日志按连续序号校验为独立副本。 */
export function parseDshSessionEventLog(value: unknown, label: string = 'session event log'): DshSessionEvent[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value.map((event, index) => parseDshSessionEvent(event, index));
}

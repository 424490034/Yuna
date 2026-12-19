/** DSH 助手模型流的无损压缩累加器。 */
import { cloneDshJsonValue } from './dshSessionEventJson';
import type { DshJsonObject, DshTokenUsage } from './dshSessionEventTypes';
import type {
  DshAssistantStreamRecord,
  DshContentBlock,
  DshFileAttachmentRef,
  DshFinishReason,
  DshImageAttachmentRef,
  DshImageMediaType,
  DshLlmFailure,
  DshReplayEnvelope,
  DshStreamChunk,
  DshTimedStreamChunk,
} from './dshAssistantStreamTypes';

/** 累加期间仍会追加片段的文本运行记录。 */
interface MutableTextRun {
  type: 'text-chunks' | 'reasoning-chunks';
  time0: number;
  index: number;
  dt: number[];
  texts: string[];
  lastTime: number;
}

/** 累加期间仍会追加原始参数的运行记录。 */
interface MutableToolRun {
  type: 'tool-call-chunks';
  time0: number;
  index: number;
  dt: number[];
  id: string;
  name?: string;
  args: string[];
  lastTime: number;
}

/** 原始块记录。 */
interface MutableRawRecord {
  type: 'chunk';
  time: number;
  chunk: DshStreamChunk;
}

/** 累加器可写的全部记录。 */
type MutableRecord = MutableTextRun | MutableToolRun | MutableRawRecord;

/** 校验安全整数时间。 */
function assertSafeTime(value: number): number {
  if (!Number.isSafeInteger(value)) throw new TypeError(`DSH stream time must be a safe integer, got ${String(value)}`);
  return value;
}

/** 校验非负且不为负零的安全整数索引。 */
function assertSafeIndex(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) {
    throw new TypeError(`${label} index must be a non-negative safe integer`);
  }
  return value;
}

/** 通过 JSON 克隆证明块可无损持久化。 */
function cloneChunk(chunk: DshStreamChunk): DshStreamChunk {
  return cloneDshJsonValue(chunk) as unknown as DshStreamChunk;
}

/** 计算两个安全时间之间可逆的安全差值。 */
function safeGap(previous: number, next: number): number | undefined {
  const gap = next - previous;
  return Number.isSafeInteger(gap) && previous + gap === next ? gap : undefined;
}

/** 深度冻结已克隆的 JSON 数据，避免调用方修改快照。 */
function deepFreezeJson<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreezeJson(child);
    Object.freeze(value);
  }
  return value;
}

/** 将运行记录转成脱离累加器的不可变持久记录。 */
function freezeRecord(record: MutableRecord): DshAssistantStreamRecord {
  if (record.type === 'chunk') {
    return deepFreezeJson({ type: 'chunk', time: record.time, chunk: cloneChunk(record.chunk) });
  }
  if (record.type === 'tool-call-chunks') {
    const durable: DshAssistantStreamRecord = {
      type: 'tool-call-chunks',
      time0: record.time0,
      index: record.index,
      dt: [...record.dt],
      id: record.id,
      ...Object.hasOwn(record, 'name') ? { name: record.name } : {},
      args: [...record.args],
    };
    return deepFreezeJson(durable);
  }
  const durable: DshAssistantStreamRecord = {
    type: record.type,
    time0: record.time0,
    index: record.index,
    dt: [...record.dt],
    texts: [...record.texts],
  };
  return deepFreezeJson(durable);
}

/** 官方 DSH 助手流记录累加器。 */
export class DshAssistantStreamAccumulator {
  /** 当前按到达顺序压缩的记录。 */
  private readonly records: MutableRecord[] = [];

  /** 推入一个带真实到达时间的模型块，并返回脱离内部状态的副本。 */
  push(value: DshTimedStreamChunk): DshTimedStreamChunk {
    const time = assertSafeTime(value.time);
    const chunk = parseDshStreamChunk(value.chunk);
    const timed = deepFreezeJson({ time, chunk: cloneChunk(chunk) });
    const previous = this.records.at(-1);
    if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
      assertSafeIndex(chunk.index, chunk.type);
      if (typeof chunk.text !== 'string') throw new TypeError(`${chunk.type} text must be a string`);
      const type = chunk.type === 'text-delta' ? 'text-chunks' : 'reasoning-chunks';
      const gap = previous?.type === type ? safeGap(previous.lastTime, time) : undefined;
      if (previous?.type === type && previous.index === chunk.index && gap !== undefined) {
        previous.dt.push(gap);
        previous.texts.push(chunk.text);
        previous.lastTime = time;
      } else {
        this.records.push({ type, time0: time, index: chunk.index, dt: [], texts: [chunk.text], lastTime: time });
      }
      return timed;
    }
    if (chunk.type === 'tool-call-delta') {
      assertSafeIndex(chunk.index, chunk.type);
      if (typeof chunk.id !== 'string') throw new TypeError('tool-call-delta id must be a string');
      if (Object.hasOwn(chunk, 'name') && typeof chunk.name !== 'string') {
        throw new TypeError('tool-call-delta name must be a string');
      }
      if (typeof chunk.argumentsDelta !== 'string') throw new TypeError('tool-call-delta argumentsDelta must be a string');
      if (chunk.id.length === 0 || chunk.name === '') {
        this.records.push({ type: 'chunk', time, chunk });
        return timed;
      }
      const gap = previous?.type === 'tool-call-chunks' ? safeGap(previous.lastTime, time) : undefined;
      const sameName = previous?.type === 'tool-call-chunks'
        && Object.hasOwn(previous, 'name') === Object.hasOwn(chunk, 'name')
        && previous.name === chunk.name;
      if (previous?.type === 'tool-call-chunks'
        && previous.index === chunk.index
        && previous.id === chunk.id
        && sameName
        && gap !== undefined) {
        previous.dt.push(gap);
        previous.args.push(chunk.argumentsDelta);
        previous.lastTime = time;
      } else {
        this.records.push({
          type: 'tool-call-chunks',
          time0: time,
          index: chunk.index,
          dt: [],
          id: chunk.id,
          ...Object.hasOwn(chunk, 'name') ? { name: chunk.name } : {},
          args: [chunk.argumentsDelta],
          lastTime: time,
        });
      }
      return timed;
    }
    if (chunk.type === 'block-start' || chunk.type === 'block-end' || chunk.type === 'usage' || chunk.type === 'finish') {
      this.records.push({ type: 'chunk', time, chunk });
      return timed;
    }
    throw new TypeError('unsupported DSH assistant stream chunk');
  }

  /** 返回当前尝试的独立、不可变压缩记录。 */
  snapshot(): readonly DshAssistantStreamRecord[] {
    return Object.freeze(this.records.map(freezeRecord));
  }
}

/** 判断未知值是否为普通对象。 */
function isDshRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 校验对象字段只能来自官方公开集合，并检查必填字段。 */
function assertChunkKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  label: string,
): void {
  const allowed = new Set([...required, ...optional]);
  if (!required.every(key => Object.hasOwn(record, key))
    || Object.keys(record).some(key => !allowed.has(key))) {
    throw new TypeError(`${label} must contain only ${[...allowed].join(', ')}`);
  }
}

/** 校验无损 JSON 对象并返回独立副本。 */
function parseJsonObject(value: unknown, label: string): DshJsonObject {
  if (!isDshRecord(value)) throw new TypeError(`${label} must be an object`);
  const cloned = cloneDshJsonValue(value);
  if (!isDshRecord(cloned)) throw new TypeError(`${label} must remain an object`);
  return cloned;
}

/** 校验非负安全整数计数。 */
function parseTokenCount(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) {
    throw new TypeError(`${label} must be a non-negative safe integer`);
  }
  return value;
}

/** 校验官方计数字段并保留缺省字段与显式零值的区别。 */
function parseDshTokenUsage(value: unknown): DshTokenUsage {
  if (!isDshRecord(value)) throw new TypeError('usage must be an object');
  assertChunkKeys(
    value,
    ['inputTokens', 'outputTokens'],
    ['totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens'],
    'usage',
  );
  const inputTokens = parseTokenCount(value.inputTokens, 'usage.inputTokens');
  const outputTokens = parseTokenCount(value.outputTokens, 'usage.outputTokens');
  const totalTokens = Object.hasOwn(value, 'totalTokens')
    ? parseTokenCount(value.totalTokens, 'usage.totalTokens') : undefined;
  const cacheReadTokens = Object.hasOwn(value, 'cacheReadTokens')
    ? parseTokenCount(value.cacheReadTokens, 'usage.cacheReadTokens') : undefined;
  const cacheWriteTokens = Object.hasOwn(value, 'cacheWriteTokens')
    ? parseTokenCount(value.cacheWriteTokens, 'usage.cacheWriteTokens') : undefined;
  const reasoningTokens = Object.hasOwn(value, 'reasoningTokens')
    ? parseTokenCount(value.reasoningTokens, 'usage.reasoningTokens') : undefined;
  return {
    inputTokens,
    outputTokens,
    ...totalTokens === undefined ? {} : { totalTokens },
    ...cacheReadTokens === undefined ? {} : { cacheReadTokens },
    ...cacheWriteTokens === undefined ? {} : { cacheWriteTokens },
    ...reasoningTokens === undefined ? {} : { reasoningTokens },
  };
}

/** 校验官方模型失败事实。 */
function parseDshLlmFailure(value: unknown): DshLlmFailure {
  if (!isDshRecord(value)) throw new TypeError('finish failure must be an object');
  assertChunkKeys(
    value,
    ['message', 'code'],
    ['status', 'providerRetryAfterMs', 'requestId', 'offloadImages'],
    'finish failure',
  );
  if (typeof value.message !== 'string' || typeof value.code !== 'string') {
    throw new TypeError('finish failure message and code must be strings');
  }
  const status = Object.hasOwn(value, 'status')
    ? parseTokenCount(value.status, 'finish failure status') : undefined;
  const providerRetryAfterMs = Object.hasOwn(value, 'providerRetryAfterMs')
    ? parseTokenCount(value.providerRetryAfterMs, 'finish failure providerRetryAfterMs') : undefined;
  if (Object.hasOwn(value, 'requestId') && typeof value.requestId !== 'string') {
    throw new TypeError('finish failure requestId must be a string');
  }
  const offloadImages = Object.hasOwn(value, 'offloadImages')
    ? parseTokenCount(value.offloadImages, 'finish failure offloadImages') : undefined;
  return {
    message: value.message,
    code: value.code,
    ...status === undefined ? {} : { status },
    ...providerRetryAfterMs === undefined ? {} : { providerRetryAfterMs },
    ...typeof value.requestId !== 'string' ? {} : { requestId: value.requestId },
    ...offloadImages === undefined ? {} : { offloadImages },
  };
}

/** 校验附件公开标识和显示名。 */
function parseAttachmentId(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new TypeError(`${label} must be a non-empty string`);
  return value;
}

/** 校验附件字节数。 */
function parseAttachmentBytes(value: unknown, label: string): number {
  return parseTokenCount(value, label);
}

/** 校验图像或文件附件的公开引用。 */
function parseImageAttachment(value: unknown): DshImageAttachmentRef {
  if (!isDshRecord(value)) throw new TypeError('image attachment must be an object');
  assertChunkKeys(value, ['attachmentId', 'mediaType', 'bytes', 'width', 'height'], ['name', 'originalDimensions'], 'image attachment');
  const mediaTypes: readonly DshImageMediaType[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  if (typeof value.mediaType !== 'string' || !mediaTypes.includes(value.mediaType as DshImageMediaType)) {
    throw new TypeError('image attachment mediaType is not supported');
  }
  const bytes = parseAttachmentBytes(value.bytes, 'image attachment bytes');
  const width = parseTokenCount(value.width, 'image attachment width');
  const height = parseTokenCount(value.height, 'image attachment height');
  if (bytes === 0 || width === 0 || height === 0) throw new TypeError('image attachment byte length and dimensions must be positive');
  if (Object.hasOwn(value, 'name') && typeof value.name !== 'string') throw new TypeError('image attachment name must be a string');
  if (Object.hasOwn(value, 'originalDimensions')) {
    const dimensions = value.originalDimensions;
    if (!isDshRecord(dimensions)) throw new TypeError('image attachment originalDimensions must be an object');
    assertChunkKeys(dimensions, ['width', 'height'], [], 'image attachment originalDimensions');
    if (parseTokenCount(dimensions.width, 'original width') === 0 || parseTokenCount(dimensions.height, 'original height') === 0) {
      throw new TypeError('image attachment original dimensions must be positive');
    }
  }
  const original = Object.hasOwn(value, 'originalDimensions')
    ? value.originalDimensions as Record<string, unknown> : undefined;
  return {
    attachmentId: parseAttachmentId(value.attachmentId, 'image attachment attachmentId'),
    mediaType: value.mediaType as DshImageMediaType,
    bytes,
    width,
    height,
    ...Object.hasOwn(value, 'name') ? { name: value.name as string } : {},
    ...original === undefined ? {} : {
      originalDimensions: { width: original.width as number, height: original.height as number },
    },
  };
}

/** 校验文件附件的公开引用。 */
function parseFileAttachment(value: unknown): DshFileAttachmentRef {
  if (!isDshRecord(value)) throw new TypeError('file attachment must be an object');
  assertChunkKeys(value, ['attachmentId', 'name', 'bytes'], [], 'file attachment');
  if (typeof value.name !== 'string' || value.name.length === 0) throw new TypeError('file attachment name must be a non-empty string');
  return {
    attachmentId: parseAttachmentId(value.attachmentId, 'file attachment attachmentId'),
    name: value.name,
    bytes: parseAttachmentBytes(value.bytes, 'file attachment bytes'),
  };
}

/** 校验官方已知内容块；未知块作为插件扩展块无损保留。 */
function parseDshContentBlock(value: unknown): DshContentBlock {
  if (!isDshRecord(value) || typeof value.type !== 'string' || value.type.length === 0) {
    throw new TypeError('block-end block must be an object with a non-empty type');
  }
  if (value.type === 'text' || value.type === 'reasoning') {
    assertChunkKeys(value, ['type', 'text'], [], `${value.type} block`);
    if (typeof value.text !== 'string') throw new TypeError(`${value.type} block text must be a string`);
    return { type: value.type, text: value.text };
  }
  if (value.type === 'image') {
    assertChunkKeys(value, ['type', 'attachment'], ['offloaded'], 'image block');
    if (Object.hasOwn(value, 'offloaded') && value.offloaded !== true) throw new TypeError('image block offloaded must be true');
    return {
      type: value.type,
      attachment: parseImageAttachment(value.attachment),
      ...Object.hasOwn(value, 'offloaded') ? { offloaded: true } : {},
    };
  }
  if (value.type === 'file') {
    assertChunkKeys(value, ['type', 'attachment'], [], 'file block');
    return { type: value.type, attachment: parseFileAttachment(value.attachment) };
  }
  if (value.type === 'tool-call') {
    assertChunkKeys(value, ['type', 'id', 'name', 'arguments'], [], 'tool-call block');
    if (typeof value.id !== 'string' || value.id.length === 0 || typeof value.name !== 'string' || value.name.length === 0
      || typeof value.arguments !== 'string') {
      throw new TypeError('tool-call block id, name and arguments must be strings with non-empty id and name');
    }
    return { type: value.type, id: value.id, name: value.name, arguments: value.arguments };
  }
  if (value.type === 'tool-addition' || value.type === 'tool-removal') {
    assertChunkKeys(value, ['type', 'toolName'], [], `${value.type} block`);
    if (typeof value.toolName !== 'string' || value.toolName.length === 0) {
      throw new TypeError(`${value.type} block toolName must be a non-empty string`);
    }
    return { type: value.type, toolName: value.toolName };
  }
  const custom = parseJsonObject(value, 'custom content block');
  return { ...custom, type: typeof custom.type === 'string' ? custom.type : value.type };
}

/** 校验适配器重放信封及其逐块元数据。 */
function parseDshReplayEnvelope(value: unknown): DshReplayEnvelope {
  if (!isDshRecord(value)) throw new TypeError('finish replayState must be an object');
  assertChunkKeys(value, ['response'], ['blocks'], 'finish replayState');
  const response = cloneDshJsonValue(value.response);
  if (!Object.hasOwn(value, 'blocks')) return { response };
  if (!Array.isArray(value.blocks)) throw new TypeError('finish replayState blocks must be an array');
  const blocks = value.blocks.map((block) => cloneDshJsonValue(block));
  return { response, blocks };
}

/** 校验可扩展的流结束原因，并严格检查内置种类。 */
function parseDshFinishReason(value: unknown): DshFinishReason {
  if (!isDshRecord(value) || typeof value.kind !== 'string' || value.kind.length === 0) {
    throw new TypeError('finish reason must be an object with a non-empty kind');
  }
  if (value.kind === 'stop' || value.kind === 'tool-calls' || value.kind === 'max-tokens') {
    assertChunkKeys(value, ['kind'], [], 'finish reason');
    return { kind: value.kind };
  }
  if (value.kind === 'aborted' || value.kind === 'error') {
    assertChunkKeys(value, ['kind', 'failure'], [], 'finish reason');
    return { kind: value.kind, failure: parseDshLlmFailure(value.failure) };
  }
  const custom = parseJsonObject(value, 'custom finish reason');
  if (typeof custom.kind !== 'string' || custom.kind.length === 0) {
    throw new TypeError('custom finish reason must keep its non-empty kind');
  }
  return { ...custom, kind: custom.kind };
}

/** 校验一个官方模型流块并返回脱离调用方状态的副本。 */
export function parseDshStreamChunk(value: unknown): DshStreamChunk {
  if (!isDshRecord(value) || typeof value.type !== 'string') {
    throw new TypeError('DSH stream chunk must be an object with a string type');
  }
  if (value.type === 'block-start') {
    assertChunkKeys(value, ['type', 'index', 'blockType'], [], 'block-start');
    if (typeof value.blockType !== 'string' || value.blockType.length === 0) {
      throw new TypeError('block-start blockType must be a non-empty string');
    }
    return { type: value.type, index: assertSafeIndex(value.index as number, value.type), blockType: value.blockType };
  }
  if (value.type === 'text-delta' || value.type === 'reasoning-delta') {
    assertChunkKeys(value, ['type', 'index', 'text'], [], value.type);
    if (typeof value.text !== 'string') throw new TypeError(`${value.type} text must be a string`);
    return { type: value.type, index: assertSafeIndex(value.index as number, value.type), text: value.text };
  }
  if (value.type === 'tool-call-delta') {
    assertChunkKeys(value, ['type', 'index', 'id', 'argumentsDelta'], ['name'], value.type);
    if (typeof value.id !== 'string' || typeof value.argumentsDelta !== 'string') {
      throw new TypeError('tool-call-delta id and argumentsDelta must be strings');
    }
    if (Object.hasOwn(value, 'name') && typeof value.name !== 'string') {
      throw new TypeError('tool-call-delta name must be a string');
    }
    return {
      type: value.type,
      index: assertSafeIndex(value.index as number, value.type),
      id: value.id,
      ...Object.hasOwn(value, 'name') ? { name: value.name as string } : {},
      argumentsDelta: value.argumentsDelta,
    };
  }
  if (value.type === 'block-end') {
    assertChunkKeys(value, ['type', 'index', 'block'], [], value.type);
    return {
      type: value.type,
      index: assertSafeIndex(value.index as number, value.type),
      block: parseDshContentBlock(value.block),
    };
  }
  if (value.type === 'usage') {
    assertChunkKeys(value, ['type', 'usage'], [], value.type);
    return { type: value.type, usage: parseDshTokenUsage(value.usage) };
  }
  if (value.type === 'finish') {
    assertChunkKeys(value, ['type', 'reason'], ['replayState'], value.type);
    return {
      type: value.type,
      reason: parseDshFinishReason(value.reason),
      ...Object.hasOwn(value, 'replayState')
        ? { replayState: parseDshReplayEnvelope(value.replayState) } : {},
    };
  }
  throw new TypeError(`unsupported DSH assistant stream chunk ${JSON.stringify(value.type)}`);
}

/** 校验一个台账记录并返回规范化副本。 */
export function parseDshAssistantStreamRecord(value: unknown): DshAssistantStreamRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('DSH assistant stream record must be an object');
  }
  const record = value as Record<string, unknown>;
  if (record.type === 'text-chunks' || record.type === 'reasoning-chunks') {
    assertExactKeys(record, ['type', 'time0', 'index', 'dt', 'texts'], record.type);
    const texts = assertStringArray(record.texts, `${record.type} texts`);
    if (texts.length === 0) throw new TypeError(`${record.type} texts must be non-empty`);
    validateRun(record, texts.length, record.type);
    return deepFreezeJson({
      type: record.type,
      time0: record.time0 as number,
      index: record.index as number,
      dt: [...record.dt as number[]],
      texts,
    });
  }
  if (record.type === 'tool-call-chunks') {
    const keys = Object.hasOwn(record, 'name')
      ? ['type', 'time0', 'index', 'dt', 'id', 'name', 'args']
      : ['type', 'time0', 'index', 'dt', 'id', 'args'];
    assertExactKeys(record, keys, record.type);
    const args = assertStringArray(record.args, 'tool-call-chunks args');
    if (args.length === 0) throw new TypeError('tool-call-chunks args must be non-empty');
    if (typeof record.id !== 'string' || record.id.length === 0) {
      throw new TypeError('tool-call-chunks id must be a non-empty string');
    }
    if (record.name !== undefined && (typeof record.name !== 'string' || record.name.length === 0)) {
      throw new TypeError('tool-call-chunks name must be a non-empty string');
    }
    validateRun(record, args.length, record.type);
    return deepFreezeJson({
      type: 'tool-call-chunks',
      time0: record.time0 as number,
      index: record.index as number,
      dt: [...record.dt as number[]],
      id: record.id,
      ...Object.hasOwn(record, 'name') ? { name: record.name as string } : {},
      args,
    });
  }
  if (record.type === 'chunk') {
    assertExactKeys(record, ['type', 'time', 'chunk'], 'chunk');
    const time = assertSafeTime(record.time as number);
    if (record.chunk === null || typeof record.chunk !== 'object' || Array.isArray(record.chunk)) {
      throw new TypeError('DSH raw chunk must be an object');
    }
    const chunk = parseDshStreamChunk(record.chunk);
    return deepFreezeJson({ type: 'chunk', time, chunk });
  }
  throw new TypeError(`unsupported DSH assistant stream record ${JSON.stringify(record.type)}`);
}

/** 校验完整记录数组并返回独立副本。 */
export function parseDshAssistantStream(value: unknown): readonly DshAssistantStreamRecord[] {
  if (!Array.isArray(value)) throw new TypeError('DSH assistant stream must be an array');
  return Object.freeze(value.map(parseDshAssistantStreamRecord));
}

/** 验证记录字段集合严格符合官方结构。 */
function assertExactKeys(record: Record<string, unknown>, expected: readonly string[], label: string): void {
  if (Object.keys(record).length !== expected.length || !expected.every(key => Object.hasOwn(record, key))) {
    throw new TypeError(`${label} DSH assistant stream record must contain exactly ${expected.join(', ')}`);
  }
}

/** 验证字符串数组。 */
function assertStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string')) {
    throw new TypeError(`${label} must be a string array`);
  }
  return [...value];
}

/** 验证一次压缩运行的索引、时间戳和差分数组。 */
function validateRun(record: Record<string, unknown>, memberCount: number, label: string): void {
  assertSafeTime(record.time0 as number);
  assertSafeIndex(record.index as number, label);
  if (!Array.isArray(record.dt) || record.dt.some(value => typeof value !== 'number' || !Number.isSafeInteger(value))) {
    throw new TypeError(`${label} dt must contain safe integers`);
  }
  if (record.dt.length !== memberCount - 1) {
    throw new TypeError(`${label} dt length must be one less than its members`);
  }
  let time = record.time0 as number;
  for (const gap of record.dt as number[]) {
    time += gap;
    if (!Number.isSafeInteger(time)) throw new TypeError(`${label} member times must stay safe integers`);
  }
}



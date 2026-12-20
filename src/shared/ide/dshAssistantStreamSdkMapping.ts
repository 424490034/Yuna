/** AI SDK 原始事件到 DSH 用量、终止原因与失败事实的严格映射。 */
import type { DshTokenUsage } from './dshSessionEventTypes';
import type { DshFinishReason, DshLlmFailure } from './dshAssistantStreamTypes';

/** 映射结果；无法证明语义时只给出诊断，不生成伪事实。 */
export interface DshStreamMapping<T> {
  readonly value?: T;
  readonly diagnostic?: string;
}

/** 读取普通对象。 */
export function readDshPartRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 判断值是否为可写入 DSH 计数的非负整数。 */
function readCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0)
    ? value
    : undefined;
}

/** 将 AI SDK 的总输入计数拆成 DSH 要求的无缓存输入与缓存输入。 */
export function mapDshTokenUsage(value: unknown): DshStreamMapping<DshTokenUsage> {
  const usage = readDshPartRecord(value);
  if (usage === undefined) return { diagnostic: 'AI SDK usage is not an object' };
  const inputTotal = readCount(usage.inputTokens);
  const outputTokens = readCount(usage.outputTokens);
  if (inputTotal === undefined || outputTokens === undefined) {
    return { diagnostic: 'AI SDK usage lacks reliable inputTokens or outputTokens' };
  }
  const details = readDshPartRecord(usage.inputTokenDetails);
  const reportedNoCache = readCount(details?.noCacheTokens);
  const cacheReadTokens = readCount(details?.cacheReadTokens);
  const cacheWriteTokens = readCount(details?.cacheWriteTokens);
  let inputTokens = reportedNoCache;
  if (inputTokens === undefined && cacheReadTokens !== undefined && cacheWriteTokens !== undefined) {
    const cachedTotal = cacheReadTokens + cacheWriteTokens;
    if (Number.isSafeInteger(cachedTotal) && cachedTotal <= inputTotal) inputTokens = inputTotal - cachedTotal;
  }
  if (inputTokens === undefined) {
    return { diagnostic: 'AI SDK usage cannot prove uncached inputTokens without explicit cache details' };
  }
  const totalTokens = readCount(usage.totalTokens);
  const outputDetails = readDshPartRecord(usage.outputTokenDetails);
  const reasoningTokens = readCount(outputDetails?.reasoningTokens) ?? readCount(usage.reasoningTokens);
  return {
    value: {
      inputTokens,
      outputTokens,
      ...totalTokens === undefined ? {} : { totalTokens },
      ...cacheReadTokens === undefined ? {} : { cacheReadTokens },
      ...cacheWriteTokens === undefined ? {} : { cacheWriteTokens },
      ...reasoningTokens === undefined ? {} : { reasoningTokens },
    },
  };
}

/** 从真实错误对象提取可核实的失败事实。 */
export function mapDshStreamFailure(value: unknown): DshStreamMapping<DshLlmFailure> {
  const record = readDshPartRecord(value);
  const message = typeof value === 'string'
    ? value
    : typeof record?.message === 'string'
      ? record.message
      : value instanceof Error && value.message.length > 0
        ? value.message
        : undefined;
  if (message === undefined || message.length === 0) return { diagnostic: 'AI SDK error has no readable message' };
  const candidateCode = record?.code;
  const code = typeof candidateCode === 'string' && candidateCode.length > 0 ? candidateCode : 'AI_SDK_ERROR';
  const candidateStatus = record?.statusCode ?? record?.status;
  const status = typeof candidateStatus === 'number' && Number.isSafeInteger(candidateStatus) ? candidateStatus : undefined;
  const retryAfter = readCount(record?.providerRetryAfterMs);
  const requestId = typeof record?.requestId === 'string' && record.requestId.length > 0 ? record.requestId : undefined;
  return {
    value: {
      message,
      code,
      ...status === undefined ? {} : { status },
      ...retryAfter === undefined ? {} : { providerRetryAfterMs: retryAfter },
      ...requestId === undefined ? {} : { requestId },
    },
  };
}

/** 将 AI SDK 的统一终止原因映射为有充分语义依据的 DSH 原因。 */
export function mapDshFinishReason(
  reason: unknown,
  failure?: DshLlmFailure,
): DshStreamMapping<DshFinishReason> {
  if (reason === 'stop') return { value: { kind: 'stop' } };
  if (reason === 'length') return { value: { kind: 'max-tokens' } };
  if (reason === 'tool-calls') return { value: { kind: 'tool-calls' } };
  if (reason === 'error' || reason === 'aborted') {
    if (failure === undefined) return { diagnostic: `AI SDK ${reason} finish lacks a proved failure payload` };
    return { value: { kind: reason, failure } };
  }
  if (reason === 'content-filter' || reason === 'other') {
    return { diagnostic: `AI SDK finish reason "${reason}" has no lossless DSH mapping` };
  }
  return { diagnostic: `unknown AI SDK finish reason ${JSON.stringify(reason)}` };
}

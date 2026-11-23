/**
 * titleUsageCore — 标题副调用用量归因（纯 core）。
 * 标题请求独立于会话主流计费，按 purpose=title 入账；同一逻辑请求只入账一次。
 */
import { createHash } from 'node:crypto';
import type { AccumulatedUsage } from '../../core/usageObserver';
import { sideChannelCategory } from '../stats/sideChannelsCore';
import { createUsageLedger } from './usageLedgerCore';
import type { IdeUsageEvent } from './usageStatsService';

/** 标题副调用用途标记 */
export const TITLE_USAGE_PURPOSE = 'title';

/** 标题用量所属 side channel 类别（聚合查询直接引用，避免重复映射） */
export const TITLE_SIDE_CHANNEL_CATEGORY = sideChannelCategory(TITLE_USAGE_PURPOSE);

/** 标题用量逻辑账本（同一次标题请求重复结算只入账一次） */
const titleUsageLedger = createUsageLedger({ maxKeys: 2048 });

/** 标题用量归因输入 */
export interface TitleUsageInput {
  /** 所属会话线程 id */
  threadId?: string;
  /** 实际调用的模型 id */
  modelId: string;
  /** 运行时 provider key */
  providerId?: string;
  /** 生成标题所用的用户文本 */
  userText: string;
  /** 助手预览文本 */
  assistantPreview?: string;
  /** 本次请求用量（无用量时不入账） */
  usage: AccumulatedUsage | null;
  /** 事件时间（毫秒，缺省当前时间） */
  at?: number;
}

/** 构造标题用量去重键：同会话同输入同模型视为同一次逻辑请求 */
export function buildTitleUsageKey(input: TitleUsageInput): string {
  const digest = createHash('sha256')
    .update(
      [
        input.threadId ?? '',
        input.modelId,
        input.userText,
        input.assistantPreview ?? '',
      ].join('\u0000'),
      'utf8',
    )
    .digest('hex')
    .slice(0, 32);
  return `${TITLE_USAGE_PURPOSE}:${digest}`;
}

/** 判断用量是否包含可入账 token */
function hasBillableTokens(usage: AccumulatedUsage): boolean {
  return (
    usage.inputTokens > 0 ||
    usage.outputTokens > 0 ||
    usage.cachedTokens > 0 ||
    usage.cachedWriteTokens > 0
  );
}

/** 构造标题用量事件（无有效用量时返回 null） */
export function buildTitleUsageEvent(input: TitleUsageInput): IdeUsageEvent | null {
  if (!input.usage || !hasBillableTokens(input.usage)) {
    return null;
  }
  return {
    at: input.at ?? Date.now(),
    modelId: input.modelId,
    ...(input.providerId ? { providerId: input.providerId } : {}),
    ...(input.threadId ? { threadId: input.threadId } : {}),
    purpose: TITLE_USAGE_PURPOSE,
    usageKey: buildTitleUsageKey(input),
    input: input.usage.inputTokens,
    output: input.usage.outputTokens,
    cacheRead: input.usage.cachedTokens,
    cacheWrite: input.usage.cachedWriteTokens,
  };
}

/** 入账一次标题用量；同一逻辑请求重复调用只入账一次 */
export function recordTitleUsageOnce(
  input: TitleUsageInput,
  sink: (event: IdeUsageEvent) => void,
): boolean {
  const event = buildTitleUsageEvent(input);
  if (!event?.usageKey) {
    return false;
  }
  if (!titleUsageLedger.claim(event.usageKey)) {
    return false;
  }
  sink(event);
  return true;
}

/** 清空标题用量账本（测试用） */
export function resetTitleUsageLedgerForTest(): void {
  titleUsageLedger.clear();
}

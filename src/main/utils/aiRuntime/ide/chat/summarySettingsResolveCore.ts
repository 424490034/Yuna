/**
 * summarySettingsResolveCore — 常规历史摘要预算与 handoff 超时设置读取（纯函数）
 *
 * 口径：
 * - 摘要输出预算正式 id 为 `compaction.summaryMaxTokens`（根级 compaction 对象）；
 * - 摘要预留正式 id 为 `compaction.reserveTokens`（可选，缺省按有效窗口 15% 推导）；
 * - handoff 墙钟超时正式 id 为 `compaction.handoffTimeoutSeconds`（秒；0/缺省关闭）；
 * - 兼容 `agent.compaction.*`（agent 子域嵌套）与旧扁平键 `agent.*`；
 * - 0 / 缺省 / 非法值一律视为「自动」，返回 undefined，由预算核心按设计公式推导。
 */

import { resolveHandoffTimeoutMs } from '../../prompt/compactionSettings';

/** 摘要输出预算正式设置 id（与设置目录注册项一致） */
export const SUMMARY_MAX_TOKENS_SETTING_ID = 'compaction.summaryMaxTokens';

/** 摘要预留正式设置 id（可选；未注册 UI，手改设置可配） */
export const SUMMARY_RESERVE_TOKENS_SETTING_ID = 'compaction.reserveTokens';

/** handoff 生成墙钟超时正式设置 id（秒；0/缺省关闭） */
export const HANDOFF_TIMEOUT_SECONDS_SETTING_ID = 'compaction.handoffTimeoutSeconds';

/** 按点分路径取嵌套值（任一层缺失或非对象返回 undefined） */
function nestedGet(root: Record<string, unknown>, path: readonly string[]): unknown {
  let cursor: unknown = root;
  for (const segment of path) {
    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

/** 归一显式值：仅正有限整数有效，其余（含 0）视为未设置 */
function normalizeConfigured(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return Math.max(1, Math.floor(value));
}

/** 摘要输出预算设置候选路径（按优先级：正式 > agent 嵌套 > 旧扁平） */
const SUMMARY_MAX_TOKENS_PATHS: readonly (readonly string[])[] = [
  ['compaction', 'summaryMaxTokens'],
  ['agent', 'compaction', 'summaryMaxTokens'],
  ['agent', 'summaryMaxTokens'],
];

/** 摘要预留设置候选路径（按优先级：正式 > agent 嵌套 > 旧扁平） */
const SUMMARY_RESERVE_TOKENS_PATHS: readonly (readonly string[])[] = [
  ['compaction', 'reserveTokens'],
  ['agent', 'compaction', 'reserveTokens'],
  ['agent', 'reserveTokens'],
];

/** handoff 超时设置候选路径（按优先级：正式 > agent 嵌套 > 旧扁平） */
const HANDOFF_TIMEOUT_SECONDS_PATHS: readonly (readonly string[])[] = [
  ['compaction', 'handoffTimeoutSeconds'],
  ['agent', 'compaction', 'handoffTimeoutSeconds'],
  ['agent', 'handoffTimeoutSeconds'],
];

/** 按候选路径依次解析正有限整数设置值 */
function resolvePositiveSetting(
  root: Record<string, unknown>,
  paths: readonly (readonly string[])[],
): number | undefined {
  for (const path of paths) {
    const normalized = normalizeConfigured(nestedGet(root, path));
    if (normalized !== undefined) {
      return normalized;
    }
  }
  return undefined;
}

/**
 * 从设置根快照解析显式摘要输出预算。
 *
 * @param root 设置根快照（IdeYunaSettingsStore 值）
 * @returns 正整数值；0 / 缺省 / 非法返回 undefined（自动）
 */
export function resolveSummaryMaxTokensSetting(
  root: Record<string, unknown>,
): number | undefined {
  return resolvePositiveSetting(root, SUMMARY_MAX_TOKENS_PATHS);
}

/**
 * 从设置根快照解析显式压缩预留；缺省返回 undefined（按有效窗口 15% 推导）。
 *
 * @param root 设置根快照（IdeYunaSettingsStore 值）
 * @returns 正整数值；0 / 缺省 / 非法返回 undefined（自动）
 */
export function resolveCompactionReserveTokensSetting(
  root: Record<string, unknown>,
): number | undefined {
  return resolvePositiveSetting(root, SUMMARY_RESERVE_TOKENS_PATHS);
}

/**
 * 从设置根快照解析 handoff 生成超时（秒）。
 *
 * @param root 设置根快照（IdeYunaSettingsStore 值）
 * @returns 正整秒数；0 / 缺省 / 非法返回 undefined（关闭）
 */
export function resolveHandoffTimeoutSecondsSetting(
  root: Record<string, unknown>,
): number | undefined {
  return resolvePositiveSetting(root, HANDOFF_TIMEOUT_SECONDS_PATHS);
}

/**
 * 从设置根快照解析 handoff 墙钟超时（毫秒），供压缩链路设置请求超时。
 *
 * @param root 设置根快照（IdeYunaSettingsStore 值）
 * @returns 超时毫秒；0 表示不设限（回落调用方默认超时）
 */
export function resolveHandoffTimeoutMsFromSettings(
  root: Record<string, unknown>,
): number {
  return resolveHandoffTimeoutMs(resolveHandoffTimeoutSecondsSetting(root));
}

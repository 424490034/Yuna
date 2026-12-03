/**
 * summarySettingsResolveCore — 常规历史摘要输出预算设置读取（纯函数）
 *
 * 口径：
 * - 正式设置 id 为 `compaction.summaryMaxTokens`（根级 compaction 对象）；
 * - 兼容 `agent.compaction.summaryMaxTokens`（agent 子域嵌套）与旧扁平键 `agent.summaryMaxTokens`；
 * - 0 / 缺省 / 非法值一律视为「自动」，返回 undefined，由预算核心按 OMP 公式推导。
 */

/** 摘要输出预算正式设置 id（与设置目录注册项一致） */
export const SUMMARY_MAX_TOKENS_SETTING_ID = 'compaction.summaryMaxTokens';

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

/**
 * 从设置根快照解析显式摘要输出预算。
 *
 * @param root 设置根快照（IdeYunaSettingsStore 值）
 * @returns 正整数值；0 / 缺省 / 非法返回 undefined（自动）
 */
export function resolveSummaryMaxTokensSetting(
  root: Record<string, unknown>,
): number | undefined {
  for (const path of SUMMARY_MAX_TOKENS_PATHS) {
    const normalized = normalizeConfigured(nestedGet(root, path));
    if (normalized !== undefined) {
      return normalized;
    }
  }
  return undefined;
}

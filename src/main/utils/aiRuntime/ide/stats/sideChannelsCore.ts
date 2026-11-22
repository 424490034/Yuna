/**
 * sideChannelsCore — 用量事件 side channel 归类（纯函数）
 *
 * 口径：
 * - 会话轮次（主轮/失败轮/子代理/团队/后台）不属于 side channel；
 * - 轮外模型调用（标题、缓存预热、评审等）按用途归入 side channel 类别；
 * - 用途 `base:detail` 归入 base 类别；未知用途自成一类；
 * - 判定类模型按 api 识别，与模型/provider 命名无关。
 */

/** 已丢弃轮次的用途标记：用量仍属会话轮次，不算 side channel */
export const DISCARDED_TURN_PURPOSE = 'discarded-turn';

/** 会话轮次用途（不是 side channel） */
const TURN_PURPOSES: ReadonlySet<string> = new Set([
  'turn',
  'turn-error',
  'subagent',
  'team',
  'background',
  DISCARDED_TURN_PURPOSE,
]);

/** side channel 类别 → 覆盖的用途清单 */
export const SIDE_CHANNEL_CATEGORIES: Record<string, readonly string[]> = {
  title: ['title', 'title-fork', 'title-drift'],
  progress: ['job-widget', 'job-caption', 'task-completion-probe'],
  judge: ['judge', 'judge_batch'],
  find: ['find'],
  thinking: ['auto-thinking'],
  visualization: ['auto-graph'],
  workflow: ['auto-prewalk', 'auto-parallel', 'unexpected-stop'],
  memory: ['memory', 'memory-relevance'],
  rules: ['ttsr'],
  composer: ['composer-prediction'],
  cache: ['cache-warm'],
};

/** 用途 → 类别索引（构建一次，读取时查表） */
const CATEGORY_BY_PURPOSE = new Map<string, string>();
for (const category of Object.keys(SIDE_CHANNEL_CATEGORIES)) {
  for (const purpose of SIDE_CHANNEL_CATEGORIES[category]) {
    CATEGORY_BY_PURPOSE.set(purpose, category);
  }
}

/** 原生判定类模型 API（按 api 判定该类模型直答判定问题） */
export const DECISION_MODEL_APIS: ReadonlySet<string> = new Set([
  'typesafe',
  'openrouter-decisions',
  'workers-ai-systemone',
  'openai-decisions',
  'google-decisions',
  'liquid-systemone',
  'nace-systemone',
]);

/**
 * 从存储用途推导 side channel 类别
 *
 * @param purpose 用途（缺失或会话轮次返回 null）
 * @returns 类别名；会话轮次返回 null
 */
export function sideChannelCategory(purpose: string | null | undefined): string | null {
  if (typeof purpose !== 'string') {
    return null;
  }
  const normalized = purpose.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  const detailIndex = normalized.indexOf(':');
  const base = detailIndex > 0 ? normalized.slice(0, detailIndex) : normalized;
  if (TURN_PURPOSES.has(base)) {
    return null;
  }
  return CATEGORY_BY_PURPOSE.get(base) ?? base;
}

/**
 * 判断 api 是否由原生判定类模型服务
 *
 * @param api 存储的 api 名（缺失返回 false）
 * @returns 是否判定类模型
 */
export function isDecisionModelApi(api: string | null | undefined): boolean {
  if (typeof api !== 'string') {
    return false;
  }
  return DECISION_MODEL_APIS.has(api.trim().toLowerCase());
}

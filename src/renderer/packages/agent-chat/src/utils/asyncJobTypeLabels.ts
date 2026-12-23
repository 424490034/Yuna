/** asyncJobTypeLabels — 后台任务类型文案映射（bash/eval/task 本地化，其余原样展示）。 */

/** 已知任务类型 */
export const ASYNC_JOB_KNOWN_TYPES = ['bash', 'eval', 'task'] as const;

/** 已知任务类型 */
export type AsyncJobKnownType = (typeof ASYNC_JOB_KNOWN_TYPES)[number];

/** 类型到文案 key 的映射 */
const TYPE_LABEL_KEYS: Record<AsyncJobKnownType, string> = {
  bash: 'agent.asyncJobs.typeBash',
  eval: 'agent.asyncJobs.typeEval',
  task: 'agent.asyncJobs.typeTask',
};

/**
 * 归一化任务类型（去空白并转小写）。
 * @param type 原始类型
 * @returns 归一化后的类型
 */
function normalizeType(type: string): string {
  return type.trim().toLowerCase();
}

/**
 * 取任务类型的文案 key；未知类型返回 null（渲染层原样展示类型值）。
 * @param type 任务类型
 * @returns i18n key 或 null
 */
export function asyncJobTypeLabelKey(type: string): string | null {
  const normalized = normalizeType(type);
  return ASYNC_JOB_KNOWN_TYPES.includes(normalized as AsyncJobKnownType)
    ? TYPE_LABEL_KEYS[normalized as AsyncJobKnownType]
    : null;
}

/**
 * memoryTypesCore — 记忆类型体系（洋葱圈纯函数）
 * 基准：原版 memdir/memoryTypes 五类语义还原（user/feedback/project/reference/session）
 */

/** 记忆类型五类 */
export const MEMORY_TYPES = [
  'user',
  'feedback',
  'project',
  'reference',
  'session',
] as const;

/** 记忆类型 */
export type MemoryType = (typeof MEMORY_TYPES)[number];

/** 非法类型回退值（项目知识为最常见兜底） */
const DEFAULT_MEMORY_TYPE: MemoryType = 'project';

/** 类型分节标题（索引重建与提示词分节共用） */
export const MEMORY_TYPE_SECTION_TITLES: Record<MemoryType, string> = {
  user: '用户偏好',
  feedback: '反馈纠正',
  project: '项目知识',
  reference: '参考资料',
  session: '会话结论',
};

/**
 * 解析记忆类型：合法值（大小写不敏感）直接归一；非法/缺失回退 project
 */
export function parseMemoryType(value: unknown): MemoryType {
  if (typeof value !== 'string') {
    return DEFAULT_MEMORY_TYPE;
  }
  const normalized = value.trim().toLowerCase() as MemoryType;
  return (MEMORY_TYPES as readonly string[]).includes(normalized)
    ? normalized
    : DEFAULT_MEMORY_TYPE;
}

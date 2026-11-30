/**
 * toolInventoryCore — 工具描述与清单的首轮冻结。
 *
 * 工具清单和 grep 的 find 提示只在会话首次渲染时确定；之后即使动态
 * catalog 或可用工具集合发生变化，也返回同一份前缀，避免跨轮漂移。
 */

/** grep 在 find 可见时的固定提示 */
export const GREP_FIND_HINT =
  'When you cannot name the string yet and only know the behavior, use `find` first.';

/** 工具清单条目 */
export interface ToolInventoryEntry {
  /** 工具名 */
  name: string;
  /** 工具描述 */
  description: string;
}

/** 每个会话冻结后的工具名集合 */
const frozenNames = new Map<string, ReadonlySet<string>>();
/** 每个会话冻结后的工具描述 */
const frozenDescriptions = new Map<string, string>();
/** 每个会话冻结后的清单文本 */
const frozenInventories = new Map<string, string>();

/** 把描述压成单行，便于清单稳定比较 */
function singleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** 构造工具清单文本（名称排序，描述单行化） */
function buildInventory(entries: readonly ToolInventoryEntry[]): string {
  const rows = [...entries]
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .map((entry) => `- ${entry.name}: ${singleLine(entry.description)}`);
  return ['## Tool inventory', ...rows].join('\n');
}

/**
 * 冻结单个工具描述；同一会话同一工具只采用首次文本。
 * @param scopeKey 会话作用域键
 * @param name 工具名
 * @param description 首次计算出的描述
 */
export function freezeToolDescription(scopeKey: string, name: string, description: string): string {
  const key = `${scopeKey}\u0000${name}`;
  const cached = frozenDescriptions.get(key);
  if (cached !== undefined) {
    return cached;
  }
  frozenDescriptions.set(key, description);
  return description;
}

/**
 * 渲染并冻结工具清单；后续调用返回首次文本。
 * @param scopeKey 会话作用域键
 * @param entries 当前工具条目
 */
export function renderToolInventory(scopeKey: string, entries: readonly ToolInventoryEntry[]): string {
  const cached = frozenInventories.get(scopeKey);
  if (cached !== undefined) {
    return cached;
  }
  const text = buildInventory(entries);
  frozenInventories.set(scopeKey, text);
  if (!frozenNames.has(scopeKey)) {
    frozenNames.set(scopeKey, new Set(entries.map((entry) => entry.name)));
  }
  return text;
}

/**
 * find 是否出现在冻结后的工具清单中；首次调用即冻结工具名集合。
 * @param scopeKey 会话作用域键
 * @param toolNames 当前工具名列表
 */
export function findHintVisible(scopeKey: string, toolNames: readonly string[]): boolean {
  const cached = frozenNames.get(scopeKey);
  if (cached !== undefined) {
    return cached.has('find');
  }
  const names: ReadonlySet<string> = new Set(toolNames);
  frozenNames.set(scopeKey, names);
  return names.has('find');
}

/** 清空冻结缓存（仅测试或会话销毁时使用） */
export function resetToolInventoryCache(): void {
  frozenNames.clear();
  frozenDescriptions.clear();
  frozenInventories.clear();
}

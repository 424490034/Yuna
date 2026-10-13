/**
 * toolDefinitionStabilityCore — 工具定义稳定序列化纯核心（护前缀缓存）。
 *
 * 目的：保证「已暴露工具集」在集合未变时序列化字节稳定（确定性顺序），
 * 使 provider 前缀缓存不被无谓打破。不改变「按需暴露」语义——仍只声明本轮激活工具，
 * 不采纳「声明全集」（与按需暴露冲突，且 MCP 规模化不可行）。
 */

/**
 * 工具名确定性排序（字典序，与插入顺序无关）。
 * 用于把工具集按固定顺序写入请求，消除动态回填（如 MCP 懒加载）导致的顺序抖动。
 * @param names 工具名集合
 * @returns 排序后的工具名数组
 */
export function stableToolOrder(names: Iterable<string>): string[] {
  return [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

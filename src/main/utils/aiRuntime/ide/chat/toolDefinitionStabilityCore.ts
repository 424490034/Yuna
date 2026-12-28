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

/** 动态尾部工具名白名单（MCP 资源/发现工具；集合随连接与发现名单变化，位置固定贴尾） */
const DYNAMIC_TAIL_TOOL_NAMES = new Set(['list_mcp_resources', 'read_mcp_resource']);

/** 置顶工具名：外置浏览器为网页任务最高优先入口，固定排在请求工具数组最前 */
const PRIORITY_TOOL_NAMES: readonly string[] = ['browser'];

/**
 * 判定动态尾部工具名：mcp__ 前缀映射工具 + MCP 资源/发现工具。
 * 此类工具集合随 server 连接数/发现名单抖动，固定贴尾使静态工具段前缀不被挪动。
 * @param name 工具名
 * @returns 是否属于动态尾部段
 */
export function isDynamicTailToolName(name: string): boolean {
  return name.startsWith('mcp__') || DYNAMIC_TAIL_TOOL_NAMES.has(name);
}

/**
 * 请求装配用工具名序：静态段与动态段各自字典序排序，动态段整体贴尾。
 * 静态段（内置/原生/知识库/Web 工具）顺序字节稳定；动态段抖动只影响尾部区域。
 * @param names 工具名集合
 * @returns 装配顺序：静态段（排序）+ 动态段（排序）
 */
export function orderedToolNamesForWire(names: Iterable<string>): string[] {
  const staticNames: string[] = [];
  const dynamicNames: string[] = [];
  for (const name of names) {
    if (isDynamicTailToolName(name)) {
      dynamicNames.push(name);
    } else {
      staticNames.push(name);
    }
  }
  const priorityNames: string[] = [];
  const restStaticNames: string[] = [];
  for (const name of stableToolOrder(staticNames)) {
    if (PRIORITY_TOOL_NAMES.includes(name)) {
      priorityNames.push(name);
    } else {
      restStaticNames.push(name);
    }
  }
  return [...priorityNames, ...restStaticNames, ...stableToolOrder(dynamicNames)];
}

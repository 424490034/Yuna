/**
 * 子代理上下文规则过滤：按 basename 排除 AGENTS.md，保留其余规则与 alwaysApply 语义。
 *
 * 口径：
 * - 只按文件名判定，任意目录层级的 AGENTS.md（如 .codex/AGENTS.md）一并排除；
 * - RULES 目录规则、.yuna/APPEND_SYSTEM.md 等非 AGENTS.md 条目保持原样；
 * - 默认排除，显式关闭时原样返回。
 */

/** AGENTS.md 文件名（小写比较） */
const AGENTS_MD_BASENAME = 'agents.md';

/**
 * 判断规则相对路径是否为 AGENTS.md。
 *
 * @param relPath 规则文件相对路径
 * @returns 是否为 AGENTS.md（大小写不敏感，匹配任意目录层级）
 */
export function isAgentsMdRulePath(relPath: string): boolean {
  // info 统一分隔符并剥离首尾空白，避免 Windows 反斜杠与空白路径误判
  const normalized = relPath.replace(/\\/g, '/').trim();
  if (!normalized) {
    return false;
  }
  const basename = normalized.slice(normalized.lastIndexOf('/') + 1);
  return basename.toLowerCase() === AGENTS_MD_BASENAME;
}

/**
 * 过滤子代理继承的上下文规则。
 *
 * @param rules 规则条目（relPath 为相对路径）
 * @param excludeAgentsMd 是否排除 AGENTS.md，缺省 true
 * @returns 过滤后的规则条目（新数组）
 */
export function filterSubagentContextRules<T extends { relPath: string }>(
  rules: readonly T[],
  excludeAgentsMd = true,
): T[] {
  if (!excludeAgentsMd) {
    return [...rules];
  }
  return rules.filter((rule) => !isAgentsMdRulePath(rule.relPath));
}

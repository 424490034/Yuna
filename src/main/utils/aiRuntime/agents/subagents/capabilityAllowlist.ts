// info 子代理能力白名单：skills 名称/通配白名单 与 MCP server 白名单的统一语义
// info 统一约定：undefined = 继承父级全部；空数组 = 全部禁用；非空 = 白名单内允许

// info 具备名称标识的技能条目最小形状（兼容 OpenClawSkill 与扫描条目）
export interface NamedSkillLike {
  // info 展示名
  name: string;
  // info 唯一 slug（可选；匹配时与 name 同等对待）
  slug?: string;
}

// info 通配正则缓存（避免同一 pattern 反复编译）
const globCache = new Map<string, RegExp>();

/**
 * 将通配模式编译为正则：`*` 匹配除 `/` 外任意串，`**` 匹配任意串，`?` 匹配单个非 `/` 字符。
 * @param pattern 通配模式（精确名亦为合法模式）
 */
export function compileSkillPattern(pattern: string): RegExp {
  const cached = globCache.get(pattern);
  if (cached) {
    return cached;
  }
  let source = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        source += '.*';
        i++;
      } else {
        source += '[^/]*';
      }
    } else if (ch === '?') {
      source += '[^/]';
    } else {
      source += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  source += '$';
  const compiled = new RegExp(source);
  globCache.set(pattern, compiled);
  return compiled;
}

// info 判断名称是否命中单条通配模式
function matchesPattern(name: string, pattern: string): boolean {
  if (!pattern) {
    return false;
  }
  return compileSkillPattern(pattern).test(name);
}

/**
 * 解析白名单/路径列表：支持数组或逗号分隔字符串，去除空白与空项。
 * 未声明（undefined/null）返回 undefined 表示继承；其它类型同样视为未声明以保持向后兼容。
 * @param raw 原始字段值
 */
export function parseStringList(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter((item) => item.length > 0);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  return undefined;
}

/**
 * 按白名单过滤技能：undefined 放行全部；空数组不放行任何；非空按 name/slug 命中通配。
 * @param skills 待过滤技能
 * @param allowlist 白名单（undefined = 继承全部）
 */
export function filterSkillsByAllowlist<T extends NamedSkillLike>(
  skills: readonly T[],
  allowlist: readonly string[] | undefined,
): T[] {
  if (allowlist === undefined) {
    return skills.slice();
  }
  if (allowlist.length === 0) {
    return [];
  }
  return skills.filter((skill) => allowlist.some((pattern) => matchesSkill(skill, pattern)));
}

// info 技能是否命中一条模式（name 或 slug 任一命中即允许）
function matchesSkill(skill: NamedSkillLike, pattern: string): boolean {
  if (matchesPattern(skill.name, pattern)) {
    return true;
  }
  return typeof skill.slug === 'string' && matchesPattern(skill.slug, pattern);
}

/**
 * 判断 MCP server 是否在子代理白名单内。
 * @param mcps MCP server 白名单（undefined = 继承全部；空数组 = 无）
 * @param serverName 待判定的 server 名
 */
export function isMcpServerAllowed(mcps: readonly string[] | undefined, serverName: string): boolean {
  if (mcps === undefined) {
    return true;
  }
  return mcps.includes(serverName);
}

/**
 * 合并显式加载技能与发现技能：同名（slug 或 name）的显式技能替换发现项，其余发现技能保留。
 * @param discovered 发现技能
 * @param explicit 显式加载技能
 */
export function mergeExplicitSkills<T extends NamedSkillLike>(
  discovered: readonly T[],
  explicit: readonly T[],
): T[] {
  if (explicit.length === 0) {
    return discovered.slice();
  }
  const claimed = new Set<string>();
  for (const skill of explicit) {
    claimed.add(skill.name);
    if (skill.slug) {
      claimed.add(skill.slug);
    }
  }
  const kept = discovered.filter((skill) => !claimed.has(skill.name) && !(skill.slug && claimed.has(skill.slug)));
  return [...kept, ...explicit];
}

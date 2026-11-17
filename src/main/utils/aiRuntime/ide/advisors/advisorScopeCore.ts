/**
 * advisorScopeCore — advisor 建议作用域纯核心（无 IO）。
 *
 * 作用域层级：任务 > 会话 > 工作区 > 全局；未声明作用域的条目按全局回退。
 * 本模块只做键归一、匹配与优先级收敛，名册文件定位由上层 Loader 完成。
 */

/** 作用域层级（global 为全局回退，其余为更具体的限定） */
export type AdvisorScopeLevel = 'global' | 'workspace' | 'session' | 'task';

/** 会话类型作用域：main=主轮、subagent=子代理、all=两者皆可 */
export type AdvisorSessionScope = 'main' | 'subagent' | 'all';

/** 当前会话类型（缺省按主轮处理） */
export type AdvisorSessionKind = 'main' | 'subagent';

/** 作用域上下文（缺省字段表示当前不处于该层级） */
export interface AdvisorScopeContext {
  /** 工作区根目录 */
  workspaceRoot?: string;
  /** 会话/线程 id */
  threadId?: string;
  /** 任务 id（子代理任务场景） */
  taskId?: string;
  /** 当前会话类型（缺省主轮） */
  sessionKind?: AdvisorSessionKind;
}

/** 作用域声明（keys 为空表示该层级不限具体键） */
export interface AdvisorScopeDeclaration {
  /** 作用域层级 */
  level: AdvisorScopeLevel;
  /** 作用域键集合（已归一） */
  keys: string[];
}

/** 带作用域字段的条目（与名册条目结构兼容） */
export interface AdvisorScopedEntry {
  /** 条目名称（用于同名优先级收敛） */
  name: string;
  /** 声明的作用域层级；缺省表示全局回退 */
  scope?: AdvisorScopeLevel;
  /** 声明的作用域键集合 */
  scopeKeys?: readonly string[];
  /** 会话类型作用域；缺省表示主轮与子代理均生效 */
  sessionScope?: AdvisorSessionScope;
}

/** 层级优先级：数值越大越具体 */
export const ADVISOR_SCOPE_PRIORITY: Readonly<Record<AdvisorScopeLevel, number>> = {
  global: 0,
  workspace: 1,
  session: 2,
  task: 3,
};

/** 工作区键归一：统一分隔符、去尾部斜杠，Windows 盘符路径忽略大小写 */
export function normalizeAdvisorWorkspaceKey(raw: string): string {
  const trimmed = (raw ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }
  const isWindowsPath = /^[a-zA-Z]:\//.test(trimmed) || trimmed.startsWith('//');
  return isWindowsPath ? trimmed.toLowerCase() : trimmed;
}

/** 通用键归一：工作区走路径归一，会话/任务保持原样去空白 */
function normalizeScopeKey(raw: string, level: AdvisorScopeLevel): string {
  return level === 'workspace' ? normalizeAdvisorWorkspaceKey(raw) : (raw ?? '').trim();
}

/** 键集合归一：支持数组与逗号串，去空去重并保持顺序 */
export function normalizeAdvisorScopeKeys(raw: unknown, level: AdvisorScopeLevel = 'workspace'): string[] {
  const source = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of source) {
    if (typeof item !== 'string') {
      continue;
    }
    const key = normalizeScopeKey(item, level);
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(key);
  }
  return out;
}

/** 解析作用域层级；非法或缺失返回 null（按全局回退处理） */
export function normalizeAdvisorScopeLevel(raw: unknown): AdvisorScopeLevel | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim().toLowerCase();
  if (value === 'all' || value === 'global') {
    return 'global';
  }
  if (value === 'workspace' || value === 'session' || value === 'task') {
    return value;
  }
  return null;
}

/** 归一会话类型作用域（大小写/空白不敏感；非法值返回 null） */
export function normalizeAdvisorSessionScope(raw: unknown): AdvisorSessionScope | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim().toLowerCase();
  if (value === 'main' || value === 'subagent' || value === 'all') {
    return value;
  }
  return null;
}

/** 判断条目会话作用域是否匹配当前会话类型（缺省/all 恒匹配） */
export function isAdvisorSessionScopeApplicable(
  sessionScope: AdvisorSessionScope | undefined,
  sessionKind: AdvisorSessionKind | undefined,
): boolean {
  const scope = sessionScope ?? 'all';
  if (scope === 'all') {
    return true;
  }
  return scope === (sessionKind ?? 'main');
}

/** 解析作用域声明；层级缺失或非法返回 null */
export function parseAdvisorScopeDeclaration(
  rawLevel: unknown,
  rawKeys: unknown,
): AdvisorScopeDeclaration | null {
  const level = normalizeAdvisorScopeLevel(rawLevel);
  if (!level) {
    return null;
  }
  const keys = level === 'global' ? [] : normalizeAdvisorScopeKeys(rawKeys, level);
  return { level, keys };
}

/** 读取条目作用域声明；未声明返回 null，声明键按层级再次归一 */
export function getAdvisorScopeDeclaration(entry: AdvisorScopedEntry): AdvisorScopeDeclaration | null {
  if (!entry.scope) {
    return null;
  }
  const keys = entry.scope === 'global' ? [] : normalizeAdvisorScopeKeys(entry.scopeKeys, entry.scope);
  return { level: entry.scope, keys };
}

/** 条目作用域优先级（未声明按全局） */
export function getAdvisorScopePriority(entry: AdvisorScopedEntry): number {
  return ADVISOR_SCOPE_PRIORITY[entry.scope ?? 'global'];
}

/** 解析某层级在当前上下文中的键；缺少上下文值返回 null */
function resolveContextKey(context: AdvisorScopeContext, level: AdvisorScopeLevel): string | null {
  if (level === 'global') {
    return '';
  }
  const raw =
    level === 'workspace'
      ? context.workspaceRoot
      : level === 'session'
        ? context.threadId
        : context.taskId;
  const key = normalizeScopeKey(raw ?? '', level);
  return key || null;
}

/** 判断条目在当前上下文是否适用（未声明作用域即全局回退） */
export function isAdvisorScopeApplicable(
  entry: AdvisorScopedEntry,
  context: AdvisorScopeContext,
): boolean {
  const declaration = getAdvisorScopeDeclaration(entry);
  if (!declaration || declaration.level === 'global') {
    return true;
  }
  const contextKey = resolveContextKey(context, declaration.level);
  if (!contextKey) {
    return false;
  }
  return declaration.keys.length === 0 || declaration.keys.includes(contextKey);
}

/** 按作用域收敛条目：过滤不适用项，并按优先级从具体到宽泛稳定排序 */
export function sortAdvisorEntriesByScope<T extends AdvisorScopedEntry>(
  entries: readonly T[],
  context: AdvisorScopeContext,
): T[] {
  return entries
    .map((entry, index) => ({ entry, index, priority: getAdvisorScopePriority(entry) }))
    .filter(
      (item) =>
        isAdvisorScopeApplicable(item.entry, context) &&
        isAdvisorSessionScopeApplicable(item.entry.sessionScope, context.sessionKind),
    )
    .sort((left, right) => right.priority - left.priority || left.index - right.index)
    .map((item) => item.entry);
}

/** 同名条目只保留优先级最高者（同优先级保留先出现者） */
export function resolveScopedAdvisorEntries<T extends AdvisorScopedEntry>(
  entries: readonly T[],
  context: AdvisorScopeContext,
): T[] {
  const sorted = sortAdvisorEntriesByScope(entries, context);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const entry of sorted) {
    const name = (entry.name ?? '').trim().toLowerCase();
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    out.push(entry);
  }
  return out;
}

/** 按名称解析当前上下文生效的条目（未命中或作用域不匹配返回 null） */
export function resolveScopedAdvisorEntry<T extends AdvisorScopedEntry>(
  entries: readonly T[],
  name: string,
  context: AdvisorScopeContext,
): T | null {
  const normalized = (name ?? '').trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  const resolved = resolveScopedAdvisorEntries(entries, context);
  return resolved.find((entry) => (entry.name ?? '').trim().toLowerCase() === normalized) ?? null;
}

/** 构建 advisor 守卫键：工作区 + 会话 + 任务，防跨工作区状态串扰；无标识返回空串 */
export function buildAdvisorScopeKey(context: AdvisorScopeContext): string {
  const parts: string[] = [];
  const workspace = normalizeAdvisorWorkspaceKey(context.workspaceRoot ?? '');
  const session = (context.threadId ?? '').trim();
  const task = (context.taskId ?? '').trim();
  if (workspace) {
    parts.push(`w=${workspace}`);
  }
  if (session) {
    parts.push(`s=${session}`);
  }
  if (task) {
    parts.push(`t=${task}`);
  }
  return parts.length > 0 ? `advisor-scope:${parts.join('|')}` : '';
}

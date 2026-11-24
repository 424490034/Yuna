// info 会话范围审批记忆（approve-for-session 数据面）
// info 审批决策携带 scope=session 时记录「工具+参数模式」记忆键，
// info 命中后同会话内同类调用免审批；会话结束记忆失效（纯内存，进程重启天然失效）
// info 记忆键对 URL 类参数做内部路由归一（skill:/x 与 skill://x 同键）、
// info 对搜索类工具提取搜索根键（递归搜索报表键，目录授权不误放行递归搜索）
// info 常驻内存仅保存定长摘要，并按会话/键数上限淘汰最久未用项（有界）

import { createHash } from 'node:crypto';

import { normalizeApprovalTargetUrl } from './approvalTargets';
import {
  globApprovalCacheTargets,
  grepApprovalCacheTargets,
} from './searchApprovalTargets';

// info 参数值摘要上限（超长截断，防记忆键膨胀）
const PATTERN_VALUE_LIMIT = 120;

// info 参数对数量上限（超出后截断，防多参工具记忆键无限增长）
const PATTERN_PAIR_LIMIT = 8;

// info 单会话最多保留的记忆键摘要数（超出按最久未用淘汰，防长会话无限增长）
export const MAX_SESSION_APPROVAL_KEYS = 256;

// info 最多保留的会话数（超出按最早访问淘汰，防多会话内存泄漏）
export const MAX_SESSION_APPROVAL_SESSIONS = 128;

// info 会话记忆表：conversationId → 记忆键摘要集合（摘要 = sha256(toolName::参数模式)）
const sessionApprovals = new Map<string, Set<string>>();

// info 记忆键摘要长度（128 位十六进制前缀，稳定定长且碰撞概率可忽略）
const APPROVAL_DIGEST_LENGTH = 32;

/**
 * 计算会话记忆键摘要：同工具同参数得到同一摘要，避免把完整参数模式常驻内存。
 * @param memoryKey 原始记忆键（toolName::参数模式）
 * @returns 定长摘要串
 */
export function digestApprovalMemoryKey(memoryKey: string): string {
  return createHash('sha256').update(memoryKey).digest('hex').slice(0, APPROVAL_DIGEST_LENGTH);
}

/**
 * 取会话记忆集合并刷新会话访问序（超出会话上限时淘汰最早访问会话）。
 * @param conversationId 会话 id
 * @returns 该会话的记忆键摘要集合
 */
function touchSession(conversationId: string): Set<string> {
  const existing = sessionApprovals.get(conversationId);
  if (existing) {
    // info 命中已存在会话：先删后插，Map 插入序即 LRU 访问序
    sessionApprovals.delete(conversationId);
    sessionApprovals.set(conversationId, existing);
    return existing;
  }
  if (sessionApprovals.size >= MAX_SESSION_APPROVAL_SESSIONS) {
    const oldestSession = sessionApprovals.keys().next().value;
    if (oldestSession !== undefined) {
      sessionApprovals.delete(oldestSession);
    }
  }
  const created = new Set<string>();
  sessionApprovals.set(conversationId, created);
  return created;
}

// info 需 URL 归一的路径类参数字段（与规则引擎/受限目录的路径字段名单同构）
const URL_NORMALIZE_ARG_KEYS: ReadonlySet<string> = new Set([
  'path',
  'url',
  'target',
  'file_path',
  'relPath',
  'rel_path',
  'directory',
  'dir',
  'scope',
  'source',
  'destination',
]);

// info 搜索类工具名单（记忆键按搜索根派生，而非原始参数串）
const SEARCH_APPROVAL_TOOL_NAMES: ReadonlySet<string> = new Set([
  'grep',
  'Grep',
  'glob',
  'Glob',
  'searchInFiles',
  'searchInFilesRg',
  'ast_grep',
  'ast-grep',
  'jfind',
]);

// info glob 类搜索工具（模式需拆基目录；其余搜索工具按 grep 语义恒递归）
const GLOB_LIKE_SEARCH_TOOL_NAMES: ReadonlySet<string> = new Set(['glob', 'Glob']);

// info 搜索根类参数字段（首个非空字段作为搜索根）
const SEARCH_ROOT_ARG_KEYS: readonly string[] = ['path', 'directory', 'dir', 'scope'];

// info 截断超长文本（保留可读前缀）
function truncatePatternText(text: string): string {
  return text.length <= PATTERN_VALUE_LIMIT
    ? text
    : `${text.slice(0, PATTERN_VALUE_LIMIT)}…`;
}

// info 生成单值摘要（原始值字符串化并截断；对象/数组稳定序列化）
function summarizePatternValue(value: unknown): string {
  if (typeof value === 'string') {
    return truncatePatternText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  try {
    return truncatePatternText(JSON.stringify(value) ?? '');
  } catch {
    return '(unserializable)';
  }
}

/**
 * 构造参数模式（键名排序 + 原始值摘要；非法入参回退空模式）。
 * 同参同模式、异参异模式，保证会话记忆只放行同类操作。
 */
export function buildApprovalParamPattern(args: unknown): string {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return '';
  }
  const pairs = Object.entries(args as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, PATTERN_PAIR_LIMIT)
    .map(([key, value]) => `${key}=${summarizePatternValue(value)}`);
  return pairs.join('&');
}

// info 提取首个非空搜索根字符串（搜索类工具记忆键用）
function extractSearchRoot(args: Record<string, unknown>): string | undefined {
  for (const key of SEARCH_ROOT_ARG_KEYS) {
    const value = args[key];
    if (typeof value === 'string' && value.trim() !== '') {
      return value;
    }
  }
  return undefined;
}

// info 归一审批记忆入参：URL 类字段经内部路由归一；搜索类工具折叠搜索根键
function normalizeApprovalMemoryArgs(
  toolName: string,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string' && URL_NORMALIZE_ARG_KEYS.has(key)) {
      // info 内部 URL 取路由器归一形态（单斜杠别名收敛）；非 URL 原样保留
      normalized[key] = normalizeApprovalTargetUrl(value) ?? value;
    } else {
      normalized[key] = value;
    }
  }
  // info 搜索类工具：搜索根折叠为审批根键（文件键/目录键/递归树键），
  // info 防止同目录不同写法（相对/绝对/分隔符）绕过记忆，也防止
  // info 目录粒度记忆误放行更深路径的递归搜索
  if (SEARCH_APPROVAL_TOOL_NAMES.has(toolName)) {
    const root = extractSearchRoot(args);
    if (root !== undefined) {
      const cwdValue = args.cwd;
      const cwd = typeof cwdValue === 'string' && cwdValue.trim() !== '' ? cwdValue : process.cwd();
      let keys: readonly string[] | undefined;
      if (GLOB_LIKE_SEARCH_TOOL_NAMES.has(toolName)) {
        // info glob 类：路径根 + 模式根一并产键（执行侧两者皆扇出）；
        // info 递归性由各根本身判定（模式含 ** 时该根报表键）
        const patternValue = typeof args.pattern === 'string' ? args.pattern : undefined;
        const roots = patternValue !== undefined && patternValue.trim() !== '' ? [root, patternValue] : [root];
        keys = globApprovalCacheTargets(roots, cwd);
      } else {
        keys = grepApprovalCacheTargets([root], cwd);
      }
      if (keys !== undefined) {
        normalized.__approvalRoots = keys.join('|');
        // info 根键已承载搜索范围语义：移除原始根字段，
        // info 防止相对/绝对等同根异写法造成模式不一致而漏命中
        for (const key of SEARCH_ROOT_ARG_KEYS) {
          delete normalized[key];
        }
      }
    }
  }
  return normalized;
}

// info 构造会话记忆键（工具名 + 参数模式；空工具名返回空串）
export function buildApprovalMemoryKey(toolName: string, args: unknown): string {
  const name = toolName?.trim() ?? '';
  if (!name) {
    return '';
  }
  const normalizedArgs =
    args && typeof args === 'object' && !Array.isArray(args)
      ? normalizeApprovalMemoryArgs(name, args as Record<string, unknown>)
      : args;
  return `${name}::${buildApprovalParamPattern(normalizedArgs)}`;
}

// info 记录会话范围审批（同会话同键后续免审批；空会话/键忽略）
export function markApprovalKeyForSession(conversationId: string, memoryKey: string): void {
  const id = conversationId?.trim() ?? '';
  if (!id || !memoryKey) {
    return;
  }
  // info 仅存摘要，原始参数模式不常驻；单会话键数超限时淘汰最早写入键
  const digest = digestApprovalMemoryKey(memoryKey);
  const keys = touchSession(id);
  if (keys.has(digest)) {
    keys.delete(digest);
  } else if (keys.size >= MAX_SESSION_APPROVAL_KEYS) {
    const oldestKey = keys.keys().next().value;
    if (oldestKey !== undefined) {
      keys.delete(oldestKey);
    }
  }
  keys.add(digest);
}

// info 记录会话范围审批（工具名 + 入参便捷形态）
export function markApprovalForSession(
  conversationId: string,
  toolName: string,
  args: unknown,
): void {
  markApprovalKeyForSession(conversationId, buildApprovalMemoryKey(toolName, args));
}

// info 查询会话记忆键是否命中（命中后调用方免审批）
export function hasSessionApprovalKey(conversationId: string, memoryKey: string): boolean {
  const id = conversationId?.trim() ?? '';
  if (!id || !memoryKey) {
    return false;
  }
  const keys = sessionApprovals.get(id);
  if (!keys) {
    return false;
  }
  const digest = digestApprovalMemoryKey(memoryKey);
  if (!keys.has(digest)) {
    return false;
  }
  // info 命中即刷新会话与键的访问序，淘汰时优先清理最久未用项
  touchSession(id);
  keys.delete(digest);
  keys.add(digest);
  return true;
}

// info 查询会话范围审批是否命中（工具名 + 入参便捷形态）
export function hasSessionApproval(conversationId: string, toolName: string, args: unknown): boolean {
  return hasSessionApprovalKey(conversationId, buildApprovalMemoryKey(toolName, args));
}

// info 清空指定会话的审批记忆（会话结束/线程删除时调用）
export function clearSessionApprovals(conversationId: string): void {
  sessionApprovals.delete(conversationId);
}

// info 清空全部会话审批记忆（全量清理/测试用）
export function clearAllSessionApprovals(): void {
  sessionApprovals.clear();
}

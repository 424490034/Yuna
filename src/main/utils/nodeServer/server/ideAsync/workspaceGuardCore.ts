/**
 * 工作区 RPC 防护纯函数（listDir 截断判定 / readFile 大小与二进制检测）
 * 不依赖 Electron 与 Node IO，便于单测复用
 */

/** 单目录列出条目上限（超过则截断，前端尾部显示占位提示行） */
export const DIR_LIST_MAX_ENTRIES = 500;

/**
 * 资源管理器默认隐藏的条目名（files.exclude 默认语义）：
 * 仅隐藏仓库/系统元数据，构建产物与依赖目录（node_modules/dist/.yuna 等）照常展示。
 */
export const EXPLORER_EXCLUDED_NAMES: ReadonlySet<string> = new Set([
  '.git',
  '.svn',
  '.hg',
  '.DS_Store',
  'Thumbs.db',
]);

/** 内容搜索/文件索引与文件监听忽略的目录名（构建产物/依赖/隐私目录；资源管理器展示不受此集合限制） */
export const IGNORED_DIR_NAMES: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'out',
  'build',
  'coverage',
  '.next',
  '.cache',
  '.yuna',
]);

/**
 * 文件监听额外忽略的目录名（AI 工具链元数据目录）。
 * 仅用于 watcher 事件过滤：这些目录由 AI 工具高频写盘（索引/会话缓存），
 * 不拦截会形成「写盘 → watcher → git 刷新 → 全树重渲染」循环；目录树展示不受影响。
 */
export const WATCHER_IGNORED_DIR_NAMES: ReadonlySet<string> = new Set([
  ...IGNORED_DIR_NAMES,
  '.codegraph',
  '.claude',
  '.opencode',
  '.trae',
  '.agents',
  '.cursor',
  '.idea',
  '.vscode',
  '.pulse',
  '.specstory',
  '.windsurf',
]);

/** 编辑器读取文件字节上限（2MB），超过拒绝全量读入渲染层 */
export const EDITOR_READ_MAX_BYTES = 2 * 1024 * 1024;

/** 二进制粗检窗口字节数（仅读文件头部判定） */
const BINARY_SNIFF_BYTES = 8192;

/** 判断 Buffer 头部是否含 NUL 字节（含即视为二进制文件） */
export function isLikelyBinaryBuffer(buf: Buffer): boolean {
  return buf.subarray(0, BINARY_SNIFF_BYTES).includes(0);
}

/** 截断列表到上限并返回切片、是否截断与总数（供 listDir 返回形状使用） */
export function truncateWithTotal<T>(
  items: readonly T[],
  limit: number
): { items: T[]; truncated: boolean; total: number } {
  const total = items.length;
  return {
    items: total > limit ? items.slice(0, limit) : [...items],
    truncated: total > limit,
    total,
  };
}

/**
 * 参考项目重排：请求顺序必须是既有参考集合的一个排列。
 * @param existing 既有参考绝对路径（现有顺序）
 * @param orderedKeys 请求顺序（绝对路径）
 */
export function reorderReferencePaths(
  existing: readonly string[],
  orderedKeys: readonly string[],
):
  | { ok: true; refs: string[]; unchanged: boolean }
  | { ok: false; error: 'order-mismatch' } {
  /** 归一化路径键（与工作区根键归一一致） */
  const norm = (p: string): string => p.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (existing.length !== orderedKeys.length) {
    return { ok: false, error: 'order-mismatch' };
  }
  const byKey = new Map(existing.map((p) => [norm(p), p]));
  const seen = new Set<string>();
  const refs: string[] = [];
  for (const key of orderedKeys) {
    const normalized = norm(key);
    const abs = byKey.get(normalized);
    if (!abs || seen.has(normalized)) {
      return { ok: false, error: 'order-mismatch' };
    }
    seen.add(normalized);
    refs.push(abs);
  }
  const unchanged = refs.every((p, i) => norm(p) === norm(existing[i]));
  return { ok: true, refs, unchanged };
}

/**
 * 校验单个文件/目录名段（与 Windows 非法字符语义一致 + 常见可移植性约束）：
 * 空名、`.`/`..`、含路径分隔符、非法字符 `< > : " | ? *` 与控制字符、段尾空格或点均拒绝
 * @returns 合法返回 null；非法返回错误码
 */
export function validateEntryName(name: string): string | null {
  if (!name || name === '.' || name === '..') {
    return 'invalid-entry-name';
  }
  if (name.includes('/') || name.includes('\\')) {
    return 'invalid-entry-name';
  }
  for (const ch of name) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || '<>:"|?*'.includes(ch)) {
      return 'invalid-entry-name';
    }
  }
  const last = name[name.length - 1];
  if (last === ' ' || last === '.') {
    return 'invalid-entry-name';
  }
  return null;
}

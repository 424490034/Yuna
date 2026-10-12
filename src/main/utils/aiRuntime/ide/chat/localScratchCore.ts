/**
 * localScratchCore — 会话 scratch 空间 `local://` 协议纯核心（洋葱圈 Core 层）
 * 语义：长工具输出（构建/测试日志、巨型检索结果）落盘到工作区内的会话 scratch 目录，
 * 上下文里只留一份可回读的 `local://<相对路径>` 引用，模型按引用读取原文，
 * 避免全量结果回灌下一步请求导致单请求 token 失控。
 * 落盘目录选择工作区内 `.yuna/local/`（工作区白名单内，read/grep 可直接回读）。
 * 纯逻辑无 IO：读写由调用方执行，便于单测。
 */

/** 会话 scratch 引用协议前缀 */
export const LOCAL_REF_SCHEME = 'local://';

/** 会话 scratch 根目录（工作区相对路径，POSIX 分隔符） */
export const LOCAL_SCRATCH_REL_DIR = '.yuna/local';

/** 引用解析结果：ok=true 时 relPath 为校验通过的 POSIX 相对路径 */
export interface LocalRefParseResult {
  ok: boolean;
  relPath?: string;
  error?: string;
}

/** 是否为 `local://` 引用（大小写敏感，与协议一致） */
export function isLocalRef(value: string): boolean {
  return value.startsWith(LOCAL_REF_SCHEME);
}

/**
 * 解析 `local://<相对路径>` → 校验后的 POSIX 相对路径。
 * 拒绝：空路径、绝对路径、`..` 越权段、空路径段、NUL 字节、非法百分号编码。
 * 查询串/片段（`?`、`#`）按 URL 语义截断丢弃。
 */
export function parseLocalRef(ref: string): LocalRefParseResult {
  if (!isLocalRef(ref)) {
    return { ok: false, error: 'not a local:// reference' };
  }
  let raw = ref.slice(LOCAL_REF_SCHEME.length);
  const cut = raw.search(/[?#]/);
  if (cut >= 0) {
    raw = raw.slice(0, cut);
  }
  if (!raw) {
    return { ok: false, error: 'empty local:// path' };
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return { ok: false, error: 'invalid percent-encoding in local:// path' };
  }
  if (decoded.includes('\0')) {
    return { ok: false, error: 'NUL byte in local:// path' };
  }
  // info 反斜杠归一并剥掉前导斜杠：Windows 形态路径同样落回相对路径语义
  const normalized = decoded.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) {
    return { ok: false, error: 'empty local:// path' };
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '..')) {
    return { ok: false, error: 'local:// path escapes the scratch root' };
  }
  if (segments.some((segment) => segment === '')) {
    return { ok: false, error: 'empty path segment in local:// path' };
  }
  return { ok: true, relPath: segments.join('/') };
}

/** scratch 根目录绝对路径（统一正斜杠，供引用解析与展示；落盘时由调用方 path.join 换算） */
export function resolveLocalScratchRoot(workspaceRoot: string): string {
  return `${workspaceRoot.replace(/[\\/]+$/, '').replace(/\\/g, '/')}/${LOCAL_SCRATCH_REL_DIR}`;
}

/** 相对路径 → `local://` 引用（反斜杠归一 + 去前导斜杠） */
export function buildLocalRef(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  return `${LOCAL_REF_SCHEME}${normalized}`;
}

/**
 * `local://` 引用 → 工作区内绝对路径。
 * 引用非法（越权/编码错误）时 ok=false 且不返回路径（调用方据此拒绝读取）。
 */
export function resolveLocalRefToPath(
  ref: string,
  workspaceRoot: string,
): { ok: boolean; absPath?: string; error?: string } {
  const parsed = parseLocalRef(ref);
  if (!parsed.ok || !parsed.relPath) {
    return { ok: false, error: parsed.error };
  }
  return { ok: true, absPath: `${resolveLocalScratchRoot(workspaceRoot)}/${parsed.relPath}` };
}

/**
 * 构建 `local://` 引用提示行（附加在超大结果 preview 中，指引模型按引用回读而非重跑工具）。
 * size 为原始字符数，用于让模型感知省略规模。
 */
export function formatLocalRefNotice(ref: string, originalSize: number): string {
  return `Local ref: ${ref} (${originalSize} chars — read it via this ref instead of re-running the tool)`;
}

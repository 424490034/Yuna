/**
 * grepTargetListCore — grep `path` 目标列表拆分与分类（纯函数，无 IO）。
 *
 * 目标列表以 `;` 分隔；仅当列表以内部 URL 开头时才按多目标拆分，
 * 使 `artifact://1;notes.txt` 中的内部 URL 与本地路径分别检索。
 * 引号内的 `;` 不拆分，空项丢弃；纯本地列表保持原串交给既有路径管道。
 */

/** 目标类型：内部 URL / 本地路径 */
export type GrepTargetKind = 'internal-url' | 'local-path';

/** 单个检索目标 */
export interface GrepTarget {
  /** 目标类型 */
  kind: GrepTargetKind;
  /** 目标值（已去外层双引号与首尾空白） */
  value: string;
}

/** 内部 URL 判定函数（可注入，便于主链路复用路由判定） */
export type GrepInternalUrlPredicate = (value: string) => boolean;

/** 不作为内部 URL 处理的 scheme（本地或外部 URL 走既有路径管道） */
const NON_INTERNAL_SCHEMES = new Set(['file', 'http', 'https', 'ftp', 'ws', 'wss']);

/**
 * 默认内部 URL 判定：`scheme://` 形态且 scheme 不属于本地/外部 URL。
 * @param value 待判定目标
 */
export function isGrepInternalUrlTarget(value: string): boolean {
  const match = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value.trim());
  return match !== null && !NON_INTERNAL_SCHEMES.has(match[1].toLowerCase());
}

/** 去外层成对双引号并 trim */
function normalizeTargetPart(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 1 && trimmed.startsWith('"') && trimmed.endsWith('"')
    ? trimmed.slice(1, -1).trim()
    : trimmed;
}

/**
 * 按引号外的 `;` 拆分（引号内内容不拆）。
 * @param value 归一后的目标列表
 */
function splitOutsideQuotes(value: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let inQuotes = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (char === ';' && !inQuotes) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

/**
 * 判断非 URL 片段是否更像单个内部 URL 的路径续写（如 `version:abc`），
 * 避免把 `local://report;version:abc` 误拆成两个目标。
 * 行范围选择器（`:1-5`）与 Windows 盘符路径（`C:\a`）不算续写。
 * @param value 非 URL 片段
 */
function looksLikeUrlPathTail(value: string): boolean {
  if (/^[A-Za-z]:[\\/]/.test(value)) {
    return false;
  }
  return /^[a-z][a-z0-9+.-]*:(?!\d)(?![/\\])/i.test(value);
}

/**
 * 拆分 `;` 分隔的目标列表并逐项分类。
 * 规则：
 * - 空输入返回根目录 `.`；
 * - 列表首项不是内部 URL 时整体视为一个本地目标（保护 `C:\a;b` 等纯本地形态）；
 * - 首项是内部 URL 时按引号外 `;` 拆分，空项丢弃，逐项分类；
 * - 其余片段都像 URL 路径续写时保持整串为单个内部 URL。
 * @param raw 原始 `path` 入参
 * @param isInternalUrl 内部 URL 判定（缺省按 scheme 形态判定）
 */
export function splitGrepTargetList(
  raw: string | undefined,
  isInternalUrl: GrepInternalUrlPredicate = isGrepInternalUrlTarget,
): GrepTarget[] {
  const normalized = (raw ?? '').trim();
  if (!normalized) {
    return [{ kind: 'local-path', value: '.' }];
  }
  const parts = splitOutsideQuotes(normalized)
    .map(normalizeTargetPart)
    .filter((part) => part.length > 0);
  const first = parts[0];
  // info 非内部 URL 开头：整体交给既有本地路径管道（避免误拆纯本地列表）
  if (first === undefined || !isInternalUrl(first)) {
    return [{ kind: 'local-path', value: normalized }];
  }
  // info 单个内部 URL 的路径自身含 `;`：保持整串
  if (parts.length > 1 && parts.slice(1).every(looksLikeUrlPathTail)) {
    return [{ kind: 'internal-url', value: normalized }];
  }
  return parts.map((part) => ({
    kind: isInternalUrl(part) ? 'internal-url' : 'local-path',
    value: part,
  }));
}

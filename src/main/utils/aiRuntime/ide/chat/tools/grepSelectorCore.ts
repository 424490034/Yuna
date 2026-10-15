/**
 * grepSelectorCore — grep path 条目中的行范围选择器解析与命中过滤纯核（无 IO）。
 *
 * 行范围语法：`N`（单行或“自 N 起”，视是否逗号列表）、`N-M`、`N-`（至文件尾）、
 * `N+K`（N 起 K 行）、`..` 作 `-` 别名；逗号列表合并重叠/相邻区间。非法输入返回 null。
 */

/** 闭区间行范围（endLine 缺省表示至文件尾） */
export interface LineRange {
  startLine: number;
  /** 结束行（含）；undefined 表示开放到文件尾 */
  endLine?: number;
}

/** 单块语法：`L?数字` + 可选 (`..`|`-`|`+`) + 可选 `L?数字` */
const LINE_RANGE_CHUNK_RE = /^L?(\d+)(?:(\.\.|[-+])(?:L?(\d+))?)?$/i;

/** 解析单块；`pinBare` 时裸 `N` 视为单行 `N`，否则视为“自 N 起” */
function parseChunk(sel: string, pinBare: boolean): LineRange | null {
  const match = LINE_RANGE_CHUNK_RE.exec(sel);
  if (!match) {
    return null;
  }
  const start = Number.parseInt(match[1] as string, 10);
  if (start < 1) {
    return null;
  }
  const sep = match[2] === '..' ? '-' : match[2];
  const rhs = match[3] ? Number.parseInt(match[3], 10) : undefined;
  if (sep === '+') {
    if (rhs === undefined || rhs < 1) {
      return null;
    }
    return { startLine: start, endLine: start + rhs - 1 };
  }
  if (sep === '-') {
    if (rhs === undefined) {
      return { startLine: start };
    }
    if (rhs < start) {
      return null;
    }
    return { startLine: start, endLine: rhs };
  }
  return pinBare ? { startLine: start, endLine: start } : { startLine: start };
}

/**
 * 解析逗号分隔的行范围列表（升序合并重叠/相邻区间）；非法返回 null。
 * 逗号列表中裸数字视为单行；单个裸数字视为“自该行起”。
 */
export function parseLineRanges(sel: string): LineRange[] | null {
  const chunks = sel.split(',');
  if (chunks.some((c) => c.trim() === '')) {
    return null;
  }
  const pinBare = chunks.length > 1;
  const parsed: LineRange[] = [];
  for (const chunk of chunks) {
    const range = parseChunk(chunk, pinBare);
    if (!range) {
      return null;
    }
    parsed.push(range);
  }
  parsed.sort((a, b) => a.startLine - b.startLine);
  const merged: LineRange[] = [parsed[0]];
  for (let i = 1; i < parsed.length; i += 1) {
    const current = parsed[i];
    const last = merged[merged.length - 1];
    if (last.endLine === undefined) {
      continue;
    }
    if (current.startLine <= last.endLine + 1) {
      if (current.endLine === undefined || current.endLine > last.endLine) {
        merged[merged.length - 1] = { startLine: last.startLine, endLine: current.endLine };
      }
      continue;
    }
    merged.push(current);
  }
  return merged;
}

/**
 * 判定某行是否落在任一范围内（含边界）。
 * @param line 1 起行号
 * @param ranges 行范围列表（endLine 缺省表示至文件尾）
 */
export function isLineInRanges(line: number, ranges: readonly LineRange[]): boolean {
  return ranges.some(
    (range) => line >= range.startLine && (range.endLine === undefined || line <= range.endLine),
  );
}

/** 路径条目拆分结果 */
export interface PathSelectorSplit {
  /** 去选择器后的路径 */
  path: string;
  /** 解析出的行范围（无选择器时为 undefined） */
  ranges?: LineRange[];
}

/**
 * 拆分 `path:N-M` 形式的路径条目。
 * 以最后一个 `:` 为界尝试解析右侧为行范围；解析失败则视为无选择器（返回原路径）。
 */
export function splitPathSelector(entry: string): PathSelectorSplit {
  const idx = entry.lastIndexOf(':');
  if (idx <= 0) {
    return { path: entry };
  }
  const ranges = parseLineRanges(entry.slice(idx + 1));
  if (!ranges) {
    return { path: entry };
  }
  return { path: entry.slice(0, idx), ranges };
}

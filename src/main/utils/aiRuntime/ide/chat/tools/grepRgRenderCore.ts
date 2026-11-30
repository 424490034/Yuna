/**
 * grepRgRenderCore — 选样结果 → 模型可见文本的纯渲染核心（无 IO）。
 *
 * 输出形态：
 * - 命中行 `*<line>|<text>`，上下文行 ` <line>|<text>`（marker 对列，行号不补齐）；
 * - 跨行命中逐行编号，首行附 `(+N)` 表示跨行跨度；
 * - 文件内不连续行以 `...` 分隔（按跨行命中的结束行判断连续性）；
 * - 多文件按**路径树层级**分组（一级一个 `#`，目录折叠公共前缀），文件头附 `(N matches)`；
 * - 截断附 `skip` 分页提示；无命中返回固定文案。
 */

import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, truncateLineBytes, truncateMiddle } from '../../../core/toolOutputTruncateCore';
import { GREP_MAX_COLUMN_BYTES } from '../workspaceToolsCore';
import type { GrepFileGroup, GrepSelection } from './grepRgSelectCore';

/** 无命中固定文案 */
export const GREP_RG_NO_MATCHES =
  'No matches found. Check spelling or broaden the pattern / path-glob / type filters.';

/** 无命中且存在大文件部分覆盖的固定前缀（明示检索窗口，防误判"无命中=不存在"） */
export const GREP_RG_NO_MATCHES_PARTIAL_PREFIX = 'No matches in searched content';

/** skip 越界固定提示（越界翻页 ≠ 无命中；附总数与 skip 供模型修正翻页） */
export const GREP_RG_SKIP_OVERFLOW = (totalFiles: number, skip: number): string =>
  `skip=${skip} is beyond the last page (only ${totalFiles} matching file(s) in total). No more results — retry with a smaller skip or a fresh search.`;

/** 渲染选项 */
export interface GrepRenderOptions {
  /** 是否多文件 scope（决定是否渲染路径树分组头） */
  isMultiScope: boolean;
  /**
   * 大文件部分覆盖说明（如 `large.txt (only first 4MB searched)`）：
   * 显式文件目标超过单文件检索窗口时声明「仅前 4MB 参与检索」，
   * 无命中 headline 从"不存在"降格为"检索过的内容中没有"，防止模型误判。
   */
  partialCoverageNote?: string;
  /** 是否省略正文末尾的分页提示（由调用方统一放入尾注，避免被截断切断） */
  omitPagination?: boolean;
}

/** 路径树节点（目录子表 + 叶子分组） */
interface RenderNode {
  children: Map<string, RenderNode>;
  group?: GrepFileGroup;
}

/** 命中行格式：命中 `*` 前缀，上下文空格前缀，`|` 分隔行号与文本 */
function formatMatchLine(line: number, text: string, isMatch: boolean, spanLines: number): string {
  const marker = isMatch ? '*' : ' ';
  const suffix = spanLines > 0 ? ` (+${spanLines})` : '';
  const clipped = truncateLineBytes(text, GREP_MAX_COLUMN_BYTES).text;
  return `${marker}${line}|${clipped}${suffix}`;
}

/** 渲染单文件命中（含不连续行 `...` 分隔与跨行逐行编号） */
function renderGroupMatches(group: GrepFileGroup, out: string[]): void {
  let prevLine = -1;
  for (const match of group.matches) {
    const isContext = match.isContext === true;
    // info 跨行命中的结束行参与连续性判断：续行不重复插入分隔符
    if (prevLine >= 0 && !isContext && match.line > prevLine + 1) {
      out.push('...');
    }
    const rows = match.preview.split(/\r?\n/);
    if (isContext) {
      out.push(formatMatchLine(match.line, rows[0] ?? match.preview, false, 0));
      prevLine = Math.max(prevLine, match.line + rows.length - 1);
      continue;
    }
    // info 跨行跨度以 endLine 为准；续行按起始行递增逐行编号，仅首行带 (+N)
    const span = Math.max(0, match.endLine - match.line);
    for (let row = 0; row < rows.length; row += 1) {
      const isFirst = row === 0;
      out.push(formatMatchLine(match.line + row, rows[row] ?? '', isFirst, isFirst ? span : 0));
    }
    prevLine = Math.max(prevLine, match.line + Math.max(rows.length - 1, span));
  }
}

/** 是否绝对路径（Windows 盘符或 POSIX 前导斜杠） */
function isAbsolutePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('/') || value.startsWith('\\\\');
}

/** 由文件路径分组构建路径树（绝对路径作为单一叶节点，不按分隔符拆分） */
function buildRenderTree(files: GrepFileGroup[]): RenderNode {
  const root: RenderNode = { children: new Map() };
  for (const group of files) {
    const segments = isAbsolutePath(group.path)
      ? [group.path]
      : group.path.replace(/\\/g, '/').split('/').filter(Boolean);
    if (segments.length === 0) {
      continue;
    }
    let node = root;
    for (const segment of segments) {
      let child = node.children.get(segment);
      if (!child) {
        child = { children: new Map() };
        node.children.set(segment, child);
      }
      node = child;
    }
    node.group = group;
  }
  return root;
}

/** DFS 渲染路径树（一级一个 `#`；目录头与根级条目前置空行分隔） */
function renderTree(node: RenderNode, depth: number, out: string[], state: { emitted: boolean }): void {
  const entries = [...node.children.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { sensitivity: 'base' }));
  for (const [name, child] of entries) {
    const isFile = child.group !== undefined;
    if (state.emitted && (depth === 0 || !isFile)) {
      out.push('');
    }
    state.emitted = true;
    const hashes = '#'.repeat(depth + 1);
    if (isFile) {
      const count = child.group?.count ?? 0;
      out.push(`${hashes} ${name} (${count} match${count === 1 ? '' : 'es'})`);
      renderGroupMatches(child.group as GrepFileGroup, out);
    } else {
      out.push(`${hashes} ${name}/`);
    }
    renderTree(child, depth + 1, out, state);
  }
}

/**
 * 渲染选样结果。
 * @param selection 选样结果
 * @param opts 渲染选项（多文件是否分组）
 */
export function renderGrepSelection(selection: GrepSelection, opts: GrepRenderOptions): string {
  if (selection.files.length === 0) {
    // info 越界翻页：skip 越过全部命中文件，明确提示无更多结果而非误报无命中
    if (selection.skipOverflow) {
      return GREP_RG_SKIP_OVERFLOW(selection.totalFiles, selection.nextSkip);
    }
    // info 大文件部分覆盖：无命中 headline 声明检索窗口（说明"没搜全"而非"不存在"）
    if (opts.partialCoverageNote) {
      return `${GREP_RG_NO_MATCHES_PARTIAL_PREFIX} (large files limited to first 4MB: ${opts.partialCoverageNote}). Check spelling or broaden the pattern / path-glob / type filters.`;
    }
    return GREP_RG_NO_MATCHES;
  }

  const out: string[] = [];
  if (opts.isMultiScope) {
    renderTree(buildRenderTree(selection.files), 0, out, { emitted: false });
  } else {
    for (const group of selection.files) {
      renderGroupMatches(group, out);
    }
  }
  if (selection.nextSkip < selection.totalFiles && opts.omitPagination !== true) {
    const first = selection.nextSkip - selection.files.length + 1;
    out.push(
      '',
      `Showing files ${first}-${selection.nextSkip} of ${selection.totalFiles}. Use skip=${selection.nextSkip} for the next page, or narrow paths/pattern.`,
    );
  }
  // info grep 输出 50KB 字节 / 3000 行封顶，超出时保留头尾并标注省略
  const text = truncateMiddle(out.join('\n'), { maxBytes: DEFAULT_MAX_BYTES, maxLines: DEFAULT_MAX_LINES }).content;
  return text;
}

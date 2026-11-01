// info 冲突块检测：扫描已收集的文件行，识别完整闭合的冲突标记块
// info 标记形状严格：仅列 0 的精确前缀长度，且其后为行尾或「单空格 + label」
// info 段正文按 LF 归一（剥离尾随 \r），写入时再按 CRLF 还原
import * as fs from 'node:fs/promises';
import type { ConflictEntry } from './ideConflictHistoryCore';

// info ours 前缀
export const OURS_PREFIX = '<<<<<<<';
// info diff3 基段前缀
export const BASE_PREFIX = '|||||||';
// info 分隔符
export const SEPARATOR = '=======';
// info theirs 前缀
export const THEIRS_PREFIX = '>>>>>>>';

// info 冲突块（完整闭合的标记块）
export interface ConflictBlock {
  // info ours 标记行号（1 基）
  startLine: number;
  // info 分隔符行号（1 基）
  separatorLine: number;
  // info theirs 标记行号（1 基）
  endLine: number;
  // info ours label（标记独占行时缺省）
  oursLabel?: string;
  // info theirs label（标记独占行时缺省）
  theirsLabel?: string;
  // info ours 正文（LF 归一）
  oursLines: string[];
  // info theirs 正文（LF 归一）
  theirsLines: string[];
  // info diff3 基段标记行号（2-way 冲突缺省）
  baseLine?: number;
  // info 基段 label（标记独占行时缺省）
  baseLabel?: string;
  // info 基段正文（2-way 冲突缺省）
  baseLines?: string[];
}

// info 剥离行尾 \r（CRLF 检出统一按 LF 匹配标记）
function stripTrailingCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

// info 标记匹配：命中返回 label（独占行返回空串），非列 0 标记返回 null
function matchMarker(line: string, prefix: string): string | null {
  if (!line.startsWith(prefix)) return null;
  if (line.length === prefix.length) return '';
  if (line.charCodeAt(prefix.length) !== 32 /* space */) return null;
  return line.slice(prefix.length + 1);
}

// info 重建标记行（带可选 label；标记独占行时无 label）
function markerLine(prefix: string, label: string | undefined): string {
  return label && label.length > 0 ? `${prefix} ${label}` : prefix;
}

// info 重建块在文件中的标记行序列（对账、splice 定位、同形比较共用的唯一真源）
export function buildRecordedRegion(block: ConflictBlock): string[] {
  const out: string[] = [];
  out.push(markerLine(OURS_PREFIX, block.oursLabel));
  out.push(...block.oursLines);
  if (block.baseLines !== undefined) {
    out.push(markerLine(BASE_PREFIX, block.baseLabel));
    out.push(...block.baseLines);
  }
  out.push(SEPARATOR);
  out.push(...block.theirsLines);
  out.push(markerLine(THEIRS_PREFIX, block.theirsLabel));
  return out;
}

// info 两块记录体是否全等（忽略行号等源坐标，只比标记与三侧正文）
export function conflictRegionsEqual(a: ConflictBlock, b: ConflictBlock): boolean {
  const ra = buildRecordedRegion(a);
  const rb = buildRecordedRegion(b);
  if (ra.length !== rb.length) return false;
  for (let i = 0; i < ra.length; i += 1) {
    if (ra[i] !== rb[i]) return false;
  }
  return true;
}

// info 扫描已收集的行，返回窗口内完整闭合的冲突块
// info 仅返回 ours + separator + closer 三者齐备的块；closer 越界的块丢弃（模型可扩大读取窗口）
export function scanConflictLines(lines: readonly string[], firstLineNumber: number): ConflictBlock[] {
  const blocks: ConflictBlock[] = [];
  let phase: 'idle' | 'ours' | 'base' | 'theirs' = 'idle';
  let partial: {
    startLine: number;
    oursLabel?: string;
    oursLines: string[];
    baseLine?: number;
    baseLabel?: string;
    baseLines?: string[];
    separatorLine?: number;
    theirsLines?: string[];
  } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    // info CRLF 归一：行内匹配用去 \r 后的文本；记录段正文同样为 LF
    const line = stripTrailingCr(lines[i]);
    const lineNumber = firstLineNumber + i;

    const oursLabel = matchMarker(line, OURS_PREFIX);
    if (oursLabel !== null) {
      partial = { startLine: lineNumber, oursLabel: oursLabel || undefined, oursLines: [] };
      phase = 'ours';
      continue;
    }

    if (phase === 'idle' || partial === null) continue;

    const baseLabel = matchMarker(line, BASE_PREFIX);
    if (baseLabel !== null) {
      if (phase !== 'ours') {
        partial = null;
        phase = 'idle';
        continue;
      }
      partial.baseLine = lineNumber;
      partial.baseLabel = baseLabel || undefined;
      partial.baseLines = [];
      phase = 'base';
      continue;
    }

    if (line === SEPARATOR) {
      if (phase === 'ours' || phase === 'base') {
        partial.separatorLine = lineNumber;
        partial.theirsLines = [];
        phase = 'theirs';
      } else {
        partial = null;
        phase = 'idle';
      }
      continue;
    }

    const theirsLabel = matchMarker(line, THEIRS_PREFIX);
    if (theirsLabel !== null) {
      if (phase === 'theirs' && partial.separatorLine !== undefined && partial.theirsLines) {
        blocks.push({
          startLine: partial.startLine,
          separatorLine: partial.separatorLine,
          endLine: lineNumber,
          baseLine: partial.baseLine,
          oursLabel: partial.oursLabel,
          baseLabel: partial.baseLabel,
          theirsLabel: theirsLabel || undefined,
          oursLines: partial.oursLines,
          baseLines: partial.baseLines,
          theirsLines: partial.theirsLines,
        });
      }
      partial = null;
      phase = 'idle';
      continue;
    }

    if (phase === 'ours') partial.oursLines.push(line);
    else if (phase === 'base' && partial.baseLines) partial.baseLines.push(line);
    else if (phase === 'theirs' && partial.theirsLines) partial.theirsLines.push(line);
  }

  return blocks;
}

// info 整文件扫描默认字节上限（10MB）
const SCAN_FILE_DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

// info 整文件扫描结果（含截断事实，供对账保守判定）
export interface ConflictFileScan {
  // info 扫描窗口内的完整闭合块
  blocks: ConflictBlock[];
  // info 是否命中字节上限
  scanTruncated: boolean;
  // info 截断时：未扫描到的首行（1 基；该行之后的登记块不做退役判定）
  truncatedAtLine?: number;
}

// info 整文件扫描冲突：按字节上限读取（病理大文件保持廉价），仅返回扫描前缀内的完整块
export async function scanFileForConflicts(
  absolutePath: string,
  options: { maxBytes?: number } = {},
): Promise<ConflictFileScan> {
  const maxBytes = options.maxBytes ?? SCAN_FILE_DEFAULT_MAX_BYTES;
  const buffer = await fs.readFile(absolutePath);
  const truncated = buffer.byteLength > maxBytes;
  const slice = truncated ? buffer.subarray(0, maxBytes) : buffer;
  const text = slice.toString('utf-8');
  // info 截断读可能留下半截末行；扫描器已容忍未闭合 opener，无需额外裁剪
  const lines = text.split('\n');
  return {
    blocks: scanConflictLines(lines, 1),
    scanTruncated: truncated,
    ...(truncated ? { truncatedAtLine: lines.length } : {}),
  };
}

// info 对账所需的登记表面（登记表实现此接口，检测层只依赖行为不依赖具体类型）
export interface ConflictReconcileRegistry {
  // info 全部登记项（id 升序）
  entries(): ConflictEntry[];
  // info 以一次扫描结果刷新该文件的登记行号/退役消失块
  reconcilePath(absolutePath: string, scan: ConflictFileScan): void;
  // info 移除该文件全部登记（文件已消失）
  invalidatePath(absolutePath: string): void;
}

// info 文件级不可读错误判定（消失/路径失效时退役该文件登记）
function isFileGoneError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/**
 * 读前对账：按登记项重扫对应文件（仅触及已登记块），刷新行漂移、退役消失块。
 * 只对账 `absolutePath` 指定文件（读/写只触及一个文件）；省略时对账全部已登记文件。
 * 本实现复用 10MB 上限扫描做对账并携带
 * `truncatedAtLine` —— 超出扫描窗口的登记块一律不退役（宁可保留过期行号由
 * splice 按内容定位，也不误删仍存在的 id）。
 * @param registry 登记表
 * @param absolutePath 限定文件（缺省全部）
 */
export async function reconcileRegisteredConflicts(
  registry: ConflictReconcileRegistry,
  absolutePath?: string,
): Promise<void> {
  const byPath = new Map<string, ConflictEntry[]>();
  for (const entry of registry.entries()) {
    if (absolutePath !== undefined && entry.absolutePath !== absolutePath) continue;
    const bucket = byPath.get(entry.absolutePath) ?? [];
    bucket.push(entry);
    byPath.set(entry.absolutePath, bucket);
  }
  for (const [file, entries] of byPath) {
    // info 该文件已无登记项（并发清空）时跳过重扫
    if (entries.length === 0) continue;
    try {
      const scan = await scanFileForConflicts(file);
      registry.reconcilePath(file, scan);
    } catch (error) {
      // info 文件被删除/路径失效：该文件登记整体退役（id 不再可寻址）
      if (!isFileGoneError(error)) throw error;
      registry.invalidatePath(file);
    }
  }
}

// info 侧正文预览行数上限
const PREVIEW_SIDE_LINES = 6;

// info 聚合首个非空 label（多块共享同一分支标签时只列一次）
function pickLabel(
  entries: readonly ConflictEntry[],
  get: (entry: ConflictEntry) => string | undefined,
): string | undefined {
  for (const entry of entries) {
    const label = get(entry);
    if (label && label.trim().length > 0) return label;
  }
  return undefined;
}

// info 段正文逐行相等判定
function sectionsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// info 追加段正文（超预览上限折叠为「… (N more lines)」）
function appendBody(out: string[], section: readonly string[]): void {
  if (section.length === 0) {
    out.push('(empty)');
    return;
  }
  const shown = section.slice(0, PREVIEW_SIDE_LINES);
  for (const line of shown) out.push(line);
  const hidden = section.length - shown.length;
  if (hidden > 0) out.push(`… (${hidden} more line${hidden === 1 ? '' : 's'})`);
}

// info 行号范围文本（单行 L_a，多行 L_a-L_b）
function formatRange(entry: ConflictEntry): string {
  return entry.startLine === entry.endLine ? `L${entry.startLine}` : `L${entry.startLine}-${entry.endLine}`;
}

// info 冲突警告 footer（read 结果尾部追加；含各块标记与折叠侧正文）
export interface FormatConflictWarningOptions {
  // info 底层文件冲突总数（大于可见数时头部提示可见窗口）
  totalInFile?: number;
  // info :conflicts 提示用展示路径
  displayPath?: string;
  // info 底层扫描是否命中字节上限
  scanTruncated?: boolean;
}

// info 构建 read 结果尾部的冲突警告文本
export function formatConflictWarning(
  entries: readonly ConflictEntry[],
  options: FormatConflictWarningOptions = {},
): string {
  if (entries.length === 0) return '';
  const total = options.totalInFile ?? entries.length;
  const partial = total > entries.length;
  const out: string[] = [];
  out.push('');
  const word = total === 1 ? 'conflict' : 'conflicts';
  if (partial) {
    const hintPath = options.displayPath ?? '<file>';
    out.push(
      `⚠ ${entries.length} of ${total} unresolved ${word} visible in this window (read \`${hintPath}:conflicts\` for the full list).`,
    );
  } else {
    out.push(`⚠ ${total} unresolved ${word} detected`);
  }
  if (options.scanTruncated) {
    out.push('- note: file scan hit the byte cap; additional conflicts may exist beyond the scanned prefix.');
  }

  const oursLabel = pickLabel(entries, (entry) => entry.oursLabel);
  const theirsLabel = pickLabel(entries, (entry) => entry.theirsLabel);
  const baseLabel = pickLabel(entries, (entry) => (entry.baseLines !== undefined ? entry.baseLabel : undefined));
  const anyBase = entries.some((entry) => entry.baseLines !== undefined);
  if (oursLabel) out.push(`- ours = ${oursLabel}`);
  if (theirsLabel) out.push(`- theirs = ${theirsLabel}`);
  if (anyBase) out.push(`- base = ${baseLabel ?? '(no label)'}`);
  out.push(
    'NOTICE: Inspect a block by reading `conflict://<N>` (add `/ours` / `/theirs` / `/base` to render a single side). Resolve with `write({ path: "conflict://<N>", content })`, or bulk-resolve every registered conflict with `write({ path: "conflict://*", content })`. Writes replace ONLY the marker block (markers + all sides) — never repeat the lines before/after it; they stay in place.',
  );
  out.push(
    '`content` shorthand: a line that is exactly `@ours` / `@theirs` / `@base` / `@both` expands to that recorded section. Per-id bulk: `write({ path: "conflict://*", content: "1: @ours\\n2: @theirs" })` resolves each listed id in one call.',
  );

  for (const entry of entries) {
    out.push('');
    out.push(`──── #${entry.id}  ${formatRange(entry)} ────`);

    const baseEqualsOurs = entry.baseLines !== undefined && sectionsEqual(entry.baseLines, entry.oursLines);
    const baseEqualsTheirs = entry.baseLines !== undefined && sectionsEqual(entry.baseLines, entry.theirsLines);
    const theirsEqualsOurs = sectionsEqual(entry.theirsLines, entry.oursLines);

    out.push('<<< ours');
    appendBody(out, entry.oursLines);

    if (entry.baseLines !== undefined) {
      if (baseEqualsOurs) {
        out.push('=== base ≡ ours');
      } else if (baseEqualsTheirs) {
        out.push('=== base ≡ theirs');
      } else {
        out.push('=== base');
        appendBody(out, entry.baseLines);
      }
    }

    if (theirsEqualsOurs) {
      out.push('>>> theirs ≡ ours');
    } else {
      out.push('>>> theirs');
      appendBody(out, entry.theirsLines);
    }
  }
  return out.join('\n');
}

// info 紧凑冲突索引（:conflicts 读选择器产出；每块一行 #N L_a-L_b）
export function formatConflictSummary(
  entries: readonly ConflictEntry[],
  options: { displayPath: string; scanTruncated?: boolean } = { displayPath: '' },
): string {
  const lines: string[] = [];
  const total = entries.length;
  const word = total === 1 ? 'conflict' : 'conflicts';
  lines.push(`⚠ ${total} unresolved ${word} in ${options.displayPath || '<file>'}`);
  if (options.scanTruncated) {
    lines.push('- note: file scan hit the byte cap; additional conflicts may exist beyond the scanned prefix.');
  }
  const oursLabel = pickLabel(entries, (entry) => entry.oursLabel);
  const theirsLabel = pickLabel(entries, (entry) => entry.theirsLabel);
  const baseLabel = pickLabel(entries, (entry) => (entry.baseLines !== undefined ? entry.baseLabel : undefined));
  const anyBase = entries.some((entry) => entry.baseLines !== undefined);
  if (oursLabel) lines.push(`- ours = ${oursLabel}`);
  if (theirsLabel) lines.push(`- theirs = ${theirsLabel}`);
  if (anyBase) lines.push(`- base = ${baseLabel ?? '(no label)'}`);
  lines.push(
    'NOTICE: Bulk-resolve with `write({ path: "conflict://*", content })`, or address a single block with `write({ path: "conflict://<N>", content })`. Inspect a block by reading `conflict://<N>` (add `/ours` / `/theirs` / `/base` for a single side).',
  );
  lines.push('');
  const idWidth = String(entries[entries.length - 1]?.id ?? 1).length;
  for (const entry of entries) {
    const idCell = `#${String(entry.id).padStart(idWidth, ' ')}`;
    const kind = entry.baseLines !== undefined ? '  (3-way)' : '';
    lines.push(`${idCell}  ${formatRange(entry)}${kind}`);
  }
  return lines.join('\n');
}

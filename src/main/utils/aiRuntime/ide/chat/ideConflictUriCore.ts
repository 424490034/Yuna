// info conflict:// URL 读写：解析 URI、对账登记、渲染/登记冲突块、splice 写解析
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { getConflictHistory } from './ideConflictHistoryCore';
import type { ConflictEntry } from './ideConflictHistoryCore';
import { currentToolStateScopeKey } from './toolConversationScopeCore';
import {
  BASE_PREFIX,
  OURS_PREFIX,
  SEPARATOR,
  THEIRS_PREFIX,
  buildRecordedRegion,
  conflictRegionsEqual,
  formatConflictSummary,
  formatConflictWarning,
  reconcileRegisteredConflicts,
  scanConflictLines,
  scanFileForConflicts,
} from './ideConflictDetectCore';
import { editStoreBucket, editStoreFor, registerEditSnapshot } from './tools/editIntegration';

// info 可选侧
export type ConflictScope = 'ours' | 'theirs' | 'base';

// info 解析后的 conflict URI
export interface ParsedConflictUri {
  // info '*'=全部已登记冲突（写专用）；数字=单块 id
  id: number | '*';
  // info 单侧选择器（读专用）
  scope?: ConflictScope;
}

// info 渲染后的冲突区域
export interface ConflictRegionRead {
  // info 渲染文本（整块含标记；单侧仅正文）
  text: string;
  // info 首行对应的文件行号（1 基）
  startLine: number;
  // info 冲突块所在文件绝对路径
  absolutePath: string;
}

// info 合法侧集合
const CONFLICT_SCOPES = new Set<ConflictScope>(['ours', 'theirs', 'base']);

// info 裸 conflict URL 匹配
const CONFLICT_URI_RE = /^conflict:\/\/(.+)$/;
// info 误拼前缀 `<file>:conflict://N`（贪婪匹配末个 `:conflict://`）
const PREFIXED_CONFLICT_URI_RE = /^(.+):(conflict:\/\/.+)$/;

// info 重建标记行（带可选 label）
function markerLine(prefix: string, label: string | undefined): string {
  return label && label.length > 0 ? `${prefix} ${label}` : prefix;
}

// info 归一 `<file>:conflict://…` 误拼前缀
export function recoverConflictUriPrefix(raw: string): { path: string; note?: string } {
  const match = raw.match(PREFIXED_CONFLICT_URI_RE);
  if (!match) {
    return { path: raw };
  }
  const [, prefix, url] = match;
  return {
    path: url,
    note: `Note: stripped erroneous '${prefix}:' prefix from path; conflict URIs are global (use \`${url}\`, not \`<file>:${url}\`).`,
  };
}

// info 解析 conflict URI；非 conflict 返回 null，形状合法但 id/scope 非法抛错
export function parseConflictUri(raw: string): ParsedConflictUri | null {
  const match = raw.match(CONFLICT_URI_RE);
  if (!match) {
    return null;
  }
  const tail = match[1];
  const slashIndex = tail.indexOf('/');
  const idPart = slashIndex === -1 ? tail : tail.slice(0, slashIndex);
  const scopePart = slashIndex === -1 ? undefined : tail.slice(slashIndex + 1);

  if (idPart === '*') {
    if (scopePart !== undefined) {
      throw new Error(
        `Invalid conflict URI '${raw}': wildcard 'conflict://*' does not accept a scope segment. Drop '/${scopePart}' or use a numeric id.`,
      );
    }
    return { id: '*' };
  }

  if (!/^\d+$/.test(idPart)) {
    throw new Error(
      `Invalid conflict URI '${raw}': must be 'conflict://<N>', 'conflict://<N>/<scope>', or 'conflict://*' where N is a positive integer surfaced by a prior \`read\`.`,
    );
  }
  const id = Number.parseInt(idPart, 10);
  if (!Number.isFinite(id) || id < 1) {
    throw new Error(`Invalid conflict URI '${raw}': id must be ≥ 1.`);
  }

  let scope: ConflictScope | undefined;
  if (scopePart !== undefined) {
    if (!CONFLICT_SCOPES.has(scopePart as ConflictScope)) {
      throw new Error(
        `Invalid conflict URI '${raw}': scope must be one of 'ours', 'theirs', 'base', or omitted (e.g. 'conflict://${id}/theirs').`,
      );
    }
    scope = scopePart as ConflictScope;
  }

  return { id, scope };
}

// info 物化冲突块为可渲染行（整块含标记；单侧仅正文）
export function renderConflictRegion(
  entry: ConflictEntry,
  scope: ConflictScope | undefined,
): { lines: string[]; startLine: number } {
  if (scope === 'ours') {
    return { lines: [...entry.oursLines], startLine: entry.startLine + 1 };
  }
  if (scope === 'theirs') {
    return { lines: [...entry.theirsLines], startLine: entry.separatorLine + 1 };
  }
  if (scope === 'base') {
    if (entry.baseLines === undefined || entry.baseLine === undefined) {
      throw new Error(
        `Conflict #${entry.id} has no base section (2-way merge). 'conflict://${entry.id}/base' is only valid for diff3 conflicts.`,
      );
    }
    return { lines: [...entry.baseLines], startLine: entry.baseLine + 1 };
  }
  const out: string[] = [];
  out.push(markerLine(OURS_PREFIX, entry.oursLabel));
  out.push(...entry.oursLines);
  if (entry.baseLines !== undefined) {
    out.push(markerLine(BASE_PREFIX, entry.baseLabel));
    out.push(...entry.baseLines);
  }
  out.push(SEPARATOR);
  out.push(...entry.theirsLines);
  out.push(markerLine(THEIRS_PREFIX, entry.theirsLabel));
  return { lines: out, startLine: entry.startLine };
}

// info 缺失 id 诊断里单文件列举的 id 上限（会话经 :conflicts 扫描后可能登记数百个 id）
const REGISTERED_IDS_PER_FILE_LIMIT = 20;

// info 缺失 id 诊断里列举的文件数上限
const REGISTERED_FILES_LIMIT = 20;

// info 超出列举上限时的省略文案
function hiddenSuffix(hidden: number, noun: string): string {
  return hidden > 0 ? ` (+${hidden} more${noun})` : '';
}

// info 按文件分组列出全部已登记 id（缺失 id 报错的 `Registered:` 尾段）
function formatRegisteredList(entries: readonly ConflictEntry[]): string {
  const byPath = new Map<string, number[]>();
  for (const entry of entries) {
    const ids = byPath.get(entry.absolutePath) ?? [];
    ids.push(entry.id);
    byPath.set(entry.absolutePath, ids);
  }
  if (byPath.size === 0) return 'No conflicts are registered.';
  const files = [...byPath]
    .slice(0, REGISTERED_FILES_LIMIT)
    .map(
      ([absolutePath, ids]) =>
        `${ids
          .slice(0, REGISTERED_IDS_PER_FILE_LIMIT)
          .map((id) => `#${id}`)
          .join(', ')}${hiddenSuffix(ids.length - REGISTERED_IDS_PER_FILE_LIMIT, '')} in ${absolutePath}`,
    );
  return `Registered: ${files.join('; ')}${hiddenSuffix(byPath.size - REGISTERED_FILES_LIMIT, ' files')}.`;
}

/**
 * 取登记项：先对该块所在文件做读前对账（行号漂移跟随、消失块退役），再按 id 取。
 * 对账缺失的 id 会给出按文件分组的 `Registered:` 清单与 `:conflicts` 指引。
 * @param threadId 会话线程 id
 * @param id 冲突 id
 * @returns 登记项
 */
async function requireEntry(threadId: string, id: number): Promise<ConflictEntry> {
  const history = getConflictHistory(threadId);
  // info 仅复核被寻址块所在文件；其余文件的 id 保持原样直到被触及
  const registered = history.get(id);
  if (registered) {
    await reconcileRegisteredConflicts(history, registered.absolutePath);
  }
  const entry = history.get(id);
  if (!entry) {
    throw new Error(
      `Conflict #${id} not found: it was resolved, became stale, or no \`read\` has shown its block yet (a ranged read registers only the blocks it shows, so unseen blocks' ids can't be guessed). Read \`<path>:conflicts\` on the file to list and register its blocks. ${formatRegisteredList(
        history.entries(),
      )}`,
    );
  }
  return entry;
}

// info 读 conflict URI（整块 / 单侧）；通配为写专用，读即抛错
// info 读前先对账被寻址文件：行号漂移跟随、消失块退役后再解析 id
export async function readConflictUri(threadId: string, rawHref: string): Promise<ConflictRegionRead> {
  const target = parseConflictUri(rawHref);
  if (!target) {
    throw new Error(
      `Invalid conflict URI '${rawHref}': must be 'conflict://<N>', 'conflict://<N>/<scope>', or 'conflict://*'.`,
    );
  }
  if (target.id === '*') {
    throw new Error(
      'Reading `conflict://*` is not supported — wildcards are write-only. Use the `<path>:conflicts` read selector for the full list, or read `conflict://<N>` to inspect a single block.',
    );
  }
  const entry = await requireEntry(threadId, target.id);
  const region = renderConflictRegion(entry, target.scope);
  return { text: region.lines.join('\n'), startLine: region.startLine, absolutePath: entry.absolutePath };
}

// info 尾部 `:conflicts` 读选择器标记
const CONFLICTS_SELECTOR_SUFFIX = ':conflicts';

// info 判定并剥离尾部 `:conflicts` 读选择器（命中返回底层文件路径）
export function splitConflictsSelector(rawPath: string): { filePath: string; conflicts: boolean } {
  if (rawPath.endsWith(CONFLICTS_SELECTOR_SUFFIX)) {
    return { filePath: rawPath.slice(0, -CONFLICTS_SELECTOR_SUFFIX.length), conflicts: true };
  }
  return { filePath: rawPath, conflicts: false };
}

// info `:conflicts` 选择器：整文件扫描 + 登记 + 紧凑索引文本
export async function readConflictsSelector(
  threadId: string,
  absolutePath: string,
  displayPath: string,
): Promise<string> {
  const { blocks, scanTruncated } = await scanFileForConflicts(absolutePath);
  const entries = getConflictHistory(threadId).register(absolutePath, blocks);
  return formatConflictSummary(entries, { displayPath, scanTruncated });
}

/** 冲突 footer 缓存上限（按路径+版本缓存，避免同版本重复全文件扫描） */
const CONFLICT_FOOTER_CACHE_MAX = 128;

/** 冲突 footer 缓存（键：路径 + mtime + size） */
const conflictFooterCache = new Map<string, string>();

/**
 * 冲突 footer 缓存键（未提供版本指纹时返回 null，表示不缓存）
 * @param absolutePath 绝对路径
 * @param version 文件版本指纹
 */
function conflictFooterCacheKey(
  threadId: string,
  absolutePath: string,
  version?: { mtimeMs: number; size: number },
): string | null {
  return version
    ? `${currentToolStateScopeKey(threadId)}\u0000${threadId}\u0000${absolutePath}\u0000${version.mtimeMs}\u0000${version.size}`
    : null;
}

// info read 结果后处理：扫描文件冲突 → 登记 → 返回尾部 footer（无冲突空串）
export async function buildConflictReadFooter(
  threadId: string,
  absolutePath: string,
  version?: { mtimeMs: number; size: number },
): Promise<string> {
  const cacheKey = conflictFooterCacheKey(threadId, absolutePath, version);
  if (cacheKey !== null) {
    const cached = conflictFooterCache.get(cacheKey);
    if (cached !== undefined) {
      conflictFooterCache.delete(cacheKey);
      conflictFooterCache.set(cacheKey, cached);
      return cached;
    }
  }
  try {
    const { blocks, scanTruncated } = await scanFileForConflicts(absolutePath);
    const footer =
      blocks.length === 0
        ? ''
        : formatConflictWarning(getConflictHistory(threadId).register(absolutePath, blocks), {
            totalInFile: blocks.length,
            scanTruncated,
          });
    if (cacheKey !== null) {
      conflictFooterCache.set(cacheKey, footer);
      while (conflictFooterCache.size > CONFLICT_FOOTER_CACHE_MAX) {
        const oldest = conflictFooterCache.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        conflictFooterCache.delete(oldest);
      }
    }
    return footer;
  } catch {
    // info 扫描失败（不可读/二进制）静默：read 主结果不受影响
    return '';
  }
}

// ── 写：splice / token 展开 / 批量 ──

// info 写结果（面向模型文本 + 落盘路径）
export interface ConflictWriteResult {
  // info 面向模型的结果文本
  text: string;
  // info 单块写入落盘路径（批量时为 undefined）
  resolvedPath?: string;
  // info 部分失败（批量写部分文件失败）时置位，派发层按 error: 前缀回执
  isError?: boolean;
}

// info 写前剥离 hashline 快照头的回执文案（模型可知内容被自动清理过）
const STRIPPED_NOTE = 'Note: auto-stripped hashline display prefixes from content before writing.';

// info read 输出的 hashline 快照头（首行 `[path#hash]`；与派发层剥离规则同口径）
const HASHLINE_HEADER_RE = /^\s*\[[^\][\n#]+#[^\][\n]+\]\s*\r?\n/;

/**
 * 写前剥离 read 展示前缀（hashline 快照头）。
 * conflict:// 为 `payload: 'verbatim'`（per-id 指令头必须原样传到 handler），
 * 派发层的统一剥离不适用 → 在本 handler 内部剥离，避免快照头混入落盘内容。
 * 行号前缀剥离刻意不启用：read 输出行号格式并非稳定契约，误剥风险高于收益。
 * @param content 模型原始写内容
 * @returns 剥离后内容与是否发生剥离
 */
function stripWriteContent(content: string): { text: string; stripped: boolean } {
  if (!HASHLINE_HEADER_RE.test(content)) return { text: content, stripped: false };
  return { text: content.replace(HASHLINE_HEADER_RE, ''), stripped: true };
}

/**
 * 中止检查：已中止即抛出中止原因。
 * 部分运行时的 AbortSignal 没有 `throwIfAborted`（按 reason 回退，语义等价）。
 * @param signal 中止信号（缺省不检查）
 */
function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  if (typeof signal.throwIfAborted === 'function') {
    signal.throwIfAborted();
    return;
  }
  throw signal.reason ?? new DOMException('This operation was aborted', 'AbortError');
}

// info splice 结果（新文本 + 边界回声裁剪计数）
export interface ConflictSplice {
  // info 新文件文本
  text: string;
  // info 因与上方上下文重复而丢弃的替换行数
  trimmedLeading: number;
  // info 因与下方上下文重复而丢弃的替换行数
  trimmedTrailing: number;
}

// info 剥离行尾 \r
function stripTrailingCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

// info 连续匹配：容忍磁盘 CRLF（登记行按 LF 存储）
function matchesAt(lines: readonly string[], startIdx: number, expected: readonly string[]): boolean {
  if (startIdx < 0 || startIdx + expected.length > lines.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (stripTrailingCr(lines[startIdx + i]) !== expected[i]) return false;
  }
  return true;
}

// info 在文件中定位登记块（优先锚定登记起始行，命中同形块时取最近）
function locateRegion(
  lines: readonly string[],
  expected: readonly string[],
  preferredIdx: number,
): { startIdx: number; endIdx: number } | null {
  if (expected.length === 0 || expected.length > lines.length) return null;
  if (preferredIdx >= 0 && matchesAt(lines, preferredIdx, expected)) {
    return { startIdx: preferredIdx, endIdx: preferredIdx + expected.length - 1 };
  }
  let best: number | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  const limit = lines.length - expected.length;
  for (let i = 0; i <= limit; i += 1) {
    if (!matchesAt(lines, i, expected)) continue;
    const dist = Math.abs(i - preferredIdx);
    if (dist < bestDist) {
      best = i;
      bestDist = dist;
    }
  }
  return best === null ? null : { startIdx: best, endIdx: best + expected.length - 1 };
}

// info 归一替换文本尾部换行
function normalizeTrailingNewline(replacement: string): string {
  if (replacement.endsWith('\r\n')) return replacement.slice(0, -2);
  if (replacement.endsWith('\n')) return replacement.slice(0, -1);
  return replacement;
}

// info `{}`/`()`/`[]` 净计数（粗粒度：仅用于单行回声裁剪的佐证）
function delimiterBalance(lines: readonly string[]): number {
  let balance = 0;
  for (const line of lines) {
    for (let i = 0; i < line.length; i += 1) {
      const ch = line.charCodeAt(i);
      if (ch === 123 || ch === 40 || ch === 91) balance += 1;
      else if (ch === 125 || ch === 41 || ch === 93) balance -= 1;
    }
  }
  return balance;
}

// info 回声上下文最大比较行数
const MAX_ECHO_LINES = 12;

// info 边界回声裁剪：替换文本与区域相邻上下文完全重复的行被丢弃
function trimBoundaryEcho(
  replacement: string[],
  fileLines: readonly string[],
  match: { startIdx: number; endIdx: number },
  entry: ConflictEntry,
): { lines: string[]; leading: number; trailing: number } {
  const oursBalance = delimiterBalance(entry.oursLines);
  const expectedBalance = oursBalance === delimiterBalance(entry.theirsLines) ? oursBalance : null;
  const singleEchoJustified = (lines: string[], without: string[]): boolean =>
    expectedBalance !== null &&
    delimiterBalance(lines) !== expectedBalance &&
    delimiterBalance(without) === expectedBalance;

  let lines = replacement;
  let trailing = 0;
  const after: string[] = [];
  for (let i = match.endIdx + 1; i < fileLines.length && after.length < MAX_ECHO_LINES; i += 1) {
    after.push(stripTrailingCr(fileLines[i]));
  }
  for (let k = Math.min(after.length, lines.length - 1); k >= 1; k -= 1) {
    if (!after.slice(0, k).every((line, i) => lines[lines.length - k + i] === line)) continue;
    if (k >= 2 || singleEchoJustified(lines, lines.slice(0, -1))) {
      trailing = k;
      lines = lines.slice(0, lines.length - k);
    }
    break;
  }

  let leading = 0;
  const before: string[] = [];
  for (let i = match.startIdx - 1; i >= 0 && before.length < MAX_ECHO_LINES; i -= 1) {
    before.unshift(stripTrailingCr(fileLines[i]));
  }
  for (let k = Math.min(before.length, lines.length - 1); k >= 1; k -= 1) {
    if (!before.slice(before.length - k).every((line, i) => lines[i] === line)) continue;
    if (k >= 2 || singleEchoJustified(lines, lines.slice(1))) {
      leading = k;
      lines = lines.slice(k);
    }
    break;
  }

  return { lines, leading, trailing };
}

// info splice：按内容定位登记块并以 replacement 替换（含标记与各侧）；CRLF 保真
export function spliceConflict(originalText: string, entry: ConflictEntry, replacement: string): ConflictSplice {
  const lines = originalText.split('\n');
  const expected = buildRecordedRegion(entry);
  const match = locateRegion(lines, expected, entry.startLine - 1);
  if (!match) {
    throw new Error(
      `Conflict #${entry.id} no longer present in '${entry.absolutePath}': the recorded marker block can't be located. The file changed since the conflict was registered — re-read it to re-register conflicts.`,
    );
  }

  const trimmed = normalizeTrailingNewline(replacement);
  let replacementLines = trimmed.split('\n').map(stripTrailingCr);
  const echo = trimBoundaryEcho(replacementLines, lines, match, entry);
  replacementLines = echo.lines;
  // info CRLF 保真：命中的区域用 CRLF 时给替换行补 \r（末行仅当其后还有行时补）
  if (lines[match.startIdx].endsWith('\r')) {
    const hasFollowingLine = match.endIdx + 1 < lines.length;
    replacementLines = replacementLines.map((line, i) =>
      i < replacementLines.length - 1 || hasFollowingLine ? `${line}\r` : line,
    );
  }
  const next = [...lines.slice(0, match.startIdx), ...replacementLines, ...lines.slice(match.endIdx + 1)];
  return { text: next.join('\n'), trimmedLeading: echo.leading, trimmedTrailing: echo.trailing };
}

// info `@ours`/`@theirs`/`@base`/`@both` token 展开（独占整行才触发）
export function expandContentTokens(content: string, entry: ConflictEntry): string {
  const out: string[] = [];
  for (const rawLine of content.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    switch (line) {
      case '@ours':
        out.push(...entry.oursLines);
        break;
      case '@theirs':
        out.push(...entry.theirsLines);
        break;
      case '@base':
        if (!entry.baseLines) {
          throw new Error(
            `Conflict #${entry.id} has no base section (2-way merge). \`@base\` is only valid for diff3 conflicts.`,
          );
        }
        out.push(...entry.baseLines);
        break;
      case '@both':
        out.push(...entry.oursLines, ...entry.theirsLines);
        break;
      default:
        out.push(rawLine);
        break;
    }
  }
  return out.join('\n');
}

// info 记录体是否仍存在于内容中（LF 归一）
function conflictRegionPresent(content: string, entry: ConflictEntry): boolean {
  const region = buildRecordedRegion(entry).join('\n');
  const normalized = content.includes('\r') ? content.replace(/\r\n/g, '\n') : content;
  return normalized.includes(region);
}

// info 目标是否存在（写前存在性检查；不可读/已删除一律视为不存在）
async function targetExists(absolutePath: string): Promise<boolean> {
  try {
    await fs.stat(absolutePath);
    return true;
  } catch {
    return false;
  }
}

// info per-id 指令行：`1: @ours` / `#1 = @ours`，容忍复制来的行号展示前缀（`40:1: @ours`）
const BULK_DIRECTIVE_RE = /^(?:\d+:)?#?(\d+)\s*[:=]\s*(@ours|@theirs|@base|@both)$/;

/**
 * per-id 指令行头部（`<id>:` / `<id>=`，可带 `#` 与行号前缀），不看取值是否为合法
 * `@side` token —— 用于识别「字面量/多行取值的 per-id 块」并精准报错。
 */
const BULK_DIRECTIVE_HEAD_RE = /^(?:\d+:)?#?(\d+)\s*[:=]/;

// info 报错文案里的指令行截断（超 60 字符只留前 57 + 省略号）
function truncateDirectiveLine(line: string): string {
  return line.length > 60 ? `${line.slice(0, 57)}…` : line;
}

/**
 * 解析 `conflict://*` per-id 指令内容：每个非空行必须是 `<id>: @side`。
 * 返回 null 表示不是 per-id 块（走统一 bulk 模式）。
 *
 * 关键守卫：内容以已登记 id 的 `<id>:` 开头却混入字面量/多行取值时必须报错，
 * 不能悄悄退化成统一 bulk —— 否则指令文本（或 hashline 模式下剥掉 `<id>:` 头的
 * 文本）会被糊进每一个冲突块并假报成功。per-id bulk 只接受 token，字面量/
 * 多行替换必须走单块 `conflict://<N>` 写。
 * @param content 写内容（原始或剥离后）
 * @param registeredIds 当前已登记的冲突 id 集合
 * @returns id → 侧 token 映射；非 per-id 块返回 null
 */
function parseBulkDirectives(content: string, registeredIds: ReadonlySet<number>): Map<number, string> | null {
  const map = new Map<number, string>();
  const stray: string[] = [];
  let sawDirective = false;
  for (const raw of content.split('\n')) {
    const line = raw.trim();
    if (line.length === 0) continue;
    const match = line.match(BULK_DIRECTIVE_RE);
    if (!match) {
      stray.push(line);
      continue;
    }
    sawDirective = true;
    const id = Number.parseInt(match[1], 10);
    if (map.has(id)) {
      throw new Error(`Bulk directive lists conflict #${id} twice — each id may appear once.`);
    }
    map.set(id, match[2]);
  }
  // info 无合法指令行时的字面量 per-id 块判定：首行以已登记 id 的头部开头、
  // info 没有任何头部指向未登记 id，且（每行都是登记 id 头部 或 至少两个不同
  // info 登记 id 领起）→ 视为「字面量/多行取值的 per-id 块」并进入下方报错
  if (!sawDirective) {
    const heads = stray.map((line) => {
      const head = line.match(BULK_DIRECTIVE_HEAD_RE);
      return head ? Number.parseInt(head[1], 10) : undefined;
    });
    const registeredHeads = heads.filter((id) => id !== undefined && registeredIds.has(id));
    const literalPerIdBlock =
      heads[0] !== undefined &&
      registeredIds.has(heads[0]) &&
      heads.every((id) => id === undefined || registeredIds.has(id)) &&
      (registeredHeads.length === heads.length || new Set(registeredHeads).size >= 2);
    if (!literalPerIdBlock) return null;
  }
  if (stray.length > 0) {
    const sample = stray[0];
    const tokenHint = BULK_DIRECTIVE_HEAD_RE.test(sample)
      ? 'Per-id bulk only accepts the tokens @ours/@theirs/@base/@both — one side per id, single line. '
      : '';
    throw new Error(
      `Malformed \`conflict://*\` per-id block: ${stray.length} line(s) are not \`<id>: @side\` directives (first: \`${truncateDirectiveLine(
        sample,
      )}\`). ` +
        tokenHint +
        'Literal or multi-line replacement content isn\'t supported in a per-id block — resolve those blocks with individual `write({ path: "conflict://<N>", content })` calls (you can issue several at once). ' +
        'For a pure pick-a-side pass, make every non-empty line `<id>: @ours` (or @theirs/@base/@both).',
    );
  }
  return map;
}

/**
 * 优先用剥离前的原始内容解析 per-id 指令，失败再回落到剥离后内容。
 * 原始优先：`<id>:` 指令头与 hashline 行号展示前缀同形，剥离可能吃掉指令头；
 * 两者内容相同时一次解析决定一切，畸形块错误直接透出（不被回落链吞掉后
 * 静默退化成统一 bulk）。
 * @param raw 模型原始写内容
 * @param stripped 剥离展示前缀后的内容
 * @param registeredIds 已登记 id 集合
 * @returns 指令映射；非 per-id 块 null
 */
function resolveBulkDirectives(
  raw: string,
  stripped: string,
  registeredIds: ReadonlySet<number>,
): Map<number, string> | null {
  if (raw === stripped) return parseBulkDirectives(raw, registeredIds);
  let rawResult: Map<number, string> | null;
  try {
    rawResult = parseBulkDirectives(raw, registeredIds);
  } catch (rawError) {
    try {
      const fallback = parseBulkDirectives(stripped, registeredIds);
      if (fallback) return fallback;
    } catch {
      // info 剥离后内容同样畸形：以原始内容的错误为准透出
    }
    throw rawError;
  }
  return rawResult ?? parseBulkDirectives(stripped, registeredIds);
}

/**
 * 冲突写落盘副作用链（落盘后的登记刷新、缓存失效与编辑快照登记）：
 * - edit-store 失效：编辑快照与 seen-lines 不再引用写前内容
 * - read 指纹缓存失效：写后立即读不落回写前文本（缓存自校验外的双保险）
 * - 登记表写后重扫：刷新本文件剩余块的行号（写后 reconcilePath 重扫）
 * - 写后快照登记：记录写后全文版本并返回段头标签（回执 `[path#tag]` 提示段）
 *
 * 刻意不接的两项：LSP 透写 —— 文件内可能仍有未解决标记，
 * 格式化会破坏标记、诊断也只是标记噪声；bumpFileMutationVersion —— 该机制用于丢弃
 * 迟到诊断，本仓库延迟诊断按内容指纹去重，不需要文件变更版本。
 * @param params 写落盘事实
 * @returns 写后快照（展示路径 + 段头标签）
 */
function afterConflictWrite(params: {
  // info 会话线程 id
  threadId: string;
  // info 冲突文件绝对路径
  absolutePath: string;
  // info 写后全文
  newContent: string;
  // info 调用会话工作区根（edit-store 分桶与展示路径）
  cwd?: string;
}): { snapshotPath: string; tag: string } {
  const { threadId, absolutePath, newContent, cwd } = params;
  // info 编辑会话存储按「线程 + 工作区」分桶，与写/编辑工具同一取桶口径
  const store = editStoreFor(editStoreBucket(threadId, cwd ?? ''));
  store.invalidate(absolutePath);
  getConflictHistory(threadId).reconcilePath(absolutePath, {
    blocks: scanConflictLines(newContent.split('\n'), 1),
    scanTruncated: false,
  });
  // info 登记写后全文快照：后续 edit 的 `[path#tag]` 段头据此核对写后内容
  const snapshotPath = conflictSnapshotPath(absolutePath, cwd);
  const tag = registerEditSnapshot(store, snapshotPath, newContent);
  return { snapshotPath, tag };
}

/**
 * 快照段头的展示路径：工作区内取相对路径（与写/编辑工具回执同口径），
 * 区外或未给工作区时保留绝对路径。
 * @param absolutePath 冲突文件绝对路径
 * @param cwd 调用会话工作区根
 * @returns 展示路径（POSIX 分隔）
 */
function conflictSnapshotPath(absolutePath: string, cwd?: string): string {
  if (!cwd) return absolutePath;
  const relative = path.relative(path.resolve(cwd), absolutePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return absolutePath;
  return relative.split(path.sep).join('/');
}

/**
 * 单块写：存在性检查 → token 展开 → splice → 落盘 → 登记清理与副作用链。
 * @param params 单块写入参数
 * @returns 写结果文本
 */
async function resolveConflict(params: {
  // info 会话线程 id
  threadId: string;
  // info 已对账的登记项
  entry: ConflictEntry;
  // info 剥离展示前缀后的替换内容
  content: string;
  // info 是否发生过剥离（回执提示）
  stripped: boolean;
  // info 调用会话工作区根（edit-store 分桶）
  cwd?: string;
  // info 调用方中止信号
  signal?: AbortSignal;
}): Promise<ConflictWriteResult> {
  const { threadId, entry, content, stripped, cwd, signal } = params;
  throwIfAborted(signal);
  if (!(await targetExists(entry.absolutePath))) {
    throw new Error(`Conflict #${entry.id} target '${entry.absolutePath}' no longer exists.`);
  }
  const expanded = expandContentTokens(content, entry);
  const originalText = await fs.readFile(entry.absolutePath, 'utf-8');
  const splice = spliceConflict(originalText, entry, expanded);
  throwIfAborted(signal);
  await fs.writeFile(entry.absolutePath, splice.text, 'utf-8');
  const history = getConflictHistory(threadId);
  history.invalidate(entry.id);
  // info 独有补救：登记体相同但已不在新内容中的同形块一并退役（越界编辑后重读产生的双登记）
  for (const other of history.entries()) {
    if (
      other.absolutePath === entry.absolutePath &&
      conflictRegionsEqual(other, entry) &&
      !conflictRegionPresent(splice.text, other)
    ) {
      history.invalidate(other.id);
    }
  }
  const snapshot = afterConflictWrite({ threadId, absolutePath: entry.absolutePath, newContent: splice.text, cwd });
  const range =
    entry.startLine === entry.endLine ? `line ${entry.startLine}` : `lines ${entry.startLine}–${entry.endLine}`;
  let text = `Resolved conflict #${entry.id} at ${range} in ${entry.absolutePath}.`;
  // info 快照提示段：写后全文段头标签，后续 edit 按 [path#tag] 核对写后内容
  text += `\n[${snapshot.snapshotPath}#${snapshot.tag}]`;
  if (stripped) {
    text += `\n${STRIPPED_NOTE}`;
  }
  const echoTrimmed = splice.trimmedLeading + splice.trimmedTrailing;
  if (echoTrimmed > 0) {
    text += `\nNote: dropped ${echoTrimmed} content line(s) that duplicated the code adjacent to the conflict region — writes replace only the marker block; surrounding lines stay in place.`;
  }
  return { text, resolvedPath: entry.absolutePath };
}

/**
 * 批量写 `conflict://*`：全量对账 → 指令/统一模式分派 → 按文件分组、降序 splice、
 * 逐文件 all-or-nothing。结果按文件给出计数，部分失败以 isError 回执，
 * 全部失败以错误文本抛出（登记项保持完整以便重试）。
 * @param params 批量写入参数
 * @returns 写结果（含部分失败标记）
 */
async function resolveAllConflicts(params: {
  // info 会话线程 id
  threadId: string;
  // info 剥离后的写内容（统一模式与回落解析用）
  content: string;
  // info 是否发生过剥离
  stripped: boolean;
  // info 模型原始写内容（per-id 指令优先按此解析）
  rawContent: string;
  // info 调用会话工作区根（edit-store 分桶）
  cwd?: string;
  // info 调用方中止信号
  signal?: AbortSignal;
}): Promise<ConflictWriteResult> {
  const { threadId, content, stripped, rawContent, cwd, signal } = params;
  const history = getConflictHistory(threadId);
  // info 批量写前先全量对账：行漂移跟随、消失块退役，避免按旧行号错位拼接
  await reconcileRegisteredConflicts(history);
  const allEntries = history.entries();
  if (allEntries.length === 0) {
    throw new Error(
      '`conflict://*` has nothing to resolve — no conflicts are currently registered. Re-read the file(s) with conflicts first.',
    );
  }
  const known = new Set(allEntries.map((entry) => entry.id));
  // info per-id 指令模式：解析自剥离前内容（`<id>:` 头会被行号前缀剥离误伤）
  const directives = resolveBulkDirectives(rawContent, content, known);
  if (directives) {
    const unknown = [...directives.keys()].filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new Error(
        `Bulk directive references unknown conflict id(s) ${unknown.map((id) => `#${id}`).join(', ')}. Currently registered: ${allEntries
          .map((entry) => `#${entry.id}`)
          .join(', ')}.`,
      );
    }
  }
  const selected = directives ? allEntries.filter((entry) => directives.has(entry.id)) : allEntries;
  const contentFor = (entry: ConflictEntry): string => directives?.get(entry.id) ?? content;

  const byFile = new Map<string, ConflictEntry[]>();
  for (const entry of selected) {
    const bucket = byFile.get(entry.absolutePath) ?? [];
    bucket.push(entry);
    byFile.set(entry.absolutePath, bucket);
  }

  const succeededFiles: Array<{ absolutePath: string; count: number }> = [];
  const failedFiles: Array<{ absolutePath: string; count: number; error: string }> = [];
  // info 成功文件的写后快照段头（回执提示段数据源）
  const snapshots: string[] = [];
  let totalResolvedIds = 0;
  let totalEchoTrimmed = 0;

  for (const [absolutePath, fileEntries] of byFile) {
    if (!(await targetExists(absolutePath))) {
      failedFiles.push({ absolutePath, count: fileEntries.length, error: 'file no longer exists' });
      continue;
    }
    // info 降序拼接：先处理文件靠后的块，前面块的行号锚点不被破坏
    fileEntries.sort((a, b) => b.startLine - a.startLine);
    let text: string;
    try {
      text = await fs.readFile(absolutePath, 'utf-8');
    } catch (error) {
      failedFiles.push({
        absolutePath,
        count: fileEntries.length,
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    let failure: string | undefined;
    const resolved: ConflictEntry[] = [];
    for (const entry of fileEntries) {
      try {
        const expanded = expandContentTokens(contentFor(entry), entry);
        const splice = spliceConflict(text, entry, expanded);
        text = splice.text;
        totalEchoTrimmed += splice.trimmedLeading + splice.trimmedTrailing;
        resolved.push(entry);
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
        break;
      }
    }
    if (failure !== undefined) {
      // info all-or-nothing：文件内任一块失败则整文件不写，登记保持完整可重试
      failedFiles.push({ absolutePath, count: fileEntries.length, error: failure });
      continue;
    }
    throwIfAborted(signal);
    await fs.writeFile(absolutePath, text, 'utf-8');
    for (const entry of resolved) history.invalidate(entry.id);
    const snapshot = afterConflictWrite({ threadId, absolutePath, newContent: text, cwd });
    snapshots.push(`${snapshot.snapshotPath}#${snapshot.tag}`);
    succeededFiles.push({ absolutePath, count: resolved.length });
    totalResolvedIds += resolved.length;
  }

  const summaryLines: string[] = [];
  const fileWord = (count: number) => (count === 1 ? 'file' : 'files');
  const conflictWord = (count: number) => (count === 1 ? 'conflict' : 'conflicts');
  if (succeededFiles.length > 0) {
    summaryLines.push(
      `Resolved ${totalResolvedIds} ${conflictWord(totalResolvedIds)} across ${succeededFiles.length} ${fileWord(
        succeededFiles.length,
      )}:`,
    );
    for (const file of succeededFiles) {
      summaryLines.push(`  ${file.absolutePath}: ${file.count} ${conflictWord(file.count)}`);
    }
    // info 快照提示段：逐文件写后全文段头标签（后续 edit 按 [path#tag] 核对）
    for (const snapshot of snapshots) {
      summaryLines.push(`  [${snapshot}]`);
    }
  }
  if (directives) {
    const remaining = history
      .entries()
      .filter((entry) => !directives.has(entry.id))
      .map((entry) => `#${entry.id}`);
    if (remaining.length > 0) {
      summaryLines.push(
        `Directive mode: ${remaining.length} unlisted ${conflictWord(remaining.length)} still registered (${remaining.join(
          ', ',
        )}).`,
      );
    }
  }
  if (totalEchoTrimmed > 0) {
    summaryLines.push(
      `Note: dropped ${totalEchoTrimmed} content line(s) that duplicated code adjacent to conflict regions — writes replace only the marker block; surrounding lines stay in place.`,
    );
  }
  if (failedFiles.length > 0) {
    summaryLines.push(
      `Failed to resolve ${failedFiles.length} ${fileWord(failedFiles.length)} — registered entries left intact for retry:`,
    );
    for (const file of failedFiles) {
      summaryLines.push(`  ${file.absolutePath}: ${file.count} ${conflictWord(file.count)} (${file.error})`);
    }
  }
  // info 指令模式的 `40:` 头与 hashline 行号前缀同形，剥离开关切勿掩盖指令解析
  if (stripped && !directives) {
    summaryLines.push(STRIPPED_NOTE);
  }
  const resultText = summaryLines.join('\n');
  if (failedFiles.length > 0 && succeededFiles.length === 0) {
    throw new Error(resultText);
  }
  return { text: resultText, isError: failedFiles.length > 0 ? true : undefined };
}

/** 写 conflict URI 的入参（会话身份与调用方上下文对象入参） */
export interface ConflictWriteRequest {
  // info 会话线程 id（登记表隔离键）
  threadId: string;
  // info 冲突 URI（conflict://<N> / conflict://*）
  rawHref: string;
  // info 模型原始写内容
  content: string;
  // info 调用会话工作区根（edit-store 分桶）
  cwd?: string;
  // info 调用方中止信号
  signal?: AbortSignal;
}

/**
 * 写 conflict URI：单块或 `conflict://*` 批量；scoped URI 只读。
 * 写内容先剥离 read 展示前缀（派发层对 verbatim 载荷不剥离），per-id 指令按原始内容解析。
 * @param request 写请求
 * @returns 写结果
 */
export async function writeConflictUri(request: ConflictWriteRequest): Promise<ConflictWriteResult> {
  const { threadId, rawHref, content, cwd, signal } = request;
  // info 中止信号在读写任一阶段先检查，避免对账/落盘在轮次已取消后继续推进
  throwIfAborted(signal);
  const target = parseConflictUri(rawHref);
  if (!target) {
    throw new Error(`Invalid conflict URI '${rawHref}': must be 'conflict://<N>', 'conflict://<N>/<scope>', or 'conflict://*'.`);
  }
  if (target.scope) {
    throw new Error(
      `Conflict URI scope '/${target.scope}' is read-only — read \`conflict://${target.id}/${target.scope}\` to inspect that side. To write, drop the scope (\`conflict://${target.id}\`) and put the chosen content (or shorthand like \`@${target.scope}\`) in \`content\`.`,
    );
  }
  const { text: cleanContent, stripped } = stripWriteContent(content);
  if (target.id === '*') {
    return resolveAllConflicts({ threadId, content: cleanContent, stripped, rawContent: content, cwd, signal });
  }
  // info 写前同样对账被寻址文件，避免按旧行号拼接
  return resolveConflict({
    threadId,
    entry: await requireEntry(threadId, target.id),
    content: cleanContent,
    stripped,
    cwd,
    signal,
  });
}

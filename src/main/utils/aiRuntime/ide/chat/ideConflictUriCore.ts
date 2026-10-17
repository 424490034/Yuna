// info conflict:// URL 读写：解析 URI、渲染/登记冲突块、splice 写解析
import * as fs from 'node:fs/promises';
import { getConflictHistory } from './ideConflictHistoryCore';
import type { ConflictEntry } from './ideConflictHistoryCore';
import {
  BASE_PREFIX,
  OURS_PREFIX,
  SEPARATOR,
  THEIRS_PREFIX,
  formatConflictSummary,
  formatConflictWarning,
  scanFileForConflicts,
} from './ideConflictDetectCore';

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

// info 读 conflict URI（整块 / 单侧）；通配为写专用，读即抛错
export function readConflictUri(threadId: string, rawHref: string): ConflictRegionRead {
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
  const entry = getConflictHistory(threadId).get(target.id);
  if (!entry) {
    throw new Error(
      `Conflict #${target.id} not found. Conflict ids are registered when \`read\` surfaces a marker block; re-read the file to get a current id.`,
    );
  }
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

// info read 结果后处理：扫描文件冲突 → 登记 → 返回尾部 footer（无冲突空串）
export async function buildConflictReadFooter(threadId: string, absolutePath: string): Promise<string> {
  try {
    const { blocks, scanTruncated } = await scanFileForConflicts(absolutePath);
    if (blocks.length === 0) {
      return '';
    }
    const entries = getConflictHistory(threadId).register(absolutePath, blocks);
    return formatConflictWarning(entries, { totalInFile: blocks.length, scanTruncated });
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

// info 重建登记块在文件中的标记行序列
function buildRecordedRegion(entry: ConflictEntry): string[] {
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
  return out;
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

// info 两块记录体内容全等判定
function conflictRegionsEqual(a: ConflictEntry, b: ConflictEntry): boolean {
  const ra = buildRecordedRegion(a);
  const rb = buildRecordedRegion(b);
  if (ra.length !== rb.length) return false;
  for (let i = 0; i < ra.length; i += 1) {
    if (ra[i] !== rb[i]) return false;
  }
  return true;
}

// info 记录体是否仍存在于内容中（LF 归一）
function conflictRegionPresent(content: string, entry: ConflictEntry): boolean {
  const region = buildRecordedRegion(entry).join('\n');
  const normalized = content.includes('\r') ? content.replace(/\r\n/g, '\n') : content;
  return normalized.includes(region);
}

// info per-id 指令行（`1: @ours` / `#1 = @ours`）
const BULK_DIRECTIVE_RE = /^#?(\d+)\s*[:=]\s*(@ours|@theirs|@base|@both)$/;

// info 解析 per-id 指令块；无任何指令行返回 null（统一模式）；混入非指令行抛错
function parseBulkDirectives(content: string): Map<number, string> | null {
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
  if (!sawDirective) return null;
  if (stray.length > 0) {
    throw new Error(
      `Malformed \`conflict://*\` per-id block: ${stray.length} line(s) are not \`<id>: @side\` directives (first: \`${stray[0]}\`). Per-id bulk only accepts @ours/@theirs/@base/@both, one side per id, single line.`,
    );
  }
  return map;
}

// info 取登记项（缺失抛错）
function requireEntry(threadId: string, id: number): ConflictEntry {
  const entry = getConflictHistory(threadId).get(id);
  if (!entry) {
    throw new Error(
      `Conflict #${id} not found. Conflict ids are registered when \`read\` surfaces a marker block; re-read the file to get a current id.`,
    );
  }
  return entry;
}

// info 单块写：token 展开 → splice → 落盘 → 清理登记（含过期同形块）
async function resolveConflict(threadId: string, entry: ConflictEntry, content: string): Promise<ConflictWriteResult> {
  const expanded = expandContentTokens(content, entry);
  const originalText = await fs.readFile(entry.absolutePath, 'utf-8');
  const splice = spliceConflict(originalText, entry, expanded);
  await fs.writeFile(entry.absolutePath, splice.text, 'utf-8');
  const history = getConflictHistory(threadId);
  history.invalidate(entry.id);
  // info 清理过期同形块：登记体相同但已不在新内容中（越界编辑后重读产生的双登记）
  for (const other of history.entries()) {
    if (
      other.absolutePath === entry.absolutePath &&
      conflictRegionsEqual(other, entry) &&
      !conflictRegionPresent(splice.text, other)
    ) {
      history.invalidate(other.id);
    }
  }
  const range = entry.startLine === entry.endLine ? `line ${entry.startLine}` : `lines ${entry.startLine}–${entry.endLine}`;
  let text = `Resolved conflict #${entry.id} at ${range} in ${entry.absolutePath}.`;
  const echoTrimmed = splice.trimmedLeading + splice.trimmedTrailing;
  if (echoTrimmed > 0) {
    text += `\nNote: dropped ${echoTrimmed} content line(s) that duplicated the code adjacent to the conflict region — writes replace only the marker block; surrounding lines stay in place.`;
  }
  return { text, resolvedPath: entry.absolutePath };
}

// info 批量写：按文件分组、降序 splice、逐文件 all-or-nothing
async function resolveAllConflicts(threadId: string, content: string): Promise<ConflictWriteResult> {
  const history = getConflictHistory(threadId);
  const allEntries = history.entries();
  if (allEntries.length === 0) {
    throw new Error('`conflict://*` has nothing to resolve — no conflicts are currently registered. Re-read the file(s) first.');
  }
  const directives = parseBulkDirectives(content);
  if (directives) {
    const known = new Set(allEntries.map((entry) => entry.id));
    const unknown = [...directives.keys()].filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new Error(
        `Bulk directive references unknown conflict id(s) ${unknown.map((id) => `#${id}`).join(', ')}. Currently registered: ${allEntries.map((e) => `#${e.id}`).join(', ')}.`,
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

  let resolvedCount = 0;
  let echoTrimmed = 0;
  let filesTouched = 0;
  const failures: string[] = [];

  for (const [absolutePath, fileEntries] of byFile) {
    fileEntries.sort((a, b) => b.startLine - a.startLine);
    let text: string;
    try {
      text = await fs.readFile(absolutePath, 'utf-8');
    } catch (error) {
      failures.push(`${absolutePath} (${error instanceof Error ? error.message : String(error)})`);
      continue;
    }
    let failure: string | undefined;
    const resolved: ConflictEntry[] = [];
    for (const entry of fileEntries) {
      try {
        const expanded = expandContentTokens(contentFor(entry), entry);
        const splice = spliceConflict(text, entry, expanded);
        text = splice.text;
        echoTrimmed += splice.trimmedLeading + splice.trimmedTrailing;
        resolved.push(entry);
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
        break;
      }
    }
    if (failure !== undefined) {
      // info all-or-nothing：文件内任一块失败则整文件不写
      failures.push(`${absolutePath} (${failure})`);
      continue;
    }
    await fs.writeFile(absolutePath, text, 'utf-8');
    for (const entry of resolved) history.invalidate(entry.id);
    resolvedCount += resolved.length;
    filesTouched += 1;
  }

  if (resolvedCount === 0 && failures.length > 0) {
    throw new Error(`Failed to resolve conflicts: ${failures.join('; ')}`);
  }
  const conflictWord = resolvedCount === 1 ? 'conflict' : 'conflicts';
  const lines = [`Resolved ${resolvedCount} ${conflictWord} across ${filesTouched} file(s).`];
  if (directives && selected.length < allEntries.length) {
    const remaining = allEntries.filter((entry) => !directives.has(entry.id)).map((entry) => `#${entry.id}`);
    lines.push(`Directive mode: ${remaining.length} unlisted conflict(s) still registered (${remaining.join(', ')}).`);
  }
  if (echoTrimmed > 0) {
    lines.push(`Note: dropped ${echoTrimmed} content line(s) that duplicated code adjacent to conflict regions.`);
  }
  if (failures.length > 0) {
    lines.push(`Failed to resolve: ${failures.join('; ')}`);
  }
  return { text: lines.join('\n') };
}

// info 写 conflict URI：单块或 `conflict://*` 批量；scoped URI 只读
export async function writeConflictUri(
  threadId: string,
  rawHref: string,
  content: string,
): Promise<ConflictWriteResult> {
  const target = parseConflictUri(rawHref);
  if (!target) {
    throw new Error(`Invalid conflict URI '${rawHref}': must be 'conflict://<N>', 'conflict://<N>/<scope>', or 'conflict://*'.`);
  }
  if (target.scope) {
    throw new Error(
      `Conflict URI scope '/${target.scope}' is read-only — read \`conflict://${target.id}/${target.scope}\` to inspect that side. To write, drop the scope and put the chosen content (or shorthand like \`@${target.scope}\`) in \`content\`.`,
    );
  }
  if (target.id === '*') {
    return resolveAllConflicts(threadId, content);
  }
  return resolveConflict(threadId, requireEntry(threadId, target.id), content);
}

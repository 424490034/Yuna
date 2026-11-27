/**
 * magicDraftCore — magic 草稿工具的纯函数实现。
 *
 * 草稿只存在于内存：replace 在草稿上做唯一字面替换，read/search 让模型
 * 检查被省略或不确定的区域，最终由上层一次性提交到真实文件。
 */

/** 草稿 replace 参数 */
export interface MagicDraftReplaceArgs {
  /** 草稿中唯一出现的原文 */
  old_string: string;
  /** 替换文本，空串表示删除 */
  new_string: string;
  /** 是否替换全部匹配 */
  replace_all?: boolean;
}

/** 一次已应用的草稿替换，保留提交后诊断定位所需的行号 */
export interface MagicAppliedReplace {
  /** 原文 */
  old: string;
  /** 替换文本 */
  replacement: string;
  /** 是否全量替换 */
  all: boolean;
  /** 首次匹配偏移 */
  at: number;
  /** 首次匹配所在行，1 起 */
  line: number;
}

/** 草稿读取参数 */
export interface MagicDraftReadArgs {
  /** 起始行，1 起 */
  start_line: number;
  /** 末行，含 */
  end_line: number;
}

/** 草稿搜索参数 */
export interface MagicDraftSearchArgs {
  /** 字面子串 */
  query: string;
}

/** 草稿 replace 结果 */
export type MagicDraftReplaceResult =
  | { content: string; step: MagicAppliedReplace; message: string }
  | { error: string };

/** 草稿 read/search 结果 */
export type MagicDraftTextResult = { text: string } | { error: string };

/** 单次读取/搜索返回的最大行数 */
const MAX_READ_LINES = 160;
/** 单次读取/搜索返回的最大字符数 */
const MAX_TEXT_CHARS = 8_000;
/** 搜索最多返回的命中行数 */
const MAX_SEARCH_HITS = 20;
/** replace 预览最多展示的编辑后行数 */
const MAX_PREVIEW_LINES = 9;
/** replace 预览字符上限 */
const MAX_PREVIEW_CHARS = 1_600;
/** 预览中保留的上下文行数 */
const PREVIEW_CONTEXT_LINES = 2;
/** 行号前缀泄漏检测 */

/** 按 LF 拆行，末尾换行不产生空行 */
function linesOf(text: string): string[] {
  const lines = text.split('\n');
  if (text.endsWith('\n')) {
    lines.pop();
  }
  return lines;
}

/** 文本中 offset 之前的换行数（1 起行号） */
function lineNumberAt(text: string, offset: number): number {
  let line = 1;
  for (let at = text.indexOf('\n'); at >= 0 && at < offset; at = text.indexOf('\n', at + 1)) {
    line += 1;
  }
  return line;
}

/** 以 `N│text` 渲染一段行窗口，超长时截断并保留行号 */
function numberedLines(input: {
  /** 全部行 */
  lines: readonly string[];
  from: number;
  to: number;
  /** 字符预算 */
  limit?: number;
}): string[] {
  const { lines, from, to } = input;
  const limit = input.limit ?? MAX_TEXT_CHARS;
  const out: string[] = [];
  let used = 0;
  for (let index = from; index <= to; index += 1) {
    const prefix = `${index + 1}│`;
    const line = lines[index] ?? '';
    const remaining = limit - used - prefix.length;
    if (remaining <= 0) {
      break;
    }
    const text = line.length > remaining ? `${line.slice(0, Math.max(0, remaining - 1))}…` : line;
    out.push(`${prefix}${text}`);
    used += prefix.length + text.length + 1;
  }
  return out;
}

/** 在草稿中定位唯一原文；行号前缀或空白差异时给出可复制的锚点 */
function missingAnchor(text: string, old: string, replacement: string): string {
  if (/^(?:\d*│|\d*\t)/m.test(old)) {
    return 'old_string not found. The line-number gutter was copied; remove the `N│` prefix and copy only the text after it.';
  }
  const compact = old.replace(/\s+/g, '');
  if (compact !== '' && text.replace(/\s+/g, '').includes(compact)) {
    return 'old_string not found. Whitespace differs; copy the exact draft text after the `N│` prefix.';
  }
  if (replacement !== '') {
    const at = text.indexOf(replacement);
    if (at >= 0) {
      return `old_string not found. new_string is already present on line ${lineNumberAt(text, at)}; check whether the change was already applied.`;
    }
  }
  return 'old_string not found. Use search for a short fragment, then read and copy the exact draft text.';
}

/** 编辑后草稿在替换位置附近的编号预览 */
function replacementPreview(content: string, step: MagicAppliedReplace): string {
  if (content === '') {
    return 'The draft is empty.';
  }
  const lines = linesOf(content);
  const from = Math.max(0, step.line - 1 - PREVIEW_CONTEXT_LINES);
  const to = Math.min(lines.length - 1, step.line - 1 + PREVIEW_CONTEXT_LINES + MAX_PREVIEW_LINES);
  const body = numberedLines({ lines, from, to, limit: MAX_PREVIEW_CHARS }).join('\n');
  return body;
}

/** 应用一次唯一字面替换；失败时返回模型可读原因，不修改草稿 */
export function applyMagicReplace(
  text: string,
  args: MagicDraftReplaceArgs,
): MagicDraftReplaceResult {
  const old = args.old_string;
  const replacement = args.new_string;
  if (typeof old !== 'string' || old === '') {
    return { error: 'old_string is required and must not be empty.' };
  }
  if (typeof replacement !== 'string') {
    return { error: 'new_string is required; pass "" to delete.' };
  }
  if (old.includes('\0') || replacement.includes('\0')) {
    return { error: 'NUL bytes are not allowed in text edits.' };
  }
  if (old === replacement) {
    return { error: 'old_string and new_string are identical.' };
  }
  if (replacement === '' && old === text) {
    return { error: 'Refusing to delete the whole draft; remove a narrower range.' };
  }
  const all = args.replace_all === true;
  if (all && old.trim() === '') {
    return { error: 'replace_all cannot be used on whitespace-only old_string.' };
  }
  const at = text.indexOf(old);
  if (at < 0) {
    return { error: missingAnchor(text, old, replacement) };
  }
  const line = lineNumberAt(text, at);
  if (!all && text.indexOf(old, at + old.length) >= 0) {
    return {
      error: `old_string matches more than once (first on line ${line}). Include more context or pass replace_all: true.`,
    };
  }
  const step: MagicAppliedReplace = { old, replacement, all, at, line };
  const content = all
    ? text.split(old).join(replacement)
    : text.slice(0, at) + replacement + text.slice(at + old.length);
  const count = all ? text.split(old).length - 1 : 1;
  const message = `Replaced ${count} ${count === 1 ? 'match' : 'matches'} on line ${line}.\nDraft near the edit:\n${replacementPreview(content, step)}`;
  return { content, step, message };
}

/** 读取草稿编号行窗口 */
export function readMagicDraftLines(text: string, args: MagicDraftReadArgs): MagicDraftTextResult {
  const startLine = Math.floor(args.start_line);
  const endLine = Math.floor(args.end_line);
  if (!Number.isFinite(startLine) || !Number.isFinite(endLine) || startLine < 1 || endLine < startLine) {
    return { error: 'start_line and end_line must be integers with start_line <= end_line.' };
  }
  if (text === '') {
    return { text: 'The draft is empty.' };
  }
  const lines = linesOf(text);
  const start = startLine - 1;
  if (start >= lines.length) {
    return { error: `Invalid range for ${lines.length} lines.` };
  }
  const end = Math.min(lines.length - 1, endLine - 1, start + MAX_READ_LINES - 1);
  const body = numberedLines({ lines, from: start, to: end });
  const last = start + body.length;
  const more = last < Math.min(endLine, lines.length) ? `\n⋮ Read again starting at line ${last + 1}.` : '';
  return { text: `Lines ${start + 1}-${last} of ${lines.length}:\n${body.join('\n')}${more}` };
}

/** 在草稿中搜索字面子串，返回有界编号命中 */
export function searchMagicDraft(text: string, args: MagicDraftSearchArgs): MagicDraftTextResult {
  const query = args.query;
  if (typeof query !== 'string' || query === '') {
    return { error: 'query is required and must not be empty.' };
  }
  const lines = linesOf(text);
  const hits: string[] = [];
  let total = 0;
  for (const [index, line] of lines.entries()) {
    const at = line.indexOf(query);
    if (at < 0) {
      continue;
    }
    total += 1;
    if (hits.length >= MAX_SEARCH_HITS) {
      continue;
    }
    const from = Math.max(0, at - 100);
    const to = Math.min(line.length, from + 300);
    hits.push(`${index + 1}│${from > 0 ? '…' : ''}${line.slice(from, to)}${to < line.length ? '…' : ''}`);
  }
  if (total === 0) {
    return { text: 'No matches.' };
  }
  return { text: `${total} matches:\n${hits.join('\n')}` };
}

/** 用已应用替换回溯首个语法回归位置，给出修复线索 */
export function diagnoseMagicDraftSyntax(options: {
  /** 原始 LF 快照 */
  original: string;
  /** 当前草稿 */
  working: string;
  /** 已应用替换 */
  applied: readonly MagicAppliedReplace[];
  /** 语法探针 */
  parses: (code: string) => boolean;
}): string {
  const { original, working, applied, parses } = options;
  let draft = original;
  let lastGood = -1;
  for (let index = 0; index + 1 < applied.length; index += 1) {
    const step = applied[index];
    draft = step.all
      ? draft.split(step.old).join(step.replacement)
      : draft.slice(0, step.at) + step.replacement + draft.slice(step.at + step.old.length);
    if (parses(draft)) {
      lastGood = index;
    }
  }
  const failed = applied[lastGood + 1];
  const lines = linesOf(working);
  const near = Math.max(0, Math.min(lines.length - 1, (failed?.line ?? 1) - 1));
  const context = numberedLines({ lines, from: Math.max(0, near - 3), to: Math.min(lines.length - 1, near + 5) }).join('\n');
  return `The draft first stopped parsing after replace #${lastGood + 2} (then at line ${failed?.line ?? 1}). Current lines near that location:\n${context}`;
}

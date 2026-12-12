/**
 * inlineSloppyEditCore — 正文内联 edit 载荷（sloppy payload）就地恢复纯核心。
 *
 * 模型偶发把 edit 载荷（`*** Edit File: …` + `*** Find`/`*** Replace` … 行头格式）
 * 直接写进助手正文，而非调用 edit 工具；此机制在正文中定位这些载荷区域，
 * 供上层重物化为合成 edit 工具调用，走正常校验/审批/执行管线。
 *
 * 本模块实现内联区域定位所需的最小解析链：行头识别 / 信封噪声剥离 / 段落编译 / 载荷校验，
 * 不做操作级匹配与应用（那部分由 IDE edit 工具自身完成）。
 * 兼容两代方言：旧 `***` 行头与本模块内联处理，新 `@@:open` 方言委托 inlineSloppyDialectCore。
 * 零运行时依赖，供上层与单测共享。
 */

import { extractInlineDialectRegions } from './inlineSloppyDialectCore';

/** 内联载荷区域（UTF-16 偏移，可直接用于 JS 字符串切片） */
export interface InlineSloppyRegion {
  /** 开篇行在扫描文本中的起始 UTF-16 偏移 */
  start: number;
  /** 载荷末行之后（含其换行）的 UTF-16 偏移 */
  end: number;
  /** 逐字载荷文本（开篇行至末结构行） */
  payload: string;
}

/** 行头解析结果 */
type Header =
  | { kind: 'edit'; path: string | null; all: boolean }
  | { kind: 'find' }
  | { kind: 'replace' }
  | { kind: 'insert'; at: 'before' | 'after' };

/** 段落编译中间体 */
interface CompiledSection {
  path: string;
  ir: string[];
}

/** 内部操作流引导符（与 edit 工具 IR 同形） */
const OPENER = '«';
/** 内部重写分隔符 */
const REWRITE_HEADER = '»';
/** 插入段前缀（携带 JSON 编码的插入正文） */
const AFTER_HEADER = '\0AFTER ';
const BEFORE_HEADER = '\0BEFORE ';

/** 行头识别：`*** Edit File|Find|Replace|Insert After|Insert Before`（大小写不敏感） */
const HEADER_RE =
  /^\*{3}[ \t]+(Edit[ \t]+File|Find|Replace|Insert[ \t]+After|Insert[ \t]+Before)(?::|[ \t]|$)[ \t]*(.*)$/iu;
/** 信封词判定（`Begin/End [of] patch|edit|file`） */
const ENVELOPE_WORDS_RE = /^\s*(?:Begin|End)(?:\s+of)?\s+(?:patch|edits?|file)\b/iu;
/** 信封行判定（外来补丁包裹行） */
const ENVELOPE_LINE_RE =
  /^\*{3}\s*(?:(?:Begin|End)(?:\s+of)?\s+(?:patch|edits?|file)|Abort|Update File:|Add File:|Delete File:)/iu;
/** 信封结束行判定 */
const ENVELOPE_END_RE = /^\*{3}\s*End\b/iu;
/** Markdown 围栏行判定 */
const FENCE_LINE_RE = /^\s*(?:```|~~~)/;

/** 解析单行行头（非行头返回 null） */
function parseHeader(line: string): Header | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('***')) {
    return null;
  }
  const match = HEADER_RE.exec(trimmed);
  if (!match) {
    return null;
  }
  const name = match[1].toLowerCase();
  const rest = (match[2] ?? '').trim();
  if (name.startsWith('edit')) {
    let all = false;
    let pathRaw = rest;
    // info 从右侧按最后一个空白切分 `all` 标记（与 rsplit_once 语义一致）
    let ws = rest.length - 1;
    while (ws >= 0 && !/\s/.test(rest[ws])) {
      ws -= 1;
    }
    if (ws >= 0) {
      const before = rest.slice(0, ws);
      const after = rest.slice(ws + 1);
      if (after.toLowerCase() === 'all') {
        all = true;
        pathRaw = before.replace(/\s+$/, '');
      }
    }
    let path: string | null;
    if (pathRaw === '') {
      path = null;
    } else if (pathRaw.startsWith('"')) {
      // info JSON 引号路径：解析失败视为非行头（避免误判散文）
      let parsed: unknown;
      try {
        parsed = JSON.parse(pathRaw);
      } catch {
        return null;
      }
      path = typeof parsed === 'string' && parsed !== '' ? parsed : null;
    } else {
      path = pathRaw;
    }
    return { kind: 'edit', path, all };
  }
  if (rest !== '') {
    return null;
  }
  if (name === 'find') {
    return { kind: 'find' };
  }
  if (name === 'replace') {
    return { kind: 'replace' };
  }
  return { kind: 'insert', at: name.endsWith('before') ? 'before' : 'after' };
}

/** Rust `str::lines()` 等价实现：按 \n 切分、逐行去尾 \r、丢弃结尾空段 */
function rustLines(text: string): string[] {
  if (text === '') {
    return [];
  }
  const parts = text.split('\n');
  const out = parts.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
  if (text.endsWith('\n')) {
    out.pop();
  }
  return out;
}

/** 剥离外来补丁信封与结束哨兵后的噪声（保留插入正文内的信封行） */
function stripEnvelopeNoise(lines: string[]): string[] {
  const result: string[] = [];
  let skipping = false;
  let inserting = false;
  let index = 0;
  while (index < lines.length) {
    let line = lines[index];
    const header = parseHeader(line);
    if (header) {
      inserting = !skipping && header.kind === 'insert';
    } else if (inserting) {
      const restBlankOrFence = lines
        .slice(index + 1)
        .every((rest) => rest.trim() === '' || FENCE_LINE_RE.test(rest));
      if (ENVELOPE_END_RE.test(line.trim()) && restBlankOrFence) {
        break;
      }
      result.push(line);
      index += 1;
      continue;
    }
    if (line.trim() === '***' && index + 1 < lines.length && ENVELOPE_WORDS_RE.test(lines[index + 1])) {
      line = `*** ${lines[index + 1].trim()}`;
      index += 1;
    }
    if (ENVELOPE_LINE_RE.test(line.trim())) {
      skipping = ENVELOPE_END_RE.test(line.trim());
      index += 1;
      continue;
    }
    if (skipping) {
      const parsed = parseHeader(line);
      if (parsed && parsed.kind === 'edit') {
        skipping = false;
        result.push(line);
      }
      index += 1;
      continue;
    }
    result.push(line);
    index += 1;
  }
  return result;
}

/** 去掉首尾空白行 */
function trimBlank(buffer: string[]): string[] {
  let start = buffer.findIndex((line) => line.trim() !== '');
  if (start < 0) {
    start = buffer.length;
  }
  let end = start;
  for (let i = buffer.length - 1; i >= start; i -= 1) {
    if (buffer[i].trim() !== '') {
      end = i + 1;
      break;
    }
  }
  return buffer.slice(start, end);
}

/** 刷新缓存中的一段编译结果到操作流 */
function flushCompiled(
  sections: CompiledSection[],
  all: boolean,
  findLines: string[],
  put: { lines: string[]; insert: 'before' | 'after' | null } | null,
): void {
  const find = trimBlank(findLines);
  findLines.length = 0;
  if (
    find.length === 0 &&
    (put === null || (put.insert === null && put.lines.every((line) => line.trim() === '')))
  ) {
    return;
  }
  if (sections.length === 0) {
    sections.push({ path: '', ir: [] });
  }
  const ir = sections[sections.length - 1].ir;
  ir.push(`${OPENER}${all ? '*' : ''}`);
  if (put && put.insert !== null) {
    ir.push(...find);
    let text = put.lines.join('\n');
    if (put.lines.length > 0) {
      text += '\n';
    }
    ir.push(`${put.insert === 'after' ? AFTER_HEADER : BEFORE_HEADER}${JSON.stringify(text)}`);
    return;
  }
  const putTrimmed = put ? trimBlank(put.lines) : null;
  if (find.length === 0) {
    if (putTrimmed) {
      ir.push(...putTrimmed);
    }
    return;
  }
  ir.push(...find);
  if (putTrimmed) {
    ir.push(REWRITE_HEADER);
    ir.push(...putTrimmed);
  }
}

/** 编译行流为段落（按 Edit File 头切分） */
function compileSections(lines: string[]): CompiledSection[] {
  const sections: CompiledSection[] = [];
  let all = false;
  let state: 'idle' | 'find' | 'put' = 'idle';
  let findLines: string[] = [];
  let put: { lines: string[]; insert: 'before' | 'after' | null } | null = null;

  for (const line of lines) {
    const header = parseHeader(line);
    if (!header) {
      if (state === 'put' && put) {
        put.lines.push(line);
      } else if (state === 'find') {
        findLines.push(line);
      } else if (line.trim() !== '') {
        state = 'find';
        findLines.push(line);
      }
      continue;
    }
    if (header.kind === 'edit') {
      flushCompiled(sections, all, findLines, put);
      state = 'idle';
      findLines = [];
      put = null;
      if (header.path !== null) {
        sections.push({ path: header.path, ir: [] });
      }
      all = header.all;
    } else if (header.kind === 'find') {
      flushCompiled(sections, all, findLines, put);
      findLines = [];
      put = null;
      state = 'find';
    } else if (header.kind === 'replace') {
      put = { lines: [], insert: null };
      state = 'put';
    } else {
      put = { lines: [], insert: header.at };
      state = 'put';
    }
  }
  flushCompiled(sections, all, findLines, put);
  return sections;
}

/** 切分 sloppy 载荷为有序、同路径合并的文件段落（仅返回非空正文段落） */
export function splitSloppySections(input: string): Array<{ path: string; body: string }> {
  const lines = stripEnvelopeNoise(rustLines(input));
  while (lines.length > 0 && lines[0].trim() === '') {
    lines.shift();
  }
  if (lines.length === 0) {
    return [];
  }
  const firstHeader = parseHeader(lines[0]);
  if (!firstHeader || firstHeader.kind !== 'edit' || firstHeader.path === null) {
    return [];
  }
  const sections = compileSections(lines);
  const bodies = new Map<string, string[]>();
  const paths: string[] = [];
  for (const section of sections) {
    if (section.path === '' || section.ir.length === 0) {
      continue;
    }
    if (!bodies.has(section.path)) {
      paths.push(section.path);
      bodies.set(section.path, []);
    }
    bodies.get(section.path)!.push(...section.ir);
  }
  return paths.map((path) => ({ path, body: (bodies.get(path) ?? []).join('\n') }));
}

/**
 * 在散文正文中抽取带路径的 sloppy 载荷区域（UTF-16 偏移）。
 * 围栏代码块内的载荷忽略；区域以 `*** End …` 信封或正文边界/文末为界。
 */
export function extractInlineSloppyRegions(text: string): InlineSloppyRegion[] {
  // info 新一代 `@@:open` 方言单独定位；两代并存时按起始偏移合并
  const dialectRegions = extractInlineDialectRegions(text);
  if (!text.includes('***')) {
    return dialectRegions;
  }
  const lines = text.split('\n');
  const starts: number[] = [];
  let position = 0;
  for (const line of lines) {
    starts.push(position);
    position += line.length + 1;
  }
  const textLength = text.length;
  const lineEnd = (index: number): number => Math.min(starts[index] + lines[index].length + 1, textLength);
  const regions: InlineSloppyRegion[] = [];
  let inFence = false;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (FENCE_LINE_RE.test(line)) {
      inFence = !inFence;
      index += 1;
      continue;
    }
    const opener = inFence ? null : parseHeader(line);
    if (!opener || opener.kind !== 'edit' || opener.path === null) {
      index += 1;
      continue;
    }
    let last = index;
    let block: 'outside' | 'find' | 'put' = 'outside';
    let scan = index + 1;
    while (scan < lines.length) {
      if (ENVELOPE_END_RE.test(lines[scan].trim())) {
        break;
      }
      const header = parseHeader(lines[scan]);
      if (!header) {
        if (block === 'outside') {
          if (lines[scan].trim() === '') {
            scan += 1;
            continue;
          }
          break;
        }
        last = scan;
        scan += 1;
        continue;
      }
      block = header.kind === 'find' ? 'find' : header.kind === 'edit' ? 'outside' : 'put';
      last = scan;
      scan += 1;
    }
    const payload = lines.slice(index, last + 1).join('\n');
    if (splitSloppySections(payload).length > 0) {
      regions.push({ start: starts[index], end: lineEnd(last), payload });
    }
    index = Math.max(scan, last + 1);
  }
  if (dialectRegions.length === 0) {
    return regions;
  }
  // info 两代方言按起始偏移排序合并，供上层统一切除/提示
  return [...regions, ...dialectRegions].sort((left, right) => left.start - right.start);
}

/**
 * 提取正文中的内联 sloppy 载荷（去重保序），供重物化为合成 edit 调用。
 */
export function extractInlineSloppyEditPayloads(text: string): string[] {
  const seen = new Set<string>();
  const payloads: string[] = [];
  for (const region of extractInlineSloppyRegions(text)) {
    if (!seen.has(region.payload)) {
      seen.add(region.payload);
      payloads.push(region.payload);
    }
  }
  return payloads;
}

/** 从正文中切除全部内联 sloppy 区域，返回剩余文本（自后向前切除，偏移稳定） */
export function stripInlineSloppyRegions(text: string): string {
  const regions = extractInlineSloppyRegions(text);
  if (regions.length === 0) {
    return text;
  }
  let out = text;
  for (let i = regions.length - 1; i >= 0; i -= 1) {
    out = out.slice(0, regions[i].start) + out.slice(regions[i].end);
  }
  return out;
}

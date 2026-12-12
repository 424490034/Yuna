/**
 * inlineSloppyDialectCore — 内联 sloppy 新方言（`@@:open`/`@@:find`/`@@:rep`）定位纯核心。
 *
 * 模型偶发把 edit 载荷直接写进助手正文而非调用 edit 工具；新方言以列零
 * `@@:open <path>` 开篇，后接 `@@:find` 与 `@@:rep`/`@@:repn`/`@@:before`/`@@:after`。
 * 本模块只做区域定位与段落判定，供上层判定是否需要提示模型改用 edit 工具；
 * 旧 `***` 方言仍由 inlineSloppyEditCore 兼容处理。
 */

/** 内联载荷区域（UTF-16 偏移，可直接用于 JS 字符串切片） */
export interface InlineDialectRegion {
  /** 开篇行在扫描文本中的起始 UTF-16 偏移 */
  start: number;
  /** 载荷末行之后（含其换行）的 UTF-16 偏移 */
  end: number;
  /** 逐字载荷文本 */
  payload: string;
}

/** 单文件段落（路径 + 该文件的载荷正文） */
export interface InlineDialectSection {
  /** 文件路径 */
  path: string;
  /** 载荷正文（含行头） */
  body: string;
}

/** 列零开篇头：`@@:open <path>`（路径必填） */
const OPEN_HEADER_RE = /^@@:open[ \t]+(.+?)[ \t]*$/;

/** 列零查找头：`@@:find` */
const FIND_HEADER_RE = /^@@:find(?:[ \t]|$)/;

/** 列零写入头：`@@:rep`/`@@:repn`/`@@:before`/`@@:after` */
const PUT_HEADER_RE = /^@@:(?:rep|repn|before|after)(?:[ \t]|$)/;

/** Markdown 围栏行判定 */
const FENCE_LINE_RE = /^\s*(?:```|~~~)/;

/** 按 \n 切分并逐行去尾 \r（保留结尾空段语义由调用方决定） */
function splitRawLines(text: string): string[] {
  return text.split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
}

/** 行是否为列零行头（行首无任何空白） */
function isColumnZero(line: string): boolean {
  return line.length > 0 && line === line.trimStart();
}

/**
 * 解析 `@@:open` 开篇行。
 * @param line 单行文本
 * @returns 路径；非列零开篇头时 null
 */
function parseOpenHeader(line: string): string | null {
  if (!isColumnZero(line)) return null;
  const match = OPEN_HEADER_RE.exec(line);
  return match ? match[1].trim() : null;
}

/**
 * 切分方言载荷为按文件有序段落（仅返回含 find 与写入动作的非空段落）。
 * @param input 方言载荷文本
 * @returns 文件段落列表
 */
export function splitInlineDialectSections(input: string): InlineDialectSection[] {
  const lines = splitRawLines(input);
  const sections: InlineDialectSection[] = [];
  let path: string | null = null;
  let body: string[] = [];
  let hasFind = false;
  let hasPut = false;
  // 刷新当前文件段落：缺 find 或写入动作视为未成形载荷
  const flush = (): void => {
    if (path !== null && hasFind && hasPut) {
      sections.push({ path, body: body.join('\n') });
    }
    path = null;
    body = [];
    hasFind = false;
    hasPut = false;
  };
  for (const line of lines) {
    const opened = parseOpenHeader(line);
    if (opened !== null) {
      flush();
      path = opened;
      body = [line];
      continue;
    }
    if (path === null) continue;
    if (isColumnZero(line) && FIND_HEADER_RE.test(line)) hasFind = true;
    else if (isColumnZero(line) && PUT_HEADER_RE.test(line)) hasPut = true;
    body.push(line);
  }
  flush();
  return sections;
}

/**
 * 在散文正文中抽取方言载荷区域（UTF-16 偏移）。
 * 围栏代码块内的载荷忽略；区域延伸到下一个列零 `@@:open` 或文末。
 * @param text 扫描文本
 * @returns 区域列表；无 `@@:` 时快速返回空
 */
export function extractInlineDialectRegions(text: string): InlineDialectRegion[] {
  if (!text.includes('@@:')) return [];
  const lines = text.split('\n');
  const starts: number[] = [];
  let position = 0;
  for (const line of lines) {
    starts.push(position);
    position += line.length + 1;
  }
  const textLength = text.length;
  // 行末偏移（含换行；文末行不越过文本长度）
  const lineEnd = (index: number): number => Math.min(starts[index] + lines[index].length + 1, textLength);
  const regions: InlineDialectRegion[] = [];
  let inFence = false;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (FENCE_LINE_RE.test(line)) {
      inFence = !inFence;
      index += 1;
      continue;
    }
    const opened = inFence ? null : parseOpenHeader(line);
    if (opened === null) {
      index += 1;
      continue;
    }
    // 向后扫描到下一个围栏外开篇头；围栏内块计入载荷但不再切分
    let last = index;
    let fence = false;
    let scan = index + 1;
    while (scan < lines.length) {
      if (FENCE_LINE_RE.test(lines[scan])) {
        fence = !fence;
        last = scan;
        scan += 1;
        continue;
      }
      if (!fence && parseOpenHeader(lines[scan]) !== null) break;
      last = scan;
      scan += 1;
    }
    const payload = lines.slice(index, last + 1).join('\n');
    if (splitInlineDialectSections(payload).length > 0) {
      regions.push({ start: starts[index], end: lineEnd(last), payload });
    }
    index = Math.max(scan, last + 1);
  }
  return regions;
}

/**
 * magicViewCore — magic 编辑向辅助模型展示的文件视图。
 *
 * 长文件可先只展示改动命中的行、其所属代码块与上下文，再加文件头尾；
 * 短文件或未命中任何行时展示全文件。视图带行号，辅助模型据此产出逐行操作。
 */

/** 带行号的快照；partial=true 时 shown 为展示过的 0 基闭区间 */
export type FileView = { text: string } & ({ partial: false } | { partial: true; shown: Span[] });

/** 0 基闭区间 */
export type Span = [from: number, to: number];

/** 每个命中行前后保留的上下文行数 */
const CONTEXT_LINES = 12;
/** 命中行开启代码块时展示的最大块行数 */
const MAX_BLOCK_LINES = 150;
/** 片段命中行数超过该值即视为无法唯一定位 */
const MAX_DISTINCT_HITS = 5;
/** 命中行与另一命中行代码块相距该行数内视为同组 */
const NEAR_LINES = 3;
/** 重复片段附近无其他命中时展示的样例行数 */
const REPEAT_SAMPLE = 3;
/** 文件行数少于此值时直接展示全文 */
const MIN_FILE_LINES = 200;
/** 摘要必须省略的文件比例下限（省略太少不值得丢上下文） */
const MIN_OMITTED_SHARE = 0.5;

/** Markdown 行内代码片段 */
const CODE_SPAN = /`([^`\n]+)`/g;
/** 驼峰 / 下划线 / 点分标识符：普通散文不会偶然包含 */
const IDENTIFIER =
  /[A-Za-z_$][\w$]*[a-z0-9][A-Z][\w$]*|[A-Za-z$][\w$]*_[\w$]+|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g;
/** `line 12` / `lines 40-52` 等行号引用 */
const LINE_REFERENCE = /\blines?\s+(\d+(?:\s*(?:,|-|–|to|through|and)\s*\d+)*)/gi;
/** 单个行号或区间 */
const LINE_SPAN = /(\d+)(?:\s*(?:-|–|to|through)\s*(\d+))?/g;
/** 省略号 */
const ELISION = /\.{3}|…/;
/** 闭合块的首字符 */
const CLOSER = /^[\])}]/;
/** 开启块的末字符 */
const OPENER = /[[({]\s*$/;

/** 压缩空白（用于片段模糊匹配） */
function squeeze(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** 按行切分（末尾换行不产生空行） */
export function fileLines(content: string): string[] {
  const lines = content.split('\n');
  if (content.endsWith('\n')) {
    lines.pop();
  }
  return lines;
}

/** 带行号的展示：开启代码块的行展示块跨度（如 `12-30`） */
function numbered(lines: readonly string[], from: number, to: number): string[] {
  const out: string[] = [];
  for (let index = from; index <= to; index++) {
    const end = lines[index].trim() === '' ? index : blockEnd(lines, index, lines.length);
    // 跨越展示区间的块无法用跨度标注
    out.push(`${index + 1}${end > index && end <= to ? `-${end + 1}` : ''}\t${lines[index]}`);
  }
  return out;
}

/** 提取改动中可能引用文件的片段：行内代码、整行、散文中的标识符 */
function namedFragments(change: string): string[] {
  const found = new Set<string>();
  const add = (text: string) => {
    // `interface Options { ... }` 引用省略号两侧的行
    for (const part of text.split(ELISION)) {
      const fragment = squeeze(part);
      // 去掉非单词字符后仍不足 3 个字符的片段会命中太多行
      if (fragment.replace(/\W/g, '').length >= 3) {
        found.add(fragment);
      }
    }
  };
  // 独立成行的引用行（围栏或缩进代码）
  for (const line of change.split('\n')) {
    add(line);
  }
  for (const [, span] of change.matchAll(CODE_SPAN)) {
    add(span);
    // `drain()` 同时引用 `function drain(queue)`
    if (span.endsWith(')')) {
      add(span.slice(0, span.indexOf('(') + 1));
    }
  }
  for (const name of change.replace(CODE_SPAN, ' ').matchAll(IDENTIFIER)) {
    add(name[0]);
  }
  return [...found];
}

/** 改动按行号给出的 0 基闭区间 */
function numberedSpans(change: string, lineCount: number): Span[] {
  const spans: Span[] = [];
  for (const reference of change.matchAll(LINE_REFERENCE)) {
    for (const [, first, last = first] of reference[1].matchAll(LINE_SPAN)) {
      const from = Math.min(Number(first), Number(last));
      const to = Math.max(Number(first), Number(last));
      if (from >= 1 && from <= lineCount) {
        spans.push([from - 1, Math.min(to, lineCount) - 1]);
      }
    }
  }
  return spans;
}

/** `lines[start]` 开启的代码块最后一行（缩进更深的行与其闭合行） */
export function blockEnd(lines: readonly string[], start: number, maxLines = MAX_BLOCK_LINES): number {
  const indentOf = (line: string) => line.length - line.trimStart().length;
  const indent = indentOf(lines[start]);
  const limit = Math.min(lines.length, start + maxLines);
  let end = start;
  for (let index = start + 1; index < limit; index++) {
    const line = lines[index];
    if (line.trim() === '') {
      continue;
    }
    const depth = indentOf(line);
    if (depth > indent) {
      end = index;
      continue;
    }
    if (depth < indent || end === start || !CLOSER.test(line.trimStart())) {
      break;
    }
    end = index;
    // `} else {` 闭合上一块并开启下一块
    if (!OPENER.test(line)) {
      break;
    }
  }
  return end;
}

/** 改动引用或命中的行，各带上其开启的代码块 */
function namedSpans(lines: readonly string[], change: string): Span[] {
  const squeezed = lines.map(squeeze);
  const hits = namedFragments(change)
    .map((fragment) => squeezed.flatMap((line, index) => (line.includes(fragment) ? [index] : [])))
    .filter((found) => found.length > 0);
  const span = (line: number): Span => [line, blockEnd(lines, line)];
  if (hits.every((found) => found.length <= MAX_DISTINCT_HITS)) {
    return hits.flat().map(span);
  }

  // 每个片段命中的行，以及能覆盖该行块的邻近行
  const on = lines.map((): number[] => []);
  const reaching = lines.map((): number[] => []);
  const reach = (line: number): Span => [
    Math.max(0, line - NEAR_LINES),
    Math.min(lines.length - 1, blockEnd(lines, line) + NEAR_LINES),
  ];
  hits.forEach((found, fragment) => {
    for (const line of found) {
      on[line].push(fragment);
      const [from, to] = reach(line);
      for (let index = from; index <= to; index++) {
        reaching[index].push(fragment);
      }
    }
  });
  const spans: Span[] = [];
  hits.forEach((found, fragment) => {
    if (found.length <= MAX_DISTINCT_HITS) {
      spans.push(...found.map(span));
      return;
    }
    // 重复片段只保留落在其他命中行块内或邻近的副本
    const other = (fragments: number[]) => fragments.some((id) => id !== fragment);
    const together = found.filter((line) => {
      if (other(reaching[line])) {
        return true;
      }
      const [from, to] = reach(line);
      return on.slice(from, to + 1).some(other);
    });
    spans.push(...(together.length > 0 ? together : found.slice(0, REPEAT_SAMPLE)).map(span));
  });
  return spans;
}

/** 按改动生成带行号的摘要；短文件或命名过多时返回 undefined */
function excerpt(lines: readonly string[], change: string): FileView | undefined {
  const last = lines.length - 1;
  if (lines.length < MIN_FILE_LINES) {
    return undefined;
  }
  const named = [...numberedSpans(change, lines.length), ...namedSpans(lines, change)];
  if (named.length === 0) {
    return undefined;
  }
  const spans = named.map(([from, to]): Span => [
    Math.max(0, from - CONTEXT_LINES),
    Math.min(last, to + CONTEXT_LINES),
  ]);
  // 头尾锚定按位置描述的改动（imports、末尾新增函数）
  spans.push([0, CONTEXT_LINES - 1], [last - CONTEXT_LINES + 1, last]);
  spans.sort((a, b) => a[0] - b[0]);

  const shown: Span[] = [];
  for (const span of spans) {
    const previous = shown.at(-1);
    // 仅隔一行的空隙，标注与展示成本相当
    if (previous && span[0] <= previous[1] + 2) {
      previous[1] = Math.max(previous[1], span[1]);
    } else {
      shown.push(span);
    }
  }
  const shownCount = shown.reduce((count, [from, to]) => count + to - from + 1, 0);
  if (lines.length - shownCount < lines.length * MIN_OMITTED_SHARE) {
    return undefined;
  }

  const out: string[] = [];
  let next = 0;
  for (const [from, to] of shown) {
    if (from > next) {
      out.push(`⋮ lines ${next + 1}-${from} not shown`);
    }
    out.push(...numbered(lines, from, to));
    next = to + 1;
  }
  return { text: out.join('\n'), partial: true, shown };
}

/**
 * 依次尝试的视图：命中行摘要（省略至少一半文件才值得），再全文件。
 * 文本长度超过 limit 的视图被丢弃；结果为空表示文件过大且改动未命名任何行。
 */
export function fileViews(content: string, change: string, limit = Number.POSITIVE_INFINITY): FileView[] {
  const lines = fileLines(content);
  const views: FileView[] = [];
  const partial = excerpt(lines, change);
  if (partial !== undefined) {
    views.push(partial);
  }
  views.push({ text: numbered(lines, 0, lines.length - 1).join('\n'), partial: false });
  return views.filter((view) => view.text.length <= limit);
}

/**
 * magicLinesCore — magic 编辑的逐行操作编译器。
 *
 * 辅助模型对带行号快照返回逐行 JSON 操作：
 * `["delete",12,14]`、`["sub",7,"old","new"]`、`["move",20,41,"before",3]` 等。
 * 编译器接受小模型的常见包裹（围栏、外层数组、数字带引号、操作后附说明），
 * 并把全部操作合成一次精确替换；无法确定的地方明确报错，绝不猜测。
 */

import { detectIndentFromContent } from '../../lsp/lspIndentDetection';

import { blockEnd, fileLines, type FileView } from './magicViewCore';
import type { MagicReplaceEdit } from './magicTypes';

/** 一次拼接：from/to 为原文的 0 基半开区间 */
interface Splice {
  /** 起始行（含） */
  from: number;
  /** 结束行（不含） */
  to: number;
  /** 替换进去的行 */
  lines: readonly string[];
}

/** 一次缩进调整 */
interface Shift {
  /** 起始行（0 基含） */
  from: number;
  /** 结束行（0 基不含） */
  to: number;
  /** 增加/移除的缩进前缀 */
  prefix: string;
  /** 是否移除缩进 */
  dedent: boolean;
}

/** 操作形态（错误时回显给辅助模型） */
const FORMS: Record<string, string> = {
  delete: '["delete", first, last]',
  replace: '["replace", first, last, "text"]',
  sub: '["sub", line or "all", "old", "new"]',
  insert: '["insert", "before" or "after", line, "text"]',
  move: '["move", first, last, "before" or "after", line]',
  swap: '["swap", first, last, first2, last2]',
  indent: '["indent", first, last, spaces or "tab"]',
  dedent: '["dedent", first, last, spaces or "tab"]',
};

/** 合法文本：字符串且不含 CR / NUL */
const isText = (value: unknown): value is string =>
  typeof value === 'string' && !/[\r\0]/.test(value);

/** 合法方向 */
const isSide = (value: unknown): value is 'before' | 'after' => value === 'before' || value === 'after';

/** 开启块的行：其下一行不应被空行分隔 */
const OPENS_BLOCK = /[[({:]\s*$/;

/** 闭合块的行：其上一行不应被空行分隔 */
const CLOSES_BLOCK = /^\s*[\])}]/;

/** 各操作中承载行号/数量的位置（部分模型会给数字加引号） */
const NUMBERS: Record<string, readonly number[]> = {
  delete: [1, 2],
  replace: [1, 2],
  sub: [1],
  insert: [2],
  move: [1, 2, 4],
  swap: [1, 2, 3, 4],
  indent: [1, 2, 3],
  dedent: [1, 2, 3],
};

/** 用花括号书写操作的形态：`{"sub", 4, …}` */
const BRACED_OPERATION = /^\{\s*"[a-z]+"\s*,/;

/** 返回闭合 `text[start]` 的括号位置（`[` 或 `{`），永不闭合时返回 -1 */
function bracketEnd(text: string, start: number): number {
  let depth = 0;
  let quoted = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '\\') {
        index++;
      } else if (char === '"') {
        quoted = false;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === '[' || char === '{') {
      depth++;
    } else if ((char === ']' || char === '}') && --depth === 0) {
      return index;
    }
  }
  return -1;
}

/**
 * 读取回复中的操作。接受围栏、单个外层数组、前导 `[]`、花括号操作、
 * 带引号数字与操作后说明；说明之后又出现操作表示模型修改了答案，整条回复作废。
 * `commented` 表示最后一个操作之后出现了说明。
 */
function readOperations(reply: string): { operations: unknown[][]; commented: boolean } | undefined {
  const operations: unknown[][] = [];
  let commented = false;
  let index = 0;
  while (index < reply.length) {
    const char = reply[index];
    if (/[\s,\]]/.test(char)) {
      index++;
      continue;
    }
    const braced = char === '{' && BRACED_OPERATION.test(reply.slice(index, index + 40));
    if (char !== '[' && !braced) {
      // 围栏行或说明文本：都不含操作
      if (!reply.startsWith('```', index) && operations.length > 0) {
        commented = true;
      }
      const lineEnd = reply.indexOf('\n', index);
      index = lineEnd === -1 ? reply.length : lineEnd + 1;
      continue;
    }
    const end = bracketEnd(reply, index);
    if (end === -1 || commented) {
      return undefined;
    }
    let value: unknown;
    try {
      value = JSON.parse(`[${reply.slice(index + 1, end)}]`);
    } catch {
      // 外层数组包裹花括号操作：按同样方式读取其内部一次（花括号不会更深处嵌套）
      const inner =
        reply[index] === '[' ? readOperations(reply.slice(index + 1, end)) : undefined;
      if (
        !inner ||
        inner.commented ||
        !reply
          .slice(index + 1, end)
          .trimStart()
          .startsWith('{')
      ) {
        return undefined;
      }
      value = inner.operations;
    }
    const found =
      Array.isArray(value) && value.every((item) => Array.isArray(item))
        ? (value as unknown[][])
        : [value];
    for (const operation of found) {
      if (!Array.isArray(operation) || operation.length === 0) {
        continue;
      }
      const name = operation[0];
      if (typeof name === 'string') {
        for (const position of NUMBERS[name] ?? []) {
          const field = operation[position];
          if (typeof field === 'string' && /^\d+$/.test(field)) {
            operation[position] = Number(field);
          }
        }
      }
      operations.push(operation);
    }
    index = end + 1;
  }
  return { operations, commented };
}

/**
 * 把模型常写的近失形态就地改写为编译器接受的形态：
 * `remove`→`delete`；单数字 `delete`；两个行号或 `a,b,b,a` 的 `swap`；
 * 负数量的 `indent`/`dedent` 取反；未写数量的缩进按文件既有缩进一步。
 */
function normalize(operation: unknown[], content: string): void {
  if (operation[0] === 'remove') {
    operation[0] = 'delete';
  }
  const [name, a, b, c, d] = operation;
  if (name === 'delete' && operation.length === 2) {
    operation.push(a);
  } else if (
    name === 'swap' &&
    (operation.length === 3 || (operation.length === 5 && a === d && b === c && a !== b))
  ) {
    operation.splice(1, operation.length - 1, a, a, b, b);
  } else if (name === 'indent' || name === 'dedent') {
    if (operation.length === 3) {
      const indent = detectIndentFromContent(content);
      const step = indent.insertSpaces === false ? 'tab' : indent.tabSize;
      if (step !== undefined) {
        operation.push(step);
      }
    } else if (typeof c === 'number' && c < 0) {
      operation[0] = name === 'indent' ? 'dedent' : 'indent';
      operation[3] = -c;
    }
  }
}

/** 闭区间行范围（1 基） */
type Range = [first: number, last: number];

/**
 * 对删除/移动/交换整行的范围给出疑虑：范围首行开启一个代码块，但范围在该块内部结束，
 * 或越过块尾进入了不属于同块的行（块后注释或语句）。
 */
export function blockHints(content: string, ranges: readonly Range[], view: FileView): string {
  const lines = fileLines(content);
  const isBlank = (index: number) => lines[index].trim() === '';
  // 只有落在同一展示段内的块才能被标注；摘要可能隐藏其他块的结束位置
  const shownWith = (from: number, to: number) =>
    !view.partial || view.shown.some(([start, end]) => from >= start && to <= end);
  const hints: string[] = [];
  for (const [first, last] of ranges) {
    let start = first - 1;
    let stop = last - 1;
    while (start < stop && isBlank(start)) {
      start++;
    }
    while (stop > start && isBlank(stop)) {
      stop--;
    }
    // 空行不开启任何块
    if (isBlank(start)) {
      continue;
    }
    const end = blockEnd(lines, start, lines.length);
    if (end === start || end === stop || !shownWith(start, end)) {
      continue;
    }
    // 解包：开括号行单独删除，块尾闭合行由另一范围删除
    if (start === stop && ranges.some(([from, to]) => from === end + 1 && to === end + 1)) {
      continue;
    }
    let whole = stop > end;
    for (let at = end + 1; whole && at <= stop; at++) {
      if (isBlank(at)) {
        continue;
      }
      const unit = blockEnd(lines, at, lines.length);
      whole = unit > at && unit <= stop && shownWith(at, unit);
      at = unit;
    }
    if (whole) {
      continue;
    }
    const text = lines[stop].trim();
    hints.push(
      `line ${start + 1} opens a block that ends on line ${end + 1}, but the range ends on line ${stop + 1} (\`${text.length > 60 ? `${text.slice(0, 60)}…` : text}\`)`,
    );
  }
  return hints.join('; ');
}

/**
 * 把逐行操作回复编译为对 `content` 的一次精确替换。
 * `cut` 表示回复因输出上限被截断：仅当说明显示操作已写完时才采纳。
 * `ranges` 是删除/移动/交换涉及的行范围，供 {@link blockHints} 使用；
 * `problem` 是面向辅助模型的错误说明（回复不可读、操作非法、越界、操作冲突等）。
 */
export function compileLineEdits(
  reply: string,
  content: string,
  view: FileView,
  cut = false,
): { edit: MagicReplaceEdit; ranges: Range[] } | { problem: string } {
  const read = readOperations(reply);
  // 输出被截断时只有出现过说明才证明操作列表已写完
  if (!read || read.operations.length === 0 || (cut && !read.commented)) {
    return { problem: 'Output only JSON operation arrays, one per line, and nothing else.' };
  }
  const parsed = read.operations;
  if (content === '') {
    return { problem: 'Cannot anchor an edit in an empty file; use write instead.' };
  }
  // 重复操作视为同一请求的重复
  const seen = new Set<string>();
  const operations = parsed.filter((operation) => {
    const key = JSON.stringify(operation);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  const lines = fileLines(content);
  const visible = (from: number, to: number) =>
    !view.partial || view.shown.some(([start, end]) => from >= start && to <= end);
  const isLine = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= lines.length;
  const splices: Splice[] = [];
  const shifts: Shift[] = [];
  /** 会离开原位置的行范围：缩进不能跨越它们 */
  const moved: [number, number][] = [];
  /** 操作涉及的行范围（按回复中的行号） */
  const ranges: Range[] = [];
  /** 逐行替换：按顺序作用于原行 */
  const subs = new Map<number, string>();
  /** 每个插入点的新增行：同一位置的多次插入合并 */
  const inserts = new Map<number, string[]>();
  // 空行是块之间的分隔，不属于块；只有展示过的行才参与判断
  const isBlank = (index: number) => lines[index].trim() === '' && visible(index, index);
  /** `[from, to)` 去掉两端空行 */
  const core = (from: number, to: number): [number, number] => {
    while (from < to && isBlank(from)) {
      from++;
    }
    while (to > from && isBlank(to - 1)) {
      to--;
    }
    return [from, to];
  };
  /**
   * 随 `[from, to)` 一起离开的行。两侧都有空行分隔的块带走一侧空行，
   * 使原位置保留一个分隔；同时存在时取较短一侧，只有一侧时取该侧。
   */
  const withSeparator = (from: number, to: number): { from: number; to: number; carried: number } => {
    if (from === to || isBlank(from) || isBlank(to - 1)) {
      return { from, to, carried: 0 };
    }
    let above = 0;
    while (from - above > 0 && isBlank(from - above - 1)) {
      above++;
    }
    let below = 0;
    while (to + below < lines.length && isBlank(to + below)) {
      below++;
    }
    const top = from - above === 0 || (above === 0 && OPENS_BLOCK.test(lines[from - 1]));
    const bottom = to + below === lines.length || (below === 0 && CLOSES_BLOCK.test(lines[to]));
    if (above > 0 && below > 0) {
      const carried = Math.min(above, below);
      return { from, to: to + carried, carried };
    }
    if (below > 0 && top) {
      return { from, to: to + below, carried: below };
    }
    if (above > 0 && bottom) {
      return { from: from - above, to, carried: above };
    }
    return { from, to, carried: 0 };
  };

  for (const [index, operation] of operations.entries()) {
    // 错误信息回显模型原写法
    const written = JSON.stringify(operation);
    const problem = (reason: string) => ({ problem: `Operation ${index + 1} (${written}): ${reason}` });
    if (!Array.isArray(operation)) {
      return problem('expected an operation array.');
    }
    normalize(operation, content);
    const name = operation[0];
    const form = typeof name === 'string' ? FORMS[name] : undefined;
    if (!form) {
      return problem(`unknown operation; use one of ${Object.keys(FORMS).join(', ')}.`);
    }
    const malformed = () => problem(`expected ${form}.`);
    const range = (first: unknown, last: unknown): [number, number] | undefined => {
      if (!isLine(first) || !isLine(last) || first > last) {
        return undefined;
      }
      if (name === 'delete' || name === 'move' || name === 'swap') {
        ranges.push([first, last]);
      }
      return [first - 1, last];
    };
    const hidden = (from: number, to: number) => !visible(from, to - 1);

    switch (name) {
      case 'delete': {
        const span = operation.length === 3 ? range(operation[1], operation[2]) : undefined;
        if (!span) {
          return malformed();
        }
        if (hidden(...span)) {
          return problem('range includes lines not shown.');
        }
        const { from, to } = withSeparator(...span);
        splices.push({ from, to, lines: [] });
        break;
      }
      case 'replace': {
        const span = operation.length === 4 ? range(operation[1], operation[2]) : undefined;
        if (!span || !isText(operation[3])) {
          return malformed();
        }
        if (hidden(...span)) {
          return problem('range includes lines not shown.');
        }
        splices.push({ from: span[0], to: span[1], lines: operation[3].split('\n') });
        break;
      }
      case 'sub': {
        const line = operation[1];
        const old = operation[2];
        const replacement = operation[3];
        if (
          operation.length !== 4 ||
          (line !== 'all' && !isLine(line)) ||
          !isText(old) ||
          old === '' ||
          !isText(replacement)
        ) {
          return malformed();
        }
        if (old.includes('\n') || replacement.includes('\n')) {
          return problem('sub changes text within one line.');
        }
        const current = (at: number) => subs.get(at) ?? lines[at];
        if (line === 'all') {
          let found = false;
          for (let at = 0; at < lines.length; at++) {
            if (!current(at).includes(old)) {
              continue;
            }
            subs.set(at, current(at).replaceAll(old, replacement));
            found = true;
          }
          if (!found) {
            return problem(`the file does not contain ${JSON.stringify(old)}.`);
          }
          break;
        }
        if (!isLine(line)) {
          return malformed();
        }
        if (hidden(line - 1, line)) {
          return problem('line is not shown.');
        }
        if (!current(line - 1).includes(old)) {
          const holders: number[] = [];
          for (let at = 0; at < lines.length; at++) {
            if (lines[at].includes(old) && visible(at, at)) {
              holders.push(at);
            }
          }
          // 行号只是提示：文本只出现在一个展示行时按该行处理
          if (holders.length === 1) {
            subs.set(holders[0], current(holders[0]).replaceAll(old, replacement));
            break;
          }
          const gap = Math.min(...holders.map((at) => Math.abs(at + 1 - line)));
          const nearest = holders.filter((at) => Math.abs(at + 1 - line) === gap).map((at) => at + 1);
          const where = nearest.length > 0 ? `; the nearest line that does is ${nearest.join(' or ')}` : '';
          return problem(`line ${line} does not contain ${JSON.stringify(old)}${where}.`);
        }
        subs.set(line - 1, current(line - 1).replaceAll(old, replacement));
        break;
      }
      case 'insert': {
        const side = operation[1];
        const line = operation[2];
        const text = operation[3];
        if (operation.length !== 4 || !isSide(side) || !isLine(line) || !isText(text)) {
          return malformed();
        }
        if (hidden(line - 1, line)) {
          return problem('anchor line is not shown.');
        }
        const at = side === 'before' ? line - 1 : line;
        const added = inserts.get(at) ?? [];
        inserts.set(at, added);
        added.push(...text.split('\n'));
        break;
      }
      case 'move': {
        const side = operation[3];
        const line = operation[4];
        const moveSide = isSide(side) ? side : undefined;
        const moveLine = isLine(line) ? line : undefined;
        const span =
          operation.length === 5 && moveSide !== undefined && moveLine !== undefined
            ? range(operation[1], operation[2])
            : undefined;
        if (!span || moveSide === undefined || moveLine === undefined) {
          return malformed();
        }
        if (hidden(...span) || hidden(moveLine - 1, moveLine)) {
          return problem('range or destination is not shown.');
        }
        const block = core(...span);
        if (block[0] === block[1]) {
          return problem('the range holds only blank lines.');
        }
        const source = withSeparator(...block);
        const at = moveSide === 'before' ? moveLine - 1 : moveLine;
        if (at > source.from && at < source.to) {
          return problem('the destination is inside the moved lines.');
        }
        if (at === source.from || at === source.to) {
          return problem(
            `lines ${operation[1]}-${operation[2]} are already ${moveSide} line ${moveLine} (blank lines between blocks stay as separators), so nothing moves; to exchange two blocks, use swap.`,
          );
        }
        // 被空行分隔的块落到新位置后仍保持分隔，但紧贴块内部时不补空行
        const pad = (neighbour: number, edge: RegExp) =>
          source.carried > 0 &&
          neighbour >= 0 &&
          neighbour < lines.length &&
          !isBlank(neighbour) &&
          !edge.test(lines[neighbour])
            ? source.carried
            : 0;
        const moving: string[] = Array.from({ length: pad(at - 1, OPENS_BLOCK) }, () => '');
        moving.push(...lines.slice(...block));
        for (let after = pad(at, CLOSES_BLOCK); after > 0; after--) {
          moving.push('');
        }
        splices.push({ from: source.from, to: source.to, lines: [] }, { from: at, to: at, lines: moving });
        moved.push([source.from, source.to]);
        break;
      }
      case 'swap': {
        const first = operation.length === 5 ? range(operation[1], operation[2]) : undefined;
        const second = operation.length === 5 ? range(operation[3], operation[4]) : undefined;
        if (!first || !second) {
          return malformed();
        }
        if (hidden(...first) || hidden(...second)) {
          return problem('a range includes lines not shown.');
        }
        // 两端空行是分隔符，不参与交换
        const [a, b] = [core(...first), core(...second)].sort((x, y) => x[0] - y[0]);
        if (a[0] === a[1] || b[0] === b[1]) {
          return problem('a range holds only blank lines.');
        }
        if (b[0] < a[1]) {
          return problem('the two ranges overlap.');
        }
        splices.push(
          { from: a[0], to: a[1], lines: lines.slice(...b) },
          { from: b[0], to: b[1], lines: lines.slice(...a) },
        );
        moved.push(a, b);
        break;
      }
      case 'indent':
      case 'dedent': {
        const amount = operation[3];
        const span = operation.length === 4 ? range(operation[1], operation[2]) : undefined;
        if (!span || (amount !== 'tab' && (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > 64))) {
          return malformed();
        }
        if (hidden(...span)) {
          return problem('range includes lines not shown.');
        }
        shifts.push({
          from: span[0],
          to: span[1],
          prefix: amount === 'tab' ? '\t' : ' '.repeat(amount),
          dedent: name === 'dedent',
        });
        break;
      }
    }
  }
  for (const [line, text] of subs) {
    splices.push({ from: line, to: line + 1, lines: [text] });
  }
  for (const [at, added] of inserts) {
    splices.push({ from: at, to: at, lines: added });
  }

  splices.sort((a, b) => a.from - b.from || a.to - b.to);
  for (let index = 1; index < splices.length; index++) {
    const previous = splices[index - 1];
    const next = splices[index];
    if (next.from < previous.to || (next.from === next.to && previous.from === next.from)) {
      return {
        problem:
          'Two operations touch the same lines or insert at the same place. Give each line at most one operation, numbered against the original file.',
      };
    }
  }

  shifts.sort((a, b) => a.from - b.from);
  for (const [index, shift] of shifts.entries()) {
    if (index > 0 && shift.from < shifts[index - 1].to) {
      return { problem: 'Indentation ranges overlap.' };
    }
    if (moved.some(([from, to]) => from < shift.to && to > shift.from)) {
      return { problem: 'Indentation ranges must not overlap lines that move or swap.' };
    }
  }

  // 两端各保留一行邻行，用于锚定空行与插入；该跨度重复出现时回退整份快照
  let from = Math.max(0, Math.min(splices[0]?.from ?? lines.length, shifts[0]?.from ?? lines.length) - 1);
  let to = Math.min(lines.length, Math.max(splices.at(-1)?.to ?? 0, shifts.at(-1)?.to ?? 0) + 1);
  const finalNewline = content.endsWith('\n');
  let old = lines.slice(from, to).join('\n') + (to < lines.length || finalNewline ? '\n' : '');
  if (!old || content.indexOf(old) !== content.lastIndexOf(old)) {
    from = 0;
    to = lines.length;
    old = content;
  }
  const replacement: string[] = [];
  let cursor = from;
  let shiftIndex = 0;
  splices.push({ from: to, to, lines: [] });
  for (const splice of splices) {
    while (cursor < splice.from) {
      const line = lines[cursor];
      while (shiftIndex < shifts.length && shifts[shiftIndex].to <= cursor) {
        shiftIndex++;
      }
      const shift = shifts[shiftIndex];
      if (shift === undefined || shift.from > cursor || line.trim() === '') {
        replacement.push(line);
      } else if (!shift.dedent) {
        replacement.push(shift.prefix + line);
      } else if (line.startsWith(shift.prefix)) {
        replacement.push(line.slice(shift.prefix.length));
      } else {
        return { problem: `Line ${cursor + 1} does not have the specified indentation to remove.` };
      }
      cursor++;
    }
    for (const line of splice.lines) {
      replacement.push(line);
    }
    cursor = splice.to;
  }
  const next = replacement.join('\n') + (replacement.length && (to < lines.length || finalNewline) ? '\n' : '');
  if (old === next) {
    return { problem: 'The operations produce no changes.' };
  }
  return { edit: { old_string: old, new_string: next }, ranges };
}

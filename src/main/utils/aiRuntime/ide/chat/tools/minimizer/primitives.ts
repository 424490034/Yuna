/**
 * minimizerPrimitives — shell 输出最小化器的共享文本变换（纯函数，无副作用）
 * 供各命令 filter 复用的基础算子：ANSI 清理、连续行折叠、首尾保留、
 * 除错输出按文件归组、单行 Unicode 安全截断等。
 */

/** 具名封顶类别（不同输出类型的安全保留行数上限） */
export type CapClass = 'errors' | 'warnings' | 'list' | 'inventory';

/** 各封顶类别的保留行数 */
export const CAP_CLASS_LINES: Record<CapClass, number> = {
  errors: 160,
  warnings: 120,
  list: 80,
  inventory: 40,
};

/** 扣减封顶：结果为零且原值非零时保底为 1，避免整段输出被清空 */
export function reduced(cap: number, by: number): number {
  const value = Math.max(0, cap - by);
  return value === 0 && cap > 0 ? 1 : value;
}

/**
 * 移除 ANSI CSI 转义序列（ESC [ … 终结字节），其余字符与行尾原样保留
 */
export function stripAnsi(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    if (input[i] === '\u001b' && input[i + 1] === '[') {
      i += 2;
      // info CSI 参数序列直到终结字节（@ 至 ~ 区间）结束
      while (i < input.length && !(input[i] >= '@' && input[i] <= '~')) {
        i += 1;
      }
      continue;
    }
    out += input[i];
  }
  return out;
}

/** 按行切分（丢弃末尾换行产生的空行，并剥离 CR，语义与 Rust lines() 一致） */
export function splitLines(input: string): string[] {
  if (input === '') {
    return [];
  }
  const parts = input.split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') {
    parts.pop();
  }
  return parts.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
}

/** 折叠连续重复行（第二次起记为 `line (×N)`） */
export function dedupConsecutiveLines(input: string): string {
  const lines = splitLines(input);
  let out = '';
  let previous: string | null = null;
  let count = 0;
  const flush = (): void => {
    if (previous === null) {
      return;
    }
    out += previous;
    if (count > 1) {
      out += ` (×${count})`;
    }
    out += '\n';
  };
  for (const line of lines) {
    if (previous === line) {
      count += 1;
      continue;
    }
    flush();
    previous = line;
    count = 1;
  }
  flush();
  return out;
}

/** 首尾保留 head/tail 行，中段以 `[…Nln elided…]` 标记（未省略时原样返回） */
export function headTailLines(input: string, head: number, tail: number): string {
  const lines = splitLines(input);
  if (lines.length <= head + tail) {
    return input;
  }
  const omitted = lines.length - head - tail;
  let out = '';
  for (const line of lines.slice(0, head)) {
    out += `${line}\n`;
  }
  out += `[…${omitted}ln elided…]\n`;
  for (const line of lines.slice(lines.length - tail)) {
    out += `${line}\n`;
  }
  return out;
}

/** 按具名封顶做首尾保留（head 占 2/3，tail 占余量） */
export function headTailCap(input: string, capClass: CapClass): string {
  const cap = CAP_CLASS_LINES[capClass];
  const head = reduced(cap, Math.floor(cap / 3));
  // info 省略标记本身占一行，需从具名封顶中扣除，保证总行数不超过上限
  return headTailLines(input, head, Math.max(0, cap - head - 1));
}

/** 仅保留前 head 行，截断时追加省略标记 */
export function headLinesOnly(input: string, head: number): string {
  const lines = splitLines(input);
  if (lines.length <= head) {
    return input;
  }
  return `${lines.slice(0, head).join('\n')}\n[…${lines.length - head}ln elided…]\n`;
}

/** 仅保留后 tail 行，截断时前置省略标记 */
export function tailLinesOnly(input: string, tail: number): string {
  const lines = splitLines(input);
  if (lines.length <= tail) {
    return input;
  }
  const omitted = lines.length - tail;
  return `[…${omitted}ln elided…]\n${lines.slice(omitted).join('\n')}\n`;
}

/** 硬封顶 max 行，超限追加省略标记 */
export function maxLines(input: string, max: number): string {
  const lines = splitLines(input);
  if (lines.length <= max) {
    return input;
  }
  return `${lines.slice(0, max).join('\n')}\n[…${lines.length - max}ln elided…]\n`;
}

/** 拆分 `file:line…` 形态的除错行（要求冒号后首字符为数字） */
function splitFileLine(line: string): { file: string; rest: string } | null {
  const at = line.indexOf(':');
  if (at <= 0) {
    return null;
  }
  const file = line.slice(0, at);
  const rest = line.slice(at + 1);
  if (file.startsWith(' ') || rest.length === 0 || !/^\d/.test(rest)) {
    return null;
  }
  return { file, rest };
}

/** 将 `file:line:message` 形态的除错输出按文件归组（文件升序，未归组行保持尾部） */
export function groupByFile(input: string, maxPerFile: number): string {
  const grouped = new Map<string, string[]>();
  const ungrouped: string[] = [];
  for (const line of splitLines(input)) {
    const parsed = splitFileLine(line);
    if (parsed) {
      const bucket = grouped.get(parsed.file) ?? [];
      bucket.push(parsed.rest);
      grouped.set(parsed.file, bucket);
    } else {
      ungrouped.push(line);
    }
  }
  if (grouped.size === 0) {
    return input;
  }
  let out = '';
  for (const file of [...grouped.keys()].sort()) {
    const entries = grouped.get(file) ?? [];
    out += `${file}:\n`;
    for (const entry of entries.slice(0, maxPerFile)) {
      out += `  ${entry}\n`;
    }
    if (entries.length > maxPerFile) {
      out += `  … ${entries.length - maxPerFile} more\n`;
    }
  }
  for (const line of ungrouped) {
    out += `${line}\n`;
  }
  return out;
}

/**
 * 单行按 Unicode 码元截断到 maxChars 个字符；截断时追加 `…[+N]` 计数标记
 * （maxChars<=0 视为丢弃该行，不产出标记）
 */
export function truncateLine(line: string, maxChars: number): string {
  if (maxChars <= 0) {
    return '';
  }
  const chars = Array.from(line);
  if (chars.length <= maxChars) {
    return line;
  }
  return `${chars.slice(0, maxChars).join('')}…[+${chars.length - maxChars}]`;
}

/** 丢弃匹配任一谓词的行 */
export function stripLines(input: string, predicates: Array<(line: string) => boolean>): string {
  let out = '';
  for (const line of splitLines(input)) {
    if (predicates.some((predicate) => predicate(line))) {
      continue;
    }
    out += `${line}\n`;
  }
  return out;
}

/** 仅保留匹配任一谓词的行 */
export function keepLines(input: string, predicates: Array<(line: string) => boolean>): string {
  let out = '';
  for (const line of splitLines(input)) {
    if (predicates.some((predicate) => predicate(line))) {
      out += `${line}\n`;
    }
  }
  return out;
}

/** 是否存在非空白行 */
export function hasContent(text: string): boolean {
  return splitLines(text).some((line) => line.trim() !== '');
}

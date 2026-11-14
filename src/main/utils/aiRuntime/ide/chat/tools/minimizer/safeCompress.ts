/**
 * minimizerSafeCompress — 通用安全压缩
 *
 * 只处理低风险形态：连续重复行、冗余空白行、行尾空白与超长输出封顶。
 * 锚点行（路径、文件行号、错误码、diff 头）逐行原样保留；
 * 可解析 JSON 与统一 diff 整体跳过，避免破坏下游消费者解析。
 */

import { headTailLines, splitLines } from './primitives';

/** 安全压缩配置 */
export interface SafeCompressOptions {
  /** 最少节省比例（0~1），低于该比例不做改写 */
  minSavingRatio: number;
  /** 输出最大行数（超出按首尾保留） */
  maxLines: number;
  /** 最小输入字符数（过短输出不值得压缩） */
  minInputChars: number;
}

/** 安全压缩默认配置 */
export const SAFE_COMPRESS_DEFAULTS: SafeCompressOptions = {
  minSavingRatio: 0.2,
  maxLines: 240,
  minInputChars: 800,
};

/** 安全压缩结果 */
export interface SafeCompressResult {
  /** 压缩后文本（未达收益阈值时即原文） */
  text: string;
  /** 是否发生改写 */
  changed: boolean;
  /** 节省字符数 */
  savedChars: number;
  /** 节省比例（0~1） */
  savedRatio: number;
}

/** 锚点特征：路径、文件行号、错误码、diff 头与显式错误行 */
const ANCHOR_LINE_RE =
  /(?:^|\s)(?:[A-Za-z]:[\\/][^\s]+|\.{1,2}[\\/][^\s]+|\/[\w./-]+|[\w.-]+[\\/][\w./-]+)|(?:^|\s)[\w.@+-]+\.\w+:\d+(?::\d+)?|\b(?:E[A-Z0-9]{2,}|ERR_[A-Z0-9_]+|TS\d{3,}|HTTP\s?[45]\d{2}|exit(?:ed)?\s+(?:code|status)\s+\d+)\b|^(?:@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@|diff --git |index [0-9a-f]+\.\.|--- |\+\+\+ |rename (?:from|to) |old mode |new mode |Binary files )|(?:^|\s)(?:error|fatal|panic|exception|failed)[:\s]/i;

/**
 * 是否为需要原样保留的锚点行。
 * @param line 原始行
 * @returns 是否锚点
 */
export function isAnchorLine(line: string): boolean {
  return ANCHOR_LINE_RE.test(line.trim());
}

/**
 * 文本是否为可整体解析的 JSON。
 * @param input 文本
 * @returns 是否为 JSON 对象/数组
 */
export function isParseableJson(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return false;
  }
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

/**
 * 文本是否含统一 diff 结构（结构由 git 策略单独处理）。
 * @param input 文本
 * @returns 是否 diff
 */
export function looksLikeUnifiedDiff(input: string): boolean {
  return /^diff --git /m.test(input) || (/^@@ -\d/m.test(input) && /^--- /m.test(input));
}

/**
 * 折叠连续重复行与冗余空白行；锚点行不参与重复折叠。
 * @param lines 原始行
 * @returns 折叠后的行
 */
function collapseRepeats(lines: readonly string[]): string[] {
  const out: string[] = [];
  let blankRun = 0;
  let repeatLine: string | null = null;
  let repeatCount = 0;
  const flush = (): void => {
    if (repeatLine === null) {
      return;
    }
    out.push(repeatCount > 1 ? `${repeatLine} (×${repeatCount})` : repeatLine);
    repeatLine = null;
    repeatCount = 0;
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/u, '');
    if (line === '') {
      flush();
      blankRun += 1;
      if (blankRun === 1) {
        out.push('');
      }
      continue;
    }
    blankRun = 0;
    const anchor = isAnchorLine(line);
    if (!anchor && repeatLine === line) {
      repeatCount += 1;
      continue;
    }
    flush();
    repeatLine = line;
    repeatCount = 1;
  }
  flush();
  while (out.length > 0 && out[0] === '') {
    out.shift();
  }
  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out;
}

/**
 * 对文本做安全压缩；低于收益阈值或结构不可安全压缩时原样返回。
 * @param input 原始文本
 * @param overrides 配置覆盖
 * @returns 压缩结果
 */
export function compressSafely(
  input: string,
  overrides?: Partial<SafeCompressOptions>,
): SafeCompressResult {
  const options: SafeCompressOptions = { ...SAFE_COMPRESS_DEFAULTS, ...overrides };
  const unchanged: SafeCompressResult = {
    text: input,
    changed: false,
    savedChars: 0,
    savedRatio: 0,
  };
  if (input.length < options.minInputChars) {
    return unchanged;
  }
  if (isParseableJson(input) || looksLikeUnifiedDiff(input)) {
    return unchanged;
  }
  const lines = collapseRepeats(splitLines(input));
  if (lines.length === 0) {
    return unchanged;
  }
  const head = Math.max(1, Math.floor(options.maxLines * (2 / 3)));
  const tail = Math.max(0, options.maxLines - head - 1);
  const capped = headTailLines(`${lines.join('\n')}\n`, head, tail);
  const text = capped.endsWith('\n') ? capped : `${capped}\n`;
  const savedChars = Math.max(0, input.length - text.length);
  const savedRatio = input.length === 0 ? 0 : savedChars / input.length;
  if (text === input || savedRatio < options.minSavingRatio) {
    return unchanged;
  }
  return { text, changed: true, savedChars, savedRatio };
}

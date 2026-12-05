/**
 * 命令参数核心（纯逻辑）：引号感知分词与占位替换
 *
 * 口径：
 * - 散文模式默认把撇号视为普通字符，仅在参数起始或等号后识别成对引号；
 * - 严格模式按 shell 引号/转义解析，未闭合引号或结尾反斜杠报错；
 * - 替换支持 $1/$2 位置参数、$@/$ARGUMENTS 全量、$@[起始:长度] 切片，且不递归替换；
 * - 切片替换统一走码点安全核心，模板中的 emoji/CJK/组合字符不会被 UTF-16 下标截断。
 */

import { applyCommandArgSlicesOrThrow, countCodePoints, type CommandArgSliceEdit } from './commandArgSliceCore';

/** 占位解析输入 */
interface ArgPlaceholderInput {
  /** 正则匹配结果（分组顺序：切片起点/切片长度/位置参数） */
  match: RegExpExecArray;
  /** 已切分的参数词元 */
  args: readonly string[];
  /** 全量参数按单空格拼接的结果 */
  allArgs: string;
}

/**
 * 解析占位匹配对应的替换值，保持既有 $1/$@/$@[起始:长度] 语义。
 * @param input 占位解析输入
 * @returns 替换文本
 */
function resolveArgPlaceholder(input: ArgPlaceholderInput): string {
  const [matched, startRaw, lengthRaw, positionalNum] = input.match;
  if (positionalNum !== undefined) {
    const index = Number.parseInt(positionalNum, 10) - 1;
    return input.args[index] ?? '';
  }
  if (startRaw !== undefined) {
    const start = Number.parseInt(startRaw, 10);
    if (!Number.isFinite(start) || start < 1) {
      return '';
    }
    const startIndex = start - 1;
    if (startIndex >= input.args.length) {
      return '';
    }
    if (lengthRaw === undefined || lengthRaw === '') {
      return input.args.slice(startIndex).join(' ');
    }
    const length = Number.parseInt(lengthRaw, 10);
    if (!Number.isFinite(length) || length <= 0) {
      return '';
    }
    return input.args.slice(startIndex, startIndex + length).join(' ');
  }
  if (matched === '$ARGUMENTS' || matched === '$@') {
    return input.allArgs;
  }
  return matched;
}

/**
 * 替换模板中的参数占位。
 * 支持 $1/$2 位置参数、$@ 与 $ARGUMENTS 全量参数、$@[起始:长度] 切片；
 * 仅替换模板本身，参数值中出现的占位不再递归替换。
 * 位置换算统一使用码点，避免模板中的 emoji/CJK/组合字符被截断。
 * @param content 模板正文
 * @param args 已切分的参数词元
 * @returns 替换后的正文
 */
export function substituteArgs(content: string, args: readonly string[]): string {
  /** 全量参数按单空格拼接 */
  const allArgs = args.join(' ');
  /** 占位匹配正则（与既有契约保持一致） */
  const pattern = /\$@\[(\d+)(?::(\d*)?)?\]|\$ARGUMENTS|\$@|\$(\d+)/g;
  /** 待应用的码点切片替换项 */
  const edits: CommandArgSliceEdit[] = [];
  /** 已消费到的码元下标 */
  let cursorUnit = 0;
  /** 已消费到的码点下标 */
  let cursorPoint = 0;
  /** 当前占位匹配 */
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    /** 匹配前片段对应的码点偏移 */
    const startPoint = cursorPoint + countCodePoints(content.slice(cursorUnit, match.index));
    /** 匹配自身占用的码点数 */
    const endPoint = startPoint + countCodePoints(match[0]);
    edits.push({
      start: startPoint,
      end: endPoint,
      text: resolveArgPlaceholder({ match, args, allArgs }),
    });
    cursorUnit = match.index + match[0].length;
    cursorPoint = endPoint;
  }
  return applyCommandArgSlicesOrThrow({ text: content, edits });
}

/** 分词选项 */
export interface ParseCommandArgsOptions {
  /** 是否启用严格引号与转义解析 */
  strict?: boolean;
}

/**
 * 查找与起始引号成对的闭合引号位置。
 * 仅当闭合引号后为空白或串尾时视为参数内闭合，否则返回 -1。
 * @param input 原始参数串
 * @param open 起始引号下标
 * @returns 闭合引号下标；无匹配时 -1
 */
function findClosingQuote(input: string, open: number): number {
  const quote = input[open] ?? '';
  for (let i = open + 1; i < input.length; i += 1) {
    const next = input[i + 1];
    if (input[i] === quote && (next === undefined || next === ' ' || next === '\t')) {
      return i;
    }
  }
  return -1;
}

/**
 * 按空白切分命令参数。
 * @param argsString 参数串
 * @param options 分词选项（strict 启用 shell 引号与转义）
 * @returns 切分后的词元清单
 */
export function parseCommandArgs(
  argsString: string,
  options?: ParseCommandArgsOptions,
): string[] {
  const args: string[] = [];
  let current = '';
  let inQuote: string | null = null;
  let started = false;

  for (let i = 0; i < argsString.length; i += 1) {
    const char = argsString[i] ?? '';
    // info 严格模式：反斜杠仅在被引号包裹或转义特殊字符时生效
    if (options?.strict && char === '\\' && inQuote !== "'") {
      const next = argsString[i + 1];
      if (next === undefined) {
        throw new Error('命令参数转义不完整。');
      }
      if (inQuote === null || next === '"' || next === '\\' || next === '$' || next === '`') {
        current += next;
        started = true;
        i += 1;
        continue;
      }
    }
    if (inQuote) {
      if (char === inQuote) {
        inQuote = null;
      } else {
        current += char;
      }
    } else if ((char === '"' || char === "'") && options?.strict) {
      inQuote = char;
      started = true;
    } else if ((char === '"' || char === "'") && (!started || current.endsWith('='))) {
      // info 散文模式：仅在参数起始或等号后把成对引号折叠为同一词元
      const close = findClosingQuote(argsString, i);
      current += close === -1 ? char : argsString.slice(i + 1, close);
      started = true;
      if (close !== -1) {
        i = close;
      }
    } else if (char === ' ' || char === '\t') {
      if (current || (options?.strict && started)) {
        args.push(current);
      }
      current = '';
      started = false;
    } else {
      current += char;
      started = true;
    }
  }

  if (options?.strict && inQuote) {
    throw new Error('命令参数引号未闭合。');
  }
  if (current || (options?.strict && started)) {
    args.push(current);
  }

  return args;
}

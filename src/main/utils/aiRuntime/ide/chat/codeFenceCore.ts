/**
 * codeFenceCore — 代码围栏补闭合纯核心（洋葱圈 Core 层）
 * 语义：文本结尾仍处于未闭合代码围栏时，在末尾补上同字符、同长度的闭合围栏；
 * 已闭合文本原样返回。支持反引号/波浪号、不同长度围栏与 info string，
 * 闭合行要求同字符、长度不小于开启行且无 info string；多重未闭合以最后一个开启为准。
 * 纯函数无 IO：仅用于指令文件内容注入 system 前，不修改文件本身与 read 工具返回。
 */

/** 已打开的代码围栏状态（字符与长度） */
interface OpenFence {
  /** 围栏字符：反引号或波浪号 */
  char: '`' | '~';
  /** 开启围栏长度（至少 3） */
  length: number;
}

/** 单行围栏候选（行首缩进、字符、长度、info string） */
interface FenceLine {
  /** 行首空白宽度 */
  indent: number;
  /** 围栏字符 */
  char: '`' | '~';
  /** 连续围栏字符长度 */
  length: number;
  /** 围栏字符后的 info string（含末尾空白） */
  info: string;
}

/**
 * 解析单行围栏候选：行首空白后可跟至少 3 个同字符；
 * 反引号围栏的 info string 含反引号时不构成围栏；非围栏返回 null。
 * @param line 单行文本（不含换行符）
 * @returns 围栏候选或 null
 */
function parseFenceLine(line: string): FenceLine | null {
  let indent = 0;
  while (indent < line.length && (line[indent] === ' ' || line[indent] === '\t')) {
    indent += 1;
  }
  const char = line[indent];
  if (char !== '`' && char !== '~') {
    return null;
  }
  let end = indent;
  while (end < line.length && line[end] === char) {
    end += 1;
  }
  const length = end - indent;
  if (length < 3) {
    return null;
  }
  const info = line.slice(end);
  // info 反引号围栏的 info string 不得包含反引号，否则该行不是围栏
  if (char === '`' && info.includes('`')) {
    return null;
  }
  return { indent, char, length, info };
}

/**
 * 判断围栏行能否闭合已开启围栏：同字符、长度不小于开启长度且无 info string。
 * @param line 围栏候选
 * @param open 已开启围栏
 * @returns 是否构成闭合
 */
function isClosingFence(line: FenceLine, open: OpenFence): boolean {
  return (
    line.char === open.char &&
    line.length >= open.length &&
    line.info.trim().length === 0
  );
}

/**
 * 补闭合文本结尾未闭合的代码围栏：按行跟踪开启/闭合状态，
 * 结尾仍开启时追加同字符、同长度的闭合围栏；已闭合或无围栏原样返回。
 * @param text 待处理文本
 * @returns 补闭合后的文本
 */
export function closeUnclosedCodeFence(text: string): string {
  let open: OpenFence | undefined;
  for (const line of text.split('\n')) {
    const fence = parseFenceLine(line);
    if (!fence) {
      continue;
    }
    if (!open) {
      open = { char: fence.char, length: fence.length };
      continue;
    }
    if (isClosingFence(fence, open)) {
      open = undefined;
    }
  }
  if (!open) {
    return text;
  }
  const closing = open.char.repeat(open.length);
  return text.endsWith('\n') ? `${text}${closing}` : `${text}\n${closing}`;
}

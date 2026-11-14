/**
 * shell 命令轻量词法与分段纯核心。
 * 按引号、转义与标准控制符（; && || | & ( ) 换行）切分命令，
 * 保留段原文供审批规则按段匹配；结构化解析失败时返回空，
 * 调用方必须回落到整条命令判定。无 IO / 无事件，便于单测。
 */

/** 单个词法片段：词或词间分隔串 */
export type ShellToken =
  | { kind: 'word'; raw: string; value: string }
  | { kind: 'separator'; raw: string };

/** 控制符集合：位于引号外时构成段边界 */
const SHELL_CONTROL_CHARS: ReadonlySet<string> = new Set([
  '\n',
  '\r',
  ';',
  '&',
  '|',
  '(',
  ')',
]);

/**
 * 把命令拆成词与分隔串，保留原文供重组。
 * 单引号内无转义；双引号内仅 \" \\ \$ \` 转义；引号外反斜杠转义下一字符。
 */
export function lexShellCommand(command: string): ShellToken[] {
  const tokens: ShellToken[] = [];
  let value = '';
  let wordStart = -1;
  let separatorStart = -1;
  let inSingle = false;
  let inDouble = false;

  const startWord = (index: number): void => {
    if (wordStart >= 0) return;
    if (separatorStart >= 0) {
      tokens.push({ kind: 'separator', raw: command.slice(separatorStart, index) });
      separatorStart = -1;
    }
    wordStart = index;
  };
  const endWord = (index: number): void => {
    if (wordStart < 0) return;
    tokens.push({ kind: 'word', raw: command.slice(wordStart, index), value });
    value = '';
    wordStart = -1;
  };

  for (let i = 0; i < command.length; i++) {
    const ch = command[i] ?? '';
    if (inSingle) {
      if (ch === "'") inSingle = false;
      else value += ch;
      continue;
    }
    if (inDouble) {
      if (ch === '\\' && i + 1 < command.length) {
        const next = command[i + 1];
        if (next === '"' || next === '\\' || next === '$' || next === '`') {
          value += next;
          i++;
          continue;
        }
      }
      if (ch === '"') inDouble = false;
      else value += ch;
      continue;
    }
    if (SHELL_CONTROL_CHARS.has(ch) || ch === ' ' || ch === '\t') {
      endWord(i);
      if (separatorStart < 0) separatorStart = i;
      continue;
    }
    startWord(i);
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '\\' && i + 1 < command.length) {
      value += command[i + 1];
      i++;
    } else {
      value += ch;
    }
  }
  endWord(command.length);
  if (separatorStart >= 0) tokens.push({ kind: 'separator', raw: command.slice(separatorStart) });
  return tokens;
}

/** 把命令拆成独立段，每段为去引号后的词列表（空段丢弃） */
export function tokenizeShellSegments(command: string): string[][] {
  const segments: string[][] = [];
  let current: string[] = [];
  for (const token of lexShellCommand(command)) {
    if (token.kind === 'word') {
      if (token.value.length > 0) current.push(token.value);
    } else if (/[\n;&|()]/.test(token.raw) && current.length > 0) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

/** 单段扁平命令：保留原文，并标记是否承接上一段管道输出 */
export interface FlatShellCommandSegment {
  text: string;
  pipedStdin: boolean;
}

/**
 * 切出保留原文的扁平段（供规则正则匹配）。
 * 遇到 hereditary 文档、命令替换、反引号、分组或引号未闭合时返回空数组，
 * 此时调用方应回落到整条命令判定。
 */
export function extractFlatShellCommandSegments(command: string): FlatShellCommandSegment[] {
  const segments: FlatShellCommandSegment[] = [];
  let segmentStart = 0;
  let inSingle = false;
  let inDouble = false;
  let atWordStart = true;
  let currentPiped = false;

  const pushSegment = (end: number): boolean => {
    const segment = command.slice(segmentStart, end).trim();
    if (segment.length === 0) return false;
    segments.push({ text: segment, pipedStdin: currentPiped });
    return true;
  };

  for (let i = 0; i < command.length; i++) {
    const ch = command[i] ?? '';
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        if (i + 1 >= command.length) return [];
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
        continue;
      }
      if (ch === '`' || (ch === '$' && command[i + 1] === '(')) return [];
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      atWordStart = false;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      atWordStart = false;
      continue;
    }
    if (ch === '\\') {
      if (i + 1 >= command.length) return [];
      i++;
      atWordStart = false;
      continue;
    }
    if (
      ch === '`' ||
      ch === '(' ||
      ch === ')' ||
      (ch === '$' && command[i + 1] === '(') ||
      (ch === '$' && command[i + 1] === '{') ||
      (ch === '<' && command[i + 1] === '<') ||
      ((ch === '{' || ch === '}') &&
        atWordStart &&
        (command[i + 1] === undefined || /[ \t\n;]/.test(command[i + 1] ?? '')))
    ) {
      return [];
    }
    if (ch === '#' && atWordStart) {
      const pushed = pushSegment(i);
      const newline = command.indexOf('\n', i + 1);
      if (newline === -1) return segments;
      i = newline;
      segmentStart = newline + 1;
      atWordStart = true;
      if (pushed) currentPiped = false;
      continue;
    }
    const isRedirectionOperatorCharacter =
      ch === '|'
        ? command[i - 1] === '>'
        : ch === '&'
          ? command[i - 1] === '>' || command[i - 1] === '<' || command[i + 1] === '>'
          : false;
    if (
      (ch === '\n' || ch === ';' || ch === '|' || ch === '&') &&
      !isRedirectionOperatorCharacter
    ) {
      const pushed = pushSegment(i);
      const doubled = (ch === '|' || ch === '&') && command[i + 1] === ch;
      const pipeStderr = ch === '|' && command[i + 1] === '&';
      if (doubled || pipeStderr) i++;
      if (pushed || ch !== '\n') currentPiped = ch === '|' && !doubled;
      segmentStart = i + 1;
      atWordStart = true;
      continue;
    }
    atWordStart = ch === ' ' || ch === '\t';
  }

  if (inSingle || inDouble) return [];
  pushSegment(command.length);
  return segments;
}

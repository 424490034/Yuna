/**
 * 字面量 && 链解析纯核心。
 * 只接受两段及以上、仅由 && 连接、无需 shell 解释（除引号去除）的普通命令，
 * 供审批在「每段都显式允许」时安全放行整条链。
 * 扩展展开、通配、重定向、注释、变量赋值、控制流、shell 包装器或
 * 会修改当前 shell 状态的内建命令一律拒绝，调用方回落到整条命令判定。
 */

import {
  SHELL_INTERPRETER_COMMANDS,
  STATEFUL_COMMANDS,
} from './shellLiteralCommandSets';

/** 字面量链中的一段命令 */
export interface LiteralShellCommandSegment {
  /** 保留引号与转义的原文 */
  text: string;
  /** 去除引号后的参数列表 */
  argv: string[];
}

/** 变量赋值形态（含 += 追加） */
const SHELL_ASSIGNMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*\+?=/u;

/** 可重解释后续参数为脚本的选项 */
const SHELL_REINTERPRET_OPTION_RE = /^(?:-[^-]*[ce]|--(?:command|eval)(?:=.*)?)$/u;

/**
 * 解析字面量 && 链；任何需要 shell 解释的结构都返回 null。
 * 返回值保留每段原文与去除引号后的 argv。
 */
export function extractLiteralAndChainSegments(
  command: string,
): LiteralShellCommandSegment[] | null {
  for (let i = 0; i < command.length; i++) {
    const code = command.charCodeAt(i);
    if ((code < 0x20 && code !== 0x09) || code === 0x7f) return null;
  }
  const segments: LiteralShellCommandSegment[] = [];
  let argv: string[] = [];
  let token = '';
  let tokenStarted = false;
  let quote: "'" | '"' | undefined;
  let segmentStart = 0;

  const pushToken = (): void => {
    if (!tokenStarted) return;
    argv.push(token);
    token = '';
    tokenStarted = false;
  };
  const pushSegment = (end: number): boolean => {
    pushToken();
    if (argv.length === 0) return false;
    const executable = argv[0] ?? '';
    if (executable.length === 0) return false;
    const commandName = executable.slice(
      Math.max(executable.lastIndexOf('/'), executable.lastIndexOf('\\')) + 1,
    );
    if (
      argv.some((argument) => SHELL_ASSIGNMENT_RE.test(argument)) ||
      argv.some(
        (argument, index) => index > 0 && SHELL_REINTERPRET_OPTION_RE.test(argument),
      ) ||
      STATEFUL_COMMANDS.has(commandName) ||
      SHELL_INTERPRETER_COMMANDS.has(commandName)
    ) {
      return false;
    }
    segments.push({ text: command.slice(segmentStart, end).trim(), argv });
    argv = [];
    return true;
  };

  for (let i = 0; i < command.length; i++) {
    const ch = command[i] ?? '';
    if (quote === "'") {
      if (ch === "'") quote = undefined;
      else token += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = undefined;
        continue;
      }
      if (ch === '$' || ch === '`' || ch === '\n' || ch === '\r') return null;
      if (ch === '\\') {
        const next = command[i + 1];
        if (next === undefined || next === '\n' || next === '\r') return null;
        if (next === '"' || next === '\\' || next === '$' || next === '`') {
          token += next;
          i++;
        } else {
          token += ch;
        }
        continue;
      }
      token += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      tokenStarted = true;
      continue;
    }
    if (ch === '\\') {
      const next = command[i + 1];
      if (next === undefined || next === '\n' || next === '\r') return null;
      token += next;
      tokenStarted = true;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      pushToken();
      continue;
    }
    if (ch === '&' && command[i + 1] === '&') {
      if (!pushSegment(i)) return null;
      i++;
      segmentStart = i + 1;
      continue;
    }
    if (
      ch === '\n' ||
      ch === '\r' ||
      ch === '&' ||
      ch === '|' ||
      ch === ';' ||
      ch === '<' ||
      ch === '>' ||
      ch === '`' ||
      ch === '$' ||
      ch === '(' ||
      ch === ')' ||
      ch === '*' ||
      ch === '?' ||
      ch === '[' ||
      ch === ']' ||
      ch === '{' ||
      ch === '}' ||
      ch === '~' ||
      (ch === '#' && !tokenStarted)
    ) {
      return null;
    }
    if (ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f) return null;
    token += ch;
    tokenStarted = true;
  }

  if (quote || !pushSegment(command.length) || segments.length < 2) return null;
  return segments;
}

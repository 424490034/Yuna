/**
 * shell 控制语法判定纯核心。
 * 判定命令是否含需要 shell 解释的控制符，供审批决定能否按段安全裁决。
 * 引号内控制符在 -c/-e 等重解释选项下同样可执行，故一并计入。
 * 无 IO / 无事件，便于单测。
 */

/** 审批判定用控制符：引号外出现即视为复合命令 */
const APPROVAL_CONTROL_CHARS: ReadonlySet<string> = new Set([
  '\n',
  '\r',
  ';',
  '&',
  '|',
  '<',
  '>',
  '`',
  '$',
  '(',
  ')',
]);

/** 可被 -c/-e/--command/--eval 重新解释参数的选项 */
const REINTERPRET_OPTION_RE = /(?:^|[ \t])(?:-[^-]*[ce]|--(?:command|eval))(?:[= \t]|$)/u;

/**
 * 判定命令是否含 shell 控制语法（引号感知）。
 * 引号内的控制符在 -c/-e 等选项重解释时同样可执行，故一并计入；
 * 只有普通引号内、且无重解释选项时才安全。
 */
export function hasShellControlSyntax(command: string): boolean {
  let quote: "'" | '"' | undefined;
  let hasReinterpretableControl = false;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i] ?? '';
    if (quote === "'") {
      if (ch === "'") quote = undefined;
      else if (APPROVAL_CONTROL_CHARS.has(ch)) hasReinterpretableControl = true;
      continue;
    }
    if (ch === '\\') {
      const escaped = command[i + 1];
      if (escaped && APPROVAL_CONTROL_CHARS.has(escaped)) hasReinterpretableControl = true;
      i++;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = undefined;
        continue;
      }
      if (ch === '`' || ch === '$') return true;
      if (APPROVAL_CONTROL_CHARS.has(ch)) hasReinterpretableControl = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (APPROVAL_CONTROL_CHARS.has(ch)) return true;
  }
  return hasReinterpretableControl && REINTERPRET_OPTION_RE.test(command);
}

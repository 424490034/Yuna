/**
 * windowsShellChoiceCore — Windows shell 选择说明纯核心。
 *
 * 提示行必须与最终执行的 shell 一致：只有实际交给 cmd.exe 时才说明，
 * 避免 Git Bash 可用却误报「cmd 回退」。
 */

import type { WindowsShellDialect } from './windowsShellDialectCore';

/** Windows shell 选择说明的输入 */
export interface WindowsShellChoiceInput {
  /** 是否 Windows 平台 */
  isWin: boolean;
  /** 探测到的 Git Bash 路径；null 表示未探测到 */
  bashPath: string | null;
  /** 命令方言 */
  dialect: WindowsShellDialect;
  /** 最终是否使用 cmd.exe */
  useCmd: boolean;
}

/**
 * 生成与最终 shell 选择一致的提示行；无提示时返回空串。
 * @param input 选择结果
 */
export function describeWindowsShellChoice(input: WindowsShellChoiceInput): string {
  if (!input.isWin || !input.useCmd) {
    return '';
  }
  if (input.bashPath === null) {
    return input.dialect === 'cmd'
      ? '（当前 shell: cmd.exe，未找到 Git Bash；命令按 cmd 语法识别）\n'
      : '（当前 shell: cmd.exe，未找到 Git Bash；POSIX 语法可能不兼容）\n';
  }
  return '（当前 shell: cmd.exe，命令按 cmd 语法识别后交给 cmd 执行）\n';
}

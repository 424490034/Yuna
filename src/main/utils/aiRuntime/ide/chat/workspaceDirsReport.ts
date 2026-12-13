/**
 * 工作区目录报告
 *
 * 生成 /dirs 命令的报告正文：工作目录在前并标注，其后为附加目录；
 * 无任何目录时返回提示文本。纯函数，便于单测与复用。
 */

/** 目录清单入参 */
export interface WorkspaceDirsInput {
  /** 工作目录（线程归属根） */
  workingDirectory?: string;
  /** 附加目录（workspace.additionalDirectories 归并结果） */
  additionalDirectories: readonly string[];
}

// 工作目录标注后缀
const WORKING_DIR_SUFFIX = ' (工作目录)';

/**
 * 生成目录清单行（工作目录在前并标注）。
 *
 * @param input 目录清单入参
 * @returns 逐行文本；工作目录缺失时仅返回附加目录
 */
export function workspaceDirectoryLines(input: WorkspaceDirsInput): string[] {
  const lines: string[] = [];
  if (input.workingDirectory) {
    lines.push(`${input.workingDirectory}${WORKING_DIR_SUFFIX}`);
  }
  for (const dir of input.additionalDirectories) {
    // 空条目与重复工作目录跳过
    if (!dir || dir === input.workingDirectory) {
      continue;
    }
    lines.push(dir);
  }
  return lines;
}

/**
 * 生成 /dirs 命令报告正文。
 *
 * @param input 目录清单入参
 * @returns 报告文本；无任何目录时返回提示
 */
export function formatWorkspaceDirectoriesReport(input: WorkspaceDirsInput): string {
  const lines = workspaceDirectoryLines(input);
  if (lines.length === 0) {
    return '当前会话没有可报告的工作区目录。';
  }
  return ['工作区目录：', ...lines.map((line) => `  ${line}`)].join('\n');
}

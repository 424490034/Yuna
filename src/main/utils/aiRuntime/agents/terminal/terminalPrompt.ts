// info 构建终端场景系统提示词
// info 三种模式的静态提示词主体从 prompts/*.md 导入（XML 标签结构，对齐 page-agent 风格）
// info 动态部分（cwd、terminalTitle）在此处追加

// info 静态提示词主体（三种工作模式）
import residentPromptMd from './prompts/resident_prompt.md?raw';
import claudePromptMd from './prompts/claude_prompt.md?raw';
import opencodePromptMd from './prompts/opencode_prompt.md?raw';

/**
 * 构建终端系统提示词
 * @param params.cwd - 当前工作目录
 * @param params.terminalTitle - 终端名称
 * @param params.mode - 工作模式（resident/claude/opencode）
 * @returns 完整的系统提示词字符串
 */
export function buildTerminalSystemPrompt(params?: {
  cwd?: string;
  terminalTitle?: string;
  mode?: 'resident' | 'claude' | 'opencode';
}): string {
  // info 当前工作目录上下文
  const cwdContext = params?.cwd
    ? `\n\n<working_directory>\nCurrent working directory: ${params.cwd}\n</working_directory>`
    : '';

  // info 终端名称上下文
  const titleContext = params?.terminalTitle
    ? `\n<terminal_name>\nTerminal name: ${params.terminalTitle}\n</terminal_name>`
    : '';

  const mode = params?.mode ?? 'resident';

  // info 按工作模式选择提示词
  let basePrompt: string;
  switch (mode) {
    case 'claude':
      basePrompt = claudePromptMd;
      break;
    case 'opencode':
      basePrompt = opencodePromptMd;
      break;
    default:
      basePrompt = residentPromptMd;
      break;
  }

  return `${basePrompt}${cwdContext}${titleContext}`;
}

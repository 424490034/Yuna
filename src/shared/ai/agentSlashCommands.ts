// info Agent 内置斜杠命令定义
// info 与 cherry-studio 的 src/shared/ai/agentSlashCommands.ts 对齐
// info 按 Agent 类型提供内置斜杠命令列表

import type { SlashCommand } from './slashCommands';

// info Claude Code 内置命令列表
// info 参考 https://code.claude.com/docs/en/commands
const CLAUDE_CODE_BUILTIN_COMMANDS: SlashCommand[] = [
  { command: '/clear', description: 'Start a new conversation with empty context' },
  { command: '/compact', description: 'Free up context by summarizing the conversation so far' },
  { command: '/context', description: 'Visualize current context usage as a colored grid' },
  { command: '/usage', description: 'Show session cost, plan usage limits, and activity stats' },
];

// info 根据 Agent 类型获取内置斜杠命令
export function getBuiltinSlashCommands(agentType: string | undefined): SlashCommand[] {
  if (agentType === 'claude-code') return CLAUDE_CODE_BUILTIN_COMMANDS;
  return [];
}
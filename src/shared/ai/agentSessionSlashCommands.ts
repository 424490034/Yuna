// info Agent Session 斜杠命令类型
// info 驱动层返回 SDK 的斜杠命令条目（排除 Cherry 编辑器 UI 拥有的命令）
// info 保持 SDK 类型而非手动镜像，使形状变更在编译时暴露
// info name 为不含前导斜杠的命令名（如 clear），消费端在渲染时追加 /

import type { SlashCommand } from '@anthropic-ai/claude-agent-sdk';

// info 斜杠命令类型（直接别名 SDK 类型）
export type AgentSessionSlashCommand = SlashCommand;

// info 共享缓存 key 生成函数
export const AGENT_SESSION_SLASH_COMMANDS_CACHE_KEY = (
  sessionId: string,
) => `agent.session.slash_commands.${sessionId}` as const;
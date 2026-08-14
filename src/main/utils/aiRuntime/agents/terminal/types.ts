// info 终端 AI 对话参数（继承通用基类型，追加终端特有字段）
import type { FeatureChatParams } from '../shared/featureChatParams';
import type { AttachmentFile } from '../shared/fileUtils';

export interface TerminalChatParams extends FeatureChatParams {
  // info 终端输出内容（当前终端 xterm 缓冲区文本）
  terminalOutput: string;
  // info 终端标识（用于 IPC 通信寻址）
  terminalKey: string;
  // info 终端类型（区分 terminal 和 terminalIntegration）
  terminalType: 'terminal' | 'terminalIntegration';
  // info 当前工作目录（可选）
  cwd?: string;
  // info 终端标题（可选，用于上下文提示）
  terminalTitle?: string;
  // info 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  mode?: 'resident' | 'claude' | 'opencode';
  // info F38 子智能体标识（非空时直接执行该子智能体，不走主 Agent 编排）
  agentId?: string;
  // info P1: Plan 模式专用 — 计划模型 ID（映射到 ANTHROPIC_DEFAULT_SONNET_MODEL）
  planModelId?: string;
  // info P1: Plan 模式专用 — 小模型 ID（映射到 ANTHROPIC_DEFAULT_HAIKU_MODEL）
  smallModelId?: string;
}

// info 历史消息项（支持可选附件，用于多模态上下文重建）
export interface HistoryItem {
  role: 'user' | 'assistant';
  content: string;
  files?: AttachmentFile[];
}

// info 终端 AI 对话参数
export type TerminalChatSseEvent =
  | { type: 'text-delta'; content: string }
  | { type: 'think'; content: string }
  | {
      type: 'tool-call';
      toolName: string;
      args: Record<string, unknown>;
      toolCallId?: string;
    }
  | {
      type: 'tool-result';
      toolName: string;
      result: unknown;
      toolCallId?: string;
    }
  | { type: 'tool-approval-request'; approvalId: string; toolCallId: string; toolName: string; providerMetadata?: Record<string, unknown> }
  | { type: 'token-usage'; inputTokens: number; outputTokens: number; cachedTokens: number; reasoningTokens: number; totalTokens: number }
  | { type: 'done'; finishReason: string }
  | { type: 'error'; message: string; code: string };

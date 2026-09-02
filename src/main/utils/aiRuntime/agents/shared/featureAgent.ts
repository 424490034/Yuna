// info FeatureAgent 接口 + FeatureAgentConfig 配置接口
// info 原来分别定义在 EdgeAiAgent.ts 和 TerminalAiAgent.ts，搬移到 shared 消除跨 Agent 循环 import
// info 所有 Feature（Edge/Terminal/Desktop/Wallpaper/App/System）共用此接口

import type {
  ModelMessage,
  PrepareStepFunction,
  StopCondition,
  ToolSet,
} from 'ai';
import type { OpenClawSkill, UserMessageContent } from '../../core/types';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import type { FeatureChatParams } from './featureChatParams';
import type { EdgeChatSseEvent } from '../edge/types';
import type { SessionMeta } from '../../core/sessionManager';
import type { PersistentMessage } from '../../core/session/types';
import type { SubagentConfig } from '../subagents/types';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import type { TerminalChatParams } from '../terminal/types';

// ─── FeatureAgent 接口 ───

// info FeatureAgent 接口
// info 所有 Feature（Edge/Wallpaper/Desktop/Terminal/App/System）遵循此接口
export interface FeatureAgent {
  // info 功能类型标识符
  readonly featureType: string;
  // info 获取系统提示词
  getSystemPrompt(params?: {
    tabUrl?: string;
    skillFilter?: string[];
  }): Promise<string>;
  // info 获取工具集（mode 可选，用于终端按工作模式过滤工具）
  getTools(mode?: string): AnyAgentTool[];
  // info 按名称查找工具定义（用于审批通过后主动执行工具）
  // info featureKey/mode 用于按 Feature/模式过滤（如终端的 terminalKey + claude/opencode 模式）
  // info 返回 undefined 表示未找到对应工具
  findTool?(
    name: string,
    featureKey?: string,
    mode?: string,
  ): AnyAgentTool | undefined;
  // info 获取可用 Skills
  getAvailableSkills(): Promise<OpenClawSkill[]>;
  // info 流式对话
  chat(params: FeatureChatParams): AsyncIterable<EdgeChatSseEvent>;
  // info 会话管理：列出所有会话
  listSessions(): Promise<SessionMeta[]>;
  // info 会话管理：获取指定会话消息历史
  getSession(conversationId: string): Promise<ModelMessage[] | null>;
  // info 会话管理：获取指定会话完整 PersistentMessage 列表（含 parts/id/metadata）
  getSessionMessages(conversationId: string): Promise<PersistentMessage[] | null>;
  // info 会话管理：清除指定会话
  clearSession(conversationId: string): Promise<void>;
  // info 会话管理：清除所有会话
  clearAllSessions(): Promise<void>;
  // info 会话管理：新建会话（生成新 ID 并返回 meta，可选初始标题）
  createSession(title?: string): Promise<SessionMeta>;
  // info 会话管理：手动重命名会话（置 isNameManuallyEdited 锁定，跳过后续自动命名）
  renameSession(conversationId: string, title: string): Promise<void>;
  // info 会话管理：获取指定会话元数据
  getSessionMeta(conversationId: string): Promise<SessionMeta | null>;
  // info 会话管理：追加消息到会话历史，支持 status 参数（pending/complete/error），返回消息 ID
  // info options 可选参数用于传递 parentId/siblingsGroupId（分支树/多模型持久化）
  // info options.clientMessageId：渲染端生成的用户消息 ID，存在时按此 ID 持久化（统一两套 ID 体系）
  // info options.modelId：消息行上的模型快照（steer 行记录用户选择，续跑轮读取）
  appendMessage(
    conversationId: string,
    message: ModelMessage,
    status?: string,
    options?: {
      parentId?: string;
      siblingsGroupId?: string;
      clientMessageId?: string;
      modelId?: string;
    },
  ): Promise<string | undefined>;
  // info 会话管理：按消息 ID 查询单条消息（steer 延续轮校验 user 行归属用，可选）
  getMessage?(messageId: string): Promise<PersistentMessage | null>;
  // info 会话管理：更新消息内容（流式完成后回填完整回复）
  updateMessageContent(
    messageId: string,
    content: string,
    status?: string,
  ): Promise<void>;
  // info 会话管理：更新消息结构化 parts（工具调用/结果/错误；Edge 自循环持久化用，可选）
  updateMessageParts?(
    messageId: string,
    parts: PersistentMessage['parts'],
  ): Promise<void>;
  // info 会话管理：触发 AI 自动命名（对话结束后调用，含手动锁定与防重复守卫）
  triggerAutoNaming(conversationId: string, modelId?: string): Promise<void>;
}

// ─── FeatureAgentConfig 配置接口 ───

// info FeatureAgent 差异化配置
export interface FeatureAgentConfig {
  // info Feature 类型标识（用于日志 scope）
  featureType: string;
  // info 默认 maxSteps（终端 50，Edge/Desktop/Wallpaper 5）
  maxSteps?: number;
  // info 构建系统提示词（可接受 Feature 特定参数）
  buildSystemPrompt: (
    params?: Record<string, unknown>,
  ) => string | Promise<string>;
  // info 获取工具集（可接受 Feature 特定 key，如 terminalKey；可选 mode 用于按模式过滤）
  getTools: (featureKey?: string, mode?: string) => AnyAgentTool[];
  // info 构建用户消息（接受 params 返回文本或多模态内容，嵌入 Feature 特定上下文）
  buildUserMessage: (params: TerminalChatParams) => UserMessageContent;
  // info 获取可用 Skills（默认返回空数组）
  getAvailableSkills?: () => Promise<OpenClawSkill[]>;
  // info 会话管理配置
  sessionConfig?: {
    maxSessions?: number;
    maxTurns?: number;
    ttlMs?: number;
  };
  // info 会话清理钩子（清理 Feature 特定的会话级资源，如元素索引映射）
  onClearSession?: (conversationId: string) => void;
  // info 全部会话清理钩子
  onClearAllSessions?: () => void;
  // info Edge 重构：外部注入 prepareStep（Edge 每步自动感知 + 强制 toolChoice=宏工具）
  prepareStepHook?: (
    chatParams: Record<string, unknown>,
  ) =>
    | PrepareStepFunction<ToolSet>
    | Promise<PrepareStepFunction<ToolSet> | undefined>
    | undefined;
  // info Edge 重构：自定义 stopWhen 条件回调（Edge 用于检测 done 动作终止 loop）
  customStopWhenHook?: () => StopCondition<ToolSet>[];
  // info 子智能体调用上下文（主 Agent 注入 spawn_subagent 工具 + 调度提示词）
  subagentAccess?: {
    callerAgentType: FeatureAgentType;
    resolveCallableSubagents: () => SubagentConfig[];
  };
}

// ─── 共享常量 ───

// info 默认会话配置（App/Desktop/Wallpaper 共用）
export const DEFAULT_SESSION_CONFIG = {
  maxSessions: 30,
  maxTurns: 20,
  ttlMs: 30 * 60 * 1000,
} as const;

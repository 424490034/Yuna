// info 请求类型定义
// info 设计：
// info   - 所有类型 IPC-safe（支持 Electron structured-clone）
// info   - 渲染层→主层→网关层共用同一份请求契约
// info   - 不能携带 AbortSignal、函数等非可序列化对象

import type { ProviderOptions } from '@ai-sdk/provider-utils';
import type { ToolChoice, ToolSet, UIMessage } from 'ai';

// info 唯一模型 ID（格式：providerId::modelId）
export type UniqueModelId = string;

// info 推理努力选项（与 reasoningConstants 对齐）
export type ReasoningEffortOption =
  | 'default'
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'auto';

// info IPC-safe 的每请求传输配置
// info 每个字段都能通过 Electron structured-clone 传输
export interface AiTransportOptions {
  // info 请求头（叠加在 defaultAppHeaders + provider.settings.extraHeaders 之上，caller 优先）
  headers?: Record<string, string | undefined>;
  // info 流式场景的空闲 chunk 超时（ms），每个 chunk 重置；缺省回退到 30 分钟
  timeout?: number;
  // info AI SDK 透明重试次数；默认 0（重试可能复制 stream state）
  maxRetries?: number;
}

// info 进程内的最高优先级覆盖（仅用于无 assistant 的 API gateway 调用）
// info 注意：tools 携带 ToolSet 不可 structured-clone，禁止用于渲染/IPC 路径
export interface CallOverrides {
  // info 温度
  temperature?: number;
  // info 最大输出 token
  maxOutputTokens?: number;
  // info top-P
  topP?: number;
  // info top-K
  topK?: number;
  // info 停止序列
  stopSequences?: string[];
  // info 客户端工具定义（无 execute，由 gateway 转发）
  tools?: ToolSet;
  // info 工具选择策略
  toolChoice?: ToolChoice<ToolSet>;
  // info provider 选项
  providerOptions?: ProviderOptions;
}

// info AI 基础请求（IPC-safe）
export interface AiBaseRequest {
  // info 助手 ID
  assistantId?: string;
  // info 唯一模型 ID（"providerId::modelId"）
  uniqueModelId?: UniqueModelId;
  // info MCP 工具 ID 列表
  mcpToolIds?: string[];
  // info 选定的 API Key 覆盖（provider 健康检查用）
  apiKeyOverride?: string;
  // info 提交消息时捕获的推理选择
  reasoningEffort?: ReasoningEffortOption;
  /**
   * 本轮选定的知识库 ID
   * scope 由 resolveKnowledgeBaseIds 决定：
   *   - assistant 绑定的非空 KB 优先（此时忽略本字段）
   *   - 仅当 assistant 无绑定时本字段生效
   */
  knowledgeBaseIds?: string[];
  // info 传输选项
  requestOptions?: AiTransportOptions;
  // info 进程内覆盖（仅限 API gateway 等无 assistant 调用者）
  callOverrides?: CallOverrides;
}

// info Provider 作用域的请求（ai.list_models）
// info 仅给定 assistantId 时，回退到 assistant 绑定 model 的 provider
export interface ListModelsRequest {
  // info Provider ID
  providerId?: string;
  // info 助手 ID
  assistantId?: string;
  // info 出错时是否抛出（model-sync UX 用）
  throwOnError?: boolean;
}

// info ChatTransport.sendMessages 的 trigger 参数类型
export type ChatTrigger = 'prompt' | 'regenerate' | 'resume' | string;

// info 流式对话请求（IPC-safe，可序列化）
export interface AiStreamRequest extends AiBaseRequest {
  // info 会话 ID（AiStreamManager 路径中的 topicId）
  chatId: string;
  // info 触发类型
  trigger: ChatTrigger;
  // info 消息 ID
  messageId?: string;
  // info 消息列表
  messages?: UIMessage[];
  // info 运行时上下文（agent-session 场景）
  runtime?: { kind: 'agent-session'; sessionId: string; turnId: string };
}

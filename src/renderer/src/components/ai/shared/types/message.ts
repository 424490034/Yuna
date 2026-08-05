// info YuanUIMessage 核心消息类型 — 基于 ai SDK UIMessage 泛型
// info 交叉类型保留 content/createdAt/updatedAt 扩展字段与 parts 窄化访问
// info 自定义 part 通过 YuanDataPartTypes 注册，消息级可直接赋值给 UIMessage（零断言）

import type { UIMessage, UITools, InferUIMessageChunk } from 'ai';
import type { YuanMessagePart, YuanDataPartTypes } from './parts';

// info 消息状态枚举
export type MessageStatus = 'pending' | 'success' | 'error' | 'paused';

// info 消息角色
export type MessageRole = 'user' | 'assistant' | 'system';

// info 消息统计信息
export interface MessageStats {
  // info 输入 token 数
  inputTokens: number;
  // info 输出 token 数
  outputTokens: number;
  // info 缓存命中 token 数
  cacheTokens?: number;
  // info reasoning token 数
  reasoningTokens?: number;
  // info 总耗时（ms）
  durationMs?: number;
  // info 首 token 时间（ms）
  ttftMs?: number;
  // info 估算成本（美元）
  estimatedCost?: number;
  // info 工具调用次数
  toolCallCount?: number;
}

// info 模型快照（记录消息生成时的模型配置）
export interface ModelSnapshot {
  // info 模型名称
  modelId: string;
  // info Provider 标识
  providerId?: string;
  // info 温度参数
  temperature?: number;
  // info 最大 token 数
  maxTokens?: number;
  // info topP 参数
  topP?: number;
}

// info 消息元数据 — 承载消息的运行时/持久化字段
export interface YuanUIMessageMetadata {
  // info 父消息 ID（分支场景）
  parentId?: string | null;
  // info 兄弟组 ID（同一轮多回复）
  siblingsGroupId?: number;
  // info 是否活跃分支（默认 true，非活跃分支在流图中不显示）
  isActiveBranch?: boolean;
  // info 模型 ID
  modelId?: string;
  // info @提及的模型 ID 列表（用户消息）
  mentionedModels?: string[];
  // info 模型快照
  modelSnapshot?: ModelSnapshot;
  // info 消息状态
  status?: MessageStatus;
  // info 追踪 ID（用于日志关联）
  traceId?: string | null;
  // info 创建时间 ISO 字符串
  createdAt?: string;
  // info 更新时间 ISO 字符串
  updatedAt?: string;
  // info 总 token 数
  totalTokens?: number;
  // info 输入 token 数
  promptTokens?: number;
  // info 输出 token 数
  completionTokens?: number;
  // info 统计信息
  stats?: MessageStats;
}

// info 通用泛型 UIMessage — 交叉类型：继承 UIMessage 全字段 + 保留项目扩展
export type YuanUIMessage = UIMessage<YuanUIMessageMetadata, YuanDataPartTypes, UITools> & {
  // info 消息 parts 数组 — 窄化为 YuanMessagePart（含 id/timestamp 可选访问）
  parts: YuanMessagePart[];
  // info 消息文本内容（兼容旧接口，与 parts 同步）
  content: string;
  // info 创建时间戳
  createdAt: number;
  // info 更新时间戳
  updatedAt: number;
};

// info 流式块类型 — 从 YuanUIMessage 推导
export type YuanUIMessageChunk = InferUIMessageChunk<YuanUIMessage>;

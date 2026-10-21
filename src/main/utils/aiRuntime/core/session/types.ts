import type { TokenUsage } from '../../../aiHelper/ai/feature/types';
import type { ModelMessage } from 'ai';

// info 会话元数据
export interface SessionMeta {
  // info 会话 ID
  id: string;
  // info 会话标题（首次用户消息截取 / AI 摘要生成 / 手动重命名）
  title: string;
  // info 创建时间
  createdAt: number;
  // info 最后活跃时间
  lastActiveAt: number;
  // info 消息数量
  messageCount: number;
  // info 标题是否被手动编辑过（true 时跳过所有自动命名，防止覆盖用户命名）
  isNameManuallyEdited: boolean;
}

// info 会话存储
export interface Session {
  // info 会话元数据
  meta: SessionMeta;
  // info 消息历史
  messages: ModelMessage[];
}

// info Topic 生命周期状态
export type TopicStatus = 'active' | 'archived' | 'deleted';

// info Topic 权限控制
export interface TopicPermissions {
  // info 是否可查看
  canView: boolean;
  // info 是否可编辑
  canEdit: boolean;
  // info 是否可删除
  canDelete: boolean;
  // info 是否可导出
  canExport: boolean;
}

// info 会话 Topic（持久化单位）
// info featureType 等价 workspaceId 的角色
export interface Topic {
  // info 唯一标识（UUID）
  id: string;
  // info 关联的 assistantId（默认 'default'）
  assistantId: string;
  // info Feature 类型（edge/wallpaper/desktop/system）
  featureType: string;
  // info 会话标题
  title?: string;
  // info 标题是否被手动编辑过（true 时跳过所有自动命名，防止覆盖用户命名）
  isNameManuallyEdited?: boolean;
  // info Topic 状态
  status: TopicStatus;
  // info 权限控制
  permissions: TopicPermissions;
  // info 创建时间戳
  createdAt: number;
  // info 最后更新时间戳
  updatedAt: number;
  // info 排序键（按最后活跃时间）
  orderKey: string;
}

// info 消息生命周期状态
export type MessageStatus = 'pending' | 'complete' | 'error' | 'aborted';

// info 消息附件类型（支持图片/文件上传到 AI）
export interface MessageFilePart {
  // info 附件类型
  type: 'file';
  // info 文件 URL 或本地路径
  url: string;
  // info MIME 类型
  mimeType: string;
  // info 文件名
  fileName?: string;
}

// info 持久化消息 part 联合类型 — 主进程本地定义，与渲染端 YuanMessagePart 结构兼容
// info 覆盖 8 种 part 类型：text/reasoning/tool-call/tool-result/error/file/citation/subagent
// info 额外覆盖 data-translation（消除类型逃逸）
// info 注意：禁止从渲染端 import 类型（跨进程依赖），此类型为主进程权威源
export type PersistentMessagePart =
  // info 文本块
  | { type: 'text'; text: string }
  // info 推理/思考块
  | { type: 'reasoning'; text: string; collapsed?: boolean; duration?: number }
  // info 工具调用块
  | {
      type: 'tool-call';
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
      approvalState?: 'approval-requested' | 'approval-responded';
      approvalId?: string;
    }
  // info 工具结果块
  | {
      type: 'tool-result';
      toolCallId: string;
      toolName: string;
      result: string;
      isError?: boolean;
    }
  // info 错误块
  | { type: 'error'; message: string; code?: string; retryable?: boolean; statusCode?: number }
  // info 文件块（向后兼容 MessageFilePart）
  | MessageFilePart
  // info 引用/来源块
  | { type: 'citation'; title: string; url?: string; content?: string }
  // info 子智能体输出块
  | {
      type: 'subagent';
      agentId: string;
      agentName: string;
      task: string;
      status: 'running' | 'completed' | 'failed';
      parts: Record<string, unknown>[];
      error?: string;
    }
  // info 数据翻译块
  | {
      type: 'data-translation';
      sourceText: string;
      translatedText: string;
      targetLanguage: string;
      sourceLanguage?: string;
    };

// info 消息内容部分（向后兼容别名，等同于 PersistentMessagePart）
export type MessagePart = PersistentMessagePart;

// info 持久化消息
export interface PersistentMessage {
  // info 唯一标识
  id: string;
  // info 所属 Topic ID
  topicId: string;
  // info 父消息 ID（预留，消息树分支）
  parentId?: string;
  // info 兄弟分组 ID（预留，多模型并行）
  siblingsGroupId?: string;
  // info 是否活跃分支（默认 true，非活跃分支在流图中不显示）
  isActiveBranch?: number;
  // info 角色
  role: 'user' | 'assistant' | 'system' | 'tool';
  // info 消息内容（文本）
  content: string;
  // info 消息附件（图片/文件）
  parts?: PersistentMessagePart[];
  // info 消息状态
  status: MessageStatus;
  // info 模型 ID（生成此消息的模型标识，用于流图节点标签显示）
  modelId?: string;
  // info 消息 schema 版本（用于迁移：旧消息无此字段 → 生成单一 TextPart）
  schemaVersion?: number;
  // info 创建时间戳
  createdAt: number;
  // info Token 用量统计
  tokenUsage?: TokenUsage;
  // info 首 Token 时间戳
  firstTokenAt?: number;
  // info 完成时间戳
  completedAt?: number;
  // info 被压缩覆盖的时间戳（非空表示该行已被压缩摘要取代）
  // info 打标不删行：显示层仍可回看原文，模型上下文口径按此过滤
  compactedAt?: number;
}

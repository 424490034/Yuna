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
// info featureType 等价 cherry-studio workspaceId 的角色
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

// info 消息内容部分（文本或文件）
export type MessagePart =
  | { type: 'text'; text: string }
  | MessageFilePart;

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
  // info 角色
  role: 'user' | 'assistant' | 'system' | 'tool';
  // info 消息内容（文本）
  content: string;
  // info 消息附件（图片/文件）
  parts?: MessagePart[];
  // info 消息状态
  status: MessageStatus;
  // info 创建时间戳
  createdAt: number;
  // info Token 用量统计
  tokenUsage?: TokenUsage;
  // info 首 Token 时间戳
  firstTokenAt?: number;
  // info 完成时间戳
  completedAt?: number;
}

/**
 * 群聊消息类型定义
 * 包含消息实体、内容块、发送者类型、流式状态等
 */
import { Color } from '../../../../../styles/Color';

/* 消息发送者类型 */
export enum GroupMessageSenderType {
  /* 用户消息 */
  User = 'user',
  /* Agent消息 */
  Agent = 'agent',
  /* 系统消息 */
  System = 'system',
  /* 工具结果 */
  ToolResult = 'tool_result',
}

/* 消息状态 */
export enum GroupMessageStatus {
  /* 发送中 */
  Sending = 'sending',
  /* 已发送 */
  Sent = 'sent',
  /* 流式响应中 */
  Streaming = 'streaming',
  /* 响应完成 */
  Completed = 'completed',
  /* 发送失败 */
  Failed = 'failed',
}

/* 消息内容块类型 */
export enum GroupContentBlockType {
  /* 文本 */
  Text = 'text',
  /* 代码块 */
  Code = 'code',
  /* 思考过程 */
  Thinking = 'thinking',
  /* 工具调用 */
  ToolUse = 'tool_use',
  /* 工具结果 */
  ToolResult = 'tool_result',
  /* 图片 */
  Image = 'image',
  /* 任务卡片 */
  TaskCard = 'task_card',
  /* 子任务进度 */
  SubTaskProgress = 'subtask_progress',
}

/* 任务卡片数据 */
export interface TaskCardData {
  /* 任务ID */
  taskId: string;
  /* 任务标题 */
  title: string;
  /* 任务状态 */
  status: string;
  /* 任务进度 */
  progress: number;
}

/* 子任务进度数据 */
export interface SubTaskProgressData {
  /* 子任务ID */
  subTaskId: string;
  /* 子任务标题 */
  title: string;
  /* 子任务状态 */
  status: string;
  /* 执行Agent名称 */
  agentName: string;
}

/* 消息内容块 */
export interface GroupContentBlock {
  /* 内容块类型 */
  type: GroupContentBlockType;
  /* 文本内容 */
  text: string | null;
  /* 代码语言 */
  language: string | null;
  /* 思考内容 */
  thinking: string | null;
  /* 工具名称 */
  toolName: string | null;
  /* 工具调用ID */
  toolCallId: string | null;
  /* 工具输入 */
  toolInput: unknown | null;
  /* 工具输出 */
  toolOutput: string | null;
  /* 图片URL */
  imageUrl: string | null;
  /* 任务卡片数据 */
  taskData: TaskCardData | null;
  /* 子任务进度数据 */
  subTaskData: SubTaskProgressData | null;
}

/* 群聊消息实体 */
export interface GroupMessage {
  /* 消息唯一ID */
  id: string;
  /* 房间ID */
  roomId: string;
  /* 发送者类型 */
  senderType: GroupMessageSenderType;
  /* 发送者ID */
  senderId: string;
  /* 发送者名称 */
  senderName: string;
  /* 发送者头像 */
  senderAvatar: string | null;
  /* 角色ID */
  roleId: string | null;
  /* 消息状态 */
  status: GroupMessageStatus;
  /* 消息内容块列表 */
  content: GroupContentBlock[];
  /* 关联任务ID */
  relatedTaskId: string | null;
  /* 回复消息ID */
  replyToId: string | null;
  /* 创建时间 */
  createdAt: number;
  /* 运行ID（流式响应关联） */
  runId: string | null;
}

/* 活跃工具信息 */
export interface ActiveToolInfo {
  /* 工具调用ID */
  id: string;
  /* 工具名称 */
  name: string;
  /* 工具状态 */
  status: 'running' | 'completed' | 'error';
  /* 工具摘要 */
  summary: string | null;
}

/* 流式响应状态 */
export interface StreamingState {
  /* 是否正在流式响应 */
  isStreaming: boolean;
  /* 流式消息ID */
  streamingMessageId: string | null;
  /* 文本缓冲区 */
  textBuffer: string;
  /* 思考缓冲区 */
  thinkingBuffer: string;
  /* 活跃工具列表 */
  activeTools: ActiveToolInfo[];
  /* Agent ID */
  agentId: string | null;
}

/* 发送消息参数 */
export interface SendGroupMessageParams {
  /* 房间ID */
  roomId: string;
  /* 消息文本 */
  text: string;
  /* 回复消息ID */
  replyToId: string | null;
  /* 提及的角色ID列表 */
  mentionRoleIds?: string[];
}

/* 消息历史查询参数 */
export interface MessageHistoryParams {
  /* 房间ID */
  roomId: string;
  /* 游标（最后一条消息ID） */
  cursor: string | null;
  /* 每页数量 */
  limit: number;
}

/* 消息搜索参数 */
export interface MessageSearchParams {
  /* 房间ID */
  roomId: string;
  /* 搜索关键词 */
  keyword: string;
  /* 返回数量限制 */
  limit: number;
}

/* 消息历史响应 */
export interface MessageHistoryResponse {
  /* 消息列表 */
  messages: GroupMessage[];
  /* 是否有更多 */
  hasMore: boolean;
}

/* 消息API响应泛型 */
export interface MessageApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}

/* 发送者类型配置 */
export const SENDER_TYPE_CONFIG: Record<
  string,
  { label: string; color: string; bgColor: string }
> = {
  [GroupMessageSenderType.User]: {
    label: '你',
    color: Color.Primary,
    bgColor: Color.PrimaryLight,
  },
  [GroupMessageSenderType.Agent]: {
    label: 'Agent',
    color: Color.GreenOne,
    bgColor: `${Color.GreenOne}1a`,
  },
  [GroupMessageSenderType.System]: {
    label: '系统',
    color: Color.Warning,
    bgColor: `${Color.Warning}1a`,
  },
  [GroupMessageSenderType.ToolResult]: {
    label: '工具',
    color: Color.TextSecondary,
    bgColor: `${Color.TextSecondary}1a`,
  },
};

/* 消息状态配置 */
export const MESSAGE_STATUS_CONFIG: Record<
  string,
  { label: string; color: string }
> = {
  [GroupMessageStatus.Sending]: { label: '发送中', color: Color.TextDesc },
  [GroupMessageStatus.Sent]: { label: '已发送', color: Color.Primary },
  [GroupMessageStatus.Streaming]: { label: '响应中', color: Color.GreenOne },
  [GroupMessageStatus.Completed]: { label: '已完成', color: Color.TextPrimary },
  [GroupMessageStatus.Failed]: { label: '失败', color: Color.Error },
};

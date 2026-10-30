// info 中性 AI 面板基础类型 — 供长期入口复用（ChatElement 类型见 ./types/chatElement）
import type { ChatElementContext } from './types/chatElement';

// info 重新导出聊天元素上下文类型（保持 Edge 等入口的既有导入语义）
export type {
  ChatElementSemanticAttributes,
  ChatElementSemanticStates,
  ChatElementRelationSummary,
  ChatElementRelations,
  ChatElementSemanticContext,
  ChatElementPageHeading,
  ChatElementPageContext,
  ChatElementIntentCategory,
  ChatElementIntent,
  ChatElementActionKind,
  ChatElementPossibleAction,
  ChatElementContext,
} from './types/chatElement';

// info 消息角色
export type MessageRole = 'user' | 'assistant' | 'system';

// info 聊天消息
export interface ChatMessage {
  // info 消息唯一 ID
  id: string;
  // info 消息角色
  role: MessageRole;
  // info 消息内容
  content: string;
  // info 消息时间戳
  timestamp: number;
  // info 关联的工具调用记录
  toolCalls?: ToolCallRecord[];
  // info 思考/推理内容
  thinking?: string;
}

// info 聊天发送选项
export interface ChatSendOptions {
  // info 选中元素上下文
  elementContext?: ChatElementContext;
  // info Skills 过滤列表（Edge 面板）
  skillFilter?: string[];
  // info 当前标签页 URL（Edge 面板上下文）
  tabUrl?: string;
}

// info 工具调用记录
export interface ToolCallRecord {
  // info 工具名称
  toolName: string;
  // info 调用参数
  args: Record<string, unknown>;
  // info 返回结果
  result?: unknown;
  // info 执行状态
  status: ToolCallStatus;
  // info 错误信息
  errorMessage?: string;
}

// info 工具调用状态
export type ToolCallStatus = 'pending' | 'running' | 'done' | 'error';

// info Skill 信息
export interface SkillInfo {
  // info Skill 唯一标识
  slug: string;
  // info Skill 显示名称
  name: string;
  // info Skill 描述
  description: string;
  // info 是否启用
  enabled: boolean;
}

// info 会话元数据
export interface SessionMeta {
  // info 会话 ID
  id: string;
  // info 会话名称
  name: string;
  // info 最后一条消息摘要
  lastMessage?: string;
  // info 最后活跃时间戳
  lastActiveAt: number;
  // info 消息数量
  messageCount: number;
}

// info Feature 标识（与 UnifiedAiChatPanel/index.tsx 保持一致）
export type FeatureType = 'terminal' | 'edge' | 'desktop' | 'wallpaper' | 'app';

// info AI 面板通用 Props
export interface FeatureAiPanelProps {
  // info Feature 标识
  feature: FeatureType;
  // info 对话 API 端点
  chatEndpoint: string;
  // info Skills API 端点
  skillsEndpoint?: string;
  // info 会话 API 前缀
  sessionsApiPrefix?: string;
  // info Feature 特有上下文
  context?: Record<string, unknown>;
  // info 面板标题
  title?: string;
  // info 面板默认宽度
  defaultWidth?: number;
  // info 自定义 Skill 渲染
  renderSkillCard?: (skill: SkillInfo) => React.ReactNode;
  // info 自定义上下文渲染
  renderContext?: (context: Record<string, unknown>) => React.ReactNode;
}

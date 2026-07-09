/**
 * 渲染进程扩展类型定义
 * 定义扩展系统的核心接口和钩子类型
 */

/* Chat 消息发送前的上下文信息 */
export interface ChatBeforeSendContext {
  /* 消息文本内容 */
  text: string;
  /* 附件列表 */
  attachments?: unknown[];
  /* 目标 Agent ID */
  targetAgentId?: string | null;
  /* 选中的技能列表 */
  skills?: string[];
}

/* Chat 消息发送拦截结果 */
export interface ChatBeforeSendResult {
  /* 是否允许发送 */
  ok: boolean;
  /* 拒绝原因（ok=false 时展示给用户） */
  message?: string;
}

/* Chat 扩展能力 */
export interface ChatExtension {
  /* 消息发送前的拦截钩子列表 */
  beforeSend?: Array<
    (context: ChatBeforeSendContext) => ChatBeforeSendResult | Promise<ChatBeforeSendResult>
  >;
}

/* 渲染进程扩展接口 */
export interface RendererExtension {
  /* 扩展唯一标识 */
  id: string;
  /* Chat 相关能力 */
  chat?: ChatExtension;
  /* 扩展初始化（可选） */
  setup?: () => void | Promise<void>;
  /* 扩展清理（可选） */
  teardown?: () => void;
}

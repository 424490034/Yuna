// info AgentManager 聊天视图类型：会话初始化阶段与聊天数据源契约
import type { YunaPanelChatSource } from '../../../yunaPanel/types';

// info 会话初始化阶段（解析中 / 就绪 / 失败）
export type AgentSessionPhase = 'loading' | 'ready' | 'error';

// info 会话初始化结果
export interface AgentSessionInitResult {
  // info 按 agentId 解析出的确定性会话 ID（未就绪时为空）
  sessionId: string | null;
  // info 当前初始化阶段
  phase: AgentSessionPhase;
  // info 失败后重新解析
  retry: () => void;
}

// info 聊天数据源组装参数
export interface AgentChatSourceParams {
  // info 当前 Agent 会话 ID（未就绪时为空）
  sessionId: string | null;
  // info Agent ID
  agentId: string;
  // info Agent 类型
  agentType: string;
}

// info 聊天数据源组装结果
export interface AgentChatSourceResult {
  // info 传给 yuna 面板的真实对话数据源
  source: YunaPanelChatSource;
  // info 历史消息是否仍在加载
  historyLoading: boolean;
  // info 重试最近一轮用户消息（错误条动作）
  retryLastTurn: () => void;
}

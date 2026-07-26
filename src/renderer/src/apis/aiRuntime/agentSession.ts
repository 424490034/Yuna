// info Agent Session 前端 API hooks
// info 封装 AgentSessionRuntimeService 的 nodeServer 路由调用
// info 对应主进程 agentSession.ts / agentSessionTurn.ts 的 7 个路由
// info 类型定义与主进程保持结构一致，避免跨进程运行时依赖

import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

// info ============ 请求/响应类型定义 ============

// info 轮次终端状态（与主进程 AgentSessionRuntimeTerminalStatus 一致）
export type AgentSessionTerminalStatus = 'success' | 'paused' | 'error';

// info 仅需 sessionId 的请求体（prewarm / closeWarm / closeSession 共用）
export interface AgentSessionIdRequest {
  // info 会话 ID
  sessionId: string;
}

// info 通用成功响应体
export interface AgentSessionSuccessResponse {
  // info 是否成功
  success: boolean;
}

// info beginTurn 请求体
export interface AgentSessionBeginTurnRequest {
  // info 会话 ID
  sessionId: string;
  // info 主题 ID
  topicId: string;
  // info Agent ID
  agentId: string;
  // info Agent 类型
  agentType: string;
  // info 用户消息内容
  userMessage: string;
  // info 是否静默模式（可选）
  headless?: boolean;
}

// info beginTurn 响应体
export interface AgentSessionBeginTurnResponse {
  // info 是否成功
  success: boolean;
  // info 轮次 ID（成功时返回）
  turnId?: string;
}

// info enqueueUserMessage 请求体
export interface AgentSessionEnqueueUserMessageRequest {
  // info 会话 ID
  sessionId: string;
  // info 用户消息内容
  message: string;
}

// info dispatchApproval 请求体
export interface AgentSessionDispatchApprovalRequest {
  // info 审批 ID
  approvalId: string;
  // info 是否批准
  approved: boolean;
  // info 拒绝原因（可选）
  reason?: string;
  // info 更新后的工具输入（可选）
  updatedInput?: Record<string, unknown>;
}

// info markTurnTerminal 请求体
export interface AgentSessionMarkTurnTerminalRequest {
  // info 会话 ID
  sessionId: string;
  // info 终端状态
  status: AgentSessionTerminalStatus;
}

// info ============ Hooks ============

// info 预热会话连接（会话打开时调用，减少首次消息等待时间）
export const useAgentSessionPrewarm = () =>
  useRequest<{ data: AgentSessionSuccessResponse }, AgentSessionIdRequest>(
    {
      url: NodeIPCServerUrl.AIAgentSessionPrewarm,
      method: 'post',
    },
    { manual: true },
  );

// info 关闭预热连接（会话关闭时调用，释放空闲连接）
export const useAgentSessionCloseWarm = () =>
  useRequest<{ data: AgentSessionSuccessResponse }, AgentSessionIdRequest>(
    {
      url: NodeIPCServerUrl.AIAgentSessionCloseWarm,
      method: 'post',
    },
    { manual: true },
  );

// info @deprecated 统一流式架构下改用 AIStreamOpen，当前无生产调用方
// info 开始新轮次（渲染进程发起对话，返回 turnId 供流式通道建立使用）
export const useAgentSessionBeginTurn = () =>
  useRequest<
    { data: AgentSessionBeginTurnResponse },
    AgentSessionBeginTurnRequest
  >(
    {
      url: NodeIPCServerUrl.AIAgentSessionBeginTurn,
      method: 'post',
    },
    { manual: true },
  );

// info @deprecated 统一流式架构下改用 AIStreamOpen，当前无生产调用方
// info 中途插入用户消息（steer，活跃轮次中注入用户追加消息）
export const useAgentSessionEnqueueUserMessage = () =>
  useRequest<
    { data: AgentSessionSuccessResponse },
    AgentSessionEnqueueUserMessageRequest
  >(
    {
      url: NodeIPCServerUrl.AIAgentSessionEnqueueUserMessage,
      method: 'post',
    },
    { manual: true },
  );

// info 派发工具审批决策（用户批准/拒绝后回传，解除 driver 的 canUseTool 等待）
export const useAgentSessionDispatchApproval = () =>
  useRequest<
    { data: AgentSessionSuccessResponse },
    AgentSessionDispatchApprovalRequest
  >(
    {
      url: NodeIPCServerUrl.AIAgentSessionDispatchApproval,
      method: 'post',
    },
    { manual: true },
  );

// info @deprecated 统一流式架构下改用 AIStreamOpen，当前无生产调用方
// info 标记轮次为终端状态（取消对话或检测到错误时调用）
export const useAgentSessionMarkTurnTerminal = () =>
  useRequest<
    { data: AgentSessionSuccessResponse },
    AgentSessionMarkTurnTerminalRequest
  >(
    {
      url: NodeIPCServerUrl.AIAgentSessionMarkTurnTerminal,
      method: 'post',
    },
    { manual: true },
  );

// info 关闭会话（强制释放运行时连接、清理 SteerHolder、中止工具审批）
export const useAgentSessionCloseSession = () =>
  useRequest<{ data: AgentSessionSuccessResponse }, AgentSessionIdRequest>(
    {
      url: NodeIPCServerUrl.AIAgentSessionCloseSession,
      method: 'post',
    },
    { manual: true },
  );


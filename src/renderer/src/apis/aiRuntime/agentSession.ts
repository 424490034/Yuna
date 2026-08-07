// info Agent Session 前端 API hooks
// info 封装 AgentSession 运行时端点（prewarm/close-warm/begin-turn/enqueue-user-message/close-session）
// info 遵循项目 API 约定：useRequest + NodeIPCServerUrl（HTTP POST）

import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info Agent Session 预加载响应
export interface AgentSessionPrewarmResponse {
  // info 会话唯一标识
  sessionId: string;
}

// info Agent Session 关闭响应
export interface AgentSessionCloseResponse {
  // info 是否成功
  ok: boolean;
}

// info Agent Session 解析会话 ID 请求
export interface AgentSessionResolveRequest {
  // info Agent ID
  agentId: string;
  // info 工作区路径
  workspacePath?: string;
}

// info Agent Session 解析会话 ID 响应
export interface AgentSessionResolveResponse {
  // info 确定性会话 ID（按 agentId:workspacePath 生成）
  sessionId: string;
}

// info Agent Session 发送消息请求
export interface AgentSessionSendMessageRequest {
  // info 会话唯一标识
  sessionId: string;
  // info 用户消息文本
  message: string;
  // info 附件列表（类型/URL/名称）
  attachments?: Array<{ type: string; url: string; name: string }>;
  // info 本消息启用的技能白名单（skill 名列表，注入 Claude Code SDK）
  skills?: string[];
  // info 参考项目路径(cwd,来自 $ workspace token,限制 Claude Code 执行范围)
  cwd?: string;
}

// info Agent Session 发送消息响应
export interface AgentSessionSendMessageResponse {
  // info 消息 ID
  messageId: string;
  // info 会话 ID
  sessionId: string;
  // info 消息状态
  status: string;
}

// info 预加载 Agent Session（自动拉取，会话打开时建立运行时连接）
export const useAgentSessionPrewarm = () =>
  useRequest<
    { data: AgentSessionPrewarmResponse },
    { sessionId: string }
  >({
    url: NodeIPCServerUrl.AIAgentSessionPrewarm,
    method: 'post',
  });

// info 关闭 Agent Session 预热连接（手动触发）
export const useAgentSessionCloseWarm = () =>
  useRequest<{ data: { ok: boolean } }, { sessionId: string }>(
    {
      url: NodeIPCServerUrl.AIAgentSessionCloseWarm,
      method: 'post',
    },
    { manual: true },
  );

// info 开始一轮 Agent 会话（手动触发，返回 turnId）
export const useAgentSessionBeginTurn = () =>
  useRequest<{ data: { turnId: string } }, { sessionId: string }>(
    {
      url: NodeIPCServerUrl.AIAgentSessionBeginTurn,
      method: 'post',
    },
    { manual: true },
  );

// info 发送 Agent 会话消息（手动触发，enqueue-user-message）
export const useAgentSessionSendMessage = () =>
  useRequest<
    { data: AgentSessionSendMessageResponse },
    AgentSessionSendMessageRequest
  >(
    {
      url: NodeIPCServerUrl.AIAgentSessionEnqueueUserMessage,
      method: 'post',
    },
    { manual: true },
  );

// info 关闭 Agent 会话（手动触发）
export const useAgentSessionCloseSession = () =>
  useRequest<{ data: AgentSessionCloseResponse }, { sessionId: string }>(
    {
      url: NodeIPCServerUrl.AIAgentSessionCloseSession,
      method: 'post',
    },
    { manual: true },
  );

// info 解析 Agent 会话 ID（手动触发，按 agentId + workspacePath 生成确定性 sessionId）
export const useAgentSessionResolve = () =>
  useRequest<{ data: AgentSessionResolveResponse }, AgentSessionResolveRequest>(
    {
      url: NodeIPCServerUrl.AIAgentSessionResolve,
      method: 'post',
    },
    { manual: true },
  );

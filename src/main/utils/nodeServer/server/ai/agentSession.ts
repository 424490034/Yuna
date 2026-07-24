// info Agent Session 预热 IPC 处理器
// info 提供渲染进程预热/关闭 agent session 连接的接口
// info 对应 cherry-studio 的 ai.prewarm_agent_session / ai.close_agent_session_warm IPC

import type { LogicFuncProps } from '../../router';
import { getAgentSessionRuntimeService } from '../../../aiRuntime/agentSession/AgentSessionRuntimeService';
import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info 请求体
export interface AgentSessionWarmRequestBody {
  sessionId: string;
}

// info 响应体
export interface AgentSessionWarmResponse {
  success: boolean;
}

// info 预连接 agent session（预热连接）
// info 在会话打开时提前创建运行时连接，减少首次消息等待时间
export async function prewarmAgentSession(
  requestData: LogicFuncProps<AgentSessionWarmResponse, AgentSessionWarmRequestBody>,
) {
  const { sessionId } = requestData.requestBody.body;

  if (!sessionId) {
    return { data: { success: false } };
  }

  try {
    const service = getAgentSessionRuntimeService();
    await service.primeConnection(sessionId);
    logger.info('[AgentSessionWarmIPC] 预热连接成功', { sessionId });
    return { data: { success: true } };
  } catch (error) {
    logger.warn('[AgentSessionWarmIPC] 预热连接失败', { sessionId, error });
    return { data: { success: false } };
  }
}

// info 关闭 agent session 预热连接
// info 在会话关闭时释放运行时连接
export async function closeAgentSessionWarm(
  requestData: LogicFuncProps<AgentSessionWarmResponse, AgentSessionWarmRequestBody>,
) {
  const { sessionId } = requestData.requestBody.body;

  if (!sessionId) {
    return { data: { success: false } };
  }

  try {
    const service = getAgentSessionRuntimeService();
    service.releaseIdleConnection(sessionId);
    logger.info('[AgentSessionWarmIPC] 关闭预热连接成功', { sessionId });
    return { data: { success: true } };
  } catch (error) {
    logger.warn('[AgentSessionWarmIPC] 关闭预热连接失败', { sessionId, error });
    return { data: { success: false } };
  }
}
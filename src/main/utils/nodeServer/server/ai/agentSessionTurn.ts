// info Agent Session 轮次管理 IPC 处理器
// info 提供渲染进程开始轮次/插入消息/审批决策/结束轮次/关闭会话的接口
// info 补齐 AgentSessionRuntimeService 的 nodeServer 路由入口

import type { LogicFuncProps } from '../../router';
import {
  getAgentSessionRuntimeService,
  type AgentSessionRuntimeTerminalStatus,
} from '../../../aiRuntime/agentSession/AgentSessionRuntimeService';
import { generateSessionId } from '../../../aiRuntime/agentSession/startAgentSessionRun';
import { toolApprovalRegistry } from '../../../aiRuntime/runtimes/claudeCode/ToolApprovalRegistry';
import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info ============ 请求/响应类型定义 ============

// info beginTurn 请求体
export interface AgentSessionBeginTurnRequestBody {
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
export interface AgentSessionEnqueueUserMessageRequestBody {
  // info 会话 ID
  sessionId: string;
  // info 用户消息内容
  message: string;
  // info 技能白名单（skill 名列表，透传至运行时注入 Claude Code SDK）
  skills?: string[];
  // info 参考项目路径(cwd,来自 $ workspace token,限制 Claude Code 执行范围)
  cwd?: string;
}

// info enqueueUserMessage 响应体
export interface AgentSessionEnqueueUserMessageResponse {
  // info 是否成功
  success: boolean;
}

// info dispatchApproval 请求体
export interface AgentSessionDispatchApprovalRequestBody {
  // info 审批 ID
  approvalId: string;
  // info 是否批准
  approved: boolean;
  // info 拒绝原因（可选）
  reason?: string;
  // info 更新后的工具输入（可选）
  updatedInput?: Record<string, unknown>;
}

// info dispatchApproval 响应体
export interface AgentSessionDispatchApprovalResponse {
  // info 是否成功派发
  success: boolean;
}

// info markTurnTerminal 请求体
export interface AgentSessionMarkTurnTerminalRequestBody {
  // info 会话 ID
  sessionId: string;
  // info 终端状态：success / paused / error
  status: AgentSessionRuntimeTerminalStatus;
}

// info markTurnTerminal 响应体
export interface AgentSessionMarkTurnTerminalResponse {
  // info 是否成功
  success: boolean;
}

// info closeSession 请求体
export interface AgentSessionCloseSessionRequestBody {
  // info 会话 ID
  sessionId: string;
}

// info closeSession 响应体
export interface AgentSessionCloseSessionResponse {
  // info 是否成功
  success: boolean;
}

// info ============ Handler 实现 ============

// info 开始新的轮次
// info 渲染进程通过此接口发起对话，返回 turnId 供流式通道建立时使用
// info 流式数据通过 Wave 2 的专用流式通道推送，本接口仅返回同步状态
export async function beginAgentSessionTurn(
  requestData: LogicFuncProps<
    AgentSessionBeginTurnResponse,
    AgentSessionBeginTurnRequestBody
  >,
) {
  const { sessionId, topicId, agentId, agentType, userMessage, headless } =
    requestData.requestBody.body;

  // info 参数校验
  if (!sessionId || !topicId || !agentId || !agentType || !userMessage) {
    logger.warn('[AgentSessionTurnIPC] beginTurn 参数缺失', {
      sessionId,
      topicId,
      agentId,
      agentType,
      userMessageLength: userMessage?.length ?? 0,
    });
    return { data: { success: false } };
  }

  try {
    const service = getAgentSessionRuntimeService();
    const result = service.beginTurn({
      sessionId,
      topicId,
      agentId,
      agentType,
      userMessage,
      headless,
    });

    logger.info('[AgentSessionTurnIPC] beginTurn 成功', {
      sessionId,
      turnId: result.turnId,
    });

    return { data: { success: true, turnId: result.turnId } };
  } catch (error) {
    logger.warn('[AgentSessionTurnIPC] beginTurn 失败', {
      sessionId,
      error,
    });
    return { data: { success: false } };
  }
}

// info 中途插入用户消息（steer）
// info 在活跃轮次中通过 connection.redirect 注入 steer 消息
// info 无活跃轮次时回退到 pendingTurns 队列
export async function enqueueAgentSessionUserMessage(
  requestData: LogicFuncProps<
    AgentSessionEnqueueUserMessageResponse,
    AgentSessionEnqueueUserMessageRequestBody
  >,
) {
  const { sessionId, message, skills, cwd } = requestData.requestBody.body;

  // info 参数校验
  if (!sessionId || !message) {
    logger.warn('[AgentSessionTurnIPC] enqueueUserMessage 参数缺失', {
      sessionId,
      messageLength: message?.length ?? 0,
    });
    return { data: { success: false } };
  }

  try {
    const service = getAgentSessionRuntimeService();
    service.enqueueUserMessage(sessionId, message, skills, cwd);

    logger.info('[AgentSessionTurnIPC] enqueueUserMessage 成功', {
      sessionId,
      messageLength: message.length,
    });

    return { data: { success: true } };
  } catch (error) {
    logger.warn('[AgentSessionTurnIPC] enqueueUserMessage 失败', {
      sessionId,
      error,
    });
    return { data: { success: false } };
  }
}

// info 派发工具审批决策
// info 渲染进程在用户点击批准/拒绝后通过此接口回传决策
// info 调用 toolApprovalRegistry.dispatch 解除 driver 的 canUseTool 等待
export async function dispatchAgentSessionApproval(
  requestData: LogicFuncProps<
    AgentSessionDispatchApprovalResponse,
    AgentSessionDispatchApprovalRequestBody
  >,
) {
  const { approvalId, approved, reason, updatedInput } =
    requestData.requestBody.body;

  // info 参数校验
  if (!approvalId) {
    logger.warn('[AgentSessionTurnIPC] dispatchApproval 参数缺失: approvalId');
    return { data: { success: false } };
  }

  try {
    // info 调用 registry 派发决策，返回 false 表示 approvalId 未知（已派发/会话过期）
    const dispatched = toolApprovalRegistry.dispatch(approvalId, {
      approved,
      reason,
      updatedInput,
    });

    if (!dispatched) {
      logger.warn('[AgentSessionTurnIPC] dispatchApproval approvalId 未知', {
        approvalId,
      });
      return { data: { success: false } };
    }

    logger.info('[AgentSessionTurnIPC] dispatchApproval 成功', {
      approvalId,
      approved,
    });

    return { data: { success: true } };
  } catch (error) {
    logger.warn('[AgentSessionTurnIPC] dispatchApproval 失败', {
      approvalId,
      error,
    });
    return { data: { success: false } };
  }
}

// info 标记轮次为终端状态
// info 渲染进程在取消对话或检测到错误时调用此接口
export async function markAgentSessionTurnTerminal(
  requestData: LogicFuncProps<
    AgentSessionMarkTurnTerminalResponse,
    AgentSessionMarkTurnTerminalRequestBody
  >,
) {
  const { sessionId, status } = requestData.requestBody.body;

  // info 参数校验
  if (!sessionId || !status) {
    logger.warn('[AgentSessionTurnIPC] markTurnTerminal 参数缺失', {
      sessionId,
      status,
    });
    return { data: { success: false } };
  }

  // info 状态值校验
  const validStatuses: AgentSessionRuntimeTerminalStatus[] = [
    'success',
    'paused',
    'error',
  ];
  if (!validStatuses.includes(status)) {
    logger.warn('[AgentSessionTurnIPC] markTurnTerminal 状态值非法', {
      sessionId,
      status,
    });
    return { data: { success: false } };
  }

  try {
    const service = getAgentSessionRuntimeService();
    service.markTurnTerminal(sessionId, status);

    logger.info('[AgentSessionTurnIPC] markTurnTerminal 成功', {
      sessionId,
      status,
    });

    return { data: { success: true } };
  } catch (error) {
    logger.warn('[AgentSessionTurnIPC] markTurnTerminal 失败', {
      sessionId,
      error,
    });
    return { data: { success: false } };
  }
}

// info 关闭会话
// info 释放运行时连接、清理 SteerHolder、中止工具审批
// info 与 close-warm 的差异：close-warm 仅在空闲时释放，本接口强制关闭
export async function closeAgentSession(
  requestData: LogicFuncProps<
    AgentSessionCloseSessionResponse,
    AgentSessionCloseSessionRequestBody
  >,
) {
  const { sessionId } = requestData.requestBody.body;

  // info 参数校验
  if (!sessionId) {
    logger.warn('[AgentSessionTurnIPC] closeSession 参数缺失: sessionId');
    return { data: { success: false } };
  }

  try {
    const service = getAgentSessionRuntimeService();
    service.closeSession(sessionId);

    logger.info('[AgentSessionTurnIPC] closeSession 成功', { sessionId });

    return { data: { success: true } };
  } catch (error) {
    logger.warn('[AgentSessionTurnIPC] closeSession 失败', {
      sessionId,
      error,
    });
    return { data: { success: false } };
  }
}

// info ============ resolve 会话 ID ============

// info resolve 请求体
export interface AgentSessionResolveRequestBody {
  // info Agent ID
  agentId: string;
  // info 工作区路径
  workspacePath: string;
}

// info resolve 响应
export interface AgentSessionResolveResponse {
  // info 确定性会话 ID（按 agentId:workspacePath 生成）
  sessionId: string;
}

// info 根据 agentId + workspacePath 解析确定性会话 ID
// info 前端先调用此端点获取 sessionId，再走 prewarm/beginTurn/enqueue 链路
export async function resolveAgentSession(
  requestData: LogicFuncProps<AgentSessionResolveResponse, AgentSessionResolveRequestBody>,
) {
  const { agentId, workspacePath } = requestData.requestBody.body;

  if (!agentId) {
    logger.warn('[AgentSessionTurnIPC] resolve 参数缺失: agentId');
    return { data: { sessionId: '' } };
  }

  try {
    const sessionId = generateSessionId(agentId, workspacePath ?? '');
    logger.info('[AgentSessionTurnIPC] resolve 成功', { agentId, sessionId });
    return { data: { sessionId } };
  } catch (error) {
    logger.warn('[AgentSessionTurnIPC] resolve 失败', { agentId, error });
    return { data: { sessionId: '' } };
  }
}

// info 工具主动执行 — 审批通过后绕过 SDK 工具循环，让模型直接看到工具结果
// info 解决"模型不知道工具已审批、反复调用同工具"的死循环
// info 由 SSE 处理器（Terminal/Edge/Desktop/Wallpaper）共用

import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { aiLogger } from '../../../logger';
import { buildContinueMessageFromDecision } from './continueConversation';
import { runWithRequestContext } from '../requestContext';

// info 工具主动执行的超时（与 toolAdapter 中 TOOL_EXECUTION_TIMEOUT_MS 一致）
const DIRECT_TOOL_EXECUTION_TIMEOUT_MS = 60_000;

// info 纯确认类工具白名单：审批通过后仅返回文本提示（语义为"用户已确认"），无需真实执行
// info 其余工具（含 page_click_element 等带 forceApproval 的真实动作工具）审批通过后必须主动执行，
// info 否则模型只收到"用户已响应"而无工具结果，会反复调用同一工具陷入审批循环
const CONFIRM_ONLY_TOOLS = new Set(['askUserQuestion', 'confirmOperation']);

// info 判断是否为纯确认类工具（审批后不真实执行）
function isConfirmOnlyTool(toolName: string): boolean {
  return CONFIRM_ONLY_TOOLS.has(toolName);
}

// info 工具查找所需的最小 Agent 契约（不依赖旧域聊天装配层）
export interface ToolResolvableAgent {
  // info 按名称查找工具定义（可选：未实现时回退通用消息）
  findTool?(
    name: string,
    featureKey?: string,
    mode?: string,
  ): AnyAgentTool | undefined;
}

// info 主动执行工具并把结果格式化为继续消息
// info agent: 提供 findTool 的 Agent（结构化契约）
// info params: 用于提取 featureKey/mode（如 terminalKey、claude 模式）
// info toolArgs: 工具原始入参（来自 tool-approval-request 事件）
// info updatedInput: 用户审批时可能修改过的入参（合并到 toolArgs 上）
export async function executeToolAndBuildResumeMessage(
  agent: ToolResolvableAgent,
  params: Record<string, unknown>,
  toolName: string,
  toolArgs: Record<string, unknown>,
  updatedInput: Record<string, unknown> | undefined,
): Promise<string> {
  // info 通过 agent.findTool 拿到工具实例（带 featureKey/mode 过滤）
  const featureKey = params.terminalKey as string | undefined;
  const mode = params.mode as string | undefined;
  const toolDef: AnyAgentTool | undefined = agent.findTool
    ? agent.findTool(toolName, featureKey, mode)
    : undefined;

  // info 纯确认类工具（askUserQuestion/confirmOperation）：审批语义本身就是"用户已确认"，仅回文本
  // info 真实动作工具（含 forceApproval 的 page_click_element 等）不走此分支，必须主动执行
  if (isConfirmOnlyTool(toolName)) {
    return buildContinueMessageFromDecision(toolName, toolArgs, updatedInput);
  }

  // info 未找到工具 → 回退到 buildContinueMessageFromDecision
  if (!toolDef) {
    aiLogger.warn(`[toolExecutor] 未找到工具 "${toolName}"，无法主动执行，回退到通用消息`);
    return buildContinueMessageFromDecision(toolName, toolArgs, updatedInput);
  }

  // info 普通工具：合并 updatedInput（用户审批时可能修改了参数），主动执行
  const finalInput = { ...toolArgs, ...(updatedInput ?? {}) };

  try {
    aiLogger.info(
      `[toolExecutor] 主动执行工具: tool=${toolName}, input=${JSON.stringify(finalInput).slice(0, 200)}`,
    );
    // info ALS 包裹：审批后主动执行发生在 streamChat 的 requestContext 之外，
    // info 此处重建 conversationId/tabId 上下文，保证 Feature 工具（如 Edge page_*）读到真实会话/视图
    const contextConversationId =
      typeof params.conversationId === 'string' ? params.conversationId : undefined;
    const contextTabId = typeof params.tabId === 'string' ? params.tabId : undefined;
    const execPromise = runWithRequestContext(
      {
        ...(contextConversationId ? { conversationId: contextConversationId } : {}),
        ...(contextTabId ? { tabId: contextTabId } : {}),
      },
      () => toolDef.execute(finalInput),
    );
    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`工具 "${toolName}" 执行超时`)),
        DIRECT_TOOL_EXECUTION_TIMEOUT_MS,
      );
      timer.unref?.();
    });
    const result = await Promise.race([execPromise, timeoutPromise]);
    const resultText = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    aiLogger.info(
      `[toolExecutor] 工具执行完成: tool=${toolName}, resultLen=${resultText.length}`,
    );

    // info 构造包含工具结果的继续消息 — 让模型直接看到结果，不再重新调用工具
    const argsDesc = Object.keys(finalInput).length > 0
      ? JSON.stringify(finalInput)
      : '(无参数)';
    return [
      `工具 ${toolName} 已执行完成。`,
      '',
      '调用参数：',
      argsDesc,
      '',
      '执行结果：',
      resultText,
      '',
      '请基于上述工具结果继续推进任务，不要重复调用同一工具。',
    ].join('\n');
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    aiLogger.error(`[toolExecutor] 工具执行失败: tool=${toolName}, err=${errMsg}`);
    return [
      `工具 ${toolName} 执行失败。`,
      '',
      '调用参数：',
      JSON.stringify(finalInput),
      '',
      '错误：',
      errMsg,
      '',
      '请基于错误信息决定下一步操作。',
    ].join('\n');
  }
}

// info 工具主动执行 — 审批通过后绕过 SDK 工具循环，让模型直接看到工具结果
// info 解决"模型不知道工具已审批、反复调用同工具"的死循环
// info 由 SSE 处理器（Terminal/Edge/Desktop/Wallpaper）共用

import type { FeatureAgent } from '../../../aiRuntime/agents/shared/featureAgent';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { aiLogger } from '../../../logger';
import { buildContinueMessageFromDecision } from './continueConversation';

// info 工具主动执行的超时（与 toolAdapter 中 TOOL_EXECUTION_TIMEOUT_MS 对齐）
const DIRECT_TOOL_EXECUTION_TIMEOUT_MS = 60_000;

// info 主动执行工具并把结果格式化为继续消息
// info agent: FeatureAgent 实例，通过 findTool 查找工具
// info params: 用于提取 featureKey/mode（如 terminalKey、claude 模式）
// info toolArgs: 工具原始入参（来自 tool-approval-request 事件）
// info updatedInput: 用户审批时可能修改过的入参（合并到 toolArgs 上）
export async function executeToolAndBuildResumeMessage(
  agent: FeatureAgent,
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

  // info F37 Edge 重构：宏工具 agent_step（带 needsApprovalInput）即使 forceApproval=true，
  // info 审批通过后也需真实执行（内部 dispatch 到动作工具），不走 buildContinueMessageFromDecision
  // info 仅无 needsApprovalInput 的 forceApproval 工具（askUserQuestion/confirmOperation）走原逻辑
  if (toolDef?.forceApproval && !toolDef.needsApprovalInput) {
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
    const execPromise = toolDef.execute(finalInput);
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

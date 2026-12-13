// info 子智能体单轮执行器 — 基于 AiRuntimeCore.streamChat，不依赖外部 Agent 编排框架
// info 配置来源：SubagentRegistry（systemPrompt / modelRef / disabledTools / mcps）
// info 工具来源：调用方主 Agent 工具池，按父级 + 子级黑名单与 MCP 白名单裁剪

import type { ProviderOptions } from '@ai-sdk/provider-utils';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import { getAiRuntimeCore } from '../../core/AiRuntimeCore';
import { createToolAdapter } from '../../core/toolAdapter';
import { buildInheritedServiceTierProviderOptions } from '../../core/serviceTierInheritCore';
import { splitModelSpeedSelector, type ModelSpeed } from '../../core/serviceTierSpeedCore';
import type { ServiceTierByFamily } from '../../core/serviceTierTypes';
import type { AgentConfig } from './types';
import {
  appendMemoryTools,
  buildSubagentSystemPrompt,
  resolveSubagentRuntimeConfig,
  resolveSubagentTools,
  toErrorMessage,
} from './subagentTurnSetup';
import { aiLogger } from '../../../logger';

// info 子智能体单轮流式事件（供直连对话转发 SSE）
export interface SubagentTurnStreamChunk {
  // info 事件类型
  type: 'text-delta' | 'reasoning-delta' | 'tool-call' | 'tool-result' | 'tool-error' | 'error';
  // info 文本增量（text/reasoning）
  text?: string;
  // info 工具调用 ID
  toolCallId?: string;
  // info 工具名称
  toolName?: string;
  // info 工具入参
  args?: Record<string, unknown>;
  // info 工具结果文本
  result?: string;
  // info 是否工具错误
  isError?: boolean;
  // info 错误信息
  message?: string;
}

// info 单轮执行入参
export interface SubagentTurnOptions {
  // info 子智能体配置
  config: AgentConfig;
  // info 子任务描述
  task: string;
  // info 调用方主 Agent 类型（决定工具池与 Skills 过滤）
  callerAgentType?: FeatureAgentType;
  // info 继承模型引用（配置未指定时兜底）
  inheritedModel?: string | null;
  // info 父级 + 子级合并后的禁用工具黑名单
  disabledTools?: string[];
  // info 子轮会话 ID（用于工具执行上下文隔离）
  conversationId: string;
  // info 取消信号
  signal?: AbortSignal;
  // info 流式事件回调（直连对话用）
  onChunk?: (chunk: SubagentTurnStreamChunk) => void;
  // info 服务等级继承：单值设置 + 主代理当前按族选择
  serviceTier?: {
    setting?: unknown;
    inherited?: ServiceTierByFamily;
  };
}

// info 单轮执行结果
export interface SubagentTurnResult {
  // info 聚合文本
  text: string;
  // info 执行状态
  status: 'completed' | 'failed';
  // info 错误信息
  error?: string;
  // info 子智能体内部 parts（reasoning / tool-call / tool-result）
  parts: Record<string, unknown>[];
}

/**
 * 解析子智能体服务等级 providerOptions。
 * @param settings 单值设置与继承来源
 * @param apiProtocol 已解析模型协议（缺省时回读默认运行配置）
 * @returns 需写入请求的 providerOptions，未启用或不可写时 undefined
 */
async function resolveSubagentServiceTierOptions(
  settings: SubagentTurnOptions['serviceTier'],
  apiProtocol: string | undefined,
  modelSpeed?: ModelSpeed,
): Promise<ProviderOptions | undefined> {
  if (!settings) {
    return undefined;
  }
  let protocol = apiProtocol;
  if (!protocol) {
    try {
      protocol = (await getAiRuntimeCore().resolveRuntimeConfig()).apiProtocol;
    } catch {
      return undefined;
    }
  }
  const applied = buildInheritedServiceTierProviderOptions({
    apiProtocol: protocol,
    setting: settings.setting ?? 'inherit',
    inherited: settings.inherited ?? {},
    ...(modelSpeed ? { modelSpeed } : {}),
  });
  if (applied.degraded) {
    aiLogger.info(
      `[subagentTurn] 服务等级降级: family=${applied.family ?? 'unknown'} reason=${applied.omittedReason ?? 'unknown'}`,
    );
  }
  return applied.providerOptions;
}

// info 执行一次子智能体单轮
export async function runSubagentTurn(
  options: SubagentTurnOptions,
): Promise<SubagentTurnResult> {
  const { config, task, callerAgentType, inheritedModel, disabledTools, conversationId, signal, onChunk } = options;
  const systemPrompt = await buildSubagentSystemPrompt(config, callerAgentType);
  const tools = resolveSubagentTools(config, callerAgentType, disabledTools ?? []);
  // info 模型引用可携带 `:<speed>` 后缀：拆分后基础引用用于解析模型，速度供服务等级覆盖（无后缀行为不变）
  const rawModelRef = config.modelRef ?? inheritedModel ?? null;
  const modelSpeedSplit = rawModelRef ? splitModelSpeedSelector(rawModelRef) : undefined;
  const dispatchModelRef = modelSpeedSplit ? modelSpeedSplit.base : rawModelRef;
  const modelSpeed = modelSpeedSplit?.speed;
  const runtimeConfigOverride = await resolveSubagentRuntimeConfig(dispatchModelRef);
  const toolSet = createToolAdapter(tools, undefined, undefined, conversationId, 'auto');
  // info 记忆工具始终可用（与既有子智能体能力保持一致）
  const activeToolNames = tools.map((tool) => tool.name);
  appendMemoryTools(toolSet, activeToolNames);

  const core = getAiRuntimeCore();
  const serviceTierProviderOptions = await resolveSubagentServiceTierOptions(
    options.serviceTier,
    runtimeConfigOverride?.apiProtocol,
    modelSpeed,
  );
  const { streamResult } = await core.streamChat({
    systemPrompt,
    userMessage: task,
    tools: toolSet,
    activeTools: activeToolNames,
    maxSteps: config.maxTurns && config.maxTurns > 0 ? config.maxTurns : 10,
    abortSignal: signal,
    runtimeConfigOverride,
    ...(serviceTierProviderOptions ? { providerOptions: serviceTierProviderOptions } : {}),
    requestContext: {
      conversationId,
      subagentId: config.id,
    },
  });

  let text = '';
  let failed = false;
  let errorMsg = '';
  const parts: Record<string, unknown>[] = [];

  for await (const part of streamResult.fullStream) {
    if (part.type === 'text-delta') {
      text += part.text;
      onChunk?.({ type: 'text-delta', text: part.text });
      continue;
    }
    if (part.type === 'reasoning-delta') {
      parts.push({ type: 'reasoning', id: `reasoning-${Date.now()}`, text: part.text });
      onChunk?.({ type: 'reasoning-delta', text: part.text });
      continue;
    }
    if (part.type === 'tool-call') {
      parts.push({
        type: 'tool-call',
        id: part.toolCallId,
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        args: part.input,
      });
      onChunk?.({
        type: 'tool-call',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        args: part.input,
      });
      continue;
    }
    if (part.type === 'tool-result') {
      const resultText = stringifyToolOutput(part.output);
      parts.push({
        type: 'tool-result',
        id: `tr-${Date.now()}`,
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        result: resultText,
        isError: false,
      });
      onChunk?.({
        type: 'tool-result',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        result: resultText,
        isError: false,
      });
      continue;
    }
    if (part.type === 'tool-error') {
      const resultText = toErrorMessage(part.error);
      parts.push({
        type: 'tool-result',
        id: `tr-${Date.now()}`,
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        result: resultText,
        isError: true,
      });
      onChunk?.({
        type: 'tool-error',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        result: resultText,
        isError: true,
      });
      continue;
    }
    if (part.type === 'error') {
      failed = true;
      errorMsg = toErrorMessage(part.error);
      onChunk?.({ type: 'error', message: errorMsg });
    }
  }

  if (failed) {
    aiLogger.warn(`[subagentTurn] 子智能体 ${config.id} 执行失败: ${errorMsg}`);
  }

  return {
    text,
    status: failed ? 'failed' : 'completed',
    error: failed ? errorMsg : undefined,
    parts,
  };
}

// info 工具输出转字符串
function stringifyToolOutput(output: unknown): string {
  if (typeof output === 'string') {
    return output;
  }
  if (output === undefined || output === null) {
    return '';
  }
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}

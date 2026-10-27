// info 网关系统轮次装配层：不依赖旧域 Agent，直接复用 core 运行时管线
// info 等价链路：上下文压缩 → 系统提示词组装 → spawn_subagent 注入 → AiRuntimeCore.streamChat
// info 对外契约与原系统 Agent 的非 plan 分支保持一致（同样的入参、流事件与错误语义）

import type { ModelMessage, StreamTextResult, ToolChoice, ToolSet } from 'ai';
import type { ProviderOptions } from '@ai-sdk/provider-utils';
import { getAiRuntimeCore } from '../core/AiRuntimeCore';
import type {
  AIAssistantRuntimeConfig,
  AiRuntimeStreamResult,
  HeadlessToolGate,
  UserMessageContent,
} from '../core/types';
import { assembleSystemPrompt } from '../core/promptAssembler';
import { createSpawnSubagentTool } from '../../../ai/tools/builtins/SpawnSubagentTool';
import type { AnyAgentTool } from '../../ai/tools/_shared/toolTypes';
import { compressSystemContext } from './systemContextCompression';
import { aiLogger } from '../../logger';

// info 网关透传的生成参数（与系统 Agent 的 chatOptions 字段一致）
export interface SystemTurnOptions {
  // info 采样温度
  temperature?: number;
  // info Top-P 采样参数
  topP?: number;
  // info 最大输出 Token 数
  maxTokens?: number;
  // info 停止序列
  stopSequences?: string[];
  // info 推理力度
  reasoningEffort?: string;
  // info provider-specific options
  providerOptions?: ProviderOptions;
  // info 工具选择策略
  toolChoice?: ToolChoice<Record<string, unknown>>;
  // info 最大 Agent 步数
  maxSteps?: number;
  // info 无头工具门
  headlessToolGate?: HeadlessToolGate;
}

// info 单轮系统对话入参
export interface SystemTurnParams {
  // info 客户端系统提示词（后续由组装器补充 personality/skills/memory）
  systemPrompt: string;
  // info 用户消息（支持多模态）
  userMessage: UserMessageContent;
  // info 工具集
  tools: ToolSet;
  // info 中止信号
  signal?: AbortSignal;
  // info 历史消息
  contextMessages?: ModelMessage[];
  // info 请求级运行时配置
  runtimeConfig?: AIAssistantRuntimeConfig;
  // info 原始工具定义
  rawTools?: AnyAgentTool[];
  // info 生成参数
  options?: SystemTurnOptions;
}

// info 单轮系统对话结果（与原系统 Agent 返回结构一致）
export interface SystemTurnResult {
  // info AI SDK 流式结果
  streamResult: StreamTextResult<ToolSet, never>;
  // info 完整结果收集器
  collectResult: () => Promise<AiRuntimeStreamResult>;
}

// info 从多模态用户内容提取纯文本（token 估算 / 提示词组装）
function extractUserContentText(userMessage: UserMessageContent): string {
  if (typeof userMessage === 'string') return userMessage;
  return userMessage
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
}

// info 注入 spawn_subagent 元工具（已存在时不重复注入）
function injectSpawnSubagentTool(rawTools?: AnyAgentTool[]): AnyAgentTool[] {
  const tools = rawTools ?? [];
  if (tools.some((tool) => tool.name === 'spawn_subagent')) {
    return tools;
  }
  return [
    ...tools,
    createSpawnSubagentTool({
      callerAgentType: 'system',
      resourceId: 'default-user',
      conversationId: 'default',
      modelRef: null,
    }),
  ];
}

// info 构建系统工具集（内置工具 + 自定义工具，经全局 ToolRegistry 选择）
export function createSystemToolSet(
  rawTools: AnyAgentTool[],
  config: AIAssistantRuntimeConfig,
): ToolSet {
  return getAiRuntimeCore().createToolAdapter(rawTools, config);
}

// info 执行一轮系统对话（等价于原系统 Agent 的非 plan 分支）
export async function streamSystemTurn(
  params: SystemTurnParams,
): Promise<SystemTurnResult> {
  const core = getAiRuntimeCore();
  const options = params.options;

  // info 多模态内容取纯文本用于估算与提示词组装
  const userMessageText = extractUserContentText(params.userMessage);

  // info 发送前压缩超出上下文窗口的历史消息
  const finalContextMessages = await compressSystemContext({
    core,
    contextMessages: params.contextMessages,
    systemPrompt: params.systemPrompt,
    userMessageText,
    runtimeConfig: params.runtimeConfig,
  });

  // info 统一组装系统提示词（global 场景不按 feature 隔离）
  const enhancedSystemPrompt = await assembleSystemPrompt({
    basePrompt: params.systemPrompt,
    userMessage: userMessageText,
  });

  aiLogger.info('[GatewaySystemTurn] 开始流式对话');

  // info 透传生成参数与工具选择策略到核心运行时
  return core.streamChat({
    systemPrompt: enhancedSystemPrompt,
    userMessage: params.userMessage,
    tools: params.tools,
    rawTools: injectSpawnSubagentTool(params.rawTools),
    abortSignal: params.signal,
    contextMessages: finalContextMessages,
    runtimeConfigOverride: params.runtimeConfig,
    temperature: options?.temperature,
    topP: options?.topP,
    maxTokens: options?.maxTokens,
    stopSequences: options?.stopSequences,
    reasoningEffort: options?.reasoningEffort,
    maxSteps: options?.maxSteps,
    providerOptions: options?.providerOptions,
    headlessToolGate: options?.headlessToolGate,
    toolChoice: options?.toolChoice,
  });
}

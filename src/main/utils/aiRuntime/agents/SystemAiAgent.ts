import type { ModelMessage, ToolChoice } from 'ai';
import type { ProviderOptions } from '@ai-sdk/provider-utils';
import { getAiRuntimeCore, AiRuntimeCore } from '../core/AiRuntimeCore';
import { createToolAdapter } from '../core/toolAdapter';
import type {
  AiRuntimeStreamResult,
  HeadlessToolGate,
  UserMessageContent,
} from '../core/types';
import { aiLogger } from '../../logger';
import {
  buildAgentChatHooks,
  createAssistantScope,
} from '../../aiHelper/aiRuntime/core/hooks';
import type { HooksRunner } from '../../aiHelper/aiRuntime/core/hooks';
import {
  decideCompression,
  trimMessagesByTokens,
  compactMessages,
  applyCompaction,
} from '../core/contextCompressor';
// info 统一提示词组装器（personality → basePrompt → skills → memory）
import { assembleSystemPrompt } from '../core/promptAssembler';
// info compact 流式广播 + 模型创建
import { getStreamManager } from '../core/stream';
import { createLanguageModel } from '../core/modelFactory';

// info SystemAiAgent 单例类
// info 保持与旧版 AIChat 兼容的契约，内部使用 AiRuntimeCore
import { createSpawnSubagentTool } from '../../../ai/tools/builtins/SpawnSubagentTool';
import {
  getOrCreateClaudeCodeAgent,
  readClaudePermissionMode,
} from '../runtimes/claudeCode/claudeCodeAgentRegistry';
import { deriveRouteFacts } from '../runtimes/claudeCode/settingsBuilder';

// info 注入 spawn_subagent 元工具到工具列表（避免重复注入）
function injectSpawnSubagentTool(
  rawTools?: Parameters<typeof createToolAdapter>[0],
): Parameters<typeof createToolAdapter>[0] {
  const tools = rawTools ?? [];
  if (!tools.some((t) => t.name === 'spawn_subagent')) {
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
  return tools;
}

// info 网关透传的生成参数（P0-2 修复：此前 proxyStream 未透传温度/最大 Token 等）
export interface SystemChatOptions {
  // info 采样温度（0-2，默认取 Provider 默认值）
  temperature?: number;
  // info Top-P 采样参数（0-1，默认取 Provider 默认值）
  topP?: number;
  // info 最大输出 Token 数（默认取 Provider 默认值）
  maxTokens?: number;
  // info 停止序列（模型生成到这些字符串时停止）
  stopSequences?: string[];
  // info 推理力度（仅 o-series/reasoning 模型有效：'none' | 'low' | 'medium' | 'high' | 'xhigh'）
  reasoningEffort?: string;
  // info provider-specific options（由 converter.extractProviderOptions 产出，已含 thinking/reasoning 映射）
  providerOptions?: ProviderOptions;
  // info C-P1-2: 工具选择策略（网关 tool_choice 参数映射）
  toolChoice?: ToolChoice<Record<string, unknown>>;
  // info 最大 Agent 步数（默认 10）
  maxSteps?: number;
  // info 无头工具门（渠道权限门控）：透传至 AiRuntimeCore 最终 ToolSet 包装层
  headlessToolGate?: HeadlessToolGate;
}

// info 从多模态用户内容提取纯文本（用于 token 估算 / 提示词组装）
function extractUserContentText(userMessage: UserMessageContent): string {
  if (typeof userMessage === 'string') return userMessage;
  return userMessage
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('\n');
}
export class SystemAiAgent {
  private static instance: SystemAiAgent | null = null;

  // info 核心运行时引用
  private core: AiRuntimeCore;

  private constructor() {
    this.core = getAiRuntimeCore();
  }

  // info 获取单例实例
  static getInstance(): SystemAiAgent {
    if (!SystemAiAgent.instance) {
      SystemAiAgent.instance = new SystemAiAgent();
    }
    return SystemAiAgent.instance;
  }

  // info 重置单例（用于测试）
  static resetInstance(): void {
    SystemAiAgent.instance = null;
  }

  // info P0-H: 上下文压缩 — 在发送请求前自动裁剪超出 token 限制的历史消息
  // info 与 FeatureAgent（createFeatureAgent 工厂）的压缩逻辑保持一致
  // info 优先级：runtimeConfigOverride → resolveRuntimeConfig → 32K
  private async maybeTrimContext(
    contextMessages?: ModelMessage[],
    systemPrompt?: string,
    userMessage?: string,
    runtimeConfigOverride?: Awaited<
      ReturnType<AiRuntimeCore['resolveRuntimeConfig']>
    >,
    topicId?: string,
  ): Promise<ModelMessage[] | undefined> {
    if (!contextMessages || contextMessages.length === 0) {
      return contextMessages;
    }

    // info 获取模型上下文窗口大小
    const contextWindow =
      runtimeConfigOverride?.capabilities?.contextWindow ??
      (await this.core.resolveRuntimeConfig()).capabilities?.contextWindow ??
      32_000;

    let decision = decideCompression(
      contextMessages,
      systemPrompt ?? '',
      userMessage ?? '',
      {
        contextWindow,
        minKeepPairs: 3,
      },
    );
    // info compact 摘要压缩：先于 trim 触发，用模型摘要替代旧消息
    if (decision.shouldCompact && decision.compactRange) {
      try {
        // info 广播 compact-start
        if (topicId) {
          const streamManager = getStreamManager();
          await streamManager.broadcastCompactEvent(
            topicId,
            'default',
            'start',
            {
              summarizedMessageCount:
                decision.compactRange.endIndex -
                decision.compactRange.startIndex +
                1,
            },
          );
        }

        // info 创建模型实例用于摘要生成
        const config =
          runtimeConfigOverride ?? (await this.core.resolveRuntimeConfig());
        const summaryModel = createLanguageModel(config);

        // info 执行摘要
        const summaryMessage = await compactMessages(
          contextMessages,
          decision.compactRange,
          summaryModel,
        );

        // info 替换旧消息
        contextMessages = applyCompaction(
          contextMessages,
          decision.compactRange,
          summaryMessage,
        );

        // info 广播 compact-complete
        if (topicId) {
          const streamManager = getStreamManager();
          await streamManager.broadcastCompactEvent(
            topicId,
            'default',
            'complete',
            {
              summarizedMessageCount:
                decision.compactRange.endIndex -
                decision.compactRange.startIndex +
                1,
              summaryPreview:
                typeof summaryMessage.content === 'string'
                  ? summaryMessage.content.slice(0, 200)
                  : undefined,
            },
          );
        }

        aiLogger.info(
          `[SystemAiAgent] 上下文已压缩: ${decision.compactRange.endIndex + 1} 条消息 → 摘要`,
        );

        // info compact 后重新评估是否仍需 trim
        const reEvaluated = decideCompression(
          contextMessages,
          systemPrompt ?? '',
          userMessage ?? '',
          { contextWindow },
        );
        if (!reEvaluated.shouldTrim) {
          return contextMessages;
        }
        // info 用重算结果覆盖决策，确保后续 trim 判断与压缩后状态一致
        decision = reEvaluated;
      } catch (err) {
        aiLogger.warn(
          `[SystemAiAgent] compact 失败，降级为 trim: ${err instanceof Error ? err.message : String(err)}`,
        );
        // info 广播 compact-error
        if (topicId) {
          const streamManager = getStreamManager();
          await streamManager.broadcastCompactEvent(
            topicId,
            'default',
            'error',
            {
              error: err instanceof Error ? err.message : String(err),
            },
          );
        }
      }
    }

    aiLogger.info(
      `[SystemAiAgent] 上下文压缩评估: ` +
        `contextWindow=${contextWindow}, ` +
        `adaptiveRatio=${decision.adaptiveRatio}, ` +
        `estimatedTokens=${decision.currentTokens}, ` +
        `triggerTokens=${decision.trimTargetTokens}, ` +
        `shouldCompact=${decision.shouldCompact}, ` +
        `shouldTrim=${decision.shouldTrim}`,
    );

    if (!decision.shouldTrim) {
      return contextMessages;
    }

    const trimResult = trimMessagesByTokens(
      contextMessages,
      decision.trimTargetTokens,
      3,
    );

    if (trimResult.trimmedCount > 0) {
      aiLogger.info(
        `[SystemAiAgent] 上下文已裁剪: ` +
          `${contextMessages.length} → ${trimResult.messages.length} 条, ` +
          `trimmed=${trimResult.trimmedCount}, ` +
          `tokens=${trimResult.estimatedTokens}/${decision.trimTargetTokens}`,
      );
      return trimResult.messages;
    }

    return contextMessages;
  }

  // info 流式对话
  // info hooks 为可选参数，传入时用于 Feature 贡献 + Token 统计
  // info permissionMode 为可选参数，'plan' 时路由到 ClaudeCodeAgent
  async streamChat(
    systemPrompt: string,
    userMessage: UserMessageContent,
    tools: ReturnType<typeof createToolAdapter>,
    signal?: AbortSignal,
    contextMessages?: ModelMessage[],
    runtimeConfigOverride?: Awaited<
      ReturnType<AiRuntimeCore['resolveRuntimeConfig']>
    >,
    rawTools?: Parameters<typeof createToolAdapter>[0],
    hooks?: HooksRunner,
    permissionMode?: string,
    chatOptions?: SystemChatOptions,
  ): Promise<{
    streamResult: Awaited<
      ReturnType<AiRuntimeCore['streamChat']>
    >['streamResult'];
    collectResult: () => Promise<AiRuntimeStreamResult>;
  }> {
    // info P0-P: Plan 模式路由 — 当 permissionMode === 'plan' 时经由 ClaudeCodeAgent 处理
    // info 实例从注册表获取/创建（复用同一连接，支持权限子模式热更新），agentId 固定为 'system'
    if (permissionMode === 'plan') {
      const claudeCodeAgent = getOrCreateClaudeCodeAgent('system');
      // info 内层权限子模式从 agent 配置读取（持久化于 agentTable.configuration.claude_permission_mode）
      const claudePermissionMode = await readClaudePermissionMode('system');
      const result = await claudeCodeAgent.streamChat({
        // info plan 路由目标为文本会话，多模态内容取纯文本
        userMessage: extractUserContentText(userMessage),
        systemPrompt,
        reuseSession: true,
        sessionSettings: {
          cwd: process.cwd(),
          permissionMode: claudePermissionMode,
          routeFacts: deriveRouteFacts({
            baseUrl: runtimeConfigOverride?.baseUrl,
            apiKey: runtimeConfigOverride?.apiKey,
            model: runtimeConfigOverride?.modelId,
          }),
        },
        override: {
          model: runtimeConfigOverride?.modelId,
          baseUrl: runtimeConfigOverride?.baseUrl,
          apiKey: runtimeConfigOverride?.apiKey,
        },
        abortSignal: signal,
      });

      // info 将 ClaudeCodeChatResult 适配为 SystemAiAgent 的返回类型
      // info 注意：streamResult 类型不同（ReadableStream vs StreamTextResult），
      // info 但 Plan 模式调用方通过 collectResult 消费结果，不直接操作 fullStream
      return result as unknown as {
        streamResult: Awaited<
          ReturnType<AiRuntimeCore['streamChat']>
        >['streamResult'];
        collectResult: () => Promise<AiRuntimeStreamResult>;
      };
    }

    // info P0-H: 发送前自动压缩超出上下文窗口的历史消息
    // info compact: 超过 50% 上下文窗口时先做摘要压缩，再评估是否需要 trim
    // info 多模态内容在估算/组装时取纯文本（图片等非文本 part 不参与 token 估算）
    const userMessageText = extractUserContentText(userMessage);
    const finalContextMessages = await this.maybeTrimContext(
      contextMessages,
      systemPrompt,
      userMessageText,
      runtimeConfigOverride,
      undefined,
    );

    // info 统一组装系统提示词（personality → basePrompt → skills → memory）
    const enhancedSystemPrompt = await assembleSystemPrompt({
      basePrompt: systemPrompt,
      // info system 场景使用 global 命名空间（不按 feature 隔离 Skills/Memory）
      userMessage: userMessageText,
    });

    // info F38: 注入 spawn_subagent 元工具，使主 Agent 能够调用子智能体
    const enhancedRawTools = injectSpawnSubagentTool(rawTools);

    aiLogger.info('[SystemAiAgent] 开始流式对话');

    return this.core.streamChat({
      systemPrompt: enhancedSystemPrompt,
      userMessage,
      tools,
      rawTools: enhancedRawTools,
      abortSignal: signal,
      contextMessages: finalContextMessages,
      runtimeConfigOverride,
      hooks,
      // info P0-2: 透传网关生成参数（temperature/topP/maxTokens/stopSequences/reasoningEffort/maxSteps）
      temperature: chatOptions?.temperature,
      topP: chatOptions?.topP,
      maxTokens: chatOptions?.maxTokens,
      stopSequences: chatOptions?.stopSequences,
      reasoningEffort: chatOptions?.reasoningEffort,
      maxSteps: chatOptions?.maxSteps,
      providerOptions: chatOptions?.providerOptions,
      // info C-P1-2: 透传工具选择策略（网关 tool_choice 参数映射）
      toolChoice: chatOptions?.toolChoice,
      // info 渠道无头权限门：透传至 core 最终 ToolSet 包装层（未提供时行为不变）
      headlessToolGate: chatOptions?.headlessToolGate,
    });
  }

  // info F14: 构建 System hooks（供外部调用者使用）
  static buildHooks(): { runner: HooksRunner } {
    const scope = createAssistantScope('system');
    return buildAgentChatHooks(scope);
  }

  // info 获取运行时配置
  getRuntime() {
    return this.core.resolveRuntimeConfig();
  }

  // info 获取工具适配器
  createToolAdapter(
    tools: Parameters<typeof createToolAdapter>[0],
    config?: Awaited<ReturnType<AiRuntimeCore['resolveRuntimeConfig']>>,
  ) {
    return this.core.createToolAdapter(tools, config);
  }
}

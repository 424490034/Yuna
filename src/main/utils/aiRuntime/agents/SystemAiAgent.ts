import type { ModelMessage } from 'ai';
import { getAiRuntimeCore, AiRuntimeCore } from '../core/AiRuntimeCore';
import { createToolAdapter } from '../core/toolAdapter';
import type { AiRuntimeStreamResult } from '../core/types';
import { aiLogger } from '../../logger';
import {
  buildAgentChatHooks,
  createAssistantScope,
} from '../../aiHelper/aiRuntime/core/hooks';
import type { HooksRunner } from '../../aiHelper/aiRuntime/core/hooks';
import {
  decideCompression,
  trimMessagesByTokens,
} from '../core/contextCompressor';
// info 统一提示词组装器（personality → basePrompt → skills → memory）
import { assembleSystemPrompt } from '../core/promptAssembler';

// info SystemAiAgent 单例类
// info 保持与旧版 AIChat 兼容的契约，内部使用 AiRuntimeCore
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
  ): Promise<ModelMessage[] | undefined> {
    if (!contextMessages || contextMessages.length === 0) {
      return contextMessages;
    }

    // info 获取模型上下文窗口大小
    const contextWindow =
      runtimeConfigOverride?.capabilities?.contextWindow ??
      (await this.core.resolveRuntimeConfig()).capabilities?.contextWindow ??
      32_000;

    const decision = decideCompression(
      contextMessages,
      systemPrompt ?? '',
      userMessage ?? '',
      {
        contextWindow,
        minKeepPairs: 3,
      },
    );

    aiLogger.info(
      `[SystemAiAgent] 上下文压缩评估: ` +
        `contextWindow=${contextWindow}, ` +
        `adaptiveRatio=${decision.adaptiveRatio}, ` +
        `estimatedTokens=${decision.currentTokens}, ` +
        `triggerTokens=${decision.trimTargetTokens}, ` +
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
  async streamChat(
    systemPrompt: string,
    userMessage: string,
    tools: ReturnType<typeof createToolAdapter>,
    signal?: AbortSignal,
    contextMessages?: ModelMessage[],
    runtimeConfigOverride?: Awaited<
      ReturnType<AiRuntimeCore['resolveRuntimeConfig']>
    >,
    rawTools?: Parameters<typeof createToolAdapter>[0],
    hooks?: HooksRunner,
  ): Promise<{
    streamResult: Awaited<
      ReturnType<AiRuntimeCore['streamChat']>
    >['streamResult'];
    collectResult: () => Promise<AiRuntimeStreamResult>;
  }> {
    // info P0-H: 发送前自动压缩超出上下文窗口的历史消息
    const finalContextMessages = await this.maybeTrimContext(
      contextMessages,
      systemPrompt,
      userMessage,
      runtimeConfigOverride,
    );

    // info 统一组装系统提示词（personality → basePrompt → skills → memory）
    const enhancedSystemPrompt = await assembleSystemPrompt({
      basePrompt: systemPrompt,
      // info system 场景使用 global 命名空间（不按 feature 隔离 Skills/Memory）
      userMessage,
    });

    aiLogger.info('[SystemAiAgent] 开始流式对话');

    return this.core.streamChat({
      systemPrompt: enhancedSystemPrompt,
      userMessage,
      tools,
      rawTools,
      abortSignal: signal,
      contextMessages: finalContextMessages,
      runtimeConfigOverride,
      hooks,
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

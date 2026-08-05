import { type StreamTextResult, type ToolSet } from 'ai';
import { resolveAIAssistantRuntimeConfig } from './resolveAIAssistantRuntimeConfig';
import {
  type AIAssistantRuntimeConfig,
  type AiRuntimeStreamParams,
  type AiRuntimeStreamResult,
  type AiRuntimeToolCallRecord,
  type OpenClawSkill,
  type DeferredToolEntry,
  AiRuntimeError,
} from './types';
import type { AccumulatedUsage } from './usageObserver';
import { loadOpenClawSkills, buildSkillsPromptFragment } from './skillLoader';
import { createToolAdapter } from './toolAdapter';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { createLanguageModel } from './modelFactory';
import type { NativeModelTraceContext } from './nativeLanguageModel';
import { createProviderCompatContext } from '../compat/providerCompatRegistry';
import { collectStreamResult } from './streamCollector';
import { classifyStreamError } from './streamErrorHandler';
import { buildMessages, createAgent } from './messageBuilder';
import { runFeatureIntegration } from './featureIntegration';
import { executeFeatureContributions } from './featureExecutor';
import { aiLogger } from '../../logger';
import type { AnyAgentTool } from '../../ai/tools/_shared/toolTypes';
import { initializeAiHelper } from '../../aiHelper/ai/integration';
import { getToolRegistry, resetToolRegistry } from './tools';
import type { ToolApplyScope } from './tools/types';
import { AIControlModel } from '../../nodeServer/store/ai/control';
import { applyDeferExposition } from './tools/exposition/applyDeferExposition';
import { retryAsync } from '../../ai/infra/retry-enhanced';
import {
  ApiKeyRotator,
  isApiKeyQuotaError,
} from '../../ai/infra/apiKeyRotator';
import { runWithRequestContext } from './requestContext';
import { UsageAccumulator } from './usageObserver';
import { buildTelemetry } from '../observability/runtime/buildTelemetry';
import { prepareRuntime } from './prepareRuntime';

// info AiRuntimeCore 统一 AI 运行时核心类
// info 整合 Provider 配置解析、模型创建、ToolLoopAgent 调用、Skills 加载、工具适配
export class AiRuntimeCore {
  // info 当前运行时配置缓存
  private runtimeConfig: AIAssistantRuntimeConfig | null = null;

  // info 解析运行时配置（带缓存）
  async resolveRuntimeConfig(): Promise<AIAssistantRuntimeConfig> {
    if (!this.runtimeConfig) {
      this.runtimeConfig = await resolveAIAssistantRuntimeConfig();
    }
    return this.runtimeConfig;
  }

  // info 清除配置缓存（Provider 变更后需重新解析）
  clearConfigCache(): void {
    this.runtimeConfig = null;
  }

  // info 根据配置创建 LanguageModel 实例
  // info traceContext 可选 — 当提供时，native model 路径会包装 fetch 生成 http.request span
  createModel(
    config: AIAssistantRuntimeConfig,
    traceContext?: NativeModelTraceContext,
  ): LanguageModelV3 {
    return createLanguageModel(config, traceContext);
  }

  // info 加载 openclaw Skills 列表
  async loadOpenClawSkills(): Promise<OpenClawSkill[]> {
    return loadOpenClawSkills();
  }

  // info 构建工具作用域（ToolApplyScope）
  // info 从全局 AIControl 配置读取 paintingModel / enableGenerateImage，驱动 PaintingTool 双门控
  // info 未配置绘画模型或未启用图像生成时，门控保持 fail-closed
  private buildToolScope(): ToolApplyScope {
    const control = AIControlModel.query();
    return {
      featureType: 'system',
      paintingModel: control.imageModelId || undefined,
      enableGenerateImage: control.enableGenerateImage ?? false,
    };
  }

  // info 构建 Skills 提示词片段（调用方需传入已加载的 Skills）
  buildSkillsPrompt(skills: OpenClawSkill[]): string {
    return buildSkillsPromptFragment(skills);
  }

  // info 将 AnyAgentTool 数组转换为 ToolSet
  // info F16: 自动注册到 ToolRegistry 并从 Registry 获取活跃工具
  // info contextWindow: 模型上下文窗口大小，用于 auto 延迟曝光决策
  // info conversationId: 会话 ID，通过闭包注入到 needsApproval（解决 streamText 惰性消费时 AsyncLocalStorage 上下文丢失问题）
  // info D4: out 参数用于收集延迟曝光工具清单，供调用方注入系统提示词（可选，不传时行为不变）
  createToolAdapter(
    tools: AnyAgentTool[],
    config?: AIAssistantRuntimeConfig,
    scope?: ToolApplyScope,
    contextWindow?: number,
    conversationId?: string,
    out?: { deferredEntries?: DeferredToolEntry[] },
  ): ToolSet {
    const compatContext = config
      ? (config.compatContext ?? createProviderCompatContext(config))
      : undefined;

    // info 注册自定义工具到 ToolRegistry
    const registry = getToolRegistry();
    for (const toolDef of tools) {
      registry.register({
        name: toolDef.name,
        namespace: 'custom',
        description: toolDef.description,
        defer: 'auto',
        tool: undefined as never, // info 占位，实际由 compat 层生成
      });
    }

    // info 从 Registry 选择活跃工具并构建 ToolSet
    const activeScope = scope || { featureType: 'system' };
    const activeEntries = registry.selectActive(activeScope);

    // info 先构建完整 ToolSet（内置工具 + 自定义工具）
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fullToolSet: Record<string, any> = {};

    // info 添加内置工具（直接从 Registry entry.tool 获取）
    for (const entry of activeEntries) {
      if (entry.namespace !== 'custom' && entry.tool) {
        fullToolSet[entry.name] = entry.tool;
      }
    }

    // info 自定义工具走现有 compat 转换（注入 conversationId 用于 needsApproval 闭包）
    const compatToolSet = createToolAdapter(
      tools,
      compatContext,
      undefined,
      conversationId,
    );
    Object.assign(fullToolSet, compatToolSet);

    // info 应用延迟曝光策略：大工具集自动将部分工具延迟到 tool_search/tool_invoke
    // info applyDeferExposition per-request 注入 meta-tools（闭包捕获 allowedNames / inspectedNames）
    if (contextWindow && contextWindow > 0 && activeEntries.length > 0) {
      const entriesWithTools = activeEntries
        .filter((e) => fullToolSet[e.name])
        .map((e) => ({ ...e, tool: fullToolSet[e.name] }));

      const { tools, deferredEntries } = applyDeferExposition(
        entriesWithTools,
        registry,
        contextWindow,
      );

      if (deferredEntries.length > 0) {
        aiLogger.info(
          `[AiRuntimeCore] 工具延迟曝光: ${deferredEntries.length} 个工具延迟, ` +
            `contextWindow=${contextWindow}, deferred=[${deferredEntries
              .map((e) => e.name)
              .join(', ')}]`,
        );
        // info D4: 收集延迟工具清单到 out，供调用方注入系统提示词
        // info 仅当调用方提供了 out collector 时填充，不传则跳过（行为不变）
        if (out) {
          out.deferredEntries = deferredEntries.map((e) => ({
            name: e.name,
            namespace: e.namespace,
            description: e.description,
            defer: e.defer,
          }));
        }
      }

      return tools as ToolSet;
    }

    return fullToolSet as ToolSet;
  }

  // info 流式对话
  // info 基于 ToolLoopAgent.stream() 实现，支持工具调用、多步推理
  // info F14: 支持 hooks 参数（onStart / onStepFinish / onFinish / onError）
  async streamChat(params: AiRuntimeStreamParams): Promise<{
    streamResult: StreamTextResult<ToolSet, never>;
    collectResult: () => Promise<AiRuntimeStreamResult>;
  }> {
    const startTime = Date.now();
    const hooks = params.hooks;
    // info P0-F: 每步 Token 用量累加器 — onStart 时重置，onStepFinish 时累加并推流
    const usageAccumulator = new UsageAccumulator();
    const onTokenUsage = params.onTokenUsage;

    // info N17: 整个流式调用（含 retryAsync + 工具 execute）置于 requestContext 上下文中
    // info 工具执行期间可通过 getRequestContext() 读取每请求注入的变量
    return runWithRequestContext(params.requestContext, async () => {
      // info L6: 解析初始 config 一次，用于决定是否启用 ApiKeyRotator
      // info rotator 在 retryAsync 外部创建（保持状态），内部每次重试读取当前 Key
      const initialConfig =
        params.runtimeConfigOverride ?? (await this.resolveRuntimeConfig());
      const rotatorKeys =
        initialConfig.apiKeys && initialConfig.apiKeys.length > 0
          ? initialConfig.apiKeys
          : initialConfig.apiKey
            ? [initialConfig.apiKey]
            : [];
      const keyRotator =
        rotatorKeys.length > 1 ? new ApiKeyRotator(rotatorKeys) : null;
      if (keyRotator) {
        aiLogger.info(
          `[AiRuntimeCore] 启用 API Key 轮转: ${keyRotator.getTotalCount()} 个 Key`,
        );
      }

      // info 使用 retryAsync 包裹核心流式调用，支持自动重试
      return retryAsync(
        async () => {
          // info F14: 触发 onStart 钩子
          if (hooks) {
            await hooks.runOnStart();
          }
          // info P0-F: 每次开始（含重试）重置 usage 累加器
          usageAccumulator.reset();

          // info 解析运行时配置（优先使用请求级覆盖配置）
          const config =
            params.runtimeConfigOverride ?? (await this.resolveRuntimeConfig());
          const compatContext =
            config.compatContext ?? createProviderCompatContext(config);
          const runtimeConfig: AIAssistantRuntimeConfig = {
            ...config,
            compatContext,
          };

          // info L6: 若启用 ApiKeyRotator，用当前 Key 覆盖 runtimeConfig.apiKey
          if (keyRotator) {
            runtimeConfig.apiKey = keyRotator.getCurrentKey();
          }

          // info L6: 执行 Feature 集成管线（构建 scope → 过滤 → 收集贡献）
          const { applicableFeatures, contributions } = runFeatureIntegration(
            runtimeConfig,
            params,
          );
          aiLogger.info(
            `[Feature] 活跃 Feature: ${applicableFeatures.map((f) => f.name).join(', ') || '无'}`,
          );

          // info L6: 执行 Feature 贡献（通过 PluginEngine 的 configureContext + transformParams）
          if (contributions.modelAdapters.length > 0) {
            try {
              await executeFeatureContributions(contributions, params);
            } catch (err) {
              aiLogger.warn('[Feature] 执行 Feature 贡献异常', err);
            }
          }

          // info A7: 合并 Feature 贡献的 stopConditions 到 customStopWhen
          // info Feature 通过 contributeStopConditions 贡献停止条件（如 steerYield、Edge done 检测）
          // info 与 params.customStopWhen（调用方注入）OR 合并，任一触发即停
          // info 无贡献时透传 params.customStopWhen，行为不变
          const featureStopConditions = contributions.stopConditions;
          const mergedStopWhen =
            featureStopConditions.length > 0
              ? [...(params.customStopWhen ?? []), ...featureStopConditions]
              : params.customStopWhen;

          // info 创建模型
          // info P0-OTel: 同时传入 traceContext，让 native model 包装 fetch 生成 http.request span
          // info traceContext 仅包含 topicId + modelName，运行时根据 trace 偏好决定是否启用
          const traceContext: NativeModelTraceContext | undefined =
            typeof params.requestContext?.topicId === 'string'
              ? {
                  topicId: params.requestContext.topicId,
                  modelName: runtimeConfig.modelId,
                }
              : undefined;
          const model = this.createModel(runtimeConfig, traceContext);

          // info P0-OTel: 构建 telemetry 配置（dev-only 启用）
          // info 从 requestContext 提取 topicId/requestId，从 runtimeConfig 提取 provider/model
          const telemetry = buildTelemetry({
            topicId:
              typeof params.requestContext?.topicId === 'string'
                ? params.requestContext.topicId
                : undefined,
            providerId: runtimeConfig.providerKey,
            modelId: runtimeConfig.modelId,
            modelName: runtimeConfig.modelId,
            requestId:
              typeof params.requestContext?.requestId === 'string'
                ? params.requestContext.requestId
                : undefined,
          });

          // info Fxx: 每次 AI 调用前同步 MCP 工具到 ToolRegistry
          await prepareRuntime();

          // info D4: 延迟工具清单 collector — createToolAdapter 填充后注入 runtimeParams
          const deferredCollector: { deferredEntries?: DeferredToolEntry[] } =
            {};
          const runtimeParams = params.rawTools
            ? {
                ...params,
                tools: this.createToolAdapter(
                  params.rawTools,
                  runtimeConfig,
                  this.buildToolScope(),
                  runtimeConfig.capabilities?.contextWindow,
                  typeof params.requestContext?.conversationId === 'string'
                    ? params.requestContext.conversationId
                    : undefined,
                  deferredCollector,
                ),
                // info D4: 非空清单由 assembleSystemPrompt 注入系统提示词
                deferredToolEntries: deferredCollector.deferredEntries,
                // info P0-OTel: 注入 telemetry（dev-only 启用 tracing）
                telemetry,
                // info A7: 注入合并后的 stopWhen（Feature 贡献 + 调用方注入）
                customStopWhen: mergedStopWhen,
              }
            : { ...params, telemetry, customStopWhen: mergedStopWhen };

          const messages = await buildMessages(runtimeParams);
          // info [调试] 打印发往模型的完整消息列表摘要（含附件/文件路径详情）
          const msgSummary = messages.map((m) => {
            if (Array.isArray(m.content)) {
              const parts = m.content.map((p: unknown) => {
                const pp = p as {
                  type?: string;
                  image?: string;
                  data?: string;
                  text?: string;
                };
                if (pp.type === 'image')
                  return `img(${String(pp.image ?? '').slice(0, 50)})`;
                if (pp.type === 'file')
                  return `file(${String(pp.data ?? '').slice(0, 50)})`;
                if (pp.type === 'text')
                  return `text(${String(pp.text ?? '').slice(0, 40)})`;
                if (pp.type === 'tool-call') return `tool-call`;
                if (pp.type === 'tool-result') return `tool-result`;
                return pp.type ?? 'unknown';
              });
              return `${m.role}[${parts.join(',')}]`;
            } else if (typeof m.content === 'string') {
              return `${m.role}("${(m.content as string).slice(0, 60)}")`;
            }
            return `${m.role}(特殊类型)`;
          });
          aiLogger.info(
            `[AiRuntimeCore] 模型入参 messages=${msgSummary.length}: ${msgSummary.join(' → ')}`,
          );

          // info F14: 传递 hooks 到 createAgent（prepareStep 写入 settings）
          const agent = createAgent(model, runtimeParams, hooks);

          const streamResult = await agent.stream({
            messages,
            abortSignal: params.abortSignal,
            // info F14: onStepFinish 透传到 AI SDK streamText
            // info P0-F: 同时累加 step.usage 并通过 onTokenUsage 回调推流
            onStepFinish: (step) => {
              // info P0-F: 累加本步 usage（无论是否有 hooks 都执行）
              const accumulated = usageAccumulator.accumulate(step);
              if (accumulated && onTokenUsage) {
                try {
                  onTokenUsage(accumulated);
                } catch (err) {
                  aiLogger.warn(
                    `[AiRuntimeCore] onTokenUsage 回调异常: ${err instanceof Error ? err.message : String(err)}`,
                  );
                }
              }
              if (hooks) {
                hooks.runOnStepFinish(step);
              }
            },
          });

          // info 记录调用日志
          const elapsed = Date.now() - startTime;
          aiLogger.info(
            `[AiRuntimeCore] 流式对话完成: model=${runtimeConfig.modelId}, ` +
              `protocol=${runtimeConfig.apiProtocol}, elapsed=${elapsed}ms`,
          );

          // info 返回 streamResult 和收集函数
          const collectResult = async (): Promise<AiRuntimeStreamResult> => {
            const result = await collectStreamResult(streamResult);
            // info 记录 Token 用量
            const usage = await streamResult.usage;
            if (usage) {
              aiLogger.info(
                `[AiRuntimeCore] Token 用量: input=${usage.inputTokens ?? 0}, ` +
                  `output=${usage.outputTokens ?? 0}, total=${usage.totalTokens ?? 0}`,
              );
            }
            // info P2-2 / F14: 触发 onFinish 钩子（仅成功路径）
            // info onFinish 是 success-only，
            // info 仅在 collectResult（stream drain clean）时触发，错误路径走 onError
            if (hooks) {
              await hooks.runOnFinish();
            }
            return result;
          };

          // info L6: 流式调用成功后标记当前 Key 健康（用于健康窗口判定）
          if (keyRotator) {
            keyRotator.markSuccess();
          }

          return { streamResult, collectResult };
        },
        {
          // info 默认重试 3 次，openai/anthropic 平台延迟范围
          attempts: 3,
          minDelayMs: 1000,
          maxDelayMs: 60_000,
          jitter: 0.2,
          label: 'AiRuntimeCore.streamChat',
          shouldRetry: (err, attempt) => {
            // info AiRuntimeError.retryable 决定是否重试
            if (err instanceof AiRuntimeError) {
              if (!err.retryable) {
                aiLogger.info(
                  `[AiRuntimeCore] 非可重试错误 ${err.code}，放弃重试 (attempt=${attempt})`,
                );
                return false;
              }
              return true;
            }
            // info 未知错误保守重试（最多 3 次）
            return attempt < 3;
          },
          onRetry: ({ attempt, maxAttempts, delayMs, err }) => {
            // info L6: 429/配额错误时切换 Key
            if (keyRotator && isApiKeyQuotaError(err)) {
              const rotated = keyRotator.markFailureAndRotate();
              aiLogger.info(
                `[AiRuntimeCore] API Key 配额错误触发轮转: rotated=${rotated}, ` +
                  `currentIndex=#${keyRotator.getCurrentIndex()}, available=${keyRotator.getAvailableCount()}/${keyRotator.getTotalCount()}`,
              );
            }
            aiLogger.warn(
              `[AiRuntimeCore] 第 ${attempt}/${maxAttempts} 次重试，` +
                `延迟 ${delayMs}ms: ${err instanceof Error ? err.message : String(err)}`,
            );
          },
        },
      ).catch(async (error) => {
        const elapsed = Date.now() - startTime;

        // info P2-2 / N5: onError 钩子链 — 通知外部观察者并咨询 retry/abort 决策
        // info   错误隔离：onError 自身抛错不影响后续分类与上抛
        // info   - 错误隔离：onError 自身抛错不影响后续分类与上抛
        // info   - retry 占位：onError 返回 'retry' 当前不实际触发额外重试
        // info     重试已在 retryAsync.shouldRetry 阶段决策完毕，此处仅作最终通知
        // info     未来若引入 onError 驱动的重试，应在此处接入（ TODO）
        if (hooks) {
          try {
            const action = await hooks.runOnError({
              error: error instanceof Error ? error : new Error(String(error)),
            });
            // info P2-2: retry 决策当前为占位（重试已由 retryAsync.shouldRetry 决策完毕）
            // info retry 未实现时 warn 而非 info，避免调用方误判
            if (action === 'retry') {
              aiLogger.warn(
                `[AiRuntimeCore] onError 返回 retry，但 retry 占位未实现，重试由 retryAsync.shouldRetry 决策，elapsed=${elapsed}ms`,
              );
            } else {
              aiLogger.info(
                `[AiRuntimeCore] onError 钩子返回: ${action}, elapsed=${elapsed}ms`,
              );
            }
          } catch (hookErr) {
            aiLogger.warn(
              `[AiRuntimeCore] onError 钩子执行异常: ${hookErr instanceof Error ? hookErr.message : String(hookErr)}`,
            );
          }
        }

        // info P2-2: onFinish 非终态 — 错误路径不触发 onFinish
        // info onFinish 仅在 stream drain clean 时触发
        // info 失败 turn 的分析数据应通过 onStepFinish 累积，不依赖 onFinish
        // info （collectResult 仅在成功路径被调用方执行，故 onFinish 天然不触发于错误路径）

        // info retryAsync 耗尽重试次数后抛出，统一分类
        classifyStreamError(error, elapsed);
      });
    }); // info N17: 结束 runWithRequestContext 包裹
  }

  // info 非流式对话
  async generate(
    params: AiRuntimeStreamParams,
  ): Promise<AiRuntimeStreamResult> {
    const startTime = Date.now();

    // info N17: 非流式调用同样包裹 requestContext，工具 execute 期间可读取
    return runWithRequestContext(params.requestContext, async () => {
      try {
        const config =
          params.runtimeConfigOverride ?? (await this.resolveRuntimeConfig());
        const compatContext =
          config.compatContext ?? createProviderCompatContext(config);
        const runtimeConfig: AIAssistantRuntimeConfig = {
          ...config,
          compatContext,
        };
        // info P0-OTel: 同时传入 traceContext，让 native model 包装 fetch 生成 http.request span
        // info traceContext 仅包含 topicId + modelName，运行时根据 trace 偏好决定是否启用
        const traceContext: NativeModelTraceContext | undefined =
          typeof params.requestContext?.topicId === 'string'
            ? {
                topicId: params.requestContext.topicId,
                modelName: runtimeConfig.modelId,
              }
            : undefined;
        const model = this.createModel(runtimeConfig, traceContext);

        // info P0-OTel: 构建 telemetry 配置（dev-only 启用）
        const telemetry = buildTelemetry({
          topicId:
            typeof params.requestContext?.topicId === 'string'
              ? params.requestContext.topicId
              : undefined,
          providerId: runtimeConfig.providerKey,
          modelId: runtimeConfig.modelId,
          modelName: runtimeConfig.modelId,
          requestId:
            typeof params.requestContext?.requestId === 'string'
              ? params.requestContext.requestId
              : undefined,
        });

        // info Fxx: 每次 AI 调用前准备运行时环境（MCP 同步 + Skills 加载）
        // info Fxx: 每次 AI 调用前同步 MCP 工具到 ToolRegistry
        await prepareRuntime();

        // info D4: 延迟工具清单 collector — createToolAdapter 填充后注入 runtimeParams
        const deferredCollector: { deferredEntries?: DeferredToolEntry[] } = {};
        const runtimeParams = params.rawTools
          ? {
              ...params,
              tools: this.createToolAdapter(
                params.rawTools,
                runtimeConfig,
                this.buildToolScope(),
                runtimeConfig.capabilities?.contextWindow,
                typeof params.requestContext?.conversationId === 'string'
                  ? params.requestContext.conversationId
                  : undefined,
                deferredCollector,
              ),
              // info D4: 非空清单由 assembleSystemPrompt 注入系统提示词
              deferredToolEntries: deferredCollector.deferredEntries,
              // info P0-OTel: 注入 telemetry（dev-only 启用 tracing）
              telemetry,
            }
          : { ...params, telemetry };

        const messages = await buildMessages(runtimeParams);
        const agent = createAgent(model, runtimeParams);

        const result = await agent.generate({
          messages,
          abortSignal: params.abortSignal,
        });

        // info 收集工具调用记录
        const toolCallRecords: AiRuntimeToolCallRecord[] = [];
        const steps = await result.steps;
        if (steps) {
          for (const step of steps) {
            if (step.toolCalls) {
              for (const tc of step.toolCalls) {
                toolCallRecords.push({
                  toolName: tc.toolName,
                  args: (tc as { args?: Record<string, unknown> }).args ?? {},
                  timestamp: Date.now(),
                });
              }
            }
          }
        }

        const elapsed = Date.now() - startTime;
        const usage = await result.usage;
        if (usage) {
          aiLogger.info(
            `[AiRuntimeCore] 非流式调用完成: model=${runtimeConfig.modelId}, ` +
              `elapsed=${elapsed}ms, inputTokens=${usage.inputTokens ?? 0}, ` +
              `outputTokens=${usage.outputTokens ?? 0}`,
          );
          // info P0-F: 非流式调用同样推送 token 用量（按最终 usage 一次性推送）
          if (params.onTokenUsage) {
            const acc: AccumulatedUsage = {
              inputTokens: Number(usage.inputTokens ?? 0) || 0,
              outputTokens: Number(usage.outputTokens ?? 0) || 0,
              totalTokens:
                Number(
                  usage.totalTokens ??
                    Number(usage.inputTokens ?? 0) +
                      Number(usage.outputTokens ?? 0),
                ) || 0,
              cachedTokens:
                Number(usage.inputTokenDetails?.cacheReadTokens ?? 0) || 0,
              reasoningTokens:
                Number(usage.outputTokenDetails?.reasoningTokens ?? 0) || 0,
            };
            try {
              params.onTokenUsage(acc);
            } catch (err) {
              aiLogger.warn(
                `[AiRuntimeCore] generate onTokenUsage 回调异常: ${err instanceof Error ? err.message : String(err)}`,
              );
            }
          }
        }

        return {
          text: result.text,
          toolCalls: toolCallRecords,
          finishReason:
            (await result.finishReason) as AiRuntimeStreamResult['finishReason'],
        };
      } catch (error) {
        const elapsed = Date.now() - startTime;
        aiLogger.error(
          `[AiRuntimeCore] 非流式调用失败: elapsed=${elapsed}ms, error=${String(error)}`,
        );

        if (error instanceof AiRuntimeError) {
          throw error;
        }

        throw new AiRuntimeError(
          'AIRUNTIME_TOOL_CALL_FAILED',
          'AI 调用失败，请重试',
          error instanceof Error ? error.message : String(error),
        );
      }
    }); // info N17: 结束 runWithRequestContext 包裹
  }
}

// info 导出单例工厂函数
let aiRuntimeCoreInstance: AiRuntimeCore | null = null;

// info 获取 AiRuntimeCore 单例
// info 首次调用时初始化 ProviderExtension 注册表和 ToolRegistry
export function getAiRuntimeCore(): AiRuntimeCore {
  if (!aiRuntimeCoreInstance) {
    // info 初始化 aiHelper 模块（注册所有 Provider Extension）
    initializeAiHelper();
    // info 初始化 ToolRegistry（注册内置工具）
    getToolRegistry();
    aiRuntimeCoreInstance = new AiRuntimeCore();
  }
  return aiRuntimeCoreInstance;
}

// info 重置 AiRuntimeCore 单例（用于测试和配置变更后重建）
export function resetAiRuntimeCore(): void {
  aiRuntimeCoreInstance = null;
  resetToolRegistry();
}

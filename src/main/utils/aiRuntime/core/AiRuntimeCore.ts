import { type ModelMessage, type StreamTextResult, type ToolSet } from 'ai';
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
import { loadInstalledSkills } from '../prompt/installedSkills';
import { buildSkillsIndexFragment } from '../prompt/installedSkillsBridge';
import { createToolAdapter, createNeedsApproval, wrapToolsWithHeadlessGate } from './toolAdapter';
import { mergeClientTools } from './clientTools';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { createLanguageModel } from './modelFactory';
import type { NativeModelTraceContext } from './nativeLanguageModel';
import { createProviderCompatContext } from '../compat/providerCompatRegistry';
import { collectStreamResult } from './streamCollector';
import { classifyStreamError } from './streamErrorHandler';
import { decideTransportRetry } from './llmErrorClassifyCore';
import { buildMessages, createAgent } from './messageBuilder';
import { fitRuntimeOutputTokens } from './outputBudgetWiring';
import { runFeatureIntegration } from './featureIntegration';
import { executeFeatureContributions } from './featureExecutor';
import { aiLogger } from '../../logger';
import type { AnyAgentTool } from '../../ai/tools/_shared/toolTypes';
import { initializeAiHelper } from '../../aiHelper/ai/integration';
// info 同步版 isApprovalGated：延迟曝光过滤用（需要审批的工具保持 inline，避免 tool_invoke 死锁）
import { getToolRegistry, resetToolRegistry, isApprovalGated } from './tools';
import type { ToolApplyScope, ToolEntry } from './tools/types';
import { AIControlModel } from '../../nodeServer/store/ai/control';
import { applyDeferExposition } from './tools/exposition/applyDeferExposition';
// info IDE 代理工具：每轮按活跃模型刷新分档描述（edit hashline/replace 变体）
import { refreshRegisteredOmpProxyDescriptions } from './tools/registerLegacyTools';
import { retryAsync } from '../../ai/infra/retry-enhanced';
import {
  ApiKeyRotator,
  isApiKeyQuotaError,
} from '../../ai/infra/apiKeyRotator';
import { runWithRequestContext, getRequestContextValue } from './requestContext';
import { collectFileAttachments, type FileAttachmentRef } from './attachmentRouter';
import { UsageAccumulator } from './usageObserver';
import { resolveDiscardedAttemptBilling } from './discardedAttemptCore';
import { buildTelemetry } from '../observability/runtime/buildTelemetry';
import { prepareRuntime } from './prepareRuntime';
import { withEmptyCompletionRetryModel } from './emptyCompletionRetryModel';

// info AiRuntimeCore 统一 AI 运行时核心类
// info 整合 Provider 配置解析、模型创建、ToolLoopAgent 调用、Skills 加载、工具适配

// info P2: ApiKeyRotator 进程级缓存 — 按 providerKey:modelId 共享失败状态，
// info 跨请求分担轮转，避免每次请求独立创建导致同一 Key 被并发打满
const keyRotatorCache = new Map<string, ApiKeyRotator>();

// info 生成 rotator 缓存 key，并复用或创建轮转器
function getOrCreateKeyRotator(
  providerKey: string,
  modelId: string,
  baseUrl: string | undefined,
  keys: string[],
): ApiKeyRotator | null {
  if (keys.length <= 1) {
    return null;
  }
  // info B-P2-2: 缓存 key 纳入 baseUrl — 端点变更后重建轮转器，
  // info 避免旧端点的失败计数/冷却状态污染新端点的轮转决策
  const cacheKey = `${providerKey}:${modelId}:${baseUrl ?? ''}`;
  const cached = keyRotatorCache.get(cacheKey);
  if (cached) {
    // info B2: 校验 Key 值集合一致 — 用户更新 API Key 后（数量相同但值不同）需重建轮转器
    // info 此前仅比较数量，导致缓存持有旧 Key 字符串，轮转始终打向已失效的 Key
    const cachedKeys = cached.getKeys();
    const sameKeys =
      cachedKeys.length === keys.length &&
      cachedKeys.every((k, i) => k === keys[i]);
    if (sameKeys) {
      return cached;
    }
    aiLogger.info(
      `[AiRuntimeCore] API Key 列表已变更，重建轮转器: ${providerKey}:${modelId}`,
    );
    keyRotatorCache.delete(cacheKey);
  }
  const rotator = new ApiKeyRotator(keys);
  keyRotatorCache.set(cacheKey, rotator);
  return rotator;
}

/** 读取错误对象状态码（兼容 status/statusCode 两字段） */
function readRetryStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  const record = err as { status?: unknown; statusCode?: unknown };
  const value = record.status ?? record.statusCode;
  return typeof value === 'number' ? value : undefined;
}

/**
 * 非 AiRuntimeError 的重试裁决：
 * 统一决策消费 RPC details / x-should-retry / 计费墙信号；
 * 401 保留 Key 轮转重试入口，不可分类错误保留既有保守重试。
 */
function shouldRetryNonRuntimeError(err: unknown, attempt: number): boolean {
  const status = readRetryStatus(err);
  const decision = decideTransportRetry(err, attempt);
  // info 额度墙优先终态（即使状态码为 401 也不得借轮转重放计费墙）
  if (decision.reason === 'QUOTA_EXHAUSTED') {
    return false;
  }
  if (decision.retryable) {
    return true;
  }
  // info 401 认证保留 Key 轮转重试（统一决策按终态认证处理）
  if (status === 401) {
    return true;
  }
  // info 其余 4xx 保持永久性错误语义
  if (typeof status === 'number' && status >= 400 && status < 500 && status !== 429) {
    return false;
  }
  // info 未知错误保守重试（最多 3 次）
  return decision.reason === 'UNKNOWN' && attempt < 3;
}

// info P0-A: 探测流式结果首个 part — 让模型 HTTP 错误在 retryAsync 内部暴露
// info AI SDK v6 streamText 同步返回，异步错误通过 DelayedPromise 暴露，await agent.stream() 永不 reject
// info 此处消费 fullStream 首个 part：模型 doStream 抛错时迭代会 reject，错误在此抛出交由重试层决策
// info fullStream 每次访问基于 tee 分支，peek 消耗/取消分支不影响调用方后续消费完整流
async function peekFirstStreamPart(
  streamResult: StreamTextResult<ToolSet, never>,
): Promise<void> {
  for await (const part of streamResult.fullStream) {
    if (part.type === 'error') {
      // info 流内 error part（如工具循环失败）携带原始错误，抛出以触发重试决策
      throw part.error instanceof Error
        ? part.error
        : new Error(String(part.error));
    }
    return;
  }
  // info B-P2-4: 流结束且无任何 part（HTTP 200 但内容为空）— 与 generate 路径
  // info 的空结果检查一致，抛可重试错误避免静默返回空回复
  throw new AiRuntimeError(
    'model_empty_stream',
    '[AiRuntimeCore] 流式调用返回空流（无任何 part），视为调用失败触发重试',
    undefined,
    true,
  );
}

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

  // info 加载已安装 Skills 列表
  async loadInstalledSkills(): Promise<OpenClawSkill[]> {
    return loadInstalledSkills();
  }

  // info 构建工具作用域（ToolApplyScope）
  // info 从全局 AIControl 配置读取 paintingModel / enableGenerateImage，驱动 PaintingTool 双门控
  // info 未配置绘画模型或未启用图像生成时，门控保持 fail-closed
  // info hasFileAttachments 由 streamChat 注入的请求上下文附件 allow-list 驱动 read_file 门控
  private buildToolScope(): ToolApplyScope {
    const control = AIControlModel.query();
    const attachments =
      getRequestContextValue<ReadonlyArray<FileAttachmentRef>>(
        'fileAttachments',
      ) ?? [];
    return {
      featureType: 'system',
      paintingModel: control.imageModelId || undefined,
      enableGenerateImage: control.enableGenerateImage ?? false,
      hasFileAttachments: attachments.length > 0,
    };
  }

  // info 构建 Skills 提示词片段（调用方需传入已加载的 Skills）
  buildSkillsPrompt(skills: OpenClawSkill[]): string {
    return buildSkillsIndexFragment(skills);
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
    // info 先构建 compat ToolSet（注入 conversationId 用于 needsApproval 闭包）
    const registry = getToolRegistry();
    const compatToolSet = createToolAdapter(
      tools,
      compatContext,
      undefined,
      conversationId,
    );
    for (const toolDef of tools) {
      registry.register({
        name: toolDef.name,
        namespace: 'custom',
        description: toolDef.description,
        defer: 'auto',
        // info 自定义工具填入 compat 层生成的真实 tool 实例
        // info 修复：此前 tool: undefined 导致延迟后 tool_invoke/tool_inspect 解析失败
        tool: compatToolSet[toolDef.name] as
          | (ToolEntry['tool'] & object)
          | undefined,
      });
    }

    // info 从 Registry 选择活跃工具并构建 ToolSet
    const activeScope = scope || { featureType: 'system' };
    const activeEntries = registry.selectActive(activeScope);

    // info 先构建完整 ToolSet（内置工具 + 自定义工具）
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fullToolSet: Record<string, any> = {};

    // info 添加内置工具（直接从 Registry entry.tool 获取）
    // info 审批完整性修复：legacy 内置工具（legacyToEntry 包装）未注入 needsApproval，
    // info   AI SDK 将其视为无需审批直接执行，绕过 tool-approval-request 弹窗。
    // info   对需审批且无 needsApproval 的内置工具注入 createNeedsApproval 回调，
    // info   复用会话缓存（批准后同会话自动放行）+ 全局策略快照判定，与自定义工具一致。
    // info   已有 needsApproval 的工具（如 MCP 工具）保持原样不被覆盖。
    for (const entry of activeEntries) {
      if (entry.namespace === 'custom' || !entry.tool) {
        continue;
      }
      const rawTool = entry.tool as { needsApproval?: unknown };
      if (
        isApprovalGated(entry.name).needsApproval &&
        typeof rawTool.needsApproval === 'undefined'
      ) {
        fullToolSet[entry.name] = {
          ...entry.tool,
          needsApproval: createNeedsApproval(
            { name: entry.name },
            conversationId,
          ),
        };
      } else {
        fullToolSet[entry.name] = entry.tool;
      }
    }

    // info 自定义工具走现有 compat 转换（注入 conversationId 用于 needsApproval 闭包）
    Object.assign(fullToolSet, compatToolSet);

    // info 应用延迟曝光策略：大工具集自动将部分工具延迟到 tool_search/tool_invoke
    // info applyDeferExposition per-request 注入 meta-tools（闭包捕获 allowedNames / inspectedNames）
    if (contextWindow && contextWindow > 0 && activeEntries.length > 0) {
      const entriesWithTools = activeEntries
        .filter((e) => fullToolSet[e.name])
        .map((e) => ({ ...e, tool: fullToolSet[e.name] }))
        // info 需要审批的工具不延迟（保持 inline，由 SDK 原生审批门控处理）
        // info 修复死锁：延迟工具只能经 tool_invoke 调用,而 tool_invoke 对审批工具 fail-closed
        // info 修复：此前用 filter 将需审批工具整体剔除,导致 MCP 等工具对模型完全不可见
        // info 现改为强制 defer='never' 保持 inline
        // info 自动审批工具（needsApproval=undefined）内联后由 SDK 直接执行；需审批工具内联后由 SDK 弹审批
        .map((e) =>
          isApprovalGated(e.name).needsApproval ? { ...e, defer: 'never' as const } : e,
        );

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

  // info 判定是否由 core 接管工具集构建：
  // info 只要存在工具来源信号（原始工具 / 显式客户端工具 / 调用方自建工具集）即重建
  // info 三者皆缺省视为纯文本调用，保留调用方传入的空工具集，避免注入无关内置工具
  private shouldBuildStreamToolSet(params: AiRuntimeStreamParams): boolean {
    return (
      params.rawTools !== undefined ||
      params.clientTools !== undefined ||
      Object.keys(params.tools ?? {}).length > 0
    );
  }

  // info 解析本轮最终 ToolSet：缺省 rawTools 时按空数组兜底，仍构建内置/Registry 工具集
  private resolveStreamToolSet(
    params: AiRuntimeStreamParams,
    runtimeConfig: AIAssistantRuntimeConfig,
    deferredCollector: { deferredEntries?: DeferredToolEntry[] },
  ): ToolSet {
    if (!this.shouldBuildStreamToolSet(params)) {
      return params.tools;
    }
    // info P2-7c: 调用方漏传 rawTools 时不再整体丢失内置工具，此处统一兜底并留痕
    if (params.rawTools === undefined) {
      aiLogger.info(
        '[AiRuntimeCore] 调用方未传 rawTools，已按空数组兜底构建内置/Registry 工具集',
      );
    }
    return this.buildStreamToolSet(
      params.rawTools,
      params,
      runtimeConfig,
      deferredCollector,
    );
  }

  // info 装配最终 ToolSet（内置+MCP+自定义，经全局 ToolRegistry 选择）：
  // info 渠道无头权限门（headlessToolGate）提供时在此唯一咽喉点逐工具包装，
  // info 拒绝路径以文案字符串作为工具结果返回模型（beforeExecuteTool 语义）
  private buildStreamToolSet(
    rawTools: AnyAgentTool[] | undefined,
    params: AiRuntimeStreamParams,
    runtimeConfig: AIAssistantRuntimeConfig,
    deferredCollector: { deferredEntries?: DeferredToolEntry[] },
  ): ToolSet {
    // info 缺省 rawTools 按空数组处理，内置/Registry 工具集照常构建
    const adapted = this.createToolAdapter(
      rawTools ?? [],
      runtimeConfig,
      this.buildToolScope(),
      runtimeConfig.capabilities?.contextWindow,
      typeof params.requestContext?.conversationId === 'string'
        ? params.requestContext.conversationId
        : undefined,
      deferredCollector,
    );
    // info 显式客户端工具与内置/Registry 合并（同名服务端优先，保留名拦截）
    let merged = params.clientTools
      ? mergeClientTools(adapted, params.clientTools)
      : adapted;
    // info 历史调用兜底：未提供 rawTools/clientTools 但携带自建工具集时并入，避免自定义工具丢失
    if (rawTools === undefined && params.clientTools === undefined) {
      merged = mergeClientTools(merged, params.tools ?? {});
    }
    return params.headlessToolGate
      ? wrapToolsWithHeadlessGate(merged, params.headlessToolGate)
      : merged;
  }

  // info 输出预算拟合：prompt + max_tokens 超上下文窗口时下调 max_tokens（防 provider 400）
  // info 失败回退原值，不阻断请求
  private applyOutputBudget(
    runtimeConfig: AIAssistantRuntimeConfig,
    runtimeParams: AiRuntimeStreamParams,
    messages: ModelMessage[],
  ): void {
    try {
      const fitted = fitRuntimeOutputTokens({
        contextWindow: runtimeConfig.capabilities?.contextWindow,
        maxOutputTokens: runtimeConfig.capabilities?.maxOutputTokens,
        vendorId: runtimeConfig.vendorId,
        systemPrompt: runtimeParams.systemPrompt,
        tools: runtimeParams.tools,
        messages,
        maxTokens: runtimeParams.maxTokens,
      });
      if (fitted !== runtimeParams.maxTokens) {
        runtimeParams.maxTokens = fitted;
      }
    } catch (err) {
      aiLogger.warn(
        `[AiRuntimeCore] 输出预算拟合失败，保持原 maxTokens: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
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
    // info 先从用户消息中提取文件附件 allow-list,供 read_file 工具门控与执行使用
    // info 来源：userMessage（多模态内容）+ contextMessages 中最近一条 user 消息
    const userAttachmentContent = params.userMessage ?? '';
    const attachments = collectFileAttachments(userAttachmentContent);
    if (attachments.length === 0) {
      // info 历史上下文中的 user 消息附件（多轮对话透传场景）
      const contextMessages = params.contextMessages ?? [];
      for (let i = contextMessages.length - 1; i >= 0; i -= 1) {
        const m = contextMessages[i];
        if (m.role === 'user') {
          const historyAttachments = collectFileAttachments(m.content);
          attachments.push(...historyAttachments);
          break;
        }
      }
    }
    if (attachments.length > 0) {
      params.requestContext = {
        ...params.requestContext,
        fileAttachments: attachments,
      };
    }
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
      const keyRotator = getOrCreateKeyRotator(
        initialConfig.providerKey ?? '',
        initialConfig.modelId ?? '',
        initialConfig.baseUrl,
        rotatorKeys,
      );
      if (keyRotator) {
        aiLogger.info(
          `[AiRuntimeCore] 启用 API Key 轮转: ${keyRotator.getTotalCount()} 个 Key`,
        );
      }

      // info P2: onStart 仅在尝试序列开始时触发一次（重试不重复广播），
      // info 同时重置 usage 累加器，保证重试期间 token 计数只增不减
      if (hooks) {
        await hooks.runOnStart();
      }
      usageAccumulator.reset();

      // info B-P2-7: MCP 工具同步 + Skills 加载在重试循环外执行一次
      // info 此前位于 retryAsync attempt 内，每次重试重复执行 I/O 密集操作（3 次重试重复 3 次）
      await prepareRuntime();

      // info 使用 retryAsync 包裹核心流式调用，支持自动重试
      // info g3: 提为可复用函数，onError 返回 'retry' 时执行一轮有界额外重试
      // info B-P1-1: 记录每次尝试实际使用的 Key，供轮转按 Key 值精确定位失败
      let lastAttemptKey: string | undefined;
      // info 本次调用内尝试序号（丢弃重试计费归属用）
      let streamAttempt = 0;
      const attemptStream = () => retryAsync(
        async () => {
          // info 当前尝试序号（从 0 起，每次进入重试回调递增）
          const currentAttempt = streamAttempt;
          streamAttempt += 1;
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
          // info B-P1-1: 记录本次尝试实际使用的 Key
          lastAttemptKey = runtimeConfig.apiKey;

          // info B-P2-3: 记录本次尝试起始的 usage 基线 —
          // info 若本尝试在 peek 阶段失败并重试，回滚其残留 usage，避免跨尝试双重累计
          const attemptUsageBaseline = usageAccumulator.snapshot();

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
          // info 空完成重试：包装模型流，预输出阶段丢弃空完成并重发（提交后保持实时）
          const model = withEmptyCompletionRetryModel(
            this.createModel(runtimeConfig, traceContext),
            {
              signal: params.abortSignal,
              acceptEmptyResponse: params.acceptEmptyResponse,
            },
          );

          // info P0-OTel: 构建 telemetry 配置（dev-only 启用）
          // info 按本轮活跃模型刷新 IDE 代理工具分档描述（edit hashline/replace 变体，fail-open）
          // info worker 已就绪时为毫秒级 RPC；未就绪/超时保留 catalog 静态值，不阻塞请求组装
          await refreshRegisteredOmpProxyDescriptions(runtimeConfig.modelId);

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

          // info D4: 延迟工具清单 collector — createToolAdapter 填充后注入 runtimeParams
          const deferredCollector: { deferredEntries?: DeferredToolEntry[] } =
            {};
          const runtimeParams = {
            ...params,
            // info 工具集：rawTools 缺省时兜底构建内置/Registry，并合并显式客户端工具
            tools: this.resolveStreamToolSet(
              params,
              runtimeConfig,
              deferredCollector,
            ),
            // info B-P1-3: 注入已解析的模型能力（调用方未传 runtimeConfigOverride 时
            // info 附件路由/媒体剥离仍能生效，此前默认配置路径 capabilities 恒为 undefined）
            capabilities: runtimeConfig.capabilities,
            // info D4: 非空清单由 assembleSystemPrompt 注入系统提示词
            deferredToolEntries: deferredCollector.deferredEntries,
            // info P0-OTel: 注入 telemetry（dev-only 启用 tracing）
            telemetry,
            // info A7: 注入合并后的 stopWhen（Feature 贡献 + 调用方注入）
            customStopWhen: mergedStopWhen,
            // info P1: 内层 SDK 重试交给外层 retryAsync 统一负责（避免 3×3 叠加），
            // info 调用方显式指定 maxRetries 时尊重
            maxRetries: params.maxRetries ?? 0,
          };

          const messages = await buildMessages(runtimeParams);
          // info 输出预算拟合：prompt + max_tokens 超上下文窗口时下调 max_tokens（防 provider 400）
          this.applyOutputBudget(runtimeConfig, runtimeParams, messages);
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

          // info P0-A: 探测首个 part — 模型 HTTP 错误在此暴露，外层 retryAsync 得以重试
          // info AI SDK v6 streamText 同步返回，await agent.stream() 永不 reject，
          // info 错误仅在消费 fullStream / DelayedPromise 时暴露，故需主动探测
          try {
            await peekFirstStreamPart(streamResult);
          } catch (err) {
            // info B-P2-3: 本尝试失败且将重试 — 先按基线增量结算被丢弃尝试的真实用量，
            // info 再回滚该尝试累积的 usage，保证重试新流从基线重新累计不叠加
            const discardedBilling = resolveDiscardedAttemptBilling({
              current: usageAccumulator.snapshot(),
              baseline: attemptUsageBaseline,
              attempt: currentAttempt,
            });
            usageAccumulator.restoreTo(attemptUsageBaseline);
            if (discardedBilling) {
              const discardedTotal = usageAccumulator.accumulateDiscarded(
                discardedBilling.usage,
              );
              aiLogger.warn(
                `[AiRuntimeCore] 丢弃尝试计费: attempt=${discardedBilling.attempt}, ` +
                  `input=${discardedBilling.usage.inputTokens}, ` +
                  `output=${discardedBilling.usage.outputTokens}, ` +
                  `total=${discardedBilling.usage.totalTokens}, ` +
                  `discardedTotal=${discardedTotal.totalTokens}`,
              );
              if (params.onDiscardedAttempt) {
                try {
                  params.onDiscardedAttempt(discardedBilling.usage);
                } catch (callbackError) {
                  aiLogger.warn(
                    `[AiRuntimeCore] onDiscardedAttempt 回调异常: ${
                      callbackError instanceof Error
                        ? callbackError.message
                        : String(callbackError)
                    }`,
                  );
                }
              }
            }
            throw err;
          }

          // info L6: 模型请求成功且首个响应到达，标记当前 Key 健康（用于健康窗口判定）
          if (keyRotator) {
            keyRotator.markSuccess();
          }

          // info 返回 streamResult 和收集函数
          const collectResult = async (): Promise<AiRuntimeStreamResult> => {
            try {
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
            } catch (error) {
              // info P0-A: 流中途失败（首个 part 后断流/错误）— 配额类错误标记失败并轮转 Key
              // info 避免失败 Key 在后续请求中继续命中（peek 前的调用错误已在重试层处理）
              if (keyRotator && isApiKeyQuotaError(error)) {
                const rotated = keyRotator.markFailureAndRotate(lastAttemptKey);
                aiLogger.warn(
                  `[AiRuntimeCore] 流中途配额错误，标记 Key 失败并轮转: rotated=${rotated}, ` +
                    `currentIndex=#${keyRotator.getCurrentIndex()}`,
                );
              }
              throw error;
            }
          };

          return { streamResult, collectResult };
        },
        {
          // info 默认重试 3 次，openai/anthropic 平台延迟范围
          attempts: 3,
          minDelayMs: 1000,
          maxDelayMs: 60_000,
          jitter: 0.2,
          label: 'AiRuntimeCore.streamChat',
          // info P1: 透传 abortSignal，重试等待期间用户取消可立即中断
          abortSignal: params.abortSignal,
          shouldRetry: (err, attempt) => {
            // info P1: 请求已中止则不再重试
            if (params.abortSignal?.aborted) {
              aiLogger.info(
                `[AiRuntimeCore] 请求已中止，放弃重试 (attempt=${attempt})`,
              );
              return false;
            }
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
            // info 统一重试决策消费结构化字段（RPC details / x-should-retry / 计费墙）
            const retryable = shouldRetryNonRuntimeError(err, attempt);
            if (!retryable) {
              aiLogger.info(
                `[AiRuntimeCore] 非可重试错误，放弃重试 (attempt=${attempt})`,
              );
            }
            return retryable;
          },
          onRetry: ({ attempt, maxAttempts, delayMs, err }) => {
            // info L6: 429/配额错误时切换 Key
            if (keyRotator && isApiKeyQuotaError(err)) {
              const rotated = keyRotator.markFailureAndRotate(lastAttemptKey);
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
      );

      // info g3: 首轮由 retryAsync.shouldRetry 决策（可重试错误自动重试 3 次）
      // info onError 仅在耗尽后咨询；返回 'retry' 时执行一轮有界额外重试，防止无限循环
      return attemptStream().catch(async (error) => {
        const elapsed = Date.now() - startTime;

        // info P1: 用户已中止请求时直接上抛原始错误，不做 onError 咨询与分类
        if (params.abortSignal?.aborted) {
          throw error;
        }

        // info P2-2 / N5: onError 钩子链 — 通知外部观察者并咨询 retry/abort 决策
        // info   错误隔离：onError 自身抛错不影响后续分类与上抛
        // info   'retry'：触发一轮有界额外重试（复用同一 retryAsync 配置，最多再重试 3 次）
        // info   'abort' / 其他值：直接分类上抛
        if (hooks) {
          try {
            const action = await hooks.runOnError({
              error: error instanceof Error ? error : new Error(String(error)),
            });
            if (action === 'retry') {
              aiLogger.warn(
                `[AiRuntimeCore] onError 返回 retry，执行一轮额外重试，elapsed=${elapsed}ms`,
              );
              // info P2: 二次重试失败时保留原始错误摘要，避免根因丢失
              return attemptStream().catch((error2) => {
                aiLogger.warn(
                  `[AiRuntimeCore] 额外重试仍失败: 原始错误=${String(error)}, 重试错误=${String(error2)}`,
                );
                return classifyStreamError(error2, elapsed);
              });
            }
            aiLogger.info(
              `[AiRuntimeCore] onError 钩子返回: ${action}, elapsed=${elapsed}ms`,
            );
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
      const hooks = params.hooks;

      // info g2: 解析初始 config 一次，用于决定是否启用 ApiKeyRotator
      // info rotator 在 retryAsync 外部创建（保持状态），内部每次重试读取当前 Key
      const initialConfig =
        params.runtimeConfigOverride ?? (await this.resolveRuntimeConfig());
      const rotatorKeys =
        initialConfig.apiKeys && initialConfig.apiKeys.length > 0
          ? initialConfig.apiKeys
          : initialConfig.apiKey
            ? [initialConfig.apiKey]
            : [];
      const keyRotator = getOrCreateKeyRotator(
        initialConfig.providerKey ?? '',
        initialConfig.modelId ?? '',
        initialConfig.baseUrl,
        rotatorKeys,
      );
      if (keyRotator) {
        aiLogger.info(
          `[AiRuntimeCore] generate 启用 API Key 轮转: ${keyRotator.getTotalCount()} 个 Key`,
        );
      }

      // info B-P2-7: MCP 工具同步 + Skills 加载在重试循环外执行一次
      // info 此前位于 retryAsync attempt 内，每次重试重复执行 I/O 密集操作
      await prepareRuntime();

      // info g2: 使用 retryAsync 包裹非流式调用，支持自动重试（与 streamChat 同配置）
      // info 提为可复用函数，onError 返回 'retry' 时执行一轮有界额外重试
      // info B-P1-1: 记录每次尝试实际使用的 Key，供轮转按 Key 值精确定位失败
      let lastAttemptKey: string | undefined;
      const attemptGenerate = () =>
        retryAsync(
          async () => {
            const config =
              params.runtimeConfigOverride ??
              (await this.resolveRuntimeConfig());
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
            // info B-P1-1: 记录本次尝试实际使用的 Key
            lastAttemptKey = runtimeConfig.apiKey;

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

            // info B-P2-7: MCP 工具同步 + Skills 加载移入重试循环前执行一次（见下方 attemptGenerate 之前）
            // info D4: 延迟工具清单 collector — createToolAdapter 填充后注入 runtimeParams
            const deferredCollector: {
              deferredEntries?: DeferredToolEntry[];
            } = {};
            const runtimeParams = {
              ...params,
              // info 工具集：与流式路径共用兜底与客户端合并逻辑
              tools: this.resolveStreamToolSet(
                params,
                runtimeConfig,
                deferredCollector,
              ),
              // info B-P1-3: 注入已解析的模型能力（默认配置路径附件路由/媒体剥离生效）
              capabilities: runtimeConfig.capabilities,
              // info D4: 非空清单由 assembleSystemPrompt 注入系统提示词
              deferredToolEntries: deferredCollector.deferredEntries,
              // info P0-OTel: 注入 telemetry（dev-only 启用 tracing）
              telemetry,
              // info P1: 内层 SDK 重试交给外层 retryAsync 统一负责（避免 3×3 叠加），
              // info 调用方显式指定 maxRetries 时尊重
              maxRetries: params.maxRetries ?? 0,
            };

            const messages = await buildMessages(runtimeParams);
            // info 输出预算拟合：prompt + max_tokens 超上下文窗口时下调 max_tokens（防 provider 400）
            this.applyOutputBudget(runtimeConfig, runtimeParams, messages);
            const agent = createAgent(model, runtimeParams);

            const result = await agent.generate({
              messages,
              abortSignal: params.abortSignal,
            });

            // info P0-A: 非流式空结果检查 — provider 返回 HTTP 200 但内容为空或 finishReason=error 时视为失败
            // info 触发外层 retryAsync 重试（此前 native model 吞错返回 error finishReason 空结果，generate 直接成功返回）
            const rawFinishReason = (await result.finishReason) as
              | { unified?: string }
              | string
              | undefined;
            const unifiedReason =
              typeof rawFinishReason === 'string'
                ? rawFinishReason
                : rawFinishReason?.unified;
            const isEmptyResult =
              (typeof result.text === 'string' ? result.text.length : 0) ===
                0 &&
              (result.toolCalls?.length ?? 0) === 0;
            if (
              unifiedReason === 'error' ||
              (unifiedReason === 'other' && isEmptyResult)
            ) {
              aiLogger.warn(
                `[AiRuntimeCore] generate 返回空结果（finishReason=${String(unifiedReason)}），视为调用失败触发重试`,
              );
              throw new AiRuntimeError(
                'model_empty_result',
                `[AiRuntimeCore] generate 返回空结果（finishReason=${String(unifiedReason)}），视为调用失败触发重试`,
                undefined,
                true,
              );
            }

            // info 收集工具调用记录
            const toolCallRecords: AiRuntimeToolCallRecord[] = [];
            const steps = await result.steps;
            if (steps) {
              for (const step of steps) {
                if (step.toolCalls) {
                  for (const tc of step.toolCalls) {
                    toolCallRecords.push({
                      toolName: tc.toolName,
                      // info B-P2-1: 透传 toolCallId — 与 streamChat 路径一致，
                      // info 供下游按调用粒度去重/审批（同 toolName 多次调用可区分）
                      toolCallId: (tc as { toolCallId?: string }).toolCallId,
                      args: (tc as { args?: Record<string, unknown> })
                        .args ?? {},
                      timestamp: Date.now(),
                    });
                  }
                }
              }
            }

            // info g2: 调用成功后标记当前 Key 健康（用于健康窗口判定）
            if (keyRotator) {
              keyRotator.markSuccess();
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
                  cachedWriteTokens:
                    Number(usage.inputTokenDetails?.cacheWriteTokens ?? 0) ||
                    0,
                  reasoningTokens:
                    Number(usage.outputTokenDetails?.reasoningTokens ?? 0) ||
                    0,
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
          },
          {
            // info g2: 默认重试 3 次，openai/anthropic 平台延迟范围
            attempts: 3,
            minDelayMs: 1000,
            maxDelayMs: 60_000,
            jitter: 0.2,
            label: 'AiRuntimeCore.generate',
            // info P1: 透传 abortSignal，重试等待期间用户取消可立即中断
            abortSignal: params.abortSignal,
            shouldRetry: (err, attempt) => {
              // info P1: 请求已中止则不再重试
              if (params.abortSignal?.aborted) {
                aiLogger.info(
                  `[AiRuntimeCore] generate 请求已中止，放弃重试 (attempt=${attempt})`,
                );
                return false;
              }
              // info AiRuntimeError.retryable 决定是否重试
              if (err instanceof AiRuntimeError) {
                if (!err.retryable) {
                  aiLogger.info(
                    `[AiRuntimeCore] generate 非可重试错误 ${err.code}，放弃重试 (attempt=${attempt})`,
                  );
                  return false;
                }
                return true;
              }
              // info 统一重试决策消费结构化字段（RPC details / x-should-retry / 计费墙）
              const retryable = shouldRetryNonRuntimeError(err, attempt);
              if (!retryable) {
                aiLogger.info(
                  `[AiRuntimeCore] generate 非可重试错误，放弃重试 (attempt=${attempt})`,
                );
              }
              return retryable;
            },
            onRetry: ({ attempt, maxAttempts, delayMs, err }) => {
              // info g2: 429/配额错误时切换 Key
              if (keyRotator && isApiKeyQuotaError(err)) {
                const rotated = keyRotator.markFailureAndRotate(lastAttemptKey);
                aiLogger.info(
                  `[AiRuntimeCore] generate API Key 配额错误触发轮转: rotated=${rotated}, ` +
                    `currentIndex=#${keyRotator.getCurrentIndex()}, available=${keyRotator.getAvailableCount()}/${keyRotator.getTotalCount()}`,
                );
              }
              aiLogger.warn(
                `[AiRuntimeCore] generate 第 ${attempt}/${maxAttempts} 次重试，` +
                  `延迟 ${delayMs}ms: ${err instanceof Error ? err.message : String(err)}`,
              );
            },
          },
        );

      // info g3: 首轮由 retryAsync.shouldRetry 决策（可重试错误自动重试 3 次）
      // info onError 仅在耗尽后咨询；返回 'retry' 时执行一轮有界额外重试，防止无限循环
      return attemptGenerate().catch(async (error) => {
        const elapsed = Date.now() - startTime;

        // info P1: 用户已中止请求时直接上抛原始错误，不做 onError 咨询与分类
        if (params.abortSignal?.aborted) {
          throw error;
        }

        // info g3: onError 钩子链 — 通知外部观察者并咨询 retry/abort 决策
        // info 'retry'：触发一轮有界额外重试；'abort' / 其他值：分类上抛
        if (hooks) {
          try {
            const action = await hooks.runOnError({
              error: error instanceof Error ? error : new Error(String(error)),
            });
            if (action === 'retry') {
              aiLogger.warn(
                `[AiRuntimeCore] generate onError 返回 retry，执行一轮额外重试，elapsed=${elapsed}ms`,
              );
              // info P2: 二次重试失败时保留原始错误摘要，避免根因丢失
              return attemptGenerate().catch((error2) => {
                aiLogger.warn(
                  `[AiRuntimeCore] generate 额外重试仍失败: 原始错误=${String(error)}, 重试错误=${String(error2)}`,
                );
                return classifyStreamError(error2, elapsed, '非流式调用失败');
              });
            }
            aiLogger.info(
              `[AiRuntimeCore] generate onError 钩子返回: ${action}, elapsed=${elapsed}ms`,
            );
          } catch (hookErr) {
            aiLogger.warn(
              `[AiRuntimeCore] generate onError 钩子执行异常: ${hookErr instanceof Error ? hookErr.message : String(hookErr)}`,
            );
          }
        }

        // info retryAsync 耗尽重试次数后抛出，统一分类
        classifyStreamError(error, elapsed, '非流式调用失败');
      });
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

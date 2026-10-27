// info 通用 FeatureAgent 工厂 — 所有 Feature（Edge/Desktop/Wallpaper/App/Terminal）的统一 Agent 实现
// info 核心流式对话逻辑（mid-stream break + 审批等待 + sessionManager）在此处统一
// info 各 Feature 通过 FeatureAgentConfig 注入差异化的 prompt / tools / userMessage builder

import type { ModelMessage, PrepareStepFunction, ToolSet } from 'ai';
import type { FeatureAgent, FeatureAgentConfig } from './shared/featureAgent';
import { AiRuntimeCore, getAiRuntimeCore } from '../core/AiRuntimeCore';
import { getSqliteBackend } from '../core/session';
import { createToolAdapter, clearApprovedTools, clearAllApprovedTools } from '../core/toolAdapter';
import { getToolRegistry } from '../core/tools';
import {
  clearAllSessionApprovals,
  clearSessionApprovals,
} from '../core/tools/approvalSessionMemory';
import type { AnyAgentTool } from '../../ai/tools/_shared/toolTypes';
import type { OpenClawSkill } from '../core/types';
import { AiRuntimeError } from '../core/types';
import type { TerminalChatParams } from './terminal/types';
import type { EdgeChatSseEvent } from './edge/types';
import { assembleSystemPrompt } from '../core/promptAssembler';
import { prepareRuntime } from '../core/prepareRuntime';
import { adaptChatStream } from '../core/chatStreamAdapter';
import { AsyncQueue } from '../core/stream/AsyncQueue';
import { runWithToolExecStreamContext } from '../../ai/utils/interaction';
import { resolveRuntimeConfigForAccount } from '../core/resolveAIAssistantRuntimeConfig';
import { resolveFeatureAgentRuntimeConfig } from './featureAgentModelResolution';
import { prependProviderIdentitySystemPrompt } from '../ide/chat/providerIdentityRuntime';
import { injectSpawnToolIfAbsent } from './subagents/subagentToolInjector';
import {
  getOrCreateClaudeCodeAgent,
  readClaudePermissionMode,
} from '../runtimes/claudeCode/claudeCodeAgentRegistry';
import { deriveRouteFacts } from '../runtimes/claudeCode/settingsBuilder';
import { aiLogger } from '../../logger';
import type { PersistentMessage } from '../core/session/types';
import {
  buildAgentChatHooks,
  createAssistantScope,
} from '../../aiHelper/aiRuntime/core/hooks';
import { getStreamManager } from '../core/stream';
import type { ChatChunk } from '../core/stream';
import { SessionManager, type SessionMeta } from '../core/sessionManager';
import {
  trimMessagesByTokens,
  decideCompression,
} from '../core/contextCompressor';
import {
  maybeRenameFromSummary,
  clearNamingRecord,
  clearAllNamingRecords,
} from '../core/sessionNamingService';
import { AIKnowledgeStore } from '../../nodeServer/store/ai/knowledge';

// info 构建知识库上下文文本（注入到用户消息中，告知 AI 模型已选知识库）
async function buildKnowledgeBaseContext(
  knowledgeBaseIds?: number[],
): Promise<string> {
  if (!knowledgeBaseIds || knowledgeBaseIds.length === 0) return '';

  const names: string[] = [];
  for (const id of knowledgeBaseIds) {
    try {
      const base = await AIKnowledgeStore.getKnowledgeDetail(id);
      if (base) {
        names.push(`- ${base.name}（ID: ${id}）`);
      }
    } catch {
      // info 单个知识库查询失败不影响整体
    }
  }

  if (names.length === 0) return '';

  return `\n\n【已选知识库】\n${names.join('\n')}\n（调用 kb__search 工具时使用上述 ID 进行搜索）`;
}

// info 构建引用上下文文本（注入到用户消息中，告知 AI 模型用户引用的历史对话）
async function buildReferenceContext(
  references?: { id: string; promptText: string }[],
): Promise<string> {
  if (!references || references.length === 0) return '';

  const backend = getSqliteBackend();
  const parts: string[] = [];

  for (const ref of references) {
    try {
      const messages = await backend.listMessages(ref.id);
      if (!messages || messages.length === 0) continue;

      // info 提取对话摘要（取最近 5 轮对话，截断过长内容）
      const recentMessages = messages.slice(-10);
      const dialogLines = recentMessages.map((m) => {
        const roleLabel = m.role === 'user' ? '用户' : 'AI';
        const contentPreview = (m.content as string)?.slice(0, 200) ?? '';
        return `  ${roleLabel}: ${contentPreview}${(m.content as string)?.length > 200 ? '...' : ''}`;
      });

      parts.push(
        `【引用对话：${ref.promptText}】（ID: ${ref.id}）\n${dialogLines.join('\n')}`,
      );
    } catch {
      // info 单个引用查询失败不影响整体
    }
  }

  if (parts.length === 0) return '';

  return `\n\n【引用历史对话】\n${parts.join('\n\n')}`;
}

// ─── 默认值 ───

const DEFAULT_MAX_STEPS = 5;
const DEFAULT_SESSION_MAX = 50;
const DEFAULT_SESSION_TURNS = 50;
const DEFAULT_SESSION_TTL = 60 * 60 * 1000; // 1小时

// info SqliteBackend 单例已迁移至 session/index.ts（getSqliteBackend）
// info A10: 供 main.ts boot 时 reconcile 使用，避免重复定义单例

// info F38 修复：spawn_subagent 工具注入逻辑移至独立工具文件（subagentToolInjector）
// info 供 getTools(mode) 与 chat() 问答模式主流程共用，避免工具注入逻辑漂移

// ─── 通用 FeatureAgent 创建工厂 ───

/**
 * 从 ToolRegistry 查找单个 MCP 工具（审批后主动执行的兜底路径）
 * 说明：对话 ToolSet 中的 MCP 工具由 AiRuntimeCore.buildStreamToolSet 经
 * registry.selectActive 注入（rawTools 机制），此处仅负责审批后主动执行的按名查找
 * @param name - 工具名（mcp__<server>__<tool> 命名格式）
 * @returns 兼容 AnyAgentTool.execute 的工具包装；未找到时返回 undefined
 */
function findRegistryMcpTool(name: string): AnyAgentTool | undefined {
  if (!name.startsWith('mcp__')) {
    return undefined;
  }
  try {
    const entry = getToolRegistry().getByName(name);
    const sdkTool = entry?.tool as
      | { execute?: (input: Record<string, unknown>) => Promise<unknown> }
      | undefined;
    if (!sdkTool || typeof sdkTool.execute !== 'function') {
      return undefined;
    }
    return {
      name,
      description: entry?.description ?? '',
      execute: (input: Record<string, unknown>) => sdkTool.execute!(input),
    } as AnyAgentTool;
  } catch {
    return undefined;
  }
}

// info 创建 FeatureAgent — 所有 Feature 共用此工厂
// info 核心 chat() 流式对话逻辑在此统一实现
export function createFeatureAgent(
  config: FeatureAgentConfig,
  core?: AiRuntimeCore,
): FeatureAgent {
  const runtimeCore = core ?? getAiRuntimeCore();
  const {
    featureType,
    maxSteps = DEFAULT_MAX_STEPS,
    buildSystemPrompt,
    getTools: getFeatureTools,
    buildUserMessage,
    getAvailableSkills: getFeatureSkills,
    sessionConfig,
    prepareStepHook,
    customStopWhenHook,
    subagentAccess,
  } = config;

  // info 会话管理器，按 conversationId 隔离（注入 SQLite 持久化后端 + featureType）
  const sessionManager = new SessionManager(
    {
      maxSessions: sessionConfig?.maxSessions ?? DEFAULT_SESSION_MAX,
      maxTurns: sessionConfig?.maxTurns ?? DEFAULT_SESSION_TURNS,
      ttlMs: sessionConfig?.ttlMs ?? DEFAULT_SESSION_TTL,
    },
    getSqliteBackend(),
    featureType,
  );

  return {
    featureType,

    // info 获取系统提示词（统一组装：personality → basePrompt → skills → 子智能体调度）
    async getSystemPrompt(params?: Record<string, unknown>): Promise<string> {
      const basePrompt = await buildSystemPrompt(params);

      // info 统一组装（personality 最高优先级 → basePrompt → skills → subagent，不含 memory）
      return assembleSystemPrompt({
        basePrompt,
        featureType,
        injectMemory: false,
        subagentAccess,
      });
    },

    // info 获取工具集（支持按工作模式过滤，F38 注入 spawn_subagent 工具）
    getTools(mode?: string): AnyAgentTool[] {
      const baseTools = getFeatureTools(undefined, mode);
      return subagentAccess
        ? injectSpawnToolIfAbsent(baseTools, subagentAccess)
        : baseTools;
    },

    // info 按名称查找工具 — 审批通过后主动执行工具时使用
    // info 透传 featureKey/mode 以保证过滤逻辑与 chat() 内部一致
    // info Feature 工具池未命中时兜底 ToolRegistry 的 mcp:* 工具
    // info （MCP 工具由 AiRuntimeCore.buildStreamToolSet 注入 ToolSet，但不在 Feature 工具池内，
    // info  缺此兜底会导致"MCP 工具审批通过后不真实执行"）
    findTool(
      name: string,
      featureKey?: string,
      mode?: string,
    ): AnyAgentTool | undefined {
      const tools = getFeatureTools(featureKey, mode);
      const found = tools.find((t) => t.name === name);
      if (found) {
        return found;
      }
      return findRegistryMcpTool(name);
    },

    // info 获取可用 Skills（默认从 skillLoader 加载，Agent 可覆盖）
    async getAvailableSkills(): Promise<OpenClawSkill[]> {
      if (getFeatureSkills) {
        return getFeatureSkills();
      }
      try {
        // info 默认加载所有已启用的 Skills
        const { allSkills } = await prepareRuntime();
        return allSkills;
      } catch (err) {
        aiLogger.warn(
          `[TerminalAiAgent] getAvailableSkills 加载失败: ${String(err)}`,
        );
        return [];
      }
    },

    // info 流式对话 — 核心实现
    // info 重构：ALS 包裹对话流程（工具 execute 时 ToolExecStreamContext 保持，emit 可广播进度）
    // info async generator 的 yield 会破坏 ALS store 边界，故对话体 push 到 AsyncQueue，chat generator yield* 消费
    async *chat(params: TerminalChatParams): AsyncIterable<EdgeChatSseEvent> {
      const startTime = Date.now();
      const conversationId = params.conversationId ?? 'default';

      // info F15: StreamManager 旁路广播
      const streamManager = getStreamManager();
      streamManager.createExecution(conversationId, 'default');
      streamManager.updateStatus(conversationId, 'streaming');

      // info P0-P: Plan 模式路由 — 当 permissionMode === 'plan' 时经由 ClaudeCodeAgent 处理
      // info 实例从注册表获取/创建（复用同一连接，支持权限子模式热更新）
      if (params.permissionMode === 'plan') {
        const claudeCodeAgent = getOrCreateClaudeCodeAgent(featureType);
        const runtimeConfigOverride = params.modelId
          ? await resolveRuntimeConfigForAccount(params.modelId)
          : undefined;
        const gatewayModel = runtimeConfigOverride?.modelId;
        // info 内层权限子模式从 agent 配置读取（持久化于 agentTable.configuration.claude_permission_mode）
        const claudePermissionMode = await readClaudePermissionMode(featureType);
        const result = await claudeCodeAgent.streamChat({
          userMessage: params.message,
          systemPrompt: '',
          reuseSession: true,
          sessionSettings: {
            cwd: process.cwd(),
            permissionMode: claudePermissionMode,
            // info P1: Plan 模式多模型参数
            planModel: params.planModelId,
            smallModel: params.smallModelId,
            // info Gateway 路由专用：通过 ANTHROPIC_CUSTOM_HEADERS 传递给 Gateway
            providerKey: runtimeConfigOverride?.providerKey,
            routeFacts: deriveRouteFacts({
              baseUrl: runtimeConfigOverride?.baseUrl,
              apiKey: runtimeConfigOverride?.apiKey,
              // info SDK 的 ANTHROPIC_MODEL 必须是纯模型名，providerId 通过 customHeaders 传递
              model: gatewayModel,
              protocol: runtimeConfigOverride?.apiProtocol,
            }),
          },
          override: {
            // info 同步 override.model，保持与 routeFacts.model 一致
            model: gatewayModel,
            baseUrl: runtimeConfigOverride?.baseUrl,
            apiKey: runtimeConfigOverride?.apiKey,
          },
          abortSignal: params.signal,
        });
        const reader = result.streamResult.getReader();
        try {
          while (true) {
            // info 检查 abort 信号，避免取消后仍继续 yield
            if (params.signal?.aborted) {
              yield {
                type: 'error' as const,
                message: '用户已取消请求',
                code: 'ABORTED',
              };
              streamManager.updateStatus(conversationId, 'error');
              return;
            }

            const { done, value } = await reader.read();
            if (done) break;

            // info 仅透传 text-delta 文本块
            if (value && value.type === 'text-delta') {
              yield { type: 'text-delta' as const, content: value.delta };
            }
          }
        } catch (err) {
          // info 异常时补发 error 事件，避免前端永远 loading
          // info 从 AiRuntimeError 提取结构化字段（与主流程 catch 一致）
          const runtimeError = err instanceof AiRuntimeError ? err : null;
          const errorCode = runtimeError?.code ?? 'CLAUDE_CODE_STREAM_ERROR';
          const errorMsg =
            err instanceof Error ? err.message : 'Claude Code 流式异常';
          aiLogger.warn(`[featureAgent] Plan 模式流式异常: ${errorMsg}`);
          yield {
            type: 'error' as const,
            message: errorMsg,
            code: errorCode,
            statusCode: runtimeError?.statusCode,
            retryable: runtimeError?.retryable,
            retryAfterMs: runtimeError?.retryAfterMs,
          };
          streamManager.updateStatus(conversationId, 'error');
          return;
        } finally {
          reader.releaseLock();
        }

        // info 正常结束发送 done 事件
        yield { type: 'done' as const, finishReason: 'stop' };
        streamManager.updateStatus(conversationId, 'done');
        return;
      }

      // info AsyncQueue：ALS.run 内 push 事件，generator yield* 消费（保持流式）
      const queue = new AsyncQueue<EdgeChatSseEvent>();

      // info ALS 包裹整个对话流程（含 streamChat + 消费），工具 execute 时 ToolExecStreamContext 保持
      // info 工具 emit（FFmpeg/Pandoc 进度）经 StreamManager 旁路广播（与 token-usage 同模式）
      void runWithToolExecStreamContext(
        { streamManager, topicId: conversationId, executionId: 'default' },
        async () => {
          // info 流式 assistant 消息 ID（先创建空记录，流结束后更新内容）
          let streamingAssistantMessageId: string | undefined;
          // info 已累积的部分回复（catch 中回写）
          let partialAssistantContent = '';
          try {
            // info 提取工作模式（默认 resident）
            const mode = params.mode ?? 'resident';

            // info 解析模型运行时配置（OpenClaw 平台账户优先，未命中回退 IDE 设置本地 Provider 含 OAuth），
            // info 身份预设（全局 providerIdentity + 每提供商覆盖）无条件应用
            const resolution = await resolveFeatureAgentRuntimeConfig(
              params.modelId,
            );

            // info 所选模型必须能解析到 provider 账户（平台账户或 IDE 本地 Provider），
            // info 禁止回退到废弃的 legacy 字段（AICONTROLSTORE.modelId / aiHelperUrl），
            // info 否则会用废弃字段拼出 model/endpoint 错配（如 deepseek-v3.2 发到 bigmodel coding），触发无关 HTTP 400
            if (params.modelId && !resolution) {
              throw new Error(
                `无法解析模型「${params.modelId}」的 provider 账户（可能未在 openclaw.json 启用、IDE 设置缺少本地 Provider 配置、或缺少 API Key），请在「模型」或 IDE 设置中检查该模型配置`,
              );
            }

            // info 统一以解析结果为运行时配置覆盖（未指定 modelId 时同样携带默认账户 + 身份头）
            const runtimeConfigOverride = resolution?.config;

            // info 统一组装系统提示词（personality → basePrompt → skills → memory）
            // info F38 修复：补传 subagentAccess，使子智能体调度提示词进入问答模式系统提示词
            const basePrompt = await buildSystemPrompt({
              cwd: params.cwd,
              terminalTitle: params.terminalTitle,
              mode,
            } as Record<string, unknown>);

            let systemPrompt = await assembleSystemPrompt({
              basePrompt,
              featureType,
              userMessage: params.message ?? '',
              injectMemory: true,
              ...(subagentAccess ? { subagentAccess } : {}),
            });

            // info 网络搜索开关：用户已启用时注入提示，告知模型可调用 web__search 工具
            if (params.webSearch) {
              systemPrompt +=
                '\n\n## 网络搜索\n用户已启用网络搜索。当需要最新信息或实时数据时，请优先调用 web__search 工具获取结果后再回答。';
            }

            // info 身份预设系统提示前缀注入（幂等；resolution 无有效身份时跳过）
            if (resolution?.providerIdentity) {
              systemPrompt = prependProviderIdentitySystemPrompt(
                resolution.providerIdentity,
                systemPrompt,
              );
            }

            // info 准备工具集（透传 mode 以条件注入 CLI 管理工具）
            // info F38 修复：复用 injectSpawnToolIfAbsent 的 spawn_subagent 注入逻辑，
            // info 使问答模式主流程（App/Terminal/Desktop/Wallpaper）也能获得子智能体委派能力
            const featureKey = params.terminalKey;
            const rawTools = getFeatureTools(featureKey, mode);
            // info permissionMode 三档免审批透传（refactor-edge-agent-shared-base）
            // info 仅 auto/explore 生效，ask/未设置传 undefined，行为与迁移前一致
            const featurePermissionMode = (
              params as unknown as { permissionMode?: string }
            ).permissionMode;
            const effectivePermissionMode =
              featurePermissionMode === 'auto' ||
              featurePermissionMode === 'explore'
                ? featurePermissionMode
                : undefined;

            const tools = createToolAdapter(
              injectSpawnToolIfAbsent(rawTools, subagentAccess),
              undefined,
              undefined,
              conversationId,
              effectivePermissionMode,
            );

            // info MCP 工具由 streamChat 的 rawTools 机制注入：
            // info AiRuntimeCore.buildStreamToolSet 会经 registry.selectActive 全量取活跃条目（含 mcp:*），
            // info 因此此处无需（也不应）手动合并 MCP 工具

            // info 统一从后端 DB 读取历史消息（单一权威源，不再信任前端注入的 history）
            // info 多模态附件上下文由 DB 中 user 消息的 parts 字段保留，getMessages 返回纯文本时附件丢失为已知限制
            // info 按活跃分支路径取数：被重新生成停用的旧兄弟行不进入上下文
            // info D8：steer 续跑轮排除 steer 行（steer 文本经 userMessage 参数注入，避免模型看到两次）
            const contextMessages = await sessionManager.getActiveBranchMessages(
              conversationId,
              params.steerExcludeMessageId
                ? [params.steerExcludeMessageId]
                : undefined,
            );

            // info 构建本轮用户消息（Feature 特定的上下文拼接）
            let userMessage = buildUserMessage(params);
            // info 注入知识库上下文（告知 AI 模型用户已选的知识库）
            const kbContext = await buildKnowledgeBaseContext(
              params.knowledgeBaseIds,
            );
            if (kbContext) {
              if (typeof userMessage === 'string') {
                userMessage = userMessage + kbContext;
              } else {
                // info 多模态消息：在第一个 text part 后追加
                userMessage = [
                  ...userMessage,
                  { type: 'text' as const, text: kbContext },
                ];
              }
            }
            // info 注入引用对话上下文（告知 AI 模型用户引用的历史对话）
            const refContext = await buildReferenceContext(params.references);
            if (refContext) {
              if (typeof userMessage === 'string') {
                userMessage = userMessage + refContext;
              } else {
                // info 多模态消息：追加引用上下文
                userMessage = [
                  ...userMessage,
                  { type: 'text' as const, text: refContext },
                ];
              }
            }
            // info [调试] 打印用户消息入参摘要（含附件路径信息）
            if (Array.isArray(userMessage)) {
              const partSummary = userMessage.map((p) => {
                const unknownPart = p as unknown as Record<string, unknown>;
                if (unknownPart.type === 'text')
                  return `text(${String(unknownPart.text ?? '').slice(0, 60)}...)`;
                if (unknownPart.type === 'image')
                  return `image(mime=${String(unknownPart.mimeType ?? '')}, src=${String(unknownPart.image ?? '').slice(0, 60)}...)`;
                if (unknownPart.type === 'file')
                  return `file(mime=${String(unknownPart.mimeType ?? '')}, data=${String(unknownPart.data ?? '').slice(0, 60)}...)`;
                return `${String(unknownPart.type ?? '')}(...)`;
              });
              aiLogger.info(
                `[${featureType}] 用户消息多模态 parts=${partSummary.length}: ${partSummary.join(' | ')}`,
              );
            } else {
              const preview = userMessage.slice(0, 120);
              aiLogger.info(
                `[${featureType}] 用户消息文本: "${preview}${userMessage.length > 120 ? '...' : ''}"`,
              );
            }

            // info P0-H: 上下文压缩 — 在发送请求前自动裁剪超出 token 限制的历史消息
            const compressionContextWindow =
              runtimeConfigOverride?.capabilities?.contextWindow ??
              (await runtimeCore.resolveRuntimeConfig()).capabilities
                ?.contextWindow ??
              32_000;

            // info 方案 B：Token 级裁剪 — 保留最近消息，丢弃超出窗口的旧消息
            let finalContextMessages =
              contextMessages.length > 0 ? contextMessages : undefined;
            if (finalContextMessages && finalContextMessages.length > 0) {
              const decision = decideCompression(
                finalContextMessages,
                systemPrompt,
                typeof userMessage === 'string' ? userMessage : '',
                {
                  contextWindow: compressionContextWindow,
                  minKeepPairs: 3,
                },
              );

              aiLogger.info(
                `[${featureType}] 上下文压缩评估: ` +
                  `contextWindow=${compressionContextWindow}, ` +
                  `adaptiveRatio=${decision.adaptiveRatio}, ` +
                  `estimatedTokens=${decision.currentTokens}, ` +
                  `triggerTokens=${decision.trimTargetTokens}, ` +
                  `shouldTrim=${decision.shouldTrim}, ` +
                  `conversationId=${conversationId}`,
              );

              if (decision.shouldTrim) {
                const trimResult = trimMessagesByTokens(
                  finalContextMessages,
                  decision.trimTargetTokens,
                  3,
                );

                if (trimResult.trimmedCount > 0) {
                  aiLogger.info(
                    `[${featureType}] 上下文已裁剪: ` +
                      `${finalContextMessages.length} → ${trimResult.messages.length} 条, ` +
                      `trimmed=${trimResult.trimmedCount}, ` +
                      `tokens=${trimResult.estimatedTokens}/${decision.trimTargetTokens}`,
                  );
                  finalContextMessages = trimResult.messages;
                }
              }
            }

            // info 记忆自动保存提示（参考 openclaw 的 pre-compaction memory flush）
            // info 当消息数量接近 compact 阈值时，提示 agent 主动保存重要上下文到记忆
            const flushThreshold =
              (sessionConfig?.maxTurns ?? DEFAULT_SESSION_TURNS) * 2;
            const flushWarnThreshold = Math.floor(flushThreshold * 0.8);
            if (
              finalContextMessages &&
              finalContextMessages.length >= flushWarnThreshold
            ) {
              systemPrompt +=
                '\n\n## 记忆保存提示\n当前对话即将被压缩，请检查本轮对话中是否有值得长期保留的内容（用户偏好、项目事实、重要决策等），如有请调用 memory__save 工具保存。';
              aiLogger.info(
                `[${featureType}] 记忆 flush 提示已注入: messages=${finalContextMessages.length}, warnThreshold=${flushWarnThreshold}`,
              );
            }

            // info F14: 构建 Agent hooks（实时 Token 推送队列）
            const pendingTokenEvents: EdgeChatSseEvent[] = [];
            const scope = createAssistantScope(featureType);
            // info 网络搜索开关：注入 assistant settings，供 anthropicHeaders 等 provider 能力消费
            if (params.webSearch) {
              (scope.assistant as Record<string, unknown>).settings = {
                enableWebSearch: true,
              };
            }
            const { runner, tokenObserver } = buildAgentChatHooks(scope, {
              onTokenUsage: (usage) => {
                const tokenEvent: EdgeChatSseEvent = {
                  type: 'token-usage',
                  inputTokens: usage.inputTokens,
                  outputTokens: usage.outputTokens,
                  cachedTokens: usage.cachedTokens,
                  reasoningTokens: usage.reasoningTokens,
                  totalTokens: usage.totalTokens,
                };
                streamManager.broadcastChunk(conversationId, 'default', {
                  topicId: conversationId,
                  executionId: 'default',
                  chunk: tokenEvent as ChatChunk,
                });
                pendingTokenEvents.push(tokenEvent);
              },
            });

            // info 请求级 maxSteps 覆盖（未指定则使用 Agent 配置默认值）
            const effectiveMaxSteps =
              ((params as unknown as Record<string, unknown>).maxSteps as
                number | undefined) ?? maxSteps;

            // info F37：prepareStepHook 解析（终端不提供 → undefined → 行为不变）
            let edgePrepareStep: PrepareStepFunction<ToolSet> | undefined;
            if (prepareStepHook) {
              try {
                edgePrepareStep = await prepareStepHook(
                  params as unknown as Record<string, unknown>,
                );
              } catch (err) {
                aiLogger.warn(
                  `[${featureType}] prepareStepHook 解析失败，降级为无 prepareStep: ${err instanceof Error ? err.message : String(err)}`,
                );
              }
            }

            // info 调用 AiRuntimeCore 进行流式对话
            const { streamResult, collectResult } =
              await runtimeCore.streamChat({
                systemPrompt,
                userMessage,
                tools,
                rawTools,
                maxSteps: effectiveMaxSteps,
                abortSignal: params.signal,
                temperature: params.temperature,
                maxTokens: params.maxTokens,
                reasoningEffort: params.reasoningEffort,
                contextMessages:
                  finalContextMessages && finalContextMessages.length > 0
                    ? finalContextMessages
                    : undefined,
                runtimeConfigOverride: runtimeConfigOverride ?? undefined,
                hooks: runner,
                // info 会话/视图上下文经 ALS 注入：工具 execute 期经 getRequestContextValue 读取
                // info tabId 为 Edge 特有字段（权限三档同模式断言读取），其他 Feature 无此键行为不变
                requestContext: {
                  conversationId,
                  ...(((params as unknown as { tabId?: string }).tabId)
                    ? { tabId: (params as unknown as { tabId?: string }).tabId }
                    : {}),
                },
                prepareStep: edgePrepareStep,
                customStopWhen: customStopWhenHook?.(),
              });

            // info 分支场景（regenerate/resend）：前端已通过 createSibling 创建用户消息分支
            // info 此处跳过用户消息写入，仅将 assistant 关联到 parentAnchorId
            // info 审批续轮（skipUserPersist）：继续消息为合成上下文，不落库
            const hasParentAnchor = !!params.parentAnchorId;
            if (!hasParentAnchor && !params.skipUserPersist) {
              // info 追加用户消息到会话历史
              // info clientMessageId：渲染端本地消息 ID，按此持久化统一两套 ID 体系（分支重生成依赖）
              await sessionManager.appendMessage(
                conversationId,
                {
                  role: 'user',
                  content: userMessage,
                },
                undefined,
                params.clientMessageId
                  ? { clientMessageId: params.clientMessageId }
                  : undefined,
              );
            }

            // info 流开始前创建空 assistant 记录（status=pending），确保无论流如何结束 DB 中都有占位
            // info 分支场景：在 parentAnchorId（user 锚点）下创建 assistant 兄弟占位（siblings group 继承/分配）
            if (hasParentAnchor && params.parentAnchorId) {
              streamingAssistantMessageId = await sessionManager.appendSiblingAssistant(
                conversationId,
                params.parentAnchorId,
                'pending',
              );
              // info 锚点非法时回退普通占位（不阻塞对话，保留既有行为）
              if (!streamingAssistantMessageId) {
                streamingAssistantMessageId = await sessionManager.appendMessage(
                  conversationId,
                  { role: 'assistant', content: '' },
                  'pending',
                );
              }
            } else {
              streamingAssistantMessageId = await sessionManager.appendMessage(
                conversationId,
                { role: 'assistant', content: '' },
                'pending',
              );
            }
            aiLogger.info(
              `[${featureType}] 创建空 assistant 记录: conversationId=${conversationId}, messageId=${streamingAssistantMessageId ?? 'undefined'}`,
            );

            // info 收集助手的完整回复文本
            const textAcc = { text: '' };
            // info P0: 跟踪本轮是否有工具调用，用于空回复检测
            let hasToolCall = false;

            // info 消费流式输出（yield → queue.push，保持流式 + ALS context）
            // info 审批等待在外层 SSE 处理器（runFeatureChatStream）的 while 循环中实现
            let tokenUsageEmitted = false;
            for await (const event of adaptChatStream(
              streamResult,
              { signal: params.signal },
              textAcc,
            )) {
              // info 排空实时 Token 事件队列 — 在 done/error 之前推送
              while (pendingTokenEvents.length > 0) {
                const tokenEvent = pendingTokenEvents.shift()!;
                streamManager.broadcastChunk(conversationId, 'default', {
                  topicId: conversationId,
                  executionId: 'default',
                  chunk: tokenEvent as ChatChunk,
                });
                queue.push(tokenEvent);
                tokenUsageEmitted = true;
              }

              streamManager.broadcastChunk(conversationId, 'default', {
                topicId: conversationId,
                executionId: 'default',
                chunk: event as ChatChunk,
              });
              queue.push(event);

              if (event.type === 'tool-call') {
                hasToolCall = true;
              }

              if (event.type === 'tool-approval-request') {
                aiLogger.info(
                  `[${featureType}] 审批请求（SDK 已结束本步）: toolName=${event.toolName}`,
                );
                // info 修复：纯工具审批回合 SDK 只产生 tool-approval-request part（不产生 tool-call part）
                // info 若此处不置位，下方 !fullResponse && !hasToolCall 会把审批等待误判为 AI 空回复错误
                hasToolCall = true;
              }

              if (event.type === 'done' || event.type === 'error') {
                break;
              }
            }
            // info 排空流结束后的残余 Token 事件
            while (pendingTokenEvents.length > 0) {
              const tokenEvent = pendingTokenEvents.shift()!;
              queue.push(tokenEvent);
              tokenUsageEmitted = true;
            }

            const fullResponse = textAcc.text;
            partialAssistantContent = fullResponse;

            // info 收集最终结果
            const result = await collectResult();
            // info 兜底：如 onStepFinish 未触发任何 Token 回调，在此推送最终用量
            if (!tokenUsageEmitted) {
              const usage = tokenObserver.getCumulative();
              if (usage.totalTokens > 0) {
                const tokenEvent: EdgeChatSseEvent = {
                  type: 'token-usage',
                  inputTokens: usage.inputTokens,
                  outputTokens: usage.outputTokens,
                  cachedTokens: usage.cachedTokens,
                  reasoningTokens: usage.reasoningTokens,
                  totalTokens: usage.totalTokens,
                };
                streamManager.broadcastChunk(conversationId, 'default', {
                  topicId: conversationId,
                  executionId: 'default',
                  chunk: tokenEvent as ChatChunk,
                });
                queue.push(tokenEvent);
              }
            }

            // info 回填 assistant 完整回复（覆盖流开始前创建的空记录）
            // info 区分终止原因：用户手动停止 → aborted，异常报错 → error（catch 块），正常完成 → complete
            if (streamingAssistantMessageId) {
              const finalStatus = params.signal?.aborted
                ? 'aborted'
                : fullResponse || hasToolCall
                  ? 'complete'
                  : 'error';
              aiLogger.info(
                `[${featureType}] 回填 assistant: messageId=${streamingAssistantMessageId}, content.length=${(fullResponse ?? '').length}, status=${finalStatus}`,
              );
              await sessionManager.updateMessageContent(
                streamingAssistantMessageId,
                fullResponse || '',
                finalStatus,
              );
            } else {
              aiLogger.warn(
                `[${featureType}] streamingAssistantMessageId 为空，无法回填 assistant 消息`,
              );
            }

            // info 非阻塞触发 AI 自动命名
            maybeRenameFromSummary({
              conversationId,
              sessionManager,
              featureType,
              modelId: params.modelId,
            }).catch((err) =>
              aiLogger.warn(
                `[${featureType}] 自动命名异常: ${err instanceof Error ? err.message : String(err)}`,
              ),
            );

            // info 方案 A：异步触发对话摘要压缩（compact）
            const compactThreshold =
              (sessionConfig?.maxTurns ?? DEFAULT_SESSION_TURNS) * 2;
            // info 压缩触发计数基于活跃分支路径（停用分支行不参与）
            const currentMessages =
              await sessionManager.getActiveBranchMessages(conversationId);
            if (currentMessages && currentMessages.length >= compactThreshold) {
              aiLogger.info(
                `[${featureType}] 触发异步 compact: messages=${currentMessages.length}, ` +
                  `threshold=${compactThreshold}, conversationId=${conversationId}`,
              );
              sessionManager
                .compact(
                  conversationId,
                  async (messages: ModelMessage[]): Promise<string> => {
                    try {
                      const config = await runtimeCore.resolveRuntimeConfig();
                      const compactResult = await runtimeCore.generate({
                        systemPrompt:
                          '你是一个对话摘要助手。请将以下对话历史压缩为简洁的摘要，保留关键决策、问题和结论。使用中文输出，不超过 500 字。',
                        userMessage: `请摘要以下对话历史：\n\n${messages
                          .map((m) => {
                            const content =
                              typeof m.content === 'string'
                                ? m.content
                                : JSON.stringify(m.content);
                            const roleLabel =
                              m.role === 'user' ? '用户' : '助手';
                            return `[${roleLabel}]: ${content}`;
                          })
                          .join('\n\n')}`,
                        tools: {},
                        maxSteps: 1,
                        runtimeConfigOverride: config,
                      });
                      return compactResult.text || '[摘要生成失败]';
                    } catch (err) {
                      aiLogger.warn(
                        `[${featureType}] compact summarizer 失败: ${err instanceof Error ? err.message : String(err)}`,
                      );
                      return `[对话历史摘要 — 自动生成失败]`;
                    }
                  },
                  2,
                )
                .then((result) => {
                  if (result) {
                    aiLogger.info(
                      `[${featureType}] compact 完成: compacted=${result.compactedCount}, ` +
                        `summaryLength=${result.summaryLength}, conversationId=${conversationId}`,
                    );
                  }
                })
                .catch((err) => {
                  aiLogger.warn(
                    `[${featureType}] compact 异步失败: ${err instanceof Error ? err.message : String(err)}`,
                  );
                });
            }

            // info P0: 空回复检测 — 无文本且无工具调用时视为 Provider 限流/服务繁忙
            // info 发 error 事件而非 done，让前端展示明确错误而非口袋模糊提示
            if (!fullResponse && !hasToolCall) {
              if (params.signal?.aborted) {
                // info M4: 用户取消且无任何输出 → 广播 paused 收口 StreamManager 状态
                // info 避免将用户主动取消误报为 Provider 空回复错误
                aiLogger.info(
                  `[${featureType}] 用户取消且无输出，广播暂停: conversationId=${conversationId}`,
                );
                streamManager.broadcastPaused(conversationId, {
                  topicId: conversationId,
                  executionId: 'default',
                  finalMessage: { role: 'assistant', content: '' },
                });
              } else {
                aiLogger.warn(
                  `[${featureType}] AI 返回为空（无文本、无工具调用），视为 Provider 异常`,
                );
                queue.push({
                  type: 'error',
                  message: 'AI 返回内容为空，可能为限流或服务繁忙，请稍后重试',
                  code: 'AI_EMPTY_RESPONSE',
                  retryable: true,
                });
                streamManager.broadcastError(conversationId, {
                  topicId: conversationId,
                  executionId: 'default',
                  error: new Error('AI_EMPTY_RESPONSE'),
                });
                // info 同步更新 DB 中 assistant 消息状态为 error
                if (streamingAssistantMessageId) {
                  void sessionManager.updateMessageContent(
                    streamingAssistantMessageId,
                    '',
                    'error',
                  );
                }
              }
            } else if (params.signal?.aborted) {
              // info M4: 用户取消但已有部分输出 → 广播 paused 而非 done，避免取消后误报完成
              aiLogger.info(
                `[${featureType}] 用户取消，广播暂停: conversationId=${conversationId}`,
              );
              streamManager.broadcastPaused(conversationId, {
                topicId: conversationId,
                executionId: 'default',
                finalMessage: { role: 'assistant', content: fullResponse },
              });
            } else {
              queue.push({
                type: 'done',
                finishReason: result.finishReason,
              });

              streamManager.broadcastDone(conversationId, {
                topicId: conversationId,
                executionId: 'default',
                finalMessage: { role: 'assistant', content: fullResponse },
              });
            }

            const elapsed = Date.now() - startTime;
            aiLogger.info(
              `[${featureType}] 对话完成: conversationId=${conversationId}, elapsed=${elapsed}ms, finishReason=${result.finishReason}`,
            );
          } catch (error) {
            // info 流异常中断时回写已累积的部分内容
            if (streamingAssistantMessageId) {
              sessionManager
                .updateMessageContent(
                  streamingAssistantMessageId,
                  partialAssistantContent,
                  'error',
                )
                .catch(() => {});
            }

            // info 从 AiRuntimeError 提取结构化字段（classifyStreamError 已分类过）
            const runtimeError = error instanceof AiRuntimeError ? error : null;
            const errorCode = runtimeError?.code ?? 'AI_CHAT_FAILED';
            const errorMsg = error instanceof Error ? error.message : String(error);

            streamManager.broadcastError(conversationId, {
              topicId: conversationId,
              executionId: 'default',
              error: error instanceof Error ? error : new Error(String(error)),
              errorCode,
              statusCode: runtimeError?.statusCode,
              retryable: runtimeError?.retryable,
              retryAfterMs: runtimeError?.retryAfterMs,
            });
            const elapsed = Date.now() - startTime;
            aiLogger.error(
              `[${featureType}] 对话失败: elapsed=${elapsed}ms, error=${String(error)}`,
            );

            queue.push({
              type: 'error',
              message: errorMsg,
              code: errorCode,
              statusCode: runtimeError?.statusCode,
              retryable: runtimeError?.retryable,
              retryAfterMs: runtimeError?.retryAfterMs,
            });
          } finally {
            // info 对话流程结束（正常/异常），关闭队列让 chat generator 退出 yield*
            queue.close();
          }
        },
      );

      // info chat generator 消费队列，yield 给外层（保持流式）
      yield* queue;
    },

    // info 会话管理
    async listSessions(): Promise<SessionMeta[]> {
      return await sessionManager.listSessions();
    },

    async getSession(conversationId: string): Promise<ModelMessage[] | null> {
      const messages = await sessionManager.getMessages(conversationId);
      return messages.length > 0 ? messages : null;
    },

    // info 获取完整 PersistentMessage 列表（含 parts/id/metadata），用于前端历史消息加载
    // info 仅返回活跃分支路径（切会话不加载被重新生成停用的旧分支行）
    async getSessionMessages(
      conversationId: string,
    ): Promise<PersistentMessage[] | null> {
      const messages =
        await sessionManager.getActiveBranchMessagesFull(conversationId);
      return messages.length > 0 ? messages : null;
    },

    async clearSession(conversationId: string): Promise<void> {
      await sessionManager.clearSession(conversationId);
      // info 清理自动命名记录（允许后续同 ID 会话重新命名）
      clearNamingRecord(conversationId);
      // info 清理会话级工具审批缓存（防止内存泄漏）
      clearApprovedTools(conversationId);
      // info 清理会话范围审批记忆（approve-for-session：会话结束记忆失效）
      clearSessionApprovals(conversationId);
      // info 调用 Feature 特定的会话清理钩子
      config.onClearSession?.(conversationId);
    },

    async clearAllSessions(): Promise<void> {
      await sessionManager.clearAll();
      // info 清除所有命名记录（允许后续同 ID 会话重新命名）
      clearAllNamingRecords();
      // info 清理全部会话级工具审批缓存（防止内存泄漏）
      clearAllApprovedTools();
      // info 清理全部会话范围审批记忆（approve-for-session：会话结束记忆失效）
      clearAllSessionApprovals();
      // info 调用 Feature 特定的全部会话清理钩子
      config.onClearAllSessions?.();
    },

    // info 新建会话 —  TopicService.create 模式
    // info id 由 SqliteBackend.createTopic 内部生成并随完整 Topic 返回，前端直接使用返回值的 id
    // info 保证前端持有的会话 id 与 SQLite 持久化的 id 一致，避免列表刷新后 id 不匹配
    // info 错误处理：抛错冒泡由上层 ensureActiveSession 的 try/catch 处理（ TopicService.create）
    async createSession(title?: string): Promise<SessionMeta> {
      const now = Date.now();
      const topic = await getSqliteBackend().createTopic({
        assistantId: 'default',
        featureType,
        title: title || undefined,
        status: 'active',
        permissions: {
          canView: true,
          canEdit: true,
          canDelete: true,
          canExport: false,
        },
        orderKey: String(now),
      });
      return {
        id: topic.id,
        title: topic.title ?? '',
        createdAt: topic.createdAt,
        lastActiveAt: topic.updatedAt,
        messageCount: 0,
        isNameManuallyEdited: topic.isNameManuallyEdited ?? false,
      };
    },

    async renameSession(conversationId: string, title: string): Promise<void> {
      await sessionManager.renameSession(conversationId, title);
    },

    async getSessionMeta(conversationId: string): Promise<SessionMeta | null> {
      return await sessionManager.getSessionMeta(conversationId);
    },

    async appendMessage(
      conversationId: string,
      message: ModelMessage,
      status?: string,
      options?: {
        parentId?: string;
        siblingsGroupId?: string;
        clientMessageId?: string;
        modelId?: string;
      },
    ): Promise<string | undefined> {
      return await sessionManager.appendMessage(
        conversationId,
        message,
        status as PersistentMessage['status'],
        options,
      );
    },

    // info 按消息 ID 查询单条消息（steer 延续轮校验 user 行归属用）
    async getMessage(messageId: string): Promise<PersistentMessage | null> {
      return await sessionManager.getMessage(messageId);
    },

    async updateMessageContent(
      messageId: string,
      content: string,
      status?: string,
    ): Promise<void> {
      await sessionManager.updateMessageContent(
        messageId,
        content,
        status as PersistentMessage['status'],
      );
    },

    // info 回填结构化 parts（Edge 自循环工具调用证据持久化）
    async updateMessageParts(
      messageId: string,
      parts: NonNullable<PersistentMessage['parts']>,
    ): Promise<void> {
      await sessionManager.updateMessageParts(messageId, parts);
    },

    async triggerAutoNaming(
      conversationId: string,
      modelId?: string,
    ): Promise<void> {
      await maybeRenameFromSummary({
        conversationId,
        sessionManager,
        featureType,
        modelId,
      });
    },

    // info 移除 ensureAllLoaded：无内存缓存，listSessions 直读 SQLite
  };
}

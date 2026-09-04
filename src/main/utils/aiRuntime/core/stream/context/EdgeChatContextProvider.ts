// info EdgeChatContextProvider - Edge AI 会话调度策略
// info 处理非 agent-session 主题的流式对话请求（catch-all）
// info 封装现有 handleEdgeStreamChat 的核心循环逻辑

import { getEdgeAiAgent, prepareEdgeChatInfra } from '../../../agents/EdgeAiAgent';
import type {
  EdgeChatParams,
  EdgeElementContext,
} from '../../../agents/edge/types';
import {
  registerApprovalWaiter,
} from '../../tools/approvalWaiter';
import {
  executeToolAndBuildResumeMessage,
} from '../../tools/toolExecutor';
import { markToolApproved } from '../../toolAdapter';
import { aiLogger } from '../../../../logger';
import { isAgentSessionTopic } from '../../../agentSession/topic';
import { getStreamManager } from '../index';
import type { ChatChunk, StreamListener } from '../types';
import { withIdleTimeout } from '../../chatStreamAdapter';
import type {
  ChatContextProvider,
  DispatchContext,
  PreparedDispatch,
  PreparedModel,
  UnifiedStreamRequest,
} from './ChatContextProvider';

// info 单次 read 空闲超时（毫秒）— Provider 僵死无数据时终止迭代，防止流永久挂起
// info 与 AgentChatContextProvider 的 30s 读超时对齐
const EDGE_READ_IDLE_TIMEOUT_MS = 30_000;

// info EdgeChatContextProvider 实现
export class EdgeChatContextProvider implements ChatContextProvider {
  readonly name = 'edge';

  // info 判断是否能处理该 topicId
  // info 作为 catch-all，处理所有非 agent-session 的主题
  canHandle(topicId: string): boolean {
    return !isAgentSessionTopic(topicId);
  }

  // info 准备调度 - 封装 Edge AI 流式对话逻辑
  // info ctx.hasLiveStream 为 true 时走 inject 分支：仅注册 listener，不启动新 model
  async prepareDispatch(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
    ctx: DispatchContext,
  ): Promise<PreparedDispatch> {
    if (req.trigger !== 'submit-message' && req.trigger !== 'regenerate-message' && req.trigger !== 'steer-continuation') {
      throw new Error(
        `Edge AI only supports 'submit-message'/'regenerate-message'/'steer-continuation' (got '${req.trigger}')`,
      );
    }

    // info submit-message trigger 必须携带 userMessage
    if (!req.userMessage) {
      throw new Error('userMessage is required for submit-message trigger');
    }

    // info regenerate-message 必须携带 parentAnchorId（对齐 cherry-studio：锚点为主进程 DB 中的 user 消息行）
    if (req.trigger === 'regenerate-message' && !req.parentAnchorId) {
      throw new Error(`'regenerate-message' requires parentAnchorId`);
    }

    // info steer-continuation 必须携带 steerUserMessageId（入队即持久化的 user 行 ID）
    if (req.trigger === 'steer-continuation' && !req.steerUserMessageId) {
      throw new Error(`'steer-continuation' requires steerUserMessageId`);
    }

    // info inject 分支 - 当前 topic 已有活跃流时，steer 语义（对齐 cherry live steer）
    // info 用户消息即时持久化为 user 行（clientMessageId/modelId 透传），入队由 dispatch 消费
    // info 返回 enqueue-only dispatch（models: []），续跑由 StreamManager 链式调度
    if (ctx.hasLiveStream && req.trigger === 'submit-message') {
      aiLogger.info(
        `[EdgeChatContextProvider] 活跃流存在，steer 入队: topicId=${req.topicId}`,
      );
      const agent = getEdgeAiAgent();
      const clientMessageId = req.edgeParams?.clientMessageId as string | undefined;
      const modelId = req.edgeParams?.modelId as string | undefined;
      // info 会话归属与正常 chat 循环一致（edgeParams.conversationId ?? 'default'，同 createFeatureAgent 推导规则）
      // info steer 行必须落入正常历史会话：渲染端历史加载/会话列表/续跑上下文均按 conversationId 查询
      const conversationId =
        (req.edgeParams?.conversationId as string | undefined) ?? 'default';

      // info 入队即持久化：user 行落活跃路径末端（崩溃安全，abort 后行保留可重发）
      const userMessageId = await agent.appendMessage(
        conversationId,
        { role: 'user', content: req.userMessage },
        'complete',
        { clientMessageId, modelId },
      );
      if (!userMessageId) {
        throw new Error(
          `[EdgeChatContextProvider] steer 消息持久化失败: topicId=${req.topicId}`,
        );
      }

      // info 渲染端乐观回显骨架（ack.reservedMessages → 本地列表即时 append）
      const reservedMessages = [
        {
          id: userMessageId,
          role: 'user',
          content: req.userMessage,
          status: 'complete',
          createdAt: Date.now(),
        },
      ];

      return {
        topicId: req.topicId,
        models: [],
        listeners: [subscriber],
        isMultiModel: false,
        userMessageId,
        pendingSteerUserMessageId: userMessageId,
        pendingSteerReasoningEffort: req.reasoningEffort,
        reservedMessages,
      };
    }

    // info 从 edgeParams 提取参数
    const edgeParams = req.edgeParams ?? {};
    const elementContext = edgeParams.elementContext as EdgeElementContext | undefined;
    const skillFilter = edgeParams.skillFilter as string[] | undefined;
    const tabUrl = edgeParams.tabUrl as string | undefined;
    const tabId = edgeParams.tabId as string | undefined;
    const history = edgeParams.history as EdgeChatParams['history'] | undefined;
    const conversationId = edgeParams.conversationId as string | undefined;
    const permissionMode = edgeParams.permissionMode as EdgeChatParams['permissionMode'] | undefined;
    const sessionStatus = edgeParams.sessionStatus as EdgeChatParams['sessionStatus'] | undefined;
    const modelId = edgeParams.modelId as string | undefined;
    const temperature = edgeParams.temperature as number | undefined;
    const maxTokens = edgeParams.maxTokens as number | undefined;
    const reasoningEffort = req.reasoningEffort ?? (edgeParams.reasoningEffort as string | undefined);
    // info 渲染端生成的用户消息 ID（统一渲染端/DB 两套 ID 体系，分支重生成依赖）
    const clientMessageId = edgeParams.clientMessageId as string | undefined;
    // info edge 全参数（迁移对齐直连 SSE：附件/知识库/引用/搜索/Plan 模式/工作区路径）
    const files = edgeParams.files as EdgeChatParams['files'] | undefined;
    const knowledgeBaseIds = edgeParams.knowledgeBaseIds as number[] | undefined;
    const references = edgeParams.references as EdgeChatParams['references'] | undefined;
    const webSearch = edgeParams.webSearch as boolean | undefined;
    const planModelId = edgeParams.planModelId as string | undefined;
    const smallModelId = edgeParams.smallModelId as string | undefined;
    const fastMode = edgeParams.fastMode as boolean | undefined;
    const cwd = edgeParams.cwd as string | undefined;

    // info 构造 chatParams
    // info D7：steer 续跑轮不重复持久化 user 行（行已在 inject 分支入队时落库）
    // info D8：续跑轮上下文过滤标记（contextMessages 排除 steer 行，模型只看到一次 steer 文本）
    const chatParams: EdgeChatParams = {
      message: req.userMessage,
      elementContext,
      skillFilter,
      tabUrl,
      tabId,
      history,
      conversationId,
      permissionMode,
      sessionStatus,
      modelId,
      temperature,
      maxTokens,
      reasoningEffort,
      parentAnchorId: req.parentAnchorId,
      clientMessageId,
      skipUserPersist:
        req.trigger === 'steer-continuation' ? true : undefined,
      steerExcludeMessageId: req.steerUserMessageId,
      files,
      knowledgeBaseIds,
      references,
      webSearch,
      planModelId,
      smallModelId,
      fastMode,
      cwd,
    };

    // info 构造执行单元 ID
    const executionId = 'default';

    // info AbortController 提升到 prepareDispatch 作用域
    // info t4 修复: PreparedModel.abortController 透出需访问同一个实例, 不能只存在于 start 内部
    const abortController = new AbortController();

    // info 构造启动函数 - 封装 agent.chat 循环（含审批等待、遮罩）
    const start = async (): Promise<void> => {
      const agent = getEdgeAiAgent();

      // info 统一流路径的 Playwright 内核装配 + agent audience 授予（对齐直连 SSE chat.ts）
      // info 会话隔离：仅授权本会话所属标签页，不越权访问其他标签页
      prepareEdgeChatInfra(conversationId ?? 'default', tabId);

      // info 对话轮次计数器
      let round = 0;
      // info 当前轮次的对话参数
      let currentParams: EdgeChatParams = {
        ...chatParams,
        signal: abortController.signal,
        streamExecutionId: 'default',
      };
      // info 当前待审批的工具信息
      let pendingToolName = '';
      let pendingToolArgs: Record<string, unknown> = {};

      // info 最后一个终态事件（done/error）类型与消息 — 终态收口广播用
      let lastTerminalEvent: 'done' | 'error' | null = null;
      let lastEventMessage: string | undefined;
      // info 最终轮 assistant 全文累积（供 done finalMessage 回填，兑现 attach 终态恢复语义）
      let assistantText = '';

      // info 终态是否已广播（拒绝/异常/abort 分支广播后置位，避免重复广播）
      let terminalBroadcasted = false;

      try {
        let shouldContinue = true;
        // info while 循环支持多轮工具审批
        // eslint-disable-next-line no-constant-condition
        while (shouldContinue) {
          if (abortController.signal.aborted) break;

          round++;

          // info 每轮独立累积，done 时 finalMessage 承载最终轮 assistant 全文
          assistantText = '';

          let hasApprovalRequest = false;

          try {
            for await (const event of withIdleTimeout(
              agent.chat(currentParams),
              EDGE_READ_IDLE_TIMEOUT_MS,
              abortController.signal,
            )) {
              if (abortController.signal.aborted) break;
              // info 输出桥接：agent 内部广播走 conversationId（直连 SSE 语义），
              // info 统一流 listener 挂 req.topicId — 非终态事件转发到统一流 topic
              // info done/error 不转发 — 终态由下方 broadcastDone/broadcastError 收口
              if (event.type !== 'done' && event.type !== 'error') {
                await getStreamManager().broadcastChunk(req.topicId, executionId, {
                  topicId: req.topicId,
                  executionId,
                  chunk: event as ChatChunk,
                });
              }
              // info generator 持续推进，StreamManager 已广播事件到 IPC 监听器
              if (event.type === 'text-delta') {
                assistantText += (event as { content: string }).content;
              }
              if (event.type === 'done' || event.type === 'error') {
                lastTerminalEvent = event.type;
                lastEventMessage =
                  (event as { message?: string }).message ?? undefined;
                shouldContinue = false;
                break;
              }
              if (event.type === 'tool-approval-request') {
                hasApprovalRequest = true;
                pendingToolName = event.toolName;
                pendingToolArgs =
                  (event.providerMetadata?.args as Record<string, unknown>) ?? {};
                aiLogger.info(
                  `[EdgeChatContextProvider] 审批请求: toolName=${pendingToolName}`,
                );
                break;
              }
            }
          } catch (error) {
            aiLogger.error(
              `[EdgeChatContextProvider] 流异常: ${error instanceof Error ? error.name : 'unknown'}`,
            );
            // info H5: 流异常 → 广播 error 终态，避免前端无收尾事件
            await getStreamManager().broadcastError(req.topicId, {
              topicId: req.topicId,
              executionId,
              error: error instanceof Error ? error : new Error(String(error)),
            });
            terminalBroadcasted = true;
            break;
          }

          if (abortController.signal.aborted) break;

          // info 有工具审批请求 -> 等待用户审批
          if (hasApprovalRequest) {
            aiLogger.info('[EdgeChatContextProvider] 进入审批等待');
            try {
              const approvalResult = await registerApprovalWaiter(
                req.topicId,
                abortController.signal,
              );
              if (approvalResult.approved) {
                // info 审批通过：标记会话级缓存 + 主动执行工具
                markToolApproved(req.topicId, pendingToolName);
                const continueMessage = await executeToolAndBuildResumeMessage(
                  agent,
                  currentParams as unknown as Record<string, unknown>,
                  pendingToolName,
                  pendingToolArgs,
                  approvalResult.updatedInput,
                );
                aiLogger.info(
                  `[EdgeChatContextProvider] 审批通过，继续消息: ${continueMessage.slice(0, 100)}`,
                );
                currentParams = {
                  ...currentParams,
                  message: continueMessage,
                  signal: abortController.signal,
                  streamExecutionId: `default-round-${round}`,
                  // info 续轮继续消息为合成上下文，不落库（对齐 cherry continue-conversation）
                  skipUserPersist: true,
                };
                // info 继续 while 循环
                continue;
              } else {
                aiLogger.info('[EdgeChatContextProvider] 审批被拒绝，终止对话');
                // info H5: 审批被拒绝 → 广播 done 终态，收口 StreamManager 状态并让前端关闭审批卡片
                await getStreamManager().broadcastDone(req.topicId, {
                  topicId: req.topicId,
                  executionId,
                  finalMessage: {
                    role: 'assistant',
                    content: '工具调用已被拒绝，本轮对话结束。',
                  },
                });
                terminalBroadcasted = true;
                break;
              }
            } catch (waitErr) {
              if ((waitErr as Error).name !== 'AbortError') {
                aiLogger.error(
                  `[EdgeChatContextProvider] 审批处理失败: ${waitErr instanceof Error ? waitErr.message : String(waitErr)}`,
                );
                // info H5: 审批等待异常（如超时）→ 广播 error 终态，避免前端审批卡片永久悬挂
                await getStreamManager().broadcastError(req.topicId, {
                  topicId: req.topicId,
                  executionId,
                  error:
                    waitErr instanceof Error
                      ? waitErr
                      : new Error(String(waitErr)),
                });
                terminalBroadcasted = true;
              }
              break;
            }
          } else {
            // info 无审批请求 -> 对话正常结束
            break;
          }
        }

        // info 终态收口（H5 同源）：非 abort 且未广播终态时，按最后事件类型广播
        // info done → broadcastDone 收口 / error 事件 → broadcastError 收口
        if (!abortController.signal.aborted && !terminalBroadcasted) {
          if (lastTerminalEvent === 'error') {
            await getStreamManager().broadcastError(req.topicId, {
              topicId: req.topicId,
              executionId,
              error: new Error(lastEventMessage ?? '对话异常结束'),
            });
          } else {
            await getStreamManager().broadcastDone(req.topicId, {
              topicId: req.topicId,
              executionId,
              finalMessage: {
                // info 回填最终轮 assistant 全文（attach 终态恢复用）；空时回退终态说明
                role: 'assistant',
                content: assistantText || (lastEventMessage ?? ''),
              },
            });
          }
        }
      } finally {
        // info H5: 循环因 abort 结束且未广播终态时，广播 paused 收口 StreamManager 状态
        // info 避免 topic 状态卡在 streaming/awaiting-approval，前端永久显示流式指示
        if (abortController.signal.aborted && !terminalBroadcasted) {
          try {
            await getStreamManager().broadcastPaused(req.topicId, {
              topicId: req.topicId,
              executionId,
              finalMessage: {
                role: 'assistant',
                content: '对话已停止。',
              },
            });
          } catch (err) {
            aiLogger.warn(
              `[EdgeChatContextProvider] 广播 paused 失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
      }
    };

    const model: PreparedModel = {
      modelId: modelId ?? 'edge-ai',
      executionId,
      start,
      abortController,
    };

    return {
      topicId: req.topicId,
      models: [model],
      listeners: [subscriber],
      isMultiModel: false,
      // info 单模型调度标记一个稳定的兄弟组 ID（基于时间戳）
      // info 未来扩展多模型并行时多个 Provider 返回的 models 共享同一 groupId
      siblingsGroupId: Date.now(),
    };
  }
}

// info 单例导出
export const edgeChatContextProvider = new EdgeChatContextProvider();

// info EdgeChatContextProvider - Edge AI 会话调度策略
// info 处理非 agent-session 主题的流式对话请求（catch-all）
// info 封装现有 handleEdgeStreamChat 的核心循环逻辑

import { getEdgeAiAgent } from '../../../agents/EdgeAiAgent';
import { getEdgeIpcBridge } from '../../../agents/edge/edgeIpcBridge';
import type {
  EdgeChatParams,
  EdgeElementContext,
  EdgePageContext,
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
import type { StreamListener } from '../types';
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
    if (req.trigger !== 'submit-message') {
      throw new Error(
        `Edge AI only supports 'submit-message' (got '${req.trigger}')`,
      );
    }

    // info submit-message trigger 必须携带 userMessage
    if (!req.userMessage) {
      throw new Error('userMessage is required for submit-message trigger');
    }

    // info inject 分支 - 当前 topic 已有活跃流时，仅注册 listener 复用现有流
    // info 不启动新 model（models: []），避免对同一 topic 并发启动多个 Edge AI 循环
    if (ctx.hasLiveStream) {
      aiLogger.info(
        `[EdgeChatContextProvider] 活跃流存在，走 inject 分支: topicId=${req.topicId}`,
      );

      return {
        topicId: req.topicId,
        models: [],
        listeners: [subscriber],
        isMultiModel: false,
      };
    }

    // info 从 edgeParams 提取参数
    const edgeParams = req.edgeParams ?? {};
    const elementContext = edgeParams.elementContext as EdgeElementContext | undefined;
    const pageContext = edgeParams.pageContext as EdgePageContext | undefined;
    const skillFilter = edgeParams.skillFilter as string[] | undefined;
    const tabUrl = edgeParams.tabUrl as string | undefined;
    const history = edgeParams.history as EdgeChatParams['history'] | undefined;
    const conversationId = edgeParams.conversationId as string | undefined;
    const permissionMode = edgeParams.permissionMode as EdgeChatParams['permissionMode'] | undefined;
    const sessionStatus = edgeParams.sessionStatus as EdgeChatParams['sessionStatus'] | undefined;
    const modelId = edgeParams.modelId as string | undefined;
    const temperature = edgeParams.temperature as number | undefined;
    const maxTokens = edgeParams.maxTokens as number | undefined;
    const reasoningEffort = req.reasoningEffort ?? (edgeParams.reasoningEffort as string | undefined);

    // info 构造 chatParams
    const chatParams: EdgeChatParams = {
      message: req.userMessage,
      elementContext,
      pageContext,
      skillFilter,
      tabUrl,
      history,
      conversationId,
      permissionMode,
      sessionStatus,
      modelId,
      temperature,
      maxTokens,
      reasoningEffort,
      parentAnchorId: req.parentAnchorId,
    };

    // info 构造执行单元 ID
    const executionId = 'default';

    // info AbortController 提升到 prepareDispatch 作用域
    // info t4 修复: PreparedModel.abortController 透出需访问同一个实例, 不能只存在于 start 内部
    const abortController = new AbortController();

    // info 构造启动函数 - 封装 agent.chat 循环（含审批等待、遮罩）
    const start = async (): Promise<void> => {
      const agent = getEdgeAiAgent();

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

      // info F37 对齐 page-agent：任务开始显示操作遮罩
      try {
        await getEdgeIpcBridge().setMask(req.topicId, true);
      } catch (err) {
        aiLogger.warn(
          `[EdgeChatContextProvider] 显示遮罩失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      // info 终态是否已广播（拒绝/异常/abort 分支广播后置位，避免重复广播）
      let terminalBroadcasted = false;

      try {
        let shouldContinue = true;
        // info while 循环支持多轮工具审批
        // eslint-disable-next-line no-constant-condition
        while (shouldContinue) {
          if (abortController.signal.aborted) break;

          round++;

          let hasApprovalRequest = false;

          try {
            for await (const event of withIdleTimeout(
              agent.chat(currentParams),
              EDGE_READ_IDLE_TIMEOUT_MS,
              abortController.signal,
            )) {
              if (abortController.signal.aborted) break;
              // info generator 持续推进，StreamManager 已广播事件到 IPC 监听器
              if (event.type === 'done' || event.type === 'error') {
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
        // info F37 对齐 page-agent：任务结束移除操作遮罩
        try {
          await getEdgeIpcBridge().setMask(req.topicId, false);
          await getEdgeIpcBridge().clearHighlight(req.topicId);
        } catch (err) {
          aiLogger.warn(
            `[EdgeChatContextProvider] 移除遮罩失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
          );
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

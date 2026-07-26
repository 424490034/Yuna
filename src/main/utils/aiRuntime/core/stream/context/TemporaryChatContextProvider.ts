// info 临时聊天上下文提供者 - 不持久化消息的内存聊天
// info 用于一次性对话（翻译、摘要、命名等），消息历史存储在内存中
// info 进程退出后历史丢失，不支持 regenerate/continue/steer 触发器

import { getEdgeAiAgent } from '../../../agents/EdgeAiAgent';
import { getEdgeIpcBridge } from '../../../agents/edge/edgeIpcBridge';
import type { EdgeChatParams } from '../../../agents/edge/types';
import {
  registerApprovalWaiter,
} from '../../tools/approvalWaiter';
import {
  executeToolAndBuildResumeMessage,
} from '../../tools/toolExecutor';
import { markToolApproved } from '../../toolAdapter';
import { aiLogger } from '../../../../logger';
import { isAgentSessionTopic } from '../../../agentSession/topic';
import type { StreamListener } from '../types';
import type {
  ChatContextProvider,
  DispatchContext,
  PreparedDispatch,
  PreparedModel,
  UnifiedStreamRequest,
} from './ChatContextProvider';

// info 临时聊天的消息记录结构
interface TemporaryMessage {
  // info 消息角色
  role: 'user' | 'assistant';
  // info 消息内容
  content: string;
}

// info 临时聊天上下文提供者实现
// info 基于 EdgeChatContextProvider 改造，核心差异：
// info   - 内存维护消息历史（不持久化）
// info   - 拒绝 regenerate/continue/steer 触发器
// info   - 拒绝活跃流时的提交（临时聊天无 steer 队列）
export class TemporaryChatContextProvider implements ChatContextProvider {
  readonly name = 'temporary';

  // info 临时聊天的消息历史（topicId -> messages）
  // info 进程退出后清空，不写入数据库
  private readonly topics = new Map<string, TemporaryMessage[]>();

  // info 判断是否能处理该 topicId
  // info agent-session topic 永远不是临时聊天
  // info 只有通过 createTopic 注册的 topic 才会被处理
  canHandle(topicId: string): boolean {
    if (isAgentSessionTopic(topicId)) return false;
    return this.topics.has(topicId);
  }

  // info 创建临时聊天 topic
  // info 外部调用此方法注册一个临时聊天，后续 canHandle 才会返回 true
  createTopic(topicId: string): void {
    if (!this.topics.has(topicId)) {
      this.topics.set(topicId, []);
      aiLogger.info(`[TemporaryChatContextProvider] 创建临时聊天 topic: ${topicId}`);
    }
  }

  // info 检查 topic 是否存在
  hasTopic(topicId: string): boolean {
    return this.topics.has(topicId);
  }

  // info 获取 topic 的消息历史
  getMessages(topicId: string): TemporaryMessage[] {
    return this.topics.get(topicId) ?? [];
  }

  // info 清除 topic
  // info 完成一次性对话后调用，释放内存
  clearTopic(topicId: string): void {
    this.topics.delete(topicId);
  }

  // info 准备调度 - 构造临时聊天的流式请求
  // info ctx.hasLiveStream 为 true 时抛出错误（临时聊天不支持并发提交）
  async prepareDispatch(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
    ctx: DispatchContext,
  ): Promise<PreparedDispatch> {
    // info 临时聊天只支持 submit-message 触发器
    if (req.trigger !== 'submit-message') {
      throw new Error(
        `临时聊天不支持 '${req.trigger}' 触发器（仅支持 submit-message）`,
      );
    }

    // info submit-message trigger 必须携带 userMessage
    if (!req.userMessage) {
      throw new Error('submit-message 触发器需要 userMessage 参数');
    }

    // info 临时聊天无 steer 队列，活跃流时拒绝提交
    // info 避免消息被静默丢弃（inject 分支会忽略 models）
    if (ctx.hasLiveStream) {
      throw new Error('临时聊天不支持在流运行中提交新消息');
    }

    // info 获取或创建 topic
    const topic = this.topics.get(req.topicId);
    if (!topic) {
      throw new Error(`临时聊天 topic 不存在: ${req.topicId}`);
    }

    // info 追加用户消息到内存历史
    topic.push({ role: 'user', content: req.userMessage });

    // info 从 edgeParams 提取参数
    const edgeParams = req.edgeParams ?? {};
    const elementContext = edgeParams.elementContext as EdgeChatParams['elementContext'] | undefined;
    const pageContext = edgeParams.pageContext as EdgeChatParams['pageContext'] | undefined;
    const skillFilter = edgeParams.skillFilter as string[] | undefined;
    const tabUrl = edgeParams.tabUrl as string | undefined;
    const conversationId = edgeParams.conversationId as string | undefined;
    const permissionMode = edgeParams.permissionMode as EdgeChatParams['permissionMode'] | undefined;
    const sessionStatus = edgeParams.sessionStatus as EdgeChatParams['sessionStatus'] | undefined;
    const modelId = edgeParams.modelId as string | undefined;
    const temperature = edgeParams.temperature as number | undefined;
    const maxTokens = edgeParams.maxTokens as number | undefined;
    const reasoningEffort = req.reasoningEffort ?? (edgeParams.reasoningEffort as string | undefined);

    // info 构造内存历史（传给 Edge AI agent）
    const history = topic.map((msg) => ({
      role: msg.role,
      content: msg.content,
    }));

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
    };

    // info 构造执行单元 ID
    const executionId = 'default';

    // info 构造启动函数 - 复用 Edge AI agent 的对话循环
    // info 完成后将 assistant 回复追加到内存历史
    const start = async (): Promise<void> => {
      const agent = getEdgeAiAgent();

      // info 中止控制器
      const abortController = new AbortController();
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
      // info 累积 assistant 回复内容
      let assistantContent = '';

      // info 任务开始显示操作遮罩
      try {
        await getEdgeIpcBridge().setMask(req.topicId, true);
      } catch (err) {
        aiLogger.warn(
          `[TemporaryChatContextProvider] 显示遮罩失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      try {
        let shouldContinue = true;
        // info while 循环支持多轮工具审批
        // eslint-disable-next-line no-constant-condition
        while (shouldContinue) {
          if (abortController.signal.aborted) break;

          round++;

          let hasApprovalRequest = false;

          try {
            for await (const event of agent.chat(currentParams)) {
              if (abortController.signal.aborted) break;
              // info 累积文本输出
              if (event.type === 'text-delta' && event.content) {
                assistantContent += event.content;
              }
              if (event.type === 'done' || event.type === 'error') {
                shouldContinue = false;
                break;
              }
              if (event.type === 'tool-approval-request') {
                hasApprovalRequest = true;
                pendingToolName = event.toolName;
                pendingToolArgs =
                  (event.providerMetadata?.args as Record<string, unknown>) ?? {};
                break;
              }
            }
          } catch (error) {
            aiLogger.error(
              `[TemporaryChatContextProvider] 流异常: ${error instanceof Error ? error.name : 'unknown'}`,
            );
            break;
          }

          if (abortController.signal.aborted) break;

          // info 有工具审批请求 -> 等待用户审批
          if (hasApprovalRequest) {
            try {
              const approvalResult = await registerApprovalWaiter(
                req.topicId,
                abortController.signal,
              );
              if (approvalResult.approved) {
                markToolApproved(req.topicId, pendingToolName);
                const continueMessage = await executeToolAndBuildResumeMessage(
                  agent,
                  currentParams as unknown as Record<string, unknown>,
                  pendingToolName,
                  pendingToolArgs,
                  approvalResult.updatedInput,
                );
                currentParams = {
                  ...currentParams,
                  message: continueMessage,
                  signal: abortController.signal,
                  streamExecutionId: `default-round-${round}`,
                };
                continue;
              } else {
                break;
              }
            } catch (waitErr) {
              if ((waitErr as Error).name !== 'AbortError') {
                aiLogger.error(
                  `[TemporaryChatContextProvider] 审批处理失败: ${waitErr instanceof Error ? waitErr.message : String(waitErr)}`,
                );
              }
              break;
            }
          } else {
            break;
          }
        }
      } finally {
        // info 任务结束移除操作遮罩
        try {
          await getEdgeIpcBridge().setMask(req.topicId, false);
          await getEdgeIpcBridge().clearHighlight(req.topicId);
        } catch (err) {
          aiLogger.warn(
            `[TemporaryChatContextProvider] 移除遮罩失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      // info 将 assistant 回复追加到内存历史
      if (assistantContent) {
        topic.push({ role: 'assistant', content: assistantContent });
      }
    };

    const model: PreparedModel = {
      modelId: modelId ?? 'temporary-ai',
      executionId,
      start,
    };

    return {
      topicId: req.topicId,
      models: [model],
      listeners: [subscriber],
      isMultiModel: false,
      siblingsGroupId: Date.now(),
    };
  }
}

// info 单例导出
export const temporaryChatContextProvider = new TemporaryChatContextProvider();

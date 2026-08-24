// info 获取全局 StreamManager 实例
import { getEdgeAiAgent } from '../../../../aiRuntime/agents/EdgeAiAgent';
import type {
  EdgeChatParams,
  EdgeElementContext,
  EdgePageContext,
} from '../../../../aiRuntime/agents/edge/types';
import { IpcWebContentsListener } from '../../../../aiRuntime/core/stream/listeners/IpcWebContentsListener';
import { getStreamManager } from '../../../../aiRuntime/core/stream';
import { registerApprovalWaiter } from '../../../../aiRuntime/core/tools/approvalWaiter';
import { executeToolAndBuildResumeMessage } from '../../../../aiRuntime/core/tools/toolExecutor';
import { markToolApproved } from '../../../../aiRuntime/core/toolAdapter';
import { getEdgeIpcBridge } from '../../../../aiRuntime/agents/edge/edgeIpcBridge';
import { aiLogger } from '../../../../logger';

// info Edge AI 流式对话请求（与 chat.ts 共用参数类型）
export interface EdgeChatRequest {
  // info 用户消息
  message: string;
  // info 选中元素上下文
  elementContext?: EdgeElementContext;
  // info 整页上下文（F8 新增）
  pageContext?: EdgePageContext;
  // info 技能过滤（按 slug）
  skillFilter?: string[];
  // info 当前标签页 URL
  tabUrl?: string;
  // info 历史消息
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  // info 会话 ID
  conversationId?: string;
  // info 权限模式
  permissionMode?: 'explore' | 'ask' | 'auto';
  // info 会话状态
  sessionStatus?: 'active' | 'idle';
  // info 指定账户 ID
  modelId?: string;
  // info 温度参数（0-2）
  temperature?: number;
  // info 最大输出 Token 数
  maxTokens?: number;
  // info 推理力度（仅 reasoning 模型有效）
  reasoningEffort?: string;
  // info F38 子智能体标识（非空时直接执行该子智能体）
  agentId?: string;
  // info 分支消息父锚点 ID（regenerate/resend 时传入，新响应将以该消息为父节点创建分支）
  parentAnchorId?: string;
}

// info Edge AI 流式对话响应
export interface EdgeStreamChatResponse {
  // info 话题 ID（用于后续 abort/detach）
  topicId: string;
}

// info Edge AI 流式对话 — 通过 IPC 实时推送 chunk 到渲染进程
// info 模式：POST 立即返回 topicId，后续 chunk 通过 IPC 事件推送
export async function handleEdgeStreamChat(
  params: EdgeChatRequest,
  mainWindowWebContents: Electron.WebContents,
): Promise<{ data: EdgeStreamChatResponse }> {
  const agent = getEdgeAiAgent();
  const streamManager = getStreamManager();

  const topicId = params.conversationId || `edge-${Date.now()}`;

  aiLogger.info(
    `[edge/AI/streamChat] 收到流式请求: modelId=${params.modelId || '未指定'}, ` +
      `topicId=${topicId}`,
  );

  // info 创建 IPC 监听器并注册到 StreamManager
  const ipcListener = new IpcWebContentsListener(
    mainWindowWebContents,
    topicId,
  );
  streamManager.addListener(topicId, ipcListener);
  // info F1: 记录流创建者 webContents.id，供 attach 端点归属校验
  streamManager.setStreamCreator(topicId, mainWindowWebContents.id);

  const chatParams: EdgeChatParams = {
    message: params.message,
    elementContext: params.elementContext,
    pageContext: params.pageContext,
    skillFilter: params.skillFilter,
    tabUrl: params.tabUrl,
    history: params.history,
    conversationId: params.conversationId,
    permissionMode: params.permissionMode,
    sessionStatus: params.sessionStatus,
    modelId: params.modelId,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    reasoningEffort: params.reasoningEffort,
    parentAnchorId: params.parentAnchorId,
  };

  // info 后台异步驱动 generator（不阻塞响应）
  void (async () => {
    // info F37 对齐 page-agent：任务开始显示操作遮罩，阻止用户同时操作页面
    try {
      await getEdgeIpcBridge().setMask(topicId, true);
    } catch (err) {
      aiLogger.warn(
        `[edge/AI/streamChat] 显示遮罩失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    try {
      // info AbortController 用于中止整个对话循环
      const abortController = new AbortController();
      // info 对话轮次计数器（用于生成唯一 executionId）
      let round = 0;
      // info 当前轮次的对话参数，每轮审批通过后更新
      let currentParams: EdgeChatParams = {
        ...chatParams,
        signal: abortController.signal,
        streamExecutionId: 'default',
      };
      // info 当前待审批的工具信息
      let pendingToolName = '';
      let pendingToolArgs: Record<string, unknown> = {};

      let shouldContinue = true;
      while (shouldContinue) {
        if (abortController.signal.aborted) break;

        round++;

        let hasApprovalRequest = false;

        try {
          for await (const event of agent.chat(currentParams)) {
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
                `[edge/AI/streamChat] 审批请求: toolName=${pendingToolName}`,
              );
              break;
            }
          }
        } catch (error) {
          aiLogger.error(
            `[edge/AI/streamChat] 流异常: ${error instanceof Error ? error.name : 'unknown'}`,
          );
          break;
        }

        if (abortController.signal.aborted) break;

        // info 有新的工具审批请求 → 等待用户审批
        if (hasApprovalRequest) {
          aiLogger.info('[edge/AI/streamChat] 进入审批等待');
          try {
            const approvalResult = await registerApprovalWaiter(
              topicId,
              abortController.signal,
            );
            if (approvalResult.approved) {
              // info 审批通过：标记会话级缓存 + 主动执行工具并把结果作为继续消息
              // info 主动执行避免"模型不知道工具状态、反复调用同工具"的死循环
              markToolApproved(topicId, pendingToolName);
              const continueMessage = await executeToolAndBuildResumeMessage(
                agent,
                currentParams as unknown as Record<string, unknown>,
                pendingToolName,
                pendingToolArgs,
                approvalResult.updatedInput,
              );
              aiLogger.info(
                `[edge/AI/streamChat] 审批通过，继续消息: ${continueMessage.slice(0, 100)}`,
              );
              currentParams = {
                ...currentParams,
                message: continueMessage,
                signal: abortController.signal,
                // info 每轮使用唯一 executionId，避免新旧 toolCallId 冲突
                streamExecutionId: `default-round-${round}`,
              };
              // info 继续 while 循环，发起下一轮 agent.chat
              continue;
            } else {
              aiLogger.info('[edge/AI/streamChat] 审批被拒绝，终止对话');
              break;
            }
          } catch (waitErr) {
            if ((waitErr as Error).name !== 'AbortError') {
              aiLogger.error(
                `[edge/AI/streamChat] 审批处理失败: ${waitErr instanceof Error ? waitErr.message : String(waitErr)}`,
              );
            }
            break;
          }
        } else {
          // info 无审批请求 → 对话正常结束（done/error 已由 agent.chat 处理）
          break;
        }
      }
    } finally {
      // info F37 对齐 page-agent：任务结束（含异常/中止）移除操作遮罩，恢复用户操作
      try {
        await getEdgeIpcBridge().setMask(topicId, false);
        // info 同时清理元素高亮
        await getEdgeIpcBridge().clearHighlight(topicId);
      } catch (err) {
        aiLogger.warn(
          `[edge/AI/streamChat] 移除遮罩失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  })();

  return { data: { topicId } };
}

// info Edge AI 流中止
export async function handleEdgeAbort(
  topicId: string,
): Promise<{ data: { ok: boolean } }> {
  const streamManager = getStreamManager();
  streamManager.abort(topicId, 'user-requested');
  aiLogger.info(`[edge/AI/streamChat] 中止流: topicId=${topicId}`);

  // info 同步清理元素高亮浮标（避免用户终止模型后页面仍残留 [index] 标签）
  try {
    await getEdgeIpcBridge().clearHighlight(topicId);
  } catch (err) {
    aiLogger.warn(
      `[edge/AI/streamChat] 清理高亮失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return { data: { ok: true } };
}

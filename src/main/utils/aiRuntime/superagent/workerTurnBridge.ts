// info worker 无头轮次桥：以无头策略注入 Executor 工具集，经 chatRpc 派发一轮并等结算
// info 与渠道单轮共用同一套机制（无头策略 + 事件桥 + chat:send），只是工具集与提示不同

import type { DispatchWorkerTurn } from './workerProvider';

/** 派发一轮时的窗口 id（无窗口场景传空串，事件桥据此不推渲染层） */
const WORKER_WIN_ID = 'superagent-worker';

/**
 * 当前在跑的 worker 轮次（threadId → 结算器）。
 * info stop 时要能中断并让等待方及时返回
 */
const running = new Map<string, () => void>();

/**
 * 构造 worker 本轮的系统提示。
 * @param ticketId 工单 id
 * @returns 系统提示
 */
function workerSystemPrompt(ticketId: string): string {
  return [
    '你是 Super-agent 的执行器（worker），本次只负责一个工单。',
    `工单 id：${ticketId}`,
    '你的工具只有：orchestrator_read / orchestrator_ack / orchestrator_report /',
    'orchestrator_trigger_handback / orchestrator_thread_follow / orchestrator_thread_unrelated。',
    '不要向人提问表单，也不要做界面呈现：需要人决定时用 orchestrator_report 的 human_action 提问。',
    '开始实质性工作前先用 orchestrator_ack 确认原始请求；完成后用 orchestrator_report 报 ready。',
    '若请求超出本工单范围，用 orchestrator_trigger_handback 交回，并报 dropped。',
  ].join('\n');
}

/**
 * 派发一轮 worker 对话。
 * @param input 派发入参
 * @returns 是否成功与最终文本
 */
export const dispatchHeadlessWorkerTurn: DispatchWorkerTurn = async (input) => {
  const { threadId, ticketId, directory, text, tools } = input;

  try {
    const [{ setHeadlessTurnPolicy, clearHeadlessTurnPolicy }, { runChatRpcAction }, { ChannelTurnEventBridge }] =
      await Promise.all([
        import('../../nodeServer/server/ideAsync/headlessTurnPolicy'),
        import('../../nodeServer/server/ideAsync/chatRpc'),
        import('../../nodeServer/server/channels/ChannelTurnEventBridge'),
      ]);

    // info 工具集以渠道专属工具集注入，无头策略保证只有这六个工具可用
    setHeadlessTurnPolicy(threadId, {
      systemPromptOverride: workerSystemPrompt(ticketId),
      channelTools: Object.fromEntries(
        (tools as Array<{ name: string }>).map((tool) => [tool.name, tool]),
      ) as never,
      suppressAutoContinuation: true,
    });

    /** 事件桥：等这一轮的结算 */
    const bridge = new ChannelTurnEventBridge({
      threadId,
      yunaWinId: WORKER_WIN_ID,
      externalChatId: ticketId,
      adapter: {
        channelType: 'superagent',
        capabilities: {
          supportsImage: false,
          supportsImageOutput: false,
          supportsStreaming: false,
          maxMessageLength: 100_000,
          supportsMarkdown: true,
          supportsToolApproval: false,
          supportsFile: false,
          rateLimitPerSecond: 10,
          streamThrottleMs: 1000,
        },
        async start(): Promise<void> {
          // info worker 不连接外部渠道
        },
        async stop(): Promise<void> {
          // info worker 无渠道连接
        },
        async parseInbound(): Promise<null> {
          return null;
        },
        async send(): Promise<{ externalMessageId: string; internalMessageId: string; sentAt: number }> {
          // info worker 的回复通过 orchestrator_report 写回工单，不直接发渠道
          return { externalMessageId: '', internalMessageId: '', sentAt: Date.now() };
        },
        async update(): Promise<void> {
          // info worker 无流式更新
        },
        async healthCheck(): Promise<{ healthy: boolean; lastHeartbeatAt: number }> {
          return { healthy: true, lastHeartbeatAt: Date.now() };
        },
      } as never,
      timeoutMs: 30 * 60_000,
    });

    // info 标记外部宿主线程：worker 的后台结果暂存到下一轮，不自动开轮
    try {
      const { setAutonomousTurnDeferral } = await import(
        '../ide/chat/ideAsyncJobs'
      );
      setAutonomousTurnDeferral(threadId, true);
    } catch {
      // info 存储层未就绪时忽略：不影响本轮派发
    }

    running.set(threadId, () => bridge.fail('The worker turn was stopped'));

    try {
      const response = await runChatRpcAction(
        'chat:send',
        [
          {
            threadId,
            text,
            modelText: text,
            featureType: 'app',
            ...(directory ? { workspaceRoot: directory } : {}),
          },
        ],
        WORKER_WIN_ID,
      );
      if (!response?.ok) {
        bridge.fail('chat:send was rejected');
      }
      const result = await bridge.completion;
      return {
        ok: result.ok,
        ...(result.text ? { finalText: result.text } : {}),
      };
    } finally {
      running.delete(threadId);
      clearHeadlessTurnPolicy(threadId);
    }
  } catch (error) {
    return { ok: false, finalText: String(error) };
  }
};

/**
 * 停止某工单的 worker 轮次。
 * @param threadId 线程 id
 */
export async function stopHeadlessWorkerThread(threadId: string): Promise<void> {
  const fail = running.get(threadId);
  if (!fail) {
    return;
  }
  fail();
  running.delete(threadId);
}

// info worker 无头轮次桥：以无头策略注入 Executor 工具集，经 chatRpc 派发一轮并等结算
// info 与渠道单轮共用同一套机制（无头策略 + 事件桥 + chat:send），只是工具集与提示不同

import type { DispatchWorkerTurn } from './workerProvider';
import { toAiToolSet } from './tools/aiToolSet';

/** 派发一轮时的窗口 id（无窗口场景传空串，事件桥据此不推渲染层） */
const WORKER_WIN_ID = 'superagent-worker';

/** 一个在飞的 worker 轮次 */
interface InflightTurn {
  /** 等本轮结算完成（不抛错） */
  done: Promise<void>;
  /** 立即中断本轮 */
  stop: () => void;
}

/**
 * 当前在跑的 worker 轮次（threadId → 在飞轮次）。
 * info 同一线程不允许两轮并发：后来者先等前一轮结算；stop 时要能中断并让等待方及时返回
 */
const running = new Map<string, InflightTurn>();

/**
 * 构造 worker 本轮的系统提示。
 * @param ticketId 工单 id
 * @param directory 工单工作目录（本轮工作区根）
 * @returns 系统提示
 */
function workerSystemPrompt(ticketId: string, directory: string): string {
  return [
    '你是 Super-agent 的执行器（worker），本次只负责一个工单。',
    `工单 id：${ticketId}`,
    `工作目录：${directory}（本轮的相对路径都以它为根，不要越界操作其他目录）`,
    '你可以使用常规工作工具读取、检索、编辑文件并执行命令完成这个工单。',
    '另有六个工单工具：orchestrator_read / orchestrator_ack / orchestrator_report /',
    'orchestrator_trigger_handback / orchestrator_thread_follow / orchestrator_thread_unrelated。',
    '不要用 orchestrator_report 的 human_action 代替提问：需要用户决策或补充输入时，用 ask 工具发起简短表单（本轮会挂起等待用户在 Harness 窗口答复，答复后继续执行）。',
    'human_action 仅用于报告「正在等待外部因素」等非交互状态说明。',
    '开始实质性工作前先用 orchestrator_ack 确认原始请求；完成后用 orchestrator_report 报 ready。',
    '若请求超出本工单范围，用 orchestrator_trigger_handback 交回，并报 dropped。',
  ].join('\n');
}

/**
 * 读取执行组默认模型（设置未就绪/引擎未启动时返回 undefined，回落会话默认模型）。
 * @returns 默认模型 id
 */
async function readWorkerDefaultModel(): Promise<string | undefined> {
  try {
    const [{ getSuperAgentRuntime }, { readExecutionDefaultModelOf }] = await Promise.all([
      import('./runtime'),
      import('./settingsStore'),
    ]);
    const modelId = readExecutionDefaultModelOf(getSuperAgentRuntime().domain);
    return modelId || undefined;
  } catch {
    return undefined;
  }
}

/**
 * 派发一轮 worker 对话。
 * @param input 派发入参
 * @returns 是否成功与最终文本
 */
export const dispatchHeadlessWorkerTurn: DispatchWorkerTurn = async (input) => {
  const { threadId, ticketId, directory, text, tools } = input;

  // info 同一线程同一时刻只能跑一轮：launch 轮未结束时到达的 delivery 必须等它跑完再派发，
  // info 否则两条 chat:send 并发到同一线程会互相干扰并导致其中一轮被判失败
  const previous = running.get(threadId);
  if (previous) {
    await previous.done;
  }

  try {
    const [{ setHeadlessTurnPolicy, clearHeadlessTurnPolicy }, { runChatRpcAction }, { ChannelTurnEventBridge }] =
      await Promise.all([
        import('../../nodeServer/server/ideAsync/headlessTurnPolicy'),
        import('../../nodeServer/server/ideAsync/chatRpc'),
        import('../../nodeServer/server/channels/ChannelTurnEventBridge'),
      ]);

    // info chat:send 要求线程已在会话快照内：按工单目录登记真实线程（工具集据此装配工作区工具）
    const { ensureHeadlessThread } = await import('./headlessThread');
    const sendThreadId = await ensureHeadlessThread(threadId, WORKER_WIN_ID, directory);
    if (!sendThreadId) {
      return { ok: false, finalText: 'Creating the worker thread failed' };
    }

    // info 工具集以渠道专属工具集注入，无头策略保证只有这六个工具可用
    // info 适用范围勾选 Harness 时在静态提示后追加当前生效人设（工作目录为 worker 工作区键）
    setHeadlessTurnPolicy(sendThreadId, {
      systemPromptOverride:
        workerSystemPrompt(ticketId, directory) +
        (await (await import('./personaSection')).buildHarnessPersonaSection(directory || undefined)),
      channelTools: toAiToolSet(tools),
      suppressAutoContinuation: true,
    });

    /** 事件桥：等这一轮的结算 */
    const bridge = new ChannelTurnEventBridge({
      threadId: sendThreadId,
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
      // info 门策略 hold：审批/提问不再自动拒绝，挂起等待 harness 窗口按 threadId 快照呈现并提交
      gatePolicy: 'hold',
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

    /** 本轮在飞登记：done 供后到轮次排队，stop 供人停止时立即收敛 */
    let releaseTurn: () => void = () => undefined;
    const turn: InflightTurn = {
      done: new Promise<void>((resolve) => {
        releaseTurn = resolve;
      }),
      stop: () => bridge.fail('The worker turn was stopped'),
    };
    running.set(threadId, turn);

    try {
      // info 执行组默认模型随轮次下发（chat:send 已支持 per-request modelId）；未设置时回落会话默认
      const modelId = await readWorkerDefaultModel();
      const response = await runChatRpcAction(
        'chat:send',
        [
          {
            threadId: sendThreadId,
            text,
            modelText: text,
            featureType: 'app',
            ...(modelId ? { modelId } : {}),
            ...(directory ? { workspaceRoot: directory } : {}),
          },
        ],
        WORKER_WIN_ID,
      );
      if (!response?.ok) {
        const reason = response && typeof response === 'object' && 'error' in response
          ? String((response as { error?: unknown }).error ?? '')
          : '';
        bridge.fail(`chat:send rejected${reason ? `: ${reason}` : ''}`);
      }
      const result = await bridge.completion;
      return {
        ok: result.ok,
        ...(result.text ? { finalText: result.text } : {}),
      };
    } finally {
      running.delete(threadId);
      releaseTurn();
      clearHeadlessTurnPolicy(sendThreadId);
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
  const turn = running.get(threadId);
  if (!turn) {
    return;
  }
  turn.stop();
  running.delete(threadId);
}

// info Orchestrator 无头轮桥：把评估批次喂给 Main Session 一轮，模型经工具集给出路由/判定
// info 与 workerTurnBridge 同机制（headlessTurnPolicy + ChannelTurnEventBridge），只是工具集与提示不同

import { toAiToolSet } from './tools/aiToolSet';
import type { ToolDefinition } from './tools/mainTools';

/** 一次评估轮的入参 */
export interface OrchestratorTurnInput {
  /** Main Session 线程 id（常驻复用） */
  threadId: string;
  /** 本轮任务提示（含候选卡片摘要） */
  text: string;
}

/** 一次评估轮的结果 */
export interface OrchestratorTurnResult {
  /** 是否成功（轮次正常结算） */
  ok: boolean;
  /** 模型最终文本（调试用） */
  finalText?: string;
}

/**
 * 派发一轮 orchestrator 对话（由桥接层实现，测试替换）。
 */
export type DispatchOrchestratorTurn = (input: OrchestratorTurnInput) => Promise<OrchestratorTurnResult>;

/** orchestrator 常驻线程 id（Main Session 全局唯一） */
export const ORCHESTRATOR_THREAD_ID = 'superagent-orchestrator';

/**
 * 构造评估轮的系统提示。
 * @returns 系统提示
 */
export function orchestratorSystemPrompt(): string {
  return [
    '你是 Super-agent 的 Main Session（orchestrator），只做路由与判定，不做技术决策。',
    '你的工具只有：orchestrator_route / orchestrator_eval / orchestrator_eval_read / orchestrator_eval_decide /',
    'orchestrator_reply / orchestrator_ticket_retry / orchestrator_ticket_request_status / orchestrator_ticket_note /',
    'orchestrator_trigger_requeue / orchestrator_thread_unsubscribe / orchestrator_read / orchestrator_settings_save /',
    'orchestrator_prompts_save。',
    '评估任务：先 orchestrator_eval 载入候选上下文；显式请求用 orchestrator_route 一次给出逐项路由；',
    '推断类事件用 orchestrator_eval_decide 提交结构判定。不要执行任何技术工作。',
  ].join('\n');
}

/**
 * 构造评估轮的任务提示。
 * @param triggerId 主候选 Trigger id
 * @param preview 候选内容预览
 * @param strength 准入强度
 * @returns 任务提示
 */
export function orchestratorTaskPrompt(triggerId: string, preview: string, strength: string): string {
  return [
    `有新的待处理候选：${triggerId}（强度 ${strength}）。`,
    `内容：${preview}`,
    strength === 'explicit'
      ? `现在就调用 orchestrator_route，decisions 里给出该 trigger_id 的一条 accept（附 title 与 worktree_name）。必须调用工具，不要只回复文字。`
      : `现在就调用 orchestrator_eval 载入上下文，随后调用 orchestrator_eval_decide 提交判定。必须调用工具，不要只回复文字。`,
  ].join('\n');
}

/** 当前在跑的 orchestrator 轮次（threadId → 结算器） */
const running = new Map<string, () => void>();

/**
 * 真实派发 orchestrator 无头轮（生产实现）。
 * @param input 轮次入参
 * @param tools 本轮可用的工具集（由宿主传入）
 * @returns 轮次结果
 */
export async function runOrchestratorTurn(
  input: OrchestratorTurnInput,
  tools: ToolDefinition[],
): Promise<OrchestratorTurnResult> {
  try {
    const [{ setHeadlessTurnPolicy, clearHeadlessTurnPolicy }, { runChatRpcAction }, { ChannelTurnEventBridge }] =
      await Promise.all([
        import('../../nodeServer/server/ideAsync/headlessTurnPolicy'),
        import('../../nodeServer/server/ideAsync/chatRpc'),
        import('../../nodeServer/server/channels/ChannelTurnEventBridge'),
      ]);

    // info chat:send 要求线程已在会话快照内：先登记真实线程再派发
    const { ensureHeadlessThread } = await import('./headlessThread');
    const sendThreadId = await ensureHeadlessThread(input.threadId, ORCHESTRATOR_THREAD_ID);
    if (!sendThreadId) {
      return { ok: false, finalText: 'Creating the orchestrator thread failed' };
    }

    // info 工具集以渠道专属工具集注入，无头策略保证只有 orchestrator 工具可用
    // info 适用范围勾选 Harness 时在静态提示后追加当前生效人设（orchestrator 无工作区，走全局生效人设）
    setHeadlessTurnPolicy(sendThreadId, {
      systemPromptOverride:
        orchestratorSystemPrompt() + (await (await import('./personaSection')).buildHarnessPersonaSection('')),
      channelTools: toAiToolSet(tools as ToolDefinition[]),
      suppressAutoContinuation: true,
    });

    /** 事件桥：等这一轮的结算 */
    const bridge = new ChannelTurnEventBridge({
      threadId: sendThreadId,
      yunaWinId: 'superagent-orchestrator',
      externalChatId: ORCHESTRATOR_THREAD_ID,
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
          // info orchestrator 不连接外部渠道
        },
        async stop(): Promise<void> {
          // info orchestrator 无渠道连接
        },
        async parseInbound(): Promise<null> {
          return null;
        },
        async send(): Promise<{ externalMessageId: string; internalMessageId: string; sentAt: number }> {
          // info orchestrator 的发言经 replies 端口入队，不直接发渠道
          return { externalMessageId: '', internalMessageId: '', sentAt: Date.now() };
        },
        async update(): Promise<void> {
          // info orchestrator 无流式更新
        },
        async healthCheck(): Promise<{ healthy: boolean; lastHeartbeatAt: number }> {
          return { healthy: true, lastHeartbeatAt: Date.now() };
        },
      } as never,
      timeoutMs: 10 * 60_000,
      // info 门策略 hold：orchestrator 轮若触发审批/提问门，同样挂起等待 harness 呈现，不自动拒绝
      gatePolicy: 'hold',
    });

    running.set(input.threadId, () => bridge.fail('The orchestrator turn was stopped'));

    try {
      const response = await runChatRpcAction(
        'chat:send',
        [
          {
            threadId: sendThreadId,
            text: input.text,
            modelText: input.text,
            featureType: 'app',
          },
        ],
        'superagent-orchestrator',
      );
      if (!response?.ok) {
        // info 记录 chat:send 原始拒绝原因，便于定位（错误码来自 chatRpc）
        const reason = response && typeof response === 'object' && 'error' in response
          ? String((response as { error?: unknown }).error ?? '')
          : '';
        bridge.fail(`chat:send rejected${reason ? `: ${reason}` : ''}`);
      }
      const result = await bridge.completion;
      return { ok: result.ok, ...(result.text ? { finalText: result.text } : {}) };
    } finally {
      running.delete(input.threadId);
      clearHeadlessTurnPolicy(sendThreadId);
    }
  } catch (error) {
    return { ok: false, finalText: String(error) };
  }
}

/**
 * 停止 orchestrator 轮次（暂停/关停时调用）。
 */
export async function stopOrchestratorThread(): Promise<void> {
  const fail = running.get(ORCHESTRATOR_THREAD_ID);
  if (fail) {
    fail();
    running.delete(ORCHESTRATOR_THREAD_ID);
  }
}

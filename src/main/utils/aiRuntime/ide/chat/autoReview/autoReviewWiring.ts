/**
 * 自动审批执行器宿主接线：把 IDE 侧服务（线程模型选路、官方门面、权威日志）
 * 组装成门决策管线可用的执行器与记录通道。
 * 单线程一份；工具门在批首调用时取用。所有服务缺失时安全降级（返回 undefined，
 * 工具门跳过审查走既有判定）。
 */
import type { Context } from '@deepseek-ai/cordis';
import { SessionId } from '@deepseek-ai/dsh-session';
import { getDshAgentFacade, getDshBoundRootContext } from '../../plugins/cordis/services/dshSessionCompat';
import { readDshHostSessionEvents } from '../../plugins/cordis/services/dshSessionEventAuthority';
import { factsOfThread, evictThreadFacts } from './threadFactsBridge';
import { createAutoReviewExecutor, evictExecutorCache } from './autoReviewExecutor';
import type { GateResponse } from './autoReviewGateCore';
import type { AutoReviewRecord } from './types';
// info 插件记录类型增强：PluginRecordMap['plugin:auto-review/review'] 声明来自 factsCore
import type {} from './factsCore';
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store';
import { aiLogger } from '../../../../logger';

/** 失败询问门决策超时（毫秒）：与既有交互门同口径（env 覆盖，默认 30 分钟），防整轮挂死 */
const AUTO_REVIEW_ASK_TIMEOUT_MS = resolveAutoReviewAskTimeoutMs();

/** 解析失败询问超时：env YUNA_GATE_DECISION_TIMEOUT_MS 覆盖，默认 30 分钟 */
function resolveAutoReviewAskTimeoutMs(): number {
  const raw = Number(process.env.YUNA_GATE_DECISION_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 30 * 60 * 1000;
}

/** 执行器接线缓存条目 */
interface ExecutorEntry {
  /** 按线程缓存的执行器 */
  readonly executor: ReturnType<typeof createAutoReviewExecutor>;
  /** 绑定的门面会话对象（会话重连后失效重建） */
  readonly sessionRef: object;
}

/** 每线程执行器缓存 */
const executorByThread = new Map<string, ExecutorEntry>();

/** 每线程 safeCalls 开关缓存（缺省 true = 官方默认） */
const safeCallsByThread = new Map<string, boolean>();

/**
 * 设置线程的 safeCalls 开关（渲染层设置入口）。
 * @param threadId 线程 id
 * @param enabled 整批安全调用免审开关
 */
export function setSafeCallsEnabled(threadId: string, enabled: boolean): void {
  safeCallsByThread.set(threadId, enabled);
  executorByThread.delete(threadId);
}

/**
 * 读取线程的 safeCalls 开关（缺省 true，与官方默认一致）。
 * @param threadId 线程 id
 * @returns 开关值
 */
export function safeCallsEnabledOf(threadId: string): boolean {
  return safeCallsByThread.get(threadId) ?? true;
}

/**
 * 组装线程的审查执行器（缓存命中直接复用；服务缺失返回 undefined）。
 * @param threadId 线程 id
 * @returns 执行器或 undefined（不可审查场景：无根上下文/无门面）
 */
export function executorForThread(threadId: string): ReturnType<typeof createAutoReviewExecutor> | undefined {
  try {
    const root = getDshBoundRootContext();
    if (!root) {
      return undefined;
    }
    const facade = getDshAgentFacade(threadId, null);
    const cached = executorByThread.get(threadId);
    if (cached && cached.sessionRef === facade.session) {
      return cached.executor;
    }
    const facadeHeader = facade.session.header as {
      id?: string;
      cwd?: string;
      origin?: 'subagent' | 'side' | 'rewind';
      parentSession?: string;
    };
    // info 门面 header 为宿主简化形状；按官方 SessionHeader 必填字段补默认值
    // info （version/createdAt/isSeeded 为投影 init 消费的只读元数据，不参与折迭逻辑）
    const header = {
      version: 4 as const,
      id: SessionId(facade.session.id),
      createdAt: Date.now(),
      isSeeded: false,
      ...(facadeHeader.cwd !== undefined ? { cwd: facadeHeader.cwd } : {}),
      ...(facadeHeader.origin !== undefined ? { origin: facadeHeader.origin } : {}),
      ...(facadeHeader.parentSession !== undefined
        ? { parentSession: SessionId(facadeHeader.parentSession) }
        : {}),
    };
    const executor = createAutoReviewExecutor({
      ctx: root as Context,
      agent: facade as never,
      threadId,
      safeCallsEnabled: () => safeCallsEnabledOf(threadId),
      // info IDE 权威日志事件与官方 SessionEvent 形状兼容（校验器同一事件面），经宽化桥读取
      factsOf: () => factsOfThread(threadId, (id) => readDshHostSessionEvents(id) as never, header),
      sessionId: () => facade.session.id,
      resolveSelection: async (id, selectSignal) => {
        // info 审查模型选路：跟随当前对话模型（官方 primary 槽语义）
        const { resolveAuxiliarySelection } = await import('./reviewRouteResolver');
        return resolveAuxiliarySelection(id, selectSignal);
      },
    });
    executorByThread.set(threadId, { executor, sessionRef: facade.session });
    return executor;
  } catch (error) {
    aiLogger.warn(
      `[auto-review] executor wiring failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/**
 * 把一次审查记录写入线程权威日志（plugin:auto-review/review ignorable 记录）。
 * @param threadId 线程 id
 * @param record 审查记录
 */
export function recordAutoReview(threadId: string, record: AutoReviewRecord): void {
  try {
    const facade = getDshAgentFacade(threadId, null);
    // info 门面 session 缺 readEvents 等只读面，追加记录仅消费 append 面（与官方 Session 接口兼容）
    appendPluginRecord(facade.session as never, 'plugin:auto-review/review', record);
  } catch (error) {
    aiLogger.warn(
      `[auto-review] record append failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 决定一次回复的审查决策（工具门批首调用入口）。
 * @param threadId 线程 id
 * @param response 待审回复
 * @param signal 取消信号
 * @returns 决策；服务缺失时返回 undefined（跳过审查走既有判定）
 */
export async function decideResponseAutoReview(
  threadId: string,
  response: GateResponse,
  signal: AbortSignal,
  options: {
    /** 事件推送函数（宿主注入，避免与 ideChatService 循环依赖） */
    readonly pushEvent?: (payload: unknown) => void;
    /** 子任务 id（审批卡来源标识） */
    readonly agentId?: string;
  } = {},
): Promise<import('./autoReviewGateCore').GateDecision | undefined> {
  const executor = executorForThread(threadId);
  if (executor === undefined) {
    return undefined;
  }
  const { decideGateResponse } = await import('./autoReviewGateCore');
  // info 连击计数数据源：从线程日志的审查记录折迭（reviewed 记录即结果，真人消息重置）
  const { priorReviewResults } = await import('./threadFactsBridge');
  // info IDE 日志事件 type 为 string（官方联合的运行时超集），折迭前按宽化事件读取
  const events = readDshHostSessionEvents(threadId) as unknown as ReadonlyArray<
    import('@deepseek-ai/dsh-session').SessionEvent
  >;
  const priorResults = priorReviewResults(events, response.messageId);
  return decideGateResponse({
    response,
    executor: {
      // info 门执行器接口：allCallsSafe 单参调用，底层执行器接收 signal 透传取消
      safeCallsEnabled: executor.safeCallsEnabled,
      allCallsSafe: async (calls) => executor.allCallsSafe(calls, signal),
      review: (resp, reviewSignal) => executor.review(resp, reviewSignal),
    },
    history: {
      resultCodes: () => {
        // info 当前实现按 priorResponses 顺序对位取码（键控查询接口的顺序实现）
        return new Map([...priorResults.flatMap((codes) => [...codes.entries()])]);
      },
      priorResponses: () => priorResults.map((codes) => [...codes.keys()].map((id) => ({ id, name: '', arguments: '{}' }))),
    },
    // info 失败兜底询问：走既有工具审批卡（整批一问，允许后不经审查执行）；
    // 未注入推送函数（无 UI 渠道）时不询问，按 fail-closed 拒绝。
    // 超时/中止按 cancelled 语义回门（轮次已结束时不产生"用户拒绝"错误文本）。
    ...(options.pushEvent !== undefined
      ? {
          asker: {
            ask: async (calls, failure, askSignal) => {
              const { waitToolApprovalDetailed } = await import('../agentInteractionCore');
              const { failurePrompt } = await import('./localesCore');
              const prompt = failurePrompt(calls.length, failure.message);
              const result = await waitToolApprovalDetailed({
                threadId,
                signal: askSignal,
                // info 失败兜底询问是审查之外的独立审批提示：跳过自动审批，防再次进入审查递归
                skipAutoReview: true,
                emit: (req) => options.pushEvent?.({
                  type: 'tool_approval_request',
                  threadId,
                  ...(options.agentId ? { agentId: options.agentId } : {}),
                  ...req,
                }),
                toolName: calls[0]?.name ?? 'tool',
                detail: prompt.zh,
                decisionTimeoutMs: AUTO_REVIEW_ASK_TIMEOUT_MS,
              });
              if (result.approved) {
                return 'allowed-once' as const;
              }
              // info 取消/超时按 cancelled 回门（与既有门取消语义一致）；显式拒绝才落用户拒绝
              return result.outcome === 'denied' ? ('rejected' as const) : ('cancelled' as const);
            },
          },
        }
      : {}),
    record: (record) => recordAutoReview(threadId, record),
    signal,
  });
}

/** 逐出线程的全部自动审批缓存（线程销毁/会话重连时调用） */
export function evictAutoReviewCaches(threadId: string): void {
  executorByThread.delete(threadId);
  evictExecutorCache(threadId);
  evictThreadFacts(threadId);
}

/** 清空全部自动审批缓存（插件运行时重启时调用） */
export function clearAutoReviewCaches(): void {
  executorByThread.clear();
  evictExecutorCache('');
  evictThreadFacts('');
  clearSafeCallsOverrides();
}

/** 清空 safeCalls 覆盖（内部） */
function clearSafeCallsOverrides(): void {
  safeCallsByThread.clear();
}

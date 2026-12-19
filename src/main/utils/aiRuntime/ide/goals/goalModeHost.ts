/**
 * goalModeHost — Goal 模式宿主（IDE GoalRuntimeHost 组装位，PAR-46）
 * 线程维度参数化：Map 挂 GoalModeState + 每线程复用 GoalModeRuntime；
 * persist 落 goalModeStore、emit 推渲染层、sendHiddenMessage 由 chatRpc 注入（Task 3 接线）
 */

import {
  GoalModeHost,
  GoalModeState,
  GoalTokenUsage,
} from './goalModeCore';
import { GoalModeRuntime } from './goalModeRuntime';
import {
  upsertGoalState,
  findThreadGoalState,
} from './goalModeStore';
import { endGuidedGoalInterview } from './guidedGoalInterviewState';

/** 线程挂载记录（state + workspaceId + runtime 复用） */
interface ThreadMount {
  /** 线程 id（闭包固定） */
  readonly threadId: string;
  /** 工作区身份键（落库键） */
  workspaceId: string;
  /** 当前模式态（undefined=无挂载） */
  state: GoalModeState | undefined;
  /** 线程绑定 runtime（跨轮复用保 budgetReportedFor/wallClock 记账态） */
  runtime: GoalModeRuntime;
}

/** 线程挂载表（主进程单例；key=threadId） */
const threadMounts = new Map<string, ThreadMount>();

/** 线程级 usage 累计器（Task 4 ideChatService 接入 step 增量；缺省零值） */
const threadUsage = new Map<string, GoalTokenUsage>();

/** 零值 usage */
const ZERO_USAGE: GoalTokenUsage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
};

/** sendHiddenMessage 注入实现（chatRpc 启动时 configure；未注入为 no-op） */
let hiddenMessageSender: ((threadId: string, message: {
  customType: string;
  content: string;
  deliverAs?: 'steer' | 'followUp' | 'nextTurn';
}) => Promise<void>) | null = null;

/** goal_updated 事件推送注入实现（chatRpc configure；未注入为 no-op） */
let eventEmitter:
  | ((threadId: string, goal: Goal | null, state: GoalModeState | undefined) => void)
  | null = null;

/** 时钟（测试注入） */
let clock: (() => number) | null = null;

/** Goal 类型转发（事件载荷） */
type Goal = GoalModeState['goal'];

/**
 * 宿主配置入口（goalBoot 启动序列调用一次）
 * @param deps.sendHidden 隐藏 steer 派发（chatRpc）
 * @param deps.emitGoalUpdated goal_updated 事件推送（chatRpc）
 * @param deps.now 时钟（测试可注入）
 */
export function configureGoalModeHost(deps: {
  sendHidden?: typeof hiddenMessageSender;
  emitGoalUpdated?: typeof eventEmitter;
  now?: typeof clock;
}): void {
  hiddenMessageSender = deps.sendHidden ?? hiddenMessageSender;
  eventEmitter = deps.emitGoalUpdated ?? eventEmitter;
  clock = deps.now ?? clock;
}

/**
 * 组装单线程 GoalModeHost 视图（IDE GoalRuntimeHost 同构；闭包绑定 mount）
 * @param mount 线程挂载记录
 */
function makeHostFor(mount: ThreadMount): GoalModeHost {
  return {
    getState: () =>
      mount.state
        ? { ...mount.state, goal: { ...mount.state.goal } }
        : undefined,
    setState: (state) => {
      mount.state = state
        ? { ...state, goal: { ...state.goal } }
        : undefined;
    },
    getCurrentUsage: () => ({ ...(threadUsage.get(mount.threadId) ?? ZERO_USAGE) }),
    emit: (event) => {
      if (event.type === 'goal_updated') {
        // info 目标状态落定即结束访谈态（访谈以 goal create 收口）
        if (event.state) {
          endGuidedGoalInterview(mount.threadId);
        }
        eventEmitter?.(mount.threadId, event.goal, event.state);
      }
    },
    persist: (_mode, state) => {
      // info 落库（PAR-49 持久化时机）；state=null 清挂载（thread_id 置空 + paused）
      void upsertGoalState(
        mount.workspaceId,
        mount.threadId,
        state ?? null,
      ).catch(() => {
        /* 落库失败不阻断记账（内存态为准，下次 flush 重试） */
      });
    },
    sendHiddenMessage: (message) =>
      hiddenMessageSender
        ? hiddenMessageSender(mount.threadId, message)
        : Promise.resolve(),
    now: () => clock?.() ?? Date.now(),
  };
}

/**
 * 线程挂载初始化（首次触达时建 mount + 绑定 runtime）
 * @param threadId 线程 id
 * @param workspaceId 工作区身份键
 */
function ensureMount(threadId: string, workspaceId: string): ThreadMount {
  let mount = threadMounts.get(threadId);
  if (!mount) {
    mount = {
      threadId,
      workspaceId,
      state: undefined,
      runtime: null as unknown as GoalModeRuntime,
    };
    mount.runtime = new GoalModeRuntime(makeHostFor(mount));
    threadMounts.set(threadId, mount);
  }
  return mount;
}

/** 线程状态窥视（buildIdeToolSet 条件注册消费） */
export function peekGoalModeStateForThread(
  threadId: string,
): GoalModeState | undefined {
  const mount = threadMounts.get(threadId);
  return mount?.state
    ? { ...mount.state, goal: { ...mount.state.goal } }
    : undefined;
}

/** 线程 runtime 获取（goal 工具注册消费；未挂载返回 null） */
export function getGoalModeRuntimeForThread(
  threadId: string,
): GoalModeRuntime | null {
  return threadMounts.get(threadId)?.runtime ?? null;
}

/**
 * 确保线程 runtime 就绪（命令通道/goalBoot 消费；workspaceId 解析后挂载）
 * @param threadId 线程 id
 * @param workspaceId 工作区身份键
 */
export function ensureGoalRuntimeForThread(
  threadId: string,
  workspaceId: string,
): GoalModeRuntime {
  return ensureMount(threadId, workspaceId).runtime;
}

/**
 * 线程级 usage 增量累加（ideChatService step finish 消费，Task 4 接线）
 * @param threadId 线程 id
 * @param delta step usage 四字段增量
 */
export function accumulateThreadUsage(
  threadId: string,
  delta: GoalTokenUsage,
): void {
  const prev = threadUsage.get(threadId) ?? ZERO_USAGE;
  threadUsage.set(threadId, {
    input: prev.input + delta.input,
    output: prev.output + delta.output,
    cacheRead: prev.cacheRead + delta.cacheRead,
    cacheWrite: prev.cacheWrite + delta.cacheWrite,
  });
}

/** 线程累计 usage 快照读面（onTurnStart baseline / 宿主 getCurrentUsage 数据源） */
export function readGoalThreadUsageSnapshot(threadId: string): GoalTokenUsage {
  return { ...(threadUsage.get(threadId) ?? ZERO_USAGE) };
}

/** 线程挂载的工作区身份键读面（命令通道 list/show 落库键同口径；未挂载返回 null） */
export function readGoalThreadWorkspaceId(threadId: string): string | null {
  return threadMounts.get(threadId)?.workspaceId ?? null;
}

/**
 * 从持久层重挂线程 goal（goalBoot 恢复扫描消费，PAR-19 preserveActiveGoal 语义）
 * active/budget-limited 恢复记账水位；paused/complete 仅恢复状态供恢复/状态条使用
 * @param threadId 线程 id
 * @param workspaceId 工作区身份键
 */
export async function remountGoalForThread(
  threadId: string,
  workspaceId: string,
): Promise<GoalModeState | undefined> {
  const persisted = await findThreadGoalState(threadId);
  if (!persisted) {
    return undefined;
  }
  const mount = ensureMount(threadId, workspaceId);
  mount.state = persisted;
  if (persisted.enabled) {
    // info 重置记账水位（IDE onThreadResumed preserveActiveGoal → markActiveAccounting）
    await mount.runtime.onThreadResumed({ preserveActiveGoal: true });
  }
  return peekGoalModeStateForThread(threadId);
}

/** 清理线程挂载（线程删除时调用；防 Map 无界增长） */
export function disposeGoalThread(threadId: string): void {
  threadMounts.delete(threadId);
  threadUsage.delete(threadId);
  endGuidedGoalInterview(threadId);
}

/**
 * agentSessionCore — IDE 内置 agent 会话快照纯逻辑（派生 / reconcile / 防抖推送）
 *
 * 独立纯模块（无 Electron 依赖），供 chatRpc 落库与单测使用。
 * 快照形状采用渲染层 AgentSessionSnapshot（agentSessionTypes.ts），
 * 单 agent 场景：threadId 即 agent id。
 */

/** 子 agent 会话条目（主进程侧持久化形状，刻意为渲染层超集的最小子集） */
export interface IdeAgentSessionEntry {
  /** agent 实例 id（单 agent 场景等于 threadId） */
  id: string;
  /** 归属线程 id */
  threadId: string;
  /** 运行状态（stopped=用户手动中止；closed=用户关闭会话） */
  status: 'running' | 'waiting_input' | 'completed' | 'failed' | 'stopped' | 'closed';
  /** 最近输入摘要 */
  lastInputSummary: string;
  /** 最近输出摘要 */
  lastOutputSummary: string;
  /** 最近结果摘要 */
  lastResultSummary: string;
  /** 最近错误 */
  lastError: string | null;
  /** 启动时间戳 */
  startedAt: number;
  /** 更新时间戳 */
  updatedAt: number;
  /** 关闭时间戳 */
  closedAt: number | null;
}

/** 运行轮内存摘要（ideChatService 运行态对外暴露形状） */
export interface IdeRunningTurnSummary {
  /** 归属线程 id */
  threadId: string;
  /** 启动时间戳 */
  startedAt: number;
}

/** 摘要截取上限（快照展示友好，避免整段回复进快照） */
const SUMMARY_MAX_CHARS = 200;

/** 子 agent 实时输出单段累积上限（超出后保留尾部，防超长输出撑爆快照与面板） */
const SUB_AGENT_LIVE_TEXT_MAX_CHARS = 8_000;

/** 子 agent 实时输出累积表（agentId → 流式文本；纯内存态，随 agent_session_sync 防抖推送） */
export type SubAgentLiveTextMap = Record<string, string>;

/**
 * 追加子 agent 实时输出增量（纯函数：返回新映射，不改动入参）
 * @param map 既有累积表
 * @param agentId 子 agent 任务 id（ta-N）
 * @param delta 文本增量；空串表示清空该 agent 段（终态清理）
 */
export function appendSubAgentLiveText(
  map: SubAgentLiveTextMap,
  agentId: string,
  delta: string,
): SubAgentLiveTextMap {
  // info 空增量视为清段信号（任务完成/失败时调用，快照不再携带已结束任务的流式文本）
  if (delta === '') {
    if (!(agentId in map)) {
      return map;
    }
    const next: SubAgentLiveTextMap = { ...map };
    delete next[agentId];
    return next;
  }
  const merged = `${map[agentId] ?? ''}${delta}`;
  // info 尾部截断：保留最近输出（live 展示只关心进行中的活动流）
  const capped =
    merged.length > SUB_AGENT_LIVE_TEXT_MAX_CHARS
      ? merged.slice(merged.length - SUB_AGENT_LIVE_TEXT_MAX_CHARS)
      : merged;
  return { ...map, [agentId]: capped };
}

/**
 * 拼接子 agent 实时输出为快照 liveOutput 文本（无累积时返回空串）
 * @param map 累积表（插入顺序即展示顺序；多任务并发按段前缀区分）
 */
export function joinSubAgentLiveOutput(map: SubAgentLiveTextMap): string {
  return Object.entries(map)
    .filter(([, text]) => text.length > 0)
    .map(([agentId, text]) => `【${agentId}】${text}`)
    .join('\n\n');
}

/** 快照派生时携带的消息样本（派生 lastInput/Output 摘要用） */
export interface SessionSampleMessages {
  /** 最近用户消息文本 */
  lastUserText: string;
  /** 最近助手消息文本（无则空串） */
  lastAssistantText: string;
}

/** 文本摘要化（压缩空白 + 截断） */
function summarize(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= SUMMARY_MAX_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, SUMMARY_MAX_CHARS)}…`;
}

/**
 * 轮次开始时派生会话条目（status: running）
 * @param threadId 线程 id
 * @param sample 消息样本（最近用户/助手文本）
 * @param now 当前时间戳（注入便于测试）
 */
export function deriveStartedEntry(
  threadId: string,
  sample: SessionSampleMessages,
  now: number,
): IdeAgentSessionEntry {
  return {
    id: threadId,
    threadId,
    status: 'running',
    lastInputSummary: summarize(sample.lastUserText),
    lastOutputSummary: '',
    lastResultSummary: '',
    lastError: null,
    startedAt: now,
    updatedAt: now,
    closedAt: null,
  };
}

/**
 * 轮次结束时派生更新后条目
 * @param prev 既有条目（不存在时以 finish 参数引导新条目）
 * @param params.threadId 线程 id（prev 缺失时引导用）
 * @param params.outcome 轮次结果（completed 输出 / failed 错误 / aborted 中止）
 * @param params.error 失败原因（outcome=failed 时有意义）
 * @param params.sample 消息样本
 * @param params.now 当前时间戳
 */
export function deriveFinishedEntry(
  prev: IdeAgentSessionEntry | undefined,
  params: {
    threadId: string;
    outcome: 'completed' | 'failed' | 'aborted';
    error?: string | null;
    sample: SessionSampleMessages;
    now: number;
  },
): IdeAgentSessionEntry {
  // info 既有条目缺失时以 running 条目引导，保证 id/threadId/startedAt 完整
  const seeded: IdeAgentSessionEntry = prev ?? {
    id: params.threadId,
    threadId: params.threadId,
    status: 'running',
    lastInputSummary: '',
    lastOutputSummary: '',
    lastResultSummary: '',
    lastError: null,
    startedAt: params.now,
    updatedAt: params.now,
    closedAt: null,
  };
  // info 用户手动中止收敛为独立 stopped 态（不再并入 failed，渲染层展示「已停止」徽标而非「失败」）
  const status =
    params.outcome === 'completed'
      ? 'completed'
      : params.outcome === 'aborted'
        ? 'stopped'
        : 'failed';
  const defaultResult =
    params.outcome === 'completed'
      ? summarize(params.sample.lastAssistantText)
      : params.outcome === 'failed'
        ? summarize(params.error ?? '轮次失败')
        : '已中止';
  return {
    ...seeded,
    status,
    lastInputSummary: summarize(params.sample.lastUserText) || seeded.lastInputSummary,
    lastOutputSummary:
      summarize(params.sample.lastAssistantText) || seeded.lastOutputSummary,
    lastResultSummary: defaultResult,
    lastError:
      params.outcome === 'failed'
        ? params.error ?? seeded.lastError
        : seeded.lastError,
    updatedAt: params.now,
    closedAt: params.now,
  };
}

/**
 * boot 期孤儿条目 reconcile（应用重启后 running → failed）
 * @returns 需要更新的条目列表（无变更返回空数组）
 */
export function reconcileOrphanEntries(
  entries: Record<string, IdeAgentSessionEntry>,
  now: number,
): Array<{ key: string; entry: IdeAgentSessionEntry }> {
  const updates: Array<{ key: string; entry: IdeAgentSessionEntry }> = [];
  for (const [key, entry] of Object.entries(entries)) {
    if (entry.status !== 'running' && entry.status !== 'waiting_input') {
      continue;
    }
    updates.push({
      key,
      entry: {
        ...entry,
        status: 'failed',
        lastError: '应用重启导致会话中断',
        updatedAt: now,
        closedAt: now,
      },
    });
  }
  return updates;
}

/** 孤儿收敛提示语（拉取时对账：未发现任何活跃信号） */
export const STALE_SESSION_ERROR_TEXT = '检测到会话已中断（未发现活跃轮次）';

/**
 * 拉取时对账：运行期孤儿条目收敛（与 boot 期 reconcileOrphanEntries 互补）
 * @param entries 快照全部会话条目
 * @param isActiveThread 活跃判定回调（运行轮 / 挂起门 / 子任务 / ACP 任一存在即活跃）
 * @param now 当前时间戳
 * @returns 需要更新的条目列表（无变更返回空数组）
 */
export function reconcileStaleEntriesOnFetch(
  entries: Record<string, IdeAgentSessionEntry>,
  isActiveThread: (threadId: string) => boolean,
  now: number,
): Array<{ key: string; entry: IdeAgentSessionEntry }> {
  const updates: Array<{ key: string; entry: IdeAgentSessionEntry }> = [];
  for (const [key, entry] of Object.entries(entries)) {
    if (entry.status !== 'running' && entry.status !== 'waiting_input') {
      continue;
    }
    if (isActiveThread(entry.threadId)) {
      continue;
    }
    updates.push({
      key,
      entry: {
        ...entry,
        status: 'failed',
        lastError: STALE_SESSION_ERROR_TEXT,
        updatedAt: now,
        closedAt: now,
      },
    });
  }
  return updates;
}

/** 防抖推送器：同 key 连续触发仅在静默期后推送一次（携带最新值） */
export function createDebouncedSync<T>(
  delayMs: number,
  push: (key: string, value: T) => void,
  timerApi: {
    setTimeout: (fn: () => void, ms: number) => unknown;
    clearTimeout: (handle: unknown) => void;
  } = {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
): (key: string, value: T) => void {
  const timers = new Map<string, unknown>();
  const latest = new Map<string, T>();
  return (key: string, value: T) => {
    latest.set(key, value);
    const existing = timers.get(key);
    if (existing !== undefined) {
      timerApi.clearTimeout(existing);
    }
    timers.set(
      key,
      timerApi.setTimeout(() => {
        timers.delete(key);
        const payload = latest.get(key);
        latest.delete(key);
        if (payload !== undefined) {
          push(key, payload);
        }
      }, delayMs),
    );
  };
}

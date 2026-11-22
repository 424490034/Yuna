/**
 * 停滞等待者图：某个 agent 的轮次即将结束时，仍被其它 agent 等待的链路。
 * 只在「它必须动作才能解开等待」的场景计入：
 *  - 已用进度注承诺后续回复、但尚未回复的直接提问；
 *  - 子代理等待父代理的下一条消息（父代理在等待开始后未再发消息）；
 *  - 上述等待者又被其它 agent 等待的传递链路。
 * 未承诺的直接提问不计入：被问方轮次结束本身就会回答或告知终止。
 */

/** StallGuard 记住的「等待者 + 提问」对上限（超出先忘最旧） */
const NOTICED_PAIRS_MAX = 256;

/** 一个被阻塞的等待者 */
export interface StalledWaiter {
  /** 被阻塞的 agent id */
  id: string;
  /** 通往目标 agent 的中间链路（最近在前；直接等待为空） */
  via: readonly string[];
  /** 所提问题的开头文本（回复等待才有） */
  ask?: string;
  /** 承诺后续回复的进度注开头文本 */
  promise?: string;
  /** 开始等待的时刻：提问发出或等待开始 */
  since: number;
  /** (等待者, 提问) 对的稳定标识（同一对只提醒一次） */
  key: string;
}

/** 一条阻塞边：waiter 正在等待 on */
export interface StallWaitEdge {
  /** 被阻塞的 agent */
  waiter: string;
  /** 它等待的 agent */
  on: string;
  /** 中间链路（最近在前；直接等待缺省） */
  via?: readonly string[];
  /** 等待开始时刻 */
  since: number;
}

/** 自某时刻起仍未获回复的直接提问 */
export interface StallUnansweredSend {
  /** 被问方 agent id */
  to: string;
  /** 提问发出时刻 */
  sentAt: number;
  /** 是否以进度注承诺了后续回复 */
  promised: boolean;
  /** 问题开头文本 */
  ask?: string;
  /** 承诺注开头文本 */
  promise?: string;
}

/** 构建停滞等待者所需的依赖（DB 无副作用） */
export interface StalledWaiterDependencies {
  /** 列出直接等待 agentId 的边 */
  waitersOn(agentId: string): readonly StallWaitEdge[];
  /** 取 agent 信息（父代理与该轮开始时刻） */
  getAgent(agentId: string): { parentId?: string; runStartedAt: number } | undefined;
  /** 自 since 起未获回复的直接提问 */
  unansweredSends(waiter: string, since: number): readonly StallUnansweredSend[];
  /** from 最近一次发给 to 的消息时刻 */
  lastMessageAt(from: string, to: string): number | undefined;
}

/**
 * 构建某个 agent 上的停滞等待者（直接等待 + 传递链路）。
 * @param agentId 即将结束轮次的 agent
 * @param deps 数据源
 * @returns 停滞等待者列表
 */
export function buildStalledWaiters(
  agentId: string,
  deps: StalledWaiterDependencies,
): StalledWaiter[] {
  const blocked = deps.waitersOn(agentId);
  const direct = new Map<string, StalledWaiter>();
  for (const edge of blocked) {
    if ((edge.via?.length ?? 0) > 0) {
      continue;
    }
    const waiter = edge.waiter;
    const ref = deps.getAgent(waiter);
    const ask = deps
      .unansweredSends(waiter, ref?.runStartedAt ?? 0)
      .find((send) => send.to === agentId);
    if (ask) {
      // info 未承诺的直接提问由被问方轮次结束自然了结，不进入提醒
      if (!ask.promised) {
        continue;
      }
      direct.set(waiter, {
        id: waiter,
        via: [],
        ...(ask.ask !== undefined ? { ask: ask.ask } : {}),
        ...(ask.promise !== undefined ? { promise: ask.promise } : {}),
        since: ask.sentAt,
        key: `${waiter}\0ask\0${ask.sentAt}`,
      });
      continue;
    }
    const lastMessageAt = deps.lastMessageAt(agentId, waiter) ?? 0;
    if (ref?.parentId === agentId) {
      // info 父代理在等待开始后发过消息：等待正在被解开
      if (edge.since < lastMessageAt) {
        continue;
      }
      direct.set(waiter, {
        id: waiter,
        via: [],
        since: edge.since,
        key: `${waiter}\0parent\0${lastMessageAt}`,
      });
      continue;
    }
    // info 显式登记的等待边（调用方已判定它只能由 agentId 解开）
    direct.set(waiter, {
      id: waiter,
      via: [],
      since: edge.since,
      key: `${waiter}\0wait\0${edge.since}`,
    });
  }
  const waiters = [...direct.values()];
  for (const edge of blocked) {
    const via = edge.via ?? [];
    if (via.length === 0) {
      continue;
    }
    const through = direct.get(via[via.length - 1]);
    if (!through) {
      continue;
    }
    waiters.push({
      id: edge.waiter,
      via,
      since: edge.since,
      key: `${edge.waiter}\0via\0${through.key}`,
    });
  }
  return waiters;
}

/** 毫秒转人类可读时长（提醒文案用） */
function formatStallDuration(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  if (safe < 1_000) {
    return `${safe}ms`;
  }
  if (safe < 60_000) {
    return `${Math.floor(safe / 1_000)}s`;
  }
  const minutes = Math.floor(safe / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1_000);
  return `${minutes}m${seconds}s`;
}

/**
 * 渲染停滞等待者提醒（模型侧框架文本）。
 * @param waiters 停滞等待者
 * @param now 当前时刻
 * @returns system-notice 文本
 */
export function renderStalledWaitersNotice(
  waiters: readonly StalledWaiter[],
  now: number,
): string {
  const lines = [
    '<system-notice>',
    'Your turn is ending while other agents are still blocked on you:',
  ];
  for (const waiter of waiters) {
    const via = waiter.via.length > 0 ? ` (via ${waiter.via.join(' -> ')})` : '';
    const ask = waiter.ask ? `: ${waiter.ask}` : '';
    lines.push(
      `- ${waiter.id}${via} has been waiting ${formatStallDuration(now - waiter.since)}${ask}`,
    );
  }
  lines.push(
    'Reply to them (agent://<id>) before ending, or tell them you cannot continue.',
    '</system-notice>',
  );
  return lines.join('\n');
}

/**
 * 轮次结束停滞守卫：同一 (等待者, 提问) 对只提醒一次，避免守卫自身成环。
 */
export class StallGuard {
  /** 已提醒过的组合标识（插入顺序即新旧顺序） */
  private readonly noticed = new Set<string>();

  /**
   * 取提醒文本：只有在出现未提醒过的组合时才返回；并把这些组合统一记为已提醒。
   * @param waiters 停滞等待者
   * @param now 当前时刻
   * @returns 提醒文本；全部已提醒时 undefined
   */
  take(waiters: readonly StalledWaiter[], now = Date.now()): string | undefined {
    if (waiters.every((waiter) => this.noticed.has(waiter.key))) {
      return undefined;
    }
    for (const waiter of waiters) {
      // info 重新插入到尾部：最近提醒过的对最后被淘汰
      this.noticed.delete(waiter.key);
      this.noticed.add(waiter.key);
    }
    for (const key of this.noticed) {
      if (this.noticed.size <= NOTICED_PAIRS_MAX) {
        break;
      }
      this.noticed.delete(key);
    }
    return renderStalledWaitersNotice(waiters, now);
  }

  /** 清空已提醒状态（测试 / 会话重置） */
  reset(): void {
    this.noticed.clear();
  }
}

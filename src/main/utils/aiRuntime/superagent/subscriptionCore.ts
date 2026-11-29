// info 订阅变更与会话语义：三类操作 + 交回（handback）+ 拥有者判定
// info 纯逻辑 + 注册表操作，不依赖 Electron，便于单测

import type { Subscription, SubscriptionRegistry } from './subscriptionRegistry';
import type { SuperAgentStore } from './storeCore';
import { SA_USER_ERRORS } from '../../../../shared/ide/superagent/codes';

/** 订阅变更拒绝错误（码与共享契约一致，前端可按码本地化） */
export class SubscriptionRefusal extends Error {
  constructor(readonly code: 'sourceThread' | 'followedThread' | 'notFollowing' | 'handedBack') {
    super(SA_USER_ERRORS[code][1]);
    this.name = 'SubscriptionRefusal';
  }
}

/** 工单对某条 Trigger 的交回记录 */
export interface HandbackRecord {
  /** 工单 id */
  ticketId: string;
  /** Trigger id */
  triggerId: string;
  /** 交回理由码 */
  reason: string;
  /** 交回时刻 */
  at: number;
}

/** 交回结果 */
export interface HandbackResult {
  /** 是否接受本次交回 */
  accepted: boolean;
  /** 是否所有拥有者都已交回（供调用方决定是否入队 Eval） */
  allOwnersHandedBack: boolean;
  /** 触发归属的拥有者工单 id 列表 */
  owners: string[];
}

/**
 * 人解绑某 Thread 上的全部订阅。
 * @param registry 订阅注册表
 * @param threadKey Thread 键
 * @returns 被解绑的工单 id 列表
 */
export function dropSubscriptions(registry: SubscriptionRegistry, threadKey: string): string[] {
  const removed: string[] = [];
  for (const sub of registry.subscribersOf(threadKey)) {
    if (registry.unfollow(threadKey, sub.ticketId)) {
      removed.push(sub.ticketId);
    }
  }
  return removed;
}

/**
 * Executor 解绑自己工单对某个无关 Thread 的订阅。
 *
 * 例外：工单发起时所在的 Thread（own=true）不可解绑——否则可逃逸对任务来源的问责。
 * @param registry 订阅注册表
 * @param ticketId 工单 id
 * @param threadKey Thread 键
 * @returns 是否解绑成功
 * @throws SubscriptionRefusal 未订阅或试图解绑自有 Thread
 */
export function markUnrelated(
  registry: SubscriptionRegistry,
  ticketId: string,
  threadKey: string,
): boolean {
  const target = registry.followsOf(ticketId).find((sub) => sub.threadKey === threadKey);
  if (!target) {
    throw new SubscriptionRefusal('notFollowing');
  }
  if (target.own) {
    throw new SubscriptionRefusal('sourceThread');
  }
  return registry.unfollow(threadKey, ticketId);
}

/**
 * Executor 为上下文订阅一个相关 Thread（不授予跟进所有权）。
 * @param registry 订阅注册表
 * @param ticketId 工单 id
 * @param threadKey Thread 键
 * @param at 建立时刻
 */
export function followForContext(
  registry: SubscriptionRegistry,
  ticketId: string,
  threadKey: string,
  at?: number,
): void {
  // info 已作为自有 Thread 订阅时保持原语义，不降级为仅上下文
  const existing = registry.followsOf(ticketId).find((sub) => sub.threadKey === threadKey);
  if (existing) {
    return;
  }
  registry.follow({ threadKey, ticketId, own: false, context: true, at });
}

/**
 * 判定一条 Trigger 被哪些订阅工单「拥有」。
 *
 * 拥有三条件：人发、订阅非 context-only、工单处于可投递状态。
 * @param human 是否人发
 * @param subscribers 该 Thread 的订阅列表
 * @param isDeliverable 判断工单当前是否可投递（活跃或可恢复）
 * @returns 拥有者工单 id 列表
 */
export function followupOwners(
  human: boolean,
  subscribers: readonly Subscription[],
  isDeliverable: (ticketId: string) => boolean,
): string[] {
  // info 机器人/CI 消息无人拥有（应进入 Eval 评估）
  if (!human) {
    return [];
  }
  return subscribers
    .filter((sub) => !sub.context && isDeliverable(sub.ticketId))
    .map((sub) => sub.ticketId);
}

/** 交回台账（每工单每 Trigger 只允许交回一次） */
export interface HandbackLedger {
  /** 记录一次交回；重复交回返回 false */
  record(entry: HandbackRecord): boolean;
  /** 是否已交回过 */
  has(ticketId: string, triggerId: string): boolean;
  /** 列出某 Trigger 的交回记录 */
  listByTrigger(triggerId: string): HandbackRecord[];
}

/**
 * 创建交回台账。
 *
 * 传入存储时落库，重启后仍能维持「每工单每 Trigger 只交回一次」；
 * 不传则退化为内存台账（仅用于纯逻辑场景）。
 * @param store 领域库（可选）
 * @returns 台账
 */
export function createHandbackLedger(store?: SuperAgentStore): HandbackLedger {
  /** key = `${ticketId}\u0000${triggerId}` */
  const entries = new Map<string, HandbackRecord>();

  /** 组合键 */
  const keyOf = (ticketId: string, triggerId: string): string => `${ticketId}\u0000${triggerId}`;

  return {
    record(entry: HandbackRecord): boolean {
      if (store) {
        return store.insertHandback({ ...entry, nodeId: 'local' });
      }
      const key = keyOf(entry.ticketId, entry.triggerId);
      if (entries.has(key)) {
        return false;
      }
      entries.set(key, entry);
      return true;
    },
    has(ticketId: string, triggerId: string): boolean {
      if (store) {
        return store.hasHandback(ticketId, triggerId);
      }
      return entries.has(keyOf(ticketId, triggerId));
    },
    listByTrigger(triggerId: string): HandbackRecord[] {
      if (store) {
        return store.listHandbacksByTrigger(triggerId);
      }
      return [...entries.values()].filter((entry) => entry.triggerId === triggerId);
    },
  };
}

/**
 * 执行一次交回：每工单每 Trigger 只允许一次，订阅保留。
 * @param ledger 交回台账
 * @param input 交回入参
 * @returns 交回结果（含是否所有拥有者已交回）
 * @throws SubscriptionRefusal 重复交回
 */
export function handback(
  ledger: HandbackLedger,
  input: {
    ticketId: string;
    triggerId: string;
    reason: string;
    /** 该 Trigger 的全部拥有者工单 id */
    owners: readonly string[];
    at?: number;
  },
): HandbackResult {
  const accepted = ledger.record({
    ticketId: input.ticketId,
    triggerId: input.triggerId,
    reason: input.reason,
    at: input.at ?? Date.now(),
  });
  if (!accepted) {
    throw new SubscriptionRefusal('handedBack');
  }
  // info 拥有者都交回（或本就不在拥有者列表）才需要进 Eval
  const allOwnersHandedBack = input.owners.every((owner) => ledger.has(owner, input.triggerId));
  return { accepted, allOwnersHandedBack, owners: [...input.owners] };
}

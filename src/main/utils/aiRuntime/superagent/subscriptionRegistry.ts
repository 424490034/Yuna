// info 订阅注册表：Ticket ↔ Thread 多对多的持久化与查询
// info 铁律：订阅只决定「谁能看到」，不含权限与路由；扇出不检查发送者、不授予权限

import type { SuperAgentStore, SubscriptionRecord } from './storeCore';

/** 订阅项（对外视图，与存储解耦） */
export interface Subscription {
  /** Thread 键 */
  threadKey: string;
  /** 工单 id */
  ticketId: string;
  /** 是否为工单自有的 Thread */
  own: boolean;
  /** 是否为仅上下文订阅 */
  context: boolean;
  /** 建立时刻（毫秒时间戳） */
  at: number;
}

/** 订阅注册表（包一层存储，内存缓存加速扇出热路径） */
export interface SubscriptionRegistry {
  /** 建立或更新订阅 */
  follow(input: { threadKey: string; ticketId: string; own?: boolean; context?: boolean; at?: number }): void;
  /** 取消某工单在某 Thread 上的订阅；返回是否确有删除 */
  unfollow(threadKey: string, ticketId: string): boolean;
  /** 列出订阅某 Thread 的工单（扇出用，按建立时间升序） */
  subscribersOf(threadKey: string): Subscription[];
  /** 列出某工单订阅的 Thread（详情页用） */
  followsOf(ticketId: string): Subscription[];
  /** 列出全部订阅（重启重建用） */
  all(): Subscription[];
}

/**
 * 存储行转对外视图。
 * @param record 存储记录
 * @returns 订阅项
 */
function toSubscription(record: SubscriptionRecord): Subscription {
  return {
    threadKey: record.threadKey,
    ticketId: record.ticketId,
    own: record.own,
    context: record.context,
    at: record.at,
  };
}

/**
 * 打开订阅注册表：启动时从 Store 全量重建内存索引。
 * @param store 已打开的领域库
 * @returns 订阅注册表
 */
export function openSubscriptionRegistry(store: SuperAgentStore): SubscriptionRegistry {
  /** threadKey → ticketId 集合（扇出热路径加速） */
  const byThread = new Map<string, Set<string>>();
  /** ticketId → threadKey 集合（详情与重建加速） */
  const byTicket = new Map<string, Set<string>>();

  /** 写入一条订阅到内存索引 */
  const indexAdd = (threadKey: string, ticketId: string): void => {
    let tickets = byThread.get(threadKey);
    if (!tickets) {
      tickets = new Set<string>();
      byThread.set(threadKey, tickets);
    }
    tickets.add(ticketId);
    let threads = byTicket.get(ticketId);
    if (!threads) {
      threads = new Set<string>();
      byTicket.set(ticketId, threads);
    }
    threads.add(threadKey);
  };

  /** 从内存索引移除一条订阅 */
  const indexRemove = (threadKey: string, ticketId: string): void => {
    byThread.get(threadKey)?.delete(ticketId);
    if (byThread.get(threadKey)?.size === 0) {
      byThread.delete(threadKey);
    }
    byTicket.get(ticketId)?.delete(threadKey);
    if (byTicket.get(ticketId)?.size === 0) {
      byTicket.delete(ticketId);
    }
  };

  // info 启动重建：订阅是派生状态，可从 Store 完整恢复
  for (const record of store.listAllSubscriptions()) {
    indexAdd(record.threadKey, record.ticketId);
  }

  return {
    follow(input: { threadKey: string; ticketId: string; own?: boolean; context?: boolean; at?: number }): void {
      const at = input.at ?? Date.now();
      store.upsertSubscription({
        threadKey: input.threadKey,
        ticketId: input.ticketId,
        own: input.own === true,
        context: input.context === true,
        at,
        nodeId: 'local',
      });
      indexAdd(input.threadKey, input.ticketId);
    },

    unfollow(threadKey: string, ticketId: string): boolean {
      const removed = store.deleteSubscription(threadKey, ticketId);
      if (removed) {
        indexRemove(threadKey, ticketId);
      }
      return removed;
    },

    subscribersOf(threadKey: string): Subscription[] {
      const ticketIds = byThread.get(threadKey);
      if (!ticketIds || ticketIds.size === 0) {
        return [];
      }
      // info 以存储为准补齐 own/context/at 字段（内存索引只存存在性）
      return store
        .listSubscriptionsByThread(threadKey)
        .filter((record) => ticketIds.has(record.ticketId))
        .map(toSubscription);
    },

    followsOf(ticketId: string): Subscription[] {
      const threadKeys = byTicket.get(ticketId);
      if (!threadKeys || threadKeys.size === 0) {
        return [];
      }
      return store
        .listSubscriptionsByTicket(ticketId)
        .filter((record) => threadKeys.has(record.threadKey))
        .map(toSubscription);
    },

    all(): Subscription[] {
      return store.listAllSubscriptions().map(toSubscription);
    },
  };
}

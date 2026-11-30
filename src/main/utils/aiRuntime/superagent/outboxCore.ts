// info Outbox 发送侧：把等待中的回执真正送到 Channel，并结算回执状态
// info 三条铁律：同工单同会话严格有序；永久不可达即丢弃留档（不空转）；临时故障退避重试

import type { ReplyReceipt, SuperAgentDomainStore } from './domainStore';
import { blockedByEarlier } from './replyCore';
import { Later, type EffectPayloads, type Effects } from './effectsCore';

/** 通道不可达的两种确定性原因 */
export type ChannelFailure = 'gone' | 'ignored';

/** 发送失败（区分确定性不可达与临时故障） */
export class ChannelSendError extends Error {
  constructor(
    readonly kind: ChannelFailure,
    detail?: string,
  ) {
    super(detail ?? (kind === 'gone' ? 'The conversation can no longer receive messages' : 'The Source no longer listens to this conversation'));
    this.name = 'ChannelSendError';
  }
}

/** 通道发送端口（由渠道适配器实现） */
export interface OutboxSender {
  /**
   * 发送一条消息。
   * @param receipt 回执（含会话、正文、用途）
   * @throws ChannelSendError 确定性不可达
   * @throws Error 临时故障
   */
  send(receipt: ReplyReceipt): Promise<void>;
}

/** 结算结果 */
export type SettleOutcome = 'sent' | 'discarded' | 'deferred' | 'retry';

/** Outbox 依赖 */
export interface OutboxDeps {
  /** 领域存储 */
  store: SuperAgentDomainStore;
  /** 通道发送端口 */
  sender: OutboxSender;
  /** 当前时刻（毫秒） */
  now?: () => number;
}

/** Outbox 对外接口 */
export interface Outbox {
  /**
   * 处理一条等待中的回执（供 effects 的 reply handler 调用）。
   * @param receiptId 回执 id
   * @returns 结算结果
   */
  deliver(receiptId: string): Promise<SettleOutcome>;
  /** 处理一批等待中的回执（按 seq 升序，遇阻塞即停） */
  drainWaiting(limit?: number): Promise<SettleOutcome[]>;
}

/**
 * 创建 Outbox。
 * @param deps 依赖
 * @returns Outbox
 */
export function createOutbox(deps: OutboxDeps): Outbox {
  const { store, sender } = deps;
  const now = deps.now ?? (() => Date.now());

  /** 结算为已发送 */
  const settleSent = (receipt: ReplyReceipt): void => {
    store.upsertReceipt({ ...receipt, status: 'sent', at: now() });
  };

  /** 结算为丢弃（留档，永不重排） */
  const settleDiscarded = (receipt: ReplyReceipt, reason: ChannelFailure): void => {
    store.upsertReceipt({ ...receipt, status: 'failed', discarded: reason, at: now() });
  };

  /** 记一次失败（可重试） */
  const settleRetry = (receipt: ReplyReceipt, error: unknown): void => {
    store.upsertReceipt({
      ...receipt,
      status: 'waiting',
      attempts: receipt.attempts + 1,
      error: String(error).slice(0, 300),
      at: now(),
    });
  };

  const deliver = async (receiptId: string): Promise<SettleOutcome> => {
    const receipt = store.getReceipt(receiptId);
    // info 已被处理过（已发送、已丢弃、已撤回）的不再重发
    if (!receipt || receipt.status !== 'waiting' || receipt.discarded) {
      return 'sent';
    }
    // info 同工单同会话：更早一条还没发出去时等它先发（不是失败，不计失败次数）
    if (blockedByEarlier(store, receipt)) {
      throw new Later(`Waiting for an earlier message on ${receipt.conversation}`);
    }
    try {
      await sender.send(receipt);
      settleSent(receipt);
      return 'sent';
    } catch (error) {
      if (error instanceof ChannelSendError) {
        // info 确定性不可达：丢弃并留档，永不重排
        settleDiscarded(receipt, error.kind);
        return 'discarded';
      }
      settleRetry(receipt, error);
      throw error;
    }
  };

  return {
    deliver,

    async drainWaiting(limit?: number): Promise<SettleOutcome[]> {
      const waiting = store.listWaitingReceipts(limit ?? 50);
      const outcomes: SettleOutcome[] = [];
      for (const receipt of waiting) {
        try {
          outcomes.push(await deliver(receipt.id));
        } catch (error) {
          // info Later 表示有序阻塞：后续同工单同会话的也必须等
          if (error instanceof Later) {
            outcomes.push('deferred');
            continue;
          }
          outcomes.push('retry');
        }
      }
      return outcomes;
    },
  };
}

/**
 * 构造 effects 的 reply handler。
 * info 每个等待中的回执对应一条 reply effect（key 为回执 id）
 * @param outbox Outbox 实例
 * @returns reply handler
 */
export function replyEffectHandler(
  outbox: Outbox,
): (payload: EffectPayloads['reply'], key: string) => Promise<void> {
  return async (_payload: EffectPayloads['reply'], key: string): Promise<void> => {
    await outbox.deliver(key);
  };
}

/** 把一条等待中的回执登记为 reply effect（供 Enqueue 侧封装） */
export function enqueueReplyEffect(effects: Effects, receiptId: string): void {
  effects.enqueue('reply', receiptId, {});
}

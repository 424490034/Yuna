// info Outbox 回复端口：Engine 唯一的对外发言出口，只入队不发送
// info 同工单同会话严格有序；发送由 effect 层承接（提交后执行）
// info 四种 purpose 各有准入规则，任一不满足按契约错误码拒绝

import type { ReplyReceipt, SuperAgentDomainStore } from './domainStore';
import { keyOf } from './idsCore';
import { latestAssignment, liveTicket, type Ticket } from './ticketCore';
import { SA_USER_ERRORS, type SaUserErrorCode } from '../../../../shared/ide/superagent/codes';

/** 回复用途 */
export type ReplyPurpose = 'acknowledgement' | 'answer' | 'result' | 'attention';

/** 回复请求 */
export interface ReplyRequest {
  /** 用途 */
  purpose: ReplyPurpose;
  /** 正文 */
  text: string;
  /** 关联工单（缺省时按 triggerId 反查） */
  ticketId?: string;
  /** 关联触发（answer 用） */
  triggerId?: string;
  /** attention 必须是工单当前问题文本 */
  question?: string;
  /** 目标会话 */
  conversation: string;
}

/** 入队结果 */
export interface ReplyQueued {
  /** 回执 id */
  id: string;
  /** 状态 */
  status: ReplyReceipt['status'];
  /** 是否复用了已入队的那条 */
  reused: boolean;
}

/** 拒绝（码与共享契约一致） */
export class ReplyRefusal extends Error {
  constructor(readonly code: SaUserErrorCode) {
    super(SA_USER_ERRORS[code][1]);
    this.name = 'ReplyRefusal';
  }
}

/** 回复端口 */
export interface ReplyPort {
  /** 入队一条消息 */
  send(request: ReplyRequest): ReplyQueued;
  /** 撤回一条尚未发出的消息 */
  withdraw(id: string): void;
  /** 读回执状态 */
  status(id: string): ReplyReceipt['status'] | undefined;
  /** 设置回执入队后的通知（供上层把它排成 reply effect） */
  onEnqueued(listener: (receiptId: string) => void): void;
}

/**
 * 判断某工单是否已有可发送的结果。
 * @param ticket 工单
 * @returns 是否就绪
 */
function resultReady(ticket: Ticket): boolean {
  const outcome = ticket.ended?.outcome;
  if (outcome === 'completed' || outcome === 'merged' || outcome === 'dropped') {
    return true;
  }
  return liveTicket(ticket) && latestAssignment(ticket)?.report?.state === 'ready';
}

/**
 * 创建回复端口。
 * @param store 领域存储
 * @returns 回复端口
 */
export function createReplyPort(store: SuperAgentDomainStore): ReplyPort {
  // info 序号从库内最大值续起：进程重启后新回执不会与仍在等待的旧回执撞号，
  // info 否则同工单同会话的「更早一条」判定会失效，导致后发的消息插队先发
  let counter = store.maxReceiptSeq();

  /** 入队监听器（上层据此把回执排成 reply effect） */
  let enqueuedListener: ((receiptId: string) => void) | undefined;

  /** 取下一个队列序号 */
  const nextSeq = (): number => {
    counter += 1;
    return counter;
  };

  /** 入队 */
  const enqueue = (input: {
    id: string;
    request: ReplyRequest;
    purpose: string;
  }): ReplyQueued => {
    const existing = store.getReceipt(input.id);
    if (existing) {
      return { id: existing.id, status: existing.status, reused: true };
    }
    const receipt: ReplyReceipt = {
      id: input.id,
      ...(input.request.ticketId ? { ticketId: input.request.ticketId } : {}),
      conversation: input.request.conversation,
      purpose: input.purpose,
      text: input.request.text,
      seq: nextSeq(),
      status: 'waiting',
      attempts: 0,
      at: Date.now(),
    };
    store.upsertReceipt(receipt);
    // info 新回执必须排出 reply effect，否则消息永远停在库里发不出去
    enqueuedListener?.(receipt.id);
    return { id: receipt.id, status: receipt.status, reused: false };
  };

  return {
    send(request: ReplyRequest): ReplyQueued {
      switch (request.purpose) {
        case 'acknowledgement': {
          // info 已结束的工单不能再补确认
          if (request.ticketId) {
            const ticket = store.getTicket(request.ticketId);
            if (ticket && !liveTicket(ticket)) {
              throw new ReplyRefusal('ackEnded');
            }
          }
          const id = keyOf('ack', request.triggerId ?? request.ticketId ?? request.text);
          return enqueue({ id, request, purpose: 'acknowledgement' });
        }
        case 'answer': {
          if (!request.triggerId) {
            throw new ReplyRefusal('notQuestion');
          }
          const id = keyOf('reply', request.triggerId, request.text);
          return enqueue({ id, request, purpose: 'answer' });
        }
        case 'result': {
          const ticket = request.ticketId ? store.getTicket(request.ticketId) : undefined;
          if (!ticket || !resultReady(ticket)) {
            throw new ReplyRefusal('notReady');
          }
          const id = keyOf('reply', ticket.id, 'result', request.text);
          return enqueue({ id, request, purpose: 'result' });
        }
        case 'attention': {
          const ticket = request.ticketId ? store.getTicket(request.ticketId) : undefined;
          if (!ticket?.attention || ticket.attention.question !== request.question) {
            throw new ReplyRefusal('notAttention');
          }
          const id = keyOf('attention-reply', ticket.attention.id);
          return enqueue({ id, request, purpose: 'attention' });
        }
      }
    },

    withdraw(id: string): void {
      const receipt = store.getReceipt(id);
      // info 已发出的不撤回；只把未发出的标记为 withdrawn（不能标成 sent，否则回执谎称已送达）
      if (!receipt || receipt.status !== 'waiting') {
        return;
      }
      store.upsertReceipt({ ...receipt, status: 'withdrawn', at: Date.now() });
    },

    status(id: string): ReplyReceipt['status'] | undefined {
      return store.getReceipt(id)?.status;
    },

    onEnqueued(listener: (receiptId: string) => void): void {
      enqueuedListener = listener;
    },
  };
}

/**
 * 判断某条回执是否被同工单同会话上更早的等待项阻塞。
 * @param store 领域存储
 * @param receipt 回执
 * @returns 是否需等待
 */
export function blockedByEarlier(store: SuperAgentDomainStore, receipt: ReplyReceipt): boolean {
  // info 无工单的消息不参与有序约束（不同工单之间无因果关系）
  if (!receipt.ticketId) {
    return false;
  }
  return store.earlierWaiting(receipt.ticketId, receipt.conversation, receipt.seq) !== undefined;
}

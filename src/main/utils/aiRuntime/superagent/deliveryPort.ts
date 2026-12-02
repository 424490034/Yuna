// info 消息投递幂等端口：把纯判定接到领域库与本进程在飞集合上
// info 三个「已投递」来源 = 本进程已确认（live）+ 本进程在飞（inflight）+ 库内已确认（history）

import type { SuperAgentDomainStore } from './domainStore';
import {
  deliveryKeyOf,
  deliveryRecordOf,
  deliveredBy,
  unconfirmedDeliveries,
  type DeliveredWhere,
  type DeliveryRecord,
} from './deliveryCore';

/** 投递请求（幂等键组成） */
export interface DeliveryRequest {
  /** 工单 id */
  ticketId: string;
  /** 派工 id */
  assignmentId: string;
  /** 本轮输入 id */
  inputIds: readonly string[];
}

/** 待发队列查询（已排队但模型尚未消费的消息） */
export type DeliveryInbox = (requestId: string) => boolean;

/** 投递幂等端口 */
export interface DeliveryPort {
  /**
   * 判定本次投递是否应当执行。
   * @param request 投递请求
   * @returns 已投递时返回命中来源，否则 undefined
   */
  alreadyDelivered(request: DeliveryRequest): DeliveredWhere | undefined;
  /** 记录开始投递：进入在飞集合，库内记 sending */
  begin(request: DeliveryRequest): void;
  /** 记录送达成功：进入已确认集合，库内记 sent */
  confirm(request: DeliveryRequest): void;
  /** 记录投递失败：撤销在飞状态与库内 sending，允许重试 */
  fail(request: DeliveryRequest): void;
  /**
   * 进程启动后收敛未确认的投递：无法证明未送达，一律按已送达处理，避免重复。
   * @returns 收敛条数
   */
  settleOnRestart(): number;
}

/** 端口依赖 */
export interface DeliveryPortDeps {
  /** 领域库 */
  store: SuperAgentDomainStore;
  /** 待发队列查询（可选；缺省视为队列为空） */
  inbox?: DeliveryInbox;
  /** 当前时刻（毫秒） */
  now?: () => number;
}

/**
 * 取请求的幂等键。
 * @param request 投递请求
 * @returns 幂等键
 */
export function deliveryKeyFor(request: DeliveryRequest): string {
  return deliveryKeyOf(request);
}

/**
 * 创建投递幂等端口。
 * @param deps 依赖
 * @returns 端口
 */
export function createDeliveryPort(deps: DeliveryPortDeps): DeliveryPort {
  const { store } = deps;
  const now = deps.now ?? (() => Date.now());
  /** 本进程已确认的投递键 */
  const confirmed = new Set<string>();
  /** 本进程已开始但尚未确认的投递键 */
  const inflight = new Set<string>();

  /** 组装三个来源 */
  const sourcesOf = (id: string): {
    live: ReadonlySet<string>;
    history: ReadonlySet<string>;
    inbox: ReadonlySet<string>;
  } => {
    /** 库内已确认（跨进程） */
    const stored = store.getDelivery(id)?.status === 'sent' ? [id] : [];
    /** 队列里已排队但尚未消费 */
    const queued = deps.inbox?.(id) ? [id] : [];
    return {
      live: new Set([...confirmed, ...inflight]),
      history: new Set(stored),
      inbox: new Set(queued),
    };
  };

  /** 写入一条记录 */
  const record = (id: string, ticketId: string, status: DeliveryRecord['status']): void => {
    store.upsertDelivery(deliveryRecordOf({ id, ticketId, status, at: now() }));
  };

  return {
    alreadyDelivered(request: DeliveryRequest): DeliveredWhere | undefined {
      const id = deliveryKeyOf(request);
      const where = deliveredBy(id, sourcesOf(id));
      if (!where) {
        return undefined;
      }
      // info 在飞与本进程已确认都归入 live，便于调用方区分「本进程」与「跨进程」
      return where === 'history' || where === 'inbox' ? where : 'live';
    },

    begin(request: DeliveryRequest): void {
      const id = deliveryKeyOf(request);
      inflight.add(id);
      record(id, request.ticketId, 'sending');
    },

    confirm(request: DeliveryRequest): void {
      const id = deliveryKeyOf(request);
      inflight.delete(id);
      confirmed.add(id);
      record(id, request.ticketId, 'sent');
    },

    fail(request: DeliveryRequest): void {
      const id = deliveryKeyOf(request);
      inflight.delete(id);
      // info 失败视为未送达：撤销库内 sending，下一次重试可以再发
      store.deleteDelivery(id);
    },

    settleOnRestart(): number {
      const pending = unconfirmedDeliveries(store.listDeliveriesByStatus('sending'));
      for (const id of pending) {
        const existing = store.getDelivery(id);
        if (!existing) {
          continue;
        }
        confirmed.add(id);
        record(id, existing.ticketId, 'sent');
      }
      return pending.length;
    },
  };
}

/**
 * 判断一次投递是否应当执行（不写状态，供上层预检）。
 * @param port 端口
 * @param request 投递请求
 * @returns 是否应当投递
 */
export function deliveryAllowed(port: DeliveryPort, request: DeliveryRequest): boolean {
  return port.alreadyDelivered(request) === undefined;
}

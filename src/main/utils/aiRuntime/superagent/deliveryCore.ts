// info Super-agent 消息投递幂等：幂等键派生 + 三重来源检查 + 来源标签
// info 幂等键取「工单 + 派工 + 本轮输入集合」，同一请求无论重试多少次都得到同一个键

/** 幂等键前缀（与人工消息区分） */
export const DELIVERY_ID_PREFIX = 'superagent';

/** 投递状态：sending 表示已开始但未确认，sent 表示已确认送达 */
export type DeliveryStatus = 'sending' | 'sent';

/** 投递来源标签 */
export type DeliveryProducer = 'superagent' | 'user';

/** 一条投递记录 */
export interface DeliveryRecord {
  /** 幂等键 */
  id: string;
  /** 工单 id */
  ticketId: string;
  /** 来源标签 */
  producer: DeliveryProducer;
  /** 状态 */
  status: DeliveryStatus;
  /** 时刻（毫秒） */
  at: number;
}

/** 「已投递」的三个来源 */
export interface DeliveredSources {
  /** 本进程内已确认的投递键 */
  live: ReadonlySet<string>;
  /** 库内已记录的投递键（跨进程重启） */
  history: ReadonlySet<string>;
  /** 会话待发队列里的消息正文（已排队但尚未被消费） */
  inbox: ReadonlySet<string>;
}

/** 命中来源 */
export type DeliveredWhere = 'live' | 'history' | 'inbox';

/**
 * 派生幂等键：同一工单、同一派工、同一批输入恒定得到同一个键。
 * 输入 id 先排序，避免同一批输入以不同顺序重试时算出不同键。
 * @param input 键组成
 * @returns 幂等键
 */
export function deliveryKeyOf(input: {
  /** 工单 id */
  ticketId: string;
  /** 派工 id */
  assignmentId: string;
  /** 本轮输入 id */
  inputIds: readonly string[];
}): string {
  const inputs = [...input.inputIds].sort().join(',');
  return `${DELIVERY_ID_PREFIX}:${input.ticketId}:${input.assignmentId}:${inputs}`;
}

/**
 * 由幂等键派生消息 id（同一请求每次重试都相同）。
 * @param requestId 幂等键
 * @returns 消息 id
 */
export function messageIdOf(requestId: string): string {
  return `${DELIVERY_ID_PREFIX}:${requestId}`;
}

/**
 * 判断消息 id 是否由本模块派生（据此标注来源，不会被当成人的消息）。
 * @param id 消息 id
 * @returns 是否为系统投递
 */
export function isSuperAgentMessage(id: string): boolean {
  return id.startsWith(`${DELIVERY_ID_PREFIX}:`);
}

/**
 * 来源标签：系统投递的消息一律标为 superagent，避免获得「人的消息」的权限。
 * @param id 消息 id
 * @returns 来源标签
 */
export function producerOf(id: string): DeliveryProducer {
  return isSuperAgentMessage(id) ? 'superagent' : 'user';
}

/**
 * 是否为人工消息（可重复投递；系统消息必须幂等去重）。
 * @param record 投递记录
 * @returns 是否人工
 */
export function humanAuthored(record: DeliveryRecord): boolean {
  return record.producer === 'user';
}

/**
 * 判断一条投递是否已经发生过。
 * @param id 幂等键
 * @param sources 三个来源
 * @returns 命中来源；未投递返回 undefined
 */
export function deliveredBy(
  id: string,
  sources: DeliveredSources,
): DeliveredWhere | undefined {
  if (sources.live.has(id)) {
    return 'live';
  }
  if (sources.history.has(id)) {
    return 'history';
  }
  if (sources.inbox.has(id)) {
    return 'inbox';
  }
  return undefined;
}

/**
 * 投递准入判定：已投递过的系统消息跳过，人工消息允许重复。
 * @param id 幂等键
 * @param producer 本次投递的来源标签
 * @param sources 三个来源
 * @returns 是否应当投递
 */
export function shouldDeliver(
  id: string,
  producer: DeliveryProducer,
  sources: DeliveredSources,
): boolean {
  if (producer === 'user') {
    return true;
  }
  return deliveredBy(id, sources) === undefined;
}

/**
 * 列出重启后需要按「已送出」收敛的记录。
 * 状态停在 sending 说明进程在派发与确认之间退出，无法证明未送达；
 * 为满足「重试不重复投递」，一律按已送达收敛，让人在界面上看到的是不重复的会话。
 * @param records 库内记录
 * @returns 需要收敛的键
 */
export function unconfirmedDeliveries(records: readonly DeliveryRecord[]): string[] {
  return records.filter((record) => record.status === 'sending').map((record) => record.id);
}

/**
 * 构造一条投递记录。
 * @param input 记录组成
 * @returns 投递记录
 */
export function deliveryRecordOf(input: {
  /** 幂等键 */
  id: string;
  /** 工单 id */
  ticketId: string;
  /** 状态 */
  status: DeliveryStatus;
  /** 时刻（毫秒） */
  at: number;
}): DeliveryRecord {
  return {
    id: input.id,
    ticketId: input.ticketId,
    producer: producerOf(input.id),
    status: input.status,
    at: input.at,
  };
}

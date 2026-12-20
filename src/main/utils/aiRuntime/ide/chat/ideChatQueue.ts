/**
 * IDE 对话消息等待队列纯逻辑（无 I/O，可直接单测）：
 * FIFO 入队 / 重排校验 / 删除 / 原子取出 / 清空 / 崩溃对账，供主进程编排层调用。
 */

/** 队列项状态：queued=等待派发；dispatching=已取出待派发（并发盾兼崩溃对账标记）；promoted=已提升 */
export type IdeChatQueueItemStatus = 'queued' | 'dispatching' | 'promoted';

/** 队列项（无损承载用户消息载荷；渲染层镜像同形） */
export interface IdeChatQueueItem {
  id: string;
  createdAt: number;
  status: IdeChatQueueItemStatus;
  text: string;
  parts?: unknown[];
  mode?: string;
  modelId?: string;
  planExecute?: unknown;
  /** 用户入队时选中的知识库 id（出队派发时随轮透传，防排队消息丢失知识库上下文） */
  knowledgeBaseIds?: number[];
  /** 用户入队时选中的知识库文档项 id（出队派发时随轮透传） */
  knowledgeItemIds?: string[];
  /** 用户入队时的按轮联网开关（显式 false 出队后仍禁用联网工具） */
  webSearch?: boolean;
  /** DSH 提交关联标识；只用于回执与持久消息对账，不进入模型正文。 */
  dshRequestId?: string;
}

/** 追加队尾（返回新数组，不改动入参） */
export function enqueueItem(
  list: IdeChatQueueItem[],
  item: IdeChatQueueItem,
): IdeChatQueueItem[] {
  return [...list, item];
}

/** 按 orderedIds 重排（须为同集合无重复排列，否则返回 null） */
export function reorderItems(
  list: IdeChatQueueItem[],
  orderedIds: string[],
): IdeChatQueueItem[] | null {
  if (orderedIds.length !== list.length) {
    return null;
  }
  const byId = new Map(list.map((item) => [item.id, item]));
  // info 原列表 id 重复时集合语义不成立，直接拒绝
  if (byId.size !== list.length) {
    return null;
  }
  const seen = new Set<string>();
  const next: IdeChatQueueItem[] = [];
  for (const id of orderedIds) {
    const item = byId.get(id);
    if (!item || seen.has(id)) {
      return null;
    }
    seen.add(id);
    next.push(item);
  }
  return next;
}

/** 删除指定 id 项（不存在时返回等值新数组） */
export function removeItem(
  list: IdeChatQueueItem[],
  id: string,
): IdeChatQueueItem[] {
  return list.filter((item) => item.id !== id);
}

/** 原子取出指定 id 项（dispatching 拒绝；不存在返回 null） */
export function takeItem(
  list: IdeChatQueueItem[],
  id: string,
): { list: IdeChatQueueItem[]; item: IdeChatQueueItem } | null {
  const item = list.find((entry) => entry.id === id);
  if (!item || item.status === 'dispatching') {
    return null;
  }
  return { list: list.filter((entry) => entry.id !== id), item };
}

/** 取出全部等待项（保留 dispatching 盾防误清在飞内容），返回取出项与剩余列表 */
export function takeQueued(list: IdeChatQueueItem[]): {
  list: IdeChatQueueItem[];
  items: IdeChatQueueItem[];
} {
  const items: IdeChatQueueItem[] = [];
  const remaining: IdeChatQueueItem[] = [];
  for (const item of list) {
    if (item.status === 'dispatching') {
      remaining.push(item);
    } else {
      items.push(item);
    }
  }
  return { list: remaining, items };
}

/**
 * 挑选「存在可派发队首」的线程 id（兜底排空扫描数据源）：
 * 队首存在且非 dispatching（在飞盾）才视为可尝试派发，paused/空闲判定交由调用方。
 */
export function selectThreadsWithDrainableHead(
  pendingQueues: Record<string, IdeChatQueueItem[]>,
): string[] {
  // info 遍历全部待发队列，仅收集队首可派发的线程
  const threadIds: string[] = [];
  for (const [threadId, queue] of Object.entries(pendingQueues)) {
    const head = queue[0];
    if (head && head.status !== 'dispatching') {
      threadIds.push(threadId);
    }
  }
  return threadIds;
}

/**
 * 崩溃对账：dispatching/promoted 归位 queued；
 * hasEqualTailMessage 为真（线程尾部已有等值用户消息）时丢弃该条，防重启后重复派发。
 */
export function reconcileOnLoad(
  list: IdeChatQueueItem[],
  hasEqualTailMessage: (item: IdeChatQueueItem) => boolean,
): IdeChatQueueItem[] {
  const next: IdeChatQueueItem[] = [];
  for (const item of list) {
    if (item.status === 'dispatching' || item.status === 'promoted') {
      if (hasEqualTailMessage(item)) {
        continue;
      }
      next.push({ ...item, status: 'queued' });
      continue;
    }
    next.push(item);
  }
  return next;
}

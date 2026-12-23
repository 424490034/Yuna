/**
 * 轻量状态提示宿主的数据源：任意模块可推送带动作按钮的短暂提示。
 * 宿主组件订阅后统一渲染，避免各页面各写一套 toast。
 * 内置去重合并与风暴控制：同 key 更新而非叠加，窗口内合并、队列与单批均有上限。
 */

/** 提示语气 */
export type StatusToastTone = 'info' | 'success' | 'warning' | 'error';

/** 提示上的动作按钮 */
export interface StatusToastAction {
  /** 按钮文案 */
  label: string;
  /** 点击执行 */
  run: () => void;
}

/** 一条状态提示 */
export interface StatusToastItem {
  /** 唯一 id */
  id: string;
  /** 正文 */
  message: string;
  /** 语气 */
  tone: StatusToastTone;
  /** 去重键：同 key 合并替换而非叠加 */
  dedupeKey: string;
  /** 可选副文案 */
  sub?: string;
  /** 可选动作 */
  action?: StatusToastAction;
}

/** 提示输入 */
export interface StatusToastInput {
  /** 正文 */
  message: string;
  /** 语气，缺省 info */
  tone?: StatusToastTone;
  /** 可选副文案 */
  sub?: string;
  /** 可选动作 */
  action?: StatusToastAction;
  /** 去重键，缺省按语气与正文生成 */
  dedupeKey?: string;
  /** 停留时长（毫秒），缺省 2400；0 表示不自动消失 */
  ttlMs?: number;
}

/** 合并窗口时长（毫秒）：窗口内同 key 只保留最后一次 */
export const STATUS_TOAST_MERGE_WINDOW_MS = 200;
/** 展示队列上限：超出时淘汰最旧一条 */
export const STATUS_TOAST_QUEUE_LIMIT = 30;
/** 单批最多处理行数：窗口内最多缓冲的独立 key 数 */
export const STATUS_TOAST_BATCH_LIMIT = 50;
/** 单条正文最大字符数 */
export const STATUS_TOAST_MAX_CHARS = 400;
/** 默认停留时长（毫秒） */
export const STATUS_TOAST_DEFAULT_TTL_MS = 2400;

/** 一条等待合并落盘的提示 */
interface PendingToast {
  /** 待展示条目 */
  item: StatusToastItem;
  /** 停留时长 */
  ttlMs: number;
}

type StatusToastListener = (items: readonly StatusToastItem[]) => void;

/** 当前展示的提示列表 */
let items: StatusToastItem[] = [];
/** 合并窗口内待落盘的提示，按 dedupeKey 去重 */
const pending = new Map<string, PendingToast>();
/** 订阅者集合 */
const listeners = new Set<StatusToastListener>();
/** 自动消失定时器 */
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** 合并窗口定时器 */
let flushTimer: ReturnType<typeof setTimeout> | null = null;
/** 自增序号 */
let seq = 0;

/** 通知订阅者当前列表 */
function emit(): void {
  const snapshot = [...items];
  for (const listener of listeners) {
    listener(snapshot);
  }
}

/** 截断单条正文到最大字符数 */
function clampMessage(message: string): string {
  if (message.length <= STATUS_TOAST_MAX_CHARS) {
    return message;
  }
  return `${message.slice(0, STATUS_TOAST_MAX_CHARS - 1)}…`;
}

/** 缺省去重键：语气 + 截断后的正文 */
function defaultDedupeKey(tone: StatusToastTone, message: string): string {
  return `${tone}:${message}`;
}

/** 清除单条提示的自动消失定时器 */
function clearTtl(id: string): void {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

/** 重置单条提示的自动消失定时器 */
function scheduleTtl(id: string, ttlMs: number): void {
  clearTtl(id);
  if (ttlMs <= 0) {
    return;
  }
  const timer = setTimeout(() => {
    timers.delete(id);
    dismissStatusToast(id);
  }, ttlMs);
  timers.set(id, timer);
}

/** 安排一次合并窗口落盘 */
function scheduleFlush(): void {
  if (flushTimer !== null) {
    return;
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushPending();
  }, STATUS_TOAST_MERGE_WINDOW_MS);
}

/** 将窗口内缓冲的提示合并进展示队列 */
function flushPending(): void {
  if (pending.size === 0) {
    return;
  }
  const batch = [...pending.values()];
  pending.clear();
  const next = [...items];
  for (const { item, ttlMs } of batch) {
    const index = next.findIndex((current) => current.dedupeKey === item.dedupeKey);
    // info 同 key 更新：沿用原 id、移到队尾并重置 TTL，避免重复堆叠
    const merged: StatusToastItem = index >= 0 ? { ...item, id: next[index].id } : item;
    if (index >= 0) {
      next.splice(index, 1);
    }
    next.push(merged);
    scheduleTtl(merged.id, ttlMs);
  }
  // info 队列上限：从最旧开始淘汰
  while (next.length > STATUS_TOAST_QUEUE_LIMIT) {
    const removed = next.shift();
    if (removed) {
      clearTtl(removed.id);
    }
  }
  items = next;
  emit();
}

/** 读取当前提示快照（宿主初始化与测试用） */
export function getStatusToasts(): readonly StatusToastItem[] {
  return [...items];
}

/** 订阅提示变化，返回取消订阅函数 */
export function subscribeStatusToasts(listener: StatusToastListener): () => void {
  listeners.add(listener);
  listener([...items]);
  return () => {
    listeners.delete(listener);
  };
}

/** 关闭指定提示 */
export function dismissStatusToast(id: string): void {
  clearTtl(id);
  // info 同时移除尚在合并窗口内的同 id 提示
  for (const [key, entry] of pending) {
    if (entry.item.id === id) {
      pending.delete(key);
    }
  }
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) {
    return;
  }
  items = next;
  emit();
}

/** 清空全部提示（宿主卸载或测试隔离用） */
export function dismissAllStatusToasts(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  pending.clear();
  for (const timer of timers.values()) {
    clearTimeout(timer);
  }
  timers.clear();
  if (items.length === 0) {
    return;
  }
  items = [];
  emit();
}

/** 推送一条状态提示，返回提示 id */
export function showStatusToast(input: StatusToastInput): string {
  seq += 1;
  const id = `status-toast-${seq}`;
  const tone = input.tone ?? 'info';
  const message = clampMessage(input.message);
  const dedupeKey = input.dedupeKey ?? defaultDedupeKey(tone, message);
  const item: StatusToastItem = {
    id,
    message,
    tone,
    dedupeKey,
    ...(input.sub ? { sub: input.sub } : {}),
    ...(input.action ? { action: input.action } : {}),
  };
  // info 单批上限：新 key 超过上限时淘汰最旧的缓冲项
  if (!pending.has(dedupeKey) && pending.size >= STATUS_TOAST_BATCH_LIMIT) {
    const oldestKey = pending.keys().next().value;
    if (oldestKey !== undefined) {
      pending.delete(oldestKey);
    }
  }
  pending.set(dedupeKey, { item, ttlMs: input.ttlMs ?? STATUS_TOAST_DEFAULT_TTL_MS });
  scheduleFlush();
  return id;
}

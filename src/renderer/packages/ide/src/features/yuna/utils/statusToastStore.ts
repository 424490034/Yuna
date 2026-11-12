/**
 * 轻量状态提示宿主的数据源：任意模块可推送带动作按钮的短暂提示。
 * 宿主组件订阅后统一渲染，避免各页面各写一套 toast。
 */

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
  /** 可选动作 */
  action?: StatusToastAction;
}

/** 提示输入 */
export interface StatusToastInput {
  /** 正文 */
  message: string;
  /** 可选动作 */
  action?: StatusToastAction;
  /** 停留时长（毫秒），缺省 2400 */
  ttlMs?: number;
}

type StatusToastListener = (items: readonly StatusToastItem[]) => void;

/** 当前提示列表 */
let items: StatusToastItem[] = [];
/** 订阅者集合 */
const listeners = new Set<StatusToastListener>();
/** 自动消失定时器 */
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** 自增序号 */
let seq = 0;

/** 通知订阅者当前列表 */
function emit(): void {
  const snapshot = [...items];
  for (const listener of listeners) {
    listener(snapshot);
  }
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
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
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
  items = [...items, { id, message: input.message, ...(input.action ? { action: input.action } : {}) }];
  emit();
  const ttl = input.ttlMs ?? 2400;
  if (ttl > 0) {
    const timer = setTimeout(() => {
      timers.delete(id);
      dismissStatusToast(id);
    }, ttl);
    timers.set(id, timer);
  }
  return id;
}

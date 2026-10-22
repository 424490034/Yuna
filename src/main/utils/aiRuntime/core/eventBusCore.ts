/**
 * 统一事件总线
 *
 * 口径：
 * - 强类型事件：事件名 → 载荷类型由调用方声明；
 * - 订阅支持精确匹配与通配（`*` 与 `前缀.*`）；
 * - 监听者异常**隔离**：单个监听者抛错不影响其它监听者与发布方；
 * - 保留最近事件环形缓冲，供调试包与问题复盘使用（不含业务大对象）。
 */

/** 事件监听器 */
export type EventBusListener<T = unknown> = (payload: T) => void;

/** 环形缓冲中的事件记录 */
export interface EventBusRecord {
  /** 事件名 */
  event: string;
  /** 载荷摘要（字符串化截断，避免大对象驻留） */
  payloadPreview: string;
  /** 发生时间（毫秒） */
  at: number;
  /** 是否被任一监听者处理 */
  handled: boolean;
}

/** 总线选项 */
export interface EventBusOptions {
  /** 环形缓冲容量（缺省 200） */
  recentLimit?: number;
  /** 事件时钟（可注入） */
  now?: () => number;
}

/** 事件总线 */
export interface EventBus {
  /** 订阅（返回退订函数） */
  on<T = unknown>(event: string, listener: EventBusListener<T>): () => void;
  /** 只订阅一次 */
  once<T = unknown>(event: string, listener: EventBusListener<T>): () => void;
  /** 退订 */
  off(event: string, listener: EventBusListener<unknown>): void;
  /** 发布（监听者异常被隔离） */
  emit<T = unknown>(event: string, payload: T): number;
  /** 读取最近事件（时间正序） */
  recent(): EventBusRecord[];
  /** 清空订阅与缓冲 */
  clear(): void;
}

/** 载荷预览的最大长度 */
const PAYLOAD_PREVIEW_MAX = 200;

/** 生成载荷预览 */
function previewPayload(payload: unknown): string {
  let text: string;
  if (typeof payload === 'string') {
    text = payload;
  } else {
    try {
      text = JSON.stringify(payload) ?? '';
    } catch {
      text = '[unserializable]';
    }
  }
  return text.length > PAYLOAD_PREVIEW_MAX ? `${text.slice(0, PAYLOAD_PREVIEW_MAX)}…` : text;
}

/** 判定事件名是否匹配订阅模式 */
function matchesPattern(pattern: string, event: string): boolean {
  if (pattern === '*' || pattern === event) {
    return true;
  }
  if (pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -2);
    return event === prefix || event.startsWith(`${prefix}.`);
  }
  return false;
}

/**
 * 创建事件总线
 *
 * @param options 总线选项
 * @returns 事件总线实例
 */
export function createEventBus(options: EventBusOptions = {}): EventBus {
  const recentLimit = Math.max(1, options.recentLimit ?? 200);
  const now = options.now ?? Date.now;
  const subscriptions = new Map<string, Set<EventBusListener<unknown>>>();
  const records: EventBusRecord[] = [];

  /** 取匹配某事件的全部监听者 */
  const listenersFor = (event: string): EventBusListener<unknown>[] => {
    const result: EventBusListener<unknown>[] = [];
    for (const [pattern, listeners] of subscriptions) {
      if (!matchesPattern(pattern, event)) {
        continue;
      }
      result.push(...listeners);
    }
    return result;
  };

  /** 记录事件 */
  const record = (event: string, payload: unknown, handled: boolean): void => {
    records.push({ event, payloadPreview: previewPayload(payload), at: now(), handled });
    while (records.length > recentLimit) {
      records.shift();
    }
  };

  return {
    /** 订阅（返回退订函数） */
    on<T = unknown>(event: string, listener: EventBusListener<T>): () => void {
      const bucket = subscriptions.get(event) ?? new Set<EventBusListener<unknown>>();
      bucket.add(listener as EventBusListener<unknown>);
      subscriptions.set(event, bucket);
      return () => {
        bucket.delete(listener as EventBusListener<unknown>);
        if (bucket.size === 0) {
          subscriptions.delete(event);
        }
      };
    },
    /** 只订阅一次 */
    once<T = unknown>(event: string, listener: EventBusListener<T>): () => void {
      const off = this.on<T>(event, (payload) => {
        off();
        listener(payload);
      });
      return off;
    },
    /** 退订 */
    off(event: string, listener: EventBusListener<unknown>): void {
      const bucket = subscriptions.get(event);
      if (!bucket) {
        return;
      }
      bucket.delete(listener);
      if (bucket.size === 0) {
        subscriptions.delete(event);
      }
    },
    /** 发布（返回被调用的监听者数量） */
    emit<T = unknown>(event: string, payload: T): number {
      const listeners = listenersFor(event);
      for (const listener of listeners) {
        try {
          listener(payload);
        } catch {
          // info 监听者异常隔离：不中断其它监听者与发布方
        }
      }
      record(event, payload, listeners.length > 0);
      return listeners.length;
    },
    /** 读取最近事件 */
    recent(): EventBusRecord[] {
      return [...records];
    },
    /** 清空订阅与缓冲 */
    clear(): void {
      subscriptions.clear();
      records.length = 0;
    },
  };
}

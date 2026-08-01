// info 同步事件总线
// info 提供跨组件的同步事件通知机制，支持订阅/发布/取消

import { useCallback, useEffect, useRef } from 'react';

// info 同步事件类型
export enum SyncEventType {
  // info 草稿已同步
  DRAFT_SYNCED = 'draft:synced',
  // info 草稿同步失败
  DRAFT_SYNC_FAILED = 'draft:sync-failed',
  // info 快捷短语已同步
  QUICK_PHRASE_SYNCED = 'quick-phrase:synced',
  // info 消息编辑已同步
  MESSAGE_EDIT_SYNCED = 'message-edit:synced',
  // info 输入历史已同步
  INPUT_HISTORY_SYNCED = 'input-history:synced',
  // info 工具栏配置已同步
  TOOLBAR_CONFIG_SYNCED = 'toolbar-config:synced',
  // info 离线队列已重放
  OFFLINE_QUEUE_REPLAYED = 'offline-queue:replayed',
  // info 同步冲突检测到
  SYNC_CONFLICT_DETECTED = 'sync:conflict-detected',
  // info 同步冲突已解决
  SYNC_CONFLICT_RESOLVED = 'sync:conflict-resolved',
  // info 全局同步状态变更
  SYNC_STATE_CHANGED = 'sync:state-changed',
}

// info 同步事件载荷
export interface SyncEventPayload {
  // info 事件类型
  type: SyncEventType;
  // info 事件数据
  data?: unknown;
  // info 事件时间戳
  timestamp: number;
  // info 事件来源
  source?: string;
}

// info 事件监听器
export type SyncEventListener = (payload: SyncEventPayload) => void;

// info 单例事件总线
class SyncEventBusImpl {
  // info 监听器映射
  private listeners: Map<SyncEventType, Set<SyncEventListener>> = new Map();
  // info 事件历史（用于调试）
  private history: SyncEventPayload[] = [];
  // info 最大历史记录数
  private maxHistory = 100;

  // info 订阅事件
  subscribe(eventType: SyncEventType, listener: SyncEventListener): () => void {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(listener);

    // info 返回取消订阅函数
    return () => {
      this.listeners.get(eventType)?.delete(listener);
    };
  }

  // info 发布事件
  emit(eventType: SyncEventType, data?: unknown, source?: string): void {
    const payload: SyncEventPayload = {
      type: eventType,
      data,
      timestamp: Date.now(),
      source,
    };

    // info 记录历史
    this.history.push(payload);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    // info 通知订阅者
    const listeners = this.listeners.get(eventType);
    if (listeners) {
      for (const listener of listeners) {
        try {
          listener(payload);
        } catch (err) {
          // info 监听器异常不阻断其他监听器
          console.error(`同步事件监听器异常: ${eventType}`, err);
        }
      }
    }
  }

  // info 获取事件历史
  getHistory(): SyncEventPayload[] {
    return [...this.history];
  }

  // info 清空历史
  clearHistory(): void {
    this.history = [];
  }
}

// info 全局单例
export const syncEventBus = new SyncEventBusImpl();

// info 订阅同步事件的 Hook
export function useSyncEvent(
  eventType: SyncEventType,
  listener: SyncEventListener,
): void {
  // info 保存最新的 listener 引用
  const listenerRef = useRef(listener);
  listenerRef.current = listener;

  useEffect(() => {
    const unsubscribe = syncEventBus.subscribe(eventType, (payload) => {
      listenerRef.current(payload);
    });
    return unsubscribe;
  }, [eventType]);
}

// info 发布同步事件的 Hook
export function useSyncEventEmitter(): {
  // info 发布事件
  emit: (eventType: SyncEventType, data?: unknown, source?: string) => void;
} {
  const emit = useCallback(
    (eventType: SyncEventType, data?: unknown, source?: string) => {
      syncEventBus.emit(eventType, data, source);
    },
    [],
  );

  return { emit };
}
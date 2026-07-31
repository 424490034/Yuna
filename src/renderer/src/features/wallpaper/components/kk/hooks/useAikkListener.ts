/**
 * aiKK IPC 监听 Hook
 * 监听主进程推送的消息和心情变化
 */

import { useEffect, useCallback, useRef, useState } from 'react';
import type { MoodType } from '../types/types';

/**
 * aiKK 消息类型
 */
export interface AikkMessage {
  type: 'agent-response' | 'user-message' | 'status-update';
  payload: {
    content: string;
    emotion?: string;
    sender?: string;
  };
}

/**
 * aiKK 心情变化事件
 */
export interface AikkMoodChangeEvent {
  mood: MoodType;
  duration?: number;
}

/**
 * aiKK 状态变化事件
 */
export interface AikkStatusChangeEvent {
  status: 'idle' | 'thinking' | 'responding' | 'success' | 'error' | 'offline';
  description?: string;
}

/**
 * aiKK IPC 通道名称
 */
export const AIKK_IPC_CHANNELS = {
  MESSAGE: 'aikk-message',
  MOOD_CHANGE: 'aikk-mood-change',
  STATUS_CHANGE: 'aikk-status-change',
  MODEL_CHANGED: 'aikk-model-changed',
} as const;

/**
 * aiKK 监听器回调
 */
export interface AikkListenerCallbacks {
  /** 消息回调 */
  onMessage?: (message: AikkMessage) => void;
  /** 心情变化回调 */
  onMoodChange?: (event: AikkMoodChangeEvent) => void;
  /** 状态变化回调 */
  onStatusChange?: (event: AikkStatusChangeEvent) => void;
  /** 模型变更回调 */
  onModelChanged?: (event: { model: { id: string; shortName: string; icon: string; color: string; provider: string } }) => void;
}

/**
 * aiKK IPC 监听 Hook
 * @param callbacks 回调函数
 */
export function useAikkListener(callbacks: AikkListenerCallbacks): void {
  const callbacksRef = useRef(callbacks);

  // 更新回调引用
  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  // 监听 IPC 事件
  useEffect(() => {
    /** 处理消息事件 */
    const handleMessage = (...args: unknown[]): void => {
      const message = args[1] as AikkMessage;
      callbacksRef.current.onMessage?.(message);
    };

    /** 处理心情变化事件 */
    const handleMoodChange = (...args: unknown[]): void => {
      const event = args[1] as AikkMoodChangeEvent;
      callbacksRef.current.onMoodChange?.(event);
    };

    /** 处理状态变化事件 */
    const handleStatusChange = (...args: unknown[]): void => {
      const event = args[1] as AikkStatusChangeEvent;
      callbacksRef.current.onStatusChange?.(event);
    };

    /** 处理模型变更事件 */
    const handleModelChanged = (...args: unknown[]): void => {
      const event = args[1] as { model: { id: string; shortName: string; icon: string; color: string; provider: string } };
      callbacksRef.current.onModelChanged?.(event);
    };

    // 使用 window.electron.ipcRenderer 注册监听器
    const unsubscribeMessage = window.electron?.ipcRenderer.on(
      AIKK_IPC_CHANNELS.MESSAGE,
      handleMessage,
    );
    const unsubscribeMoodChange = window.electron?.ipcRenderer.on(
      AIKK_IPC_CHANNELS.MOOD_CHANGE,
      handleMoodChange,
    );
    const unsubscribeStatusChange = window.electron?.ipcRenderer.on(
      AIKK_IPC_CHANNELS.STATUS_CHANGE,
      handleStatusChange,
    );
    const unsubscribeModelChanged = window.electron?.ipcRenderer.on(
      AIKK_IPC_CHANNELS.MODEL_CHANGED,
      handleModelChanged,
    );

    // 清理监听器
    return () => {
      unsubscribeMessage?.();
      unsubscribeMoodChange?.();
      unsubscribeStatusChange?.();
      unsubscribeModelChanged?.();
    };
  }, []);
}

/**
 * aiKK 状态管理 Hook
 * 管理 aiKK 的启用状态、心情状态、消息队列
 */
export function useAikkState() {
  /** 当前心情 */
  const [mood, setMood] = useState<MoodType>('idle');

  /** 当前状态 */
  const [status, setStatus] = useState<string>('idle');

  /** 消息队列 */
  const messageQueueRef = useRef<AikkMessage[]>([]);

  /** 处理心情变化 */
  const handleMoodChange = useCallback((event: AikkMoodChangeEvent) => {
    setMood(event.mood);
  }, []);

  /** 处理状态变化 */
  const handleStatusChange = useCallback((event: AikkStatusChangeEvent) => {
    setStatus(event.status);
  }, []);

  /** 处理消息 */
  const handleMessage = useCallback((message: AikkMessage) => {
    messageQueueRef.current.push(message);
    // 保持队列最大长度为 10
    if (messageQueueRef.current.length > 10) {
      messageQueueRef.current.shift();
    }
  }, []);

  // 注册监听器
  useAikkListener({
    onMessage: handleMessage,
    onMoodChange: handleMoodChange,
    onStatusChange: handleStatusChange,
  });

  return {
    mood,
    status,
    messageQueue: messageQueueRef.current,
    setMood,
  };
}

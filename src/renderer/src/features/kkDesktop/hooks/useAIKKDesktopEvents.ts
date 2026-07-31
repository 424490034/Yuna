import { useEffect, useRef } from 'react';
import type {
  KKDesktopMessageEvent,
  KKDesktopMoodEvent,
  KKDesktopModelChangedEvent,
  KKDesktopRecordingSessionEvent,
  KKDesktopStatusEvent,
} from '../types';

/** 事件回调 */
export interface UseAIKKDesktopEventsOptions {
  /** 消息回调 */
  onMessage?: (event: KKDesktopMessageEvent) => void;
  /** 状态回调 */
  onStatusChange?: (event: KKDesktopStatusEvent) => void;
  /** 心情回调 */
  onMoodChange?: (event: KKDesktopMoodEvent) => void;
  /** 模型变更回调 */
  onModelChanged?: (event: KKDesktopModelChangedEvent) => void;
  /** 录音会话回调 */
  onRecordingSessionChange?: (event: KKDesktopRecordingSessionEvent) => void;
}

/** 监听 KK 桌面事件 */
export const useAIKKDesktopEvents = (
  options: UseAIKKDesktopEventsOptions,
): void => {
  /** 回调引用 */
  const optionsRef = useRef(options);

  optionsRef.current = options;

  useEffect(() => {
    /** 取消监听列表 */
    const unsubscribes = [
      window.electron?.aiKK.onEvent('aikk-message', (payload) => {
        optionsRef.current.onMessage?.(payload as KKDesktopMessageEvent);
      }),
      window.electron?.aiKK.onEvent('aikk-status-change', (payload) => {
        optionsRef.current.onStatusChange?.(payload as KKDesktopStatusEvent);
      }),
      window.electron?.aiKK.onEvent('aikk-mood-change', (payload) => {
        optionsRef.current.onMoodChange?.(payload as KKDesktopMoodEvent);
      }),
      window.electron?.aiKK.onEvent('aikk-model-changed', (payload) => {
        optionsRef.current.onModelChanged?.(payload as KKDesktopModelChangedEvent);
      }),
      window.electron?.aiKK.onEvent('aikk-recording-session-change', (payload) => {
        optionsRef.current.onRecordingSessionChange?.(
          payload as KKDesktopRecordingSessionEvent,
        );
      }),
    ];

    return () => {
      unsubscribes.forEach((unsubscribe) => unsubscribe?.());
    };
  }, []);
};

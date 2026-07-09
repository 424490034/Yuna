import { useCallback, useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { KKToolbarButtonType, MoodType } from '../types';

/** 桌面操作 hook 参数 */
interface UseKKDesktopActionsOptions {
  /** 心情恢复定时器引用 */
  moodRecoveryTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  /** 清除心情恢复定时器 */
  clearMoodRecoveryTimer: () => void;
  /** 设置心情 */
  setMood: (mood: MoodType) => void;
  /** 设置庆祝触发时间 */
  setCelebrateTrigger: (ts: number) => void;
  /** 设置工具栏可见 */
  setToolbarVisible: (visible: boolean) => void;
  /** 设置输入条可见 */
  setInputBarVisible: (visible: boolean | ((prev: boolean) => boolean)) => void;
  /** 设置状态文字 */
  setStatusText: (text: string) => void;
  /** 语音播报控制 */
  voiceControl: { onToggle: () => void; enabled: boolean };
  /** 语音输入控制 */
  voiceInputControl: { onToggle: () => void; recording: boolean; disabled: boolean };
  /** 截图触发 */
  triggerScreenshot: (params: { data: { reason: string } }) => Promise<{
    data?: { success?: boolean; error?: string | null };
  }>;
  /** 发送消息 */
  sendMessage: (message: string) => Promise<void>;
  /** 模型切换到下一个 */
  onSwitchToNextModel: () => Promise<void>;
}

/** 桌面操作 hook 返回值 */
interface UseKKDesktopActionsReturn {
  /** 精灵球点击 */
  handleOrbClick: () => void;
  /** 精灵球三击 */
  handleOrbTripleClick: () => void;
  /** 精灵球 hover */
  handleOrbMouseEnter: () => void;
  /** 区域 hover 离开 */
  handleAreaMouseLeave: () => void;
  /** 工具栏按钮点击 */
  handleToolbarClick: (type: KKToolbarButtonType) => void;
  /** 输入条发送消息 */
  handleInputSend: (message: string) => void;
  /** 输入条鼠标进入 */
  handleInputMouseEnter: () => void;
  /** 模型切换心情回调 */
  handleModelMoodChange: (nextMood: MoodType) => void;
  /** 连接状态变更回调 */
  handleConnectionChange: (connected: boolean) => void;
}

/** KK 桌面操作集合（精灵球交互、工具栏、输入条等） */
export const useKKDesktopActions = ({
  moodRecoveryTimerRef,
  clearMoodRecoveryTimer,
  setMood,
  setCelebrateTrigger,
  setToolbarVisible,
  setInputBarVisible,
  setStatusText,
  voiceControl,
  voiceInputControl,
  triggerScreenshot,
  sendMessage,
  onSwitchToNextModel,
}: UseKKDesktopActionsOptions): UseKKDesktopActionsReturn => {
  /** 模型切换回调引用（延迟绑定，避免循环依赖） */
  const switchToNextModelRef = useRef(onSwitchToNextModel);
  switchToNextModelRef.current = onSwitchToNextModel;
  /** 工具栏隐藏定时器引用 */
  const toolbarHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 清除工具栏隐藏定时器 */
  const clearToolbarHideTimer = useCallback(() => {
    if (toolbarHideTimerRef.current) {
      clearTimeout(toolbarHideTimerRef.current);
      toolbarHideTimerRef.current = null;
    }
  }, []);

  /** 组件卸载时清理工具栏隐藏定时器 */
  useEffect(() => {
    return () => {
      if (toolbarHideTimerRef.current) {
        clearTimeout(toolbarHideTimerRef.current);
        toolbarHideTimerRef.current = null;
      }
    };
  }, []);

  /** 模型切换心情回调 */
  const handleModelMoodChange = useCallback((nextMood: MoodType) => {
    setMood(nextMood);
  }, [setMood]);

  /** 连接状态变更回调 */
  const handleConnectionChange = useCallback((connected: boolean) => {
    if (connected) {
      setCelebrateTrigger(Date.now());
      setMood('happy');
      setStatusText('');
      setTimeout(() => setMood('idle'), 3000);
    } else {
      setMood('offline');
      setStatusText('KK 离线中...');
    }
  }, [setCelebrateTrigger, setMood, setStatusText]);

  /** 精灵球点击 → 切换输入条 */
  const handleOrbClick = useCallback(() => {
    setInputBarVisible((prev) => !prev);
  }, [setInputBarVisible]);

  /** 精灵球三击 → 超开心模式 + 弹出输入条 */
  const handleOrbTripleClick = useCallback(() => {
    setCelebrateTrigger(Date.now());
    setMood('excited');
    setInputBarVisible(true);
    clearMoodRecoveryTimer();
    moodRecoveryTimerRef.current = setTimeout(() => {
      setMood('idle');
    }, 5000);
  }, [clearMoodRecoveryTimer, moodRecoveryTimerRef, setCelebrateTrigger, setMood, setInputBarVisible]);

  /** 精灵球 hover → 显示工具栏 */
  const handleOrbMouseEnter = useCallback(() => {
    clearToolbarHideTimer();
    setToolbarVisible(true);
  }, [clearToolbarHideTimer, setToolbarVisible]);

  /** 精灵球/工具栏区域 hover 离开 */
  const handleAreaMouseLeave = useCallback(() => {
    clearToolbarHideTimer();
    toolbarHideTimerRef.current = setTimeout(() => {
      setToolbarVisible(false);
      toolbarHideTimerRef.current = null;
    }, 450);
  }, [clearToolbarHideTimer, setToolbarVisible]);

  /** 工具栏按钮点击 */
  const handleToolbarClick = useCallback(
    (type: KKToolbarButtonType) => {
      switch (type) {
        case 'chat':
          setInputBarVisible((prev) => !prev);
          break;
        case 'voiceInput':
          if (voiceInputControl.disabled) {
            return;
          }
          voiceInputControl.onToggle();
          break;
        case 'voice':
          voiceControl.onToggle();
          setMood(voiceControl.enabled ? 'idle' : 'happy');
          clearMoodRecoveryTimer();
          moodRecoveryTimerRef.current = setTimeout(() => {
            setMood('idle');
          }, 1500);
          break;
        case 'screenshot':
          clearMoodRecoveryTimer();
          setMood('thinking');
          setStatusText('正在截图');
          triggerScreenshot({ data: { reason: 'kk-desktop-toolbar' } })
            .then((response) => {
              if (response?.data?.success) {
                setMood('happy');
                setStatusText('截图完成');
                clearMoodRecoveryTimer();
                moodRecoveryTimerRef.current = setTimeout(() => {
                  setMood('idle');
                }, 2000);
                return;
              }
              setMood('idle');
              setStatusText(response?.data?.error ?? '截图失败');
            })
            .catch(() => {
              setMood('idle');
              setStatusText('截图失败');
            });
          break;
        case 'model':
          void switchToNextModelRef.current();
          break;
      }
    },
    [clearMoodRecoveryTimer, moodRecoveryTimerRef, setMood, setInputBarVisible, setStatusText, triggerScreenshot, voiceControl, voiceInputControl],
  );

  /** 输入条发送消息 */
  const handleInputSend = useCallback(
    (message: string) => {
      void sendMessage(message);
      setInputBarVisible(false);
    },
    [sendMessage, setInputBarVisible],
  );

  /** 输入条鼠标进入（保持工具栏+输入条可见） */
  const handleInputMouseEnter = useCallback(() => {
    clearToolbarHideTimer();
    setToolbarVisible(true);
  }, [clearToolbarHideTimer, setToolbarVisible]);

  return {
    handleOrbClick,
    handleOrbTripleClick,
    handleOrbMouseEnter,
    handleAreaMouseLeave,
    handleToolbarClick,
    handleInputSend,
    handleInputMouseEnter,
    handleModelMoodChange,
    handleConnectionChange,
  };
};

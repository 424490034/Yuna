import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KKOrb } from './components/KKOrb';
import { KKToolbar } from './components/KKToolbar';
import { useAIKKDesktopEvents } from './hooks/useAIKKDesktopEvents';
import { useKKDesktopChat } from './hooks/useKKDesktopChat';
import { useKKDesktopActions } from './hooks/useKKDesktopActions';
import { useKKVoiceInput } from './hooks/useKKVoiceInput';
import { normalizeMood } from '../wallpaper/components/kk/consts/moodConfig';
import { useModelSwitch } from '../wallpaper/components/kk/hooks/useModelSwitch';
import { useConnectionStatus } from '../wallpaper/components/kk/hooks/useConnectionStatus';
import { KKDesktopInputBar } from './components/KKDesktopInputBar';
import type { LyricsOverlayRef } from '../wallpaper/components/kk/components/LyricsOverlay';
import type {
  MoodType,
  ToneType,
} from './types';
import type { AIKKRecordingSessionSnapshot } from '../../../../main/utils/aiKK';
import { KK_VOICE_OWNER } from './utils/voiceInput';

import {
  useAIKKDesktopBoundsSet,
  useAIKKDesktopStatus,
  useAIKKScreenshot,
} from '../../apis/ai/aiKK';
import { useKKVoiceOutputToggle } from './hooks/useKKVoiceOutputToggle';
import {
  DesktopStage,
  HoverControlArea,
  OrbArea,
  OrbLayer,
  StatusText,
  LyricsArea,
  DesktopLyricsOverlay,
  TransparentWindowStyle,
} from './styles';

/** KK 桌面页面 */
export const KKDesktopPage = () => {
  /** 工具栏是否可见 */
  const [toolbarVisible, setToolbarVisible] = useState(false);
  /** 输入条是否可见 */
  const [inputBarVisible, setInputBarVisible] = useState(false);
  /** 发送状态文案 */
  const [statusText, setStatusText] = useState('');
  /** KK 心情 */
  const [mood, setMood] = useState<MoodType>('offline');
  /** 检测到的语气 */
  const [detectedTone, setDetectedTone] = useState<ToneType>('neutral');
  /** 庆祝动画触发时间戳 */
  const [celebrateTrigger, setCelebrateTrigger] = useState(0);
  /** 录音会话状态 */
  const [recordingSession, setRecordingSession] = useState<AIKKRecordingSessionSnapshot | null>(null);
  /** 字幕组件引用 */
  const lyricsRef = useRef<LyricsOverlayRef>(null);
  /** 精灵球 DOM 引用 */
  const orbRef = useRef<HTMLDivElement>(null);
  /** 心情恢复定时器引用 */
  const moodRecoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  /** 状态文字清理定时器引用 */
  const statusTextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 截图请求 */
  const [, triggerScreenshot] = useAIKKScreenshot();
  /** 桌面状态请求 */
  const [, queryDesktopStatus] = useAIKKDesktopStatus(true);
  /** 桌面边界设置请求 */
  const [, setDesktopBounds] = useAIKKDesktopBoundsSet();
  /** 拖动状态引用 */
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    bounds: { x: number; y: number; width: number; height: number };
    moved: boolean;
    frameId: number | null;
    nextBounds: { x: number; y: number; width: number; height: number } | null;
  } | null>(null);

  /** 模型切换引用（延迟绑定，解决 actions 与 modelSwitch 的循环依赖） */
  const modelSwitchRef = useRef<{ switchToNext: () => Promise<void> } | null>(
    null,
  );

  /** 透明窗口标记 */
  useEffect(() => {
    document.documentElement.dataset.kkTransparent = 'true';
    document.body.dataset.kkTransparent = 'true';
    return () => {
      delete document.documentElement.dataset.kkTransparent;
      delete document.body.dataset.kkTransparent;
    };
  }, []);

  /** 临时展示状态文字 */
  const showTemporaryStatusText = useCallback((text: string) => {
    if (statusTextTimerRef.current) {
      clearTimeout(statusTextTimerRef.current);
      statusTextTimerRef.current = null;
    }
    setStatusText(text);
    if (!text) {
      return;
    }
    statusTextTimerRef.current = setTimeout(() => {
      setStatusText('');
      statusTextTimerRef.current = null;
    }, 3200);
  }, []);

  /** 清除心情恢复定时器 */
  const clearMoodRecoveryTimer = useCallback(() => {
    if (moodRecoveryTimerRef.current) {
      clearTimeout(moodRecoveryTimerRef.current);
      moodRecoveryTimerRef.current = null;
    }
  }, []);

  /** 心情恢复到 idle */
  const handleMoodRecovery = useCallback(
    (delayMs: number) => {
      clearMoodRecoveryTimer();
      moodRecoveryTimerRef.current = setTimeout(() => setMood('idle'), delayMs);
    },
    [clearMoodRecoveryTimer],
  );

  /** 歌词字幕消息推送 */
  const handleLyricsMessage = useCallback(
    (content: string, sender?: string) => {
      lyricsRef.current?.showMessage({
        text: content,
        type: 'agent',
        sender: sender || 'KK',
      });
    },
    [],
  );

  /** 新消息通知 */
  const handleNewMessage = useCallback(() => {
    setMood('talking');
    clearMoodRecoveryTimer();
    moodRecoveryTimerRef.current = setTimeout(() => setMood('idle'), 3000);
  }, [clearMoodRecoveryTimer]);

  /** 聊天控制 */
  const chat = useKKDesktopChat({
    onStatusTextChange: showTemporaryStatusText,
    onToneChange: setDetectedTone,
    onMoodChange: setMood,
    onMoodRecovery: handleMoodRecovery,
    onLyricsMessage: handleLyricsMessage,
    onNewMessage: handleNewMessage,
  });

  /** 语音播报开关控制 */
  const voiceControl = useKKVoiceOutputToggle({
    onStatusTextChange: showTemporaryStatusText,
  });

  /** 录音是否被其他来源占用 */
  const occupiedByOther = useMemo(() => Boolean(
    recordingSession?.active && recordingSession.owner && recordingSession.owner !== KK_VOICE_OWNER,
  ), [recordingSession]);

  /** 录音占用提示 */
  const occupiedText = useMemo(() => (
    recordingSession?.owner ? `当前录音由 ${recordingSession.owner} 占用` : '录音被占用'
  ), [recordingSession]);

  /** 语音输入控制 */
  const voiceInputControl = useKKVoiceInput({
    thinking: chat.sending,
    occupiedByOther,
    occupiedText,
    onSendText: chat.sendMessage,
    onStatusTextChange: showTemporaryStatusText,
  });

  /** 桌面交互操作集合 */
  const actions = useKKDesktopActions({
    moodRecoveryTimerRef,
    clearMoodRecoveryTimer,
    setMood,
    setCelebrateTrigger,
    setToolbarVisible,
    setInputBarVisible,
    setStatusText: showTemporaryStatusText,
    voiceControl,
    voiceInputControl,
    triggerScreenshot,
    sendMessage: chat.sendMessage,
    onSwitchToNextModel: async () => {
      await modelSwitchRef.current?.switchToNext();
    },
  });

  /** 模型切换（使用 useCallback 包装的回调） */
  const modelSwitch = useModelSwitch(orbRef, actions.handleModelMoodChange);

  /** 绑定模型切换引用 */
  modelSwitchRef.current = modelSwitch;

  /** 连接状态 */
  useConnectionStatus(actions.handleConnectionChange);

  /** 精灵球按下开始拖动 */
  const handleOrbPointerDown = useCallback(async (event: React.PointerEvent<HTMLDivElement>) => {
    const response = await queryDesktopStatus();
    const bounds = response?.data?.data?.bounds;
    if (!bounds) {
      return;
    }
    dragStateRef.current = {
      startX: event.screenX,
      startY: event.screenY,
      bounds,
      moved: false,
      frameId: null,
      nextBounds: null,
    };
  }, [queryDesktopStatus]);

  /** 精灵球移动时同步窗口位置 */
  const handleOrbPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState) {
      return;
    }
    const offsetX = event.screenX - dragState.startX;
    const offsetY = event.screenY - dragState.startY;
    if (Math.abs(offsetX) < 3 && Math.abs(offsetY) < 3) {
      return;
    }
    dragState.moved = true;
    dragState.nextBounds = {
      ...dragState.bounds,
      x: dragState.bounds.x + offsetX,
      y: dragState.bounds.y + offsetY,
    };
    if (dragState.frameId) {
      return;
    }
    dragState.frameId = requestAnimationFrame(() => {
      const currentDragState = dragStateRef.current;
      const nextBounds = currentDragState?.nextBounds;
      if (!currentDragState || !nextBounds) {
        return;
      }
      currentDragState.frameId = null;
      void setDesktopBounds({ data: { bounds: nextBounds } });
    });
  }, [setDesktopBounds]);

  /** 精灵球抬起结束拖动 */
  const handleOrbPointerUp = useCallback(() => {
    const dragState = dragStateRef.current;
    if (!dragState) {
      return;
    }
    if (dragState.frameId) {
      cancelAnimationFrame(dragState.frameId);
    }
    if (dragState.nextBounds) {
      void setDesktopBounds({ data: { bounds: dragState.nextBounds } });
    }
    dragStateRef.current = null;
  }, [setDesktopBounds]);

  /** 事件订阅 */
  useAIKKDesktopEvents({
    onMessage: chat.handleMessageEvent,
    onStatusChange: (event) => {
      if (event.status === 'error') {
        chat.handleErrorStatus();
        if (event.description) {
          showTemporaryStatusText(event.description);
        }
      }
    },
    onMoodChange: (event) => {
      clearMoodRecoveryTimer();
      setMood(normalizeMood(event.mood));
      if (event.duration) {
        moodRecoveryTimerRef.current = setTimeout(() => setMood('idle'), event.duration);
      }
    },
    onModelChanged: (event) => {
      modelSwitch.updateCurrentModel(event.model);
      modelSwitch.flashModelSwitch(event.model.color);
    },
    onRecordingSessionChange: (event) => {
      setRecordingSession(event.session);
    },
  });

  /** 初始化模型信息引用 */
  const initCurrentModelRef = useRef(modelSwitch.initCurrentModel);
  initCurrentModelRef.current = modelSwitch.initCurrentModel;

  /** 初始化模型信息 */
  useEffect(() => {
    void initCurrentModelRef.current();
  }, []);

  /** 清理心情恢复定时器（内联逻辑，移除 useCallback 依赖） */
  useEffect(() => {
    return () => {
      if (moodRecoveryTimerRef.current) {
        clearTimeout(moodRecoveryTimerRef.current);
        moodRecoveryTimerRef.current = null;
      }
      if (statusTextTimerRef.current) {
        clearTimeout(statusTextTimerRef.current);
        statusTextTimerRef.current = null;
      }
      if (dragStateRef.current?.frameId) {
        cancelAnimationFrame(dragStateRef.current.frameId);
      }
      dragStateRef.current = null;
    };
  }, []);

  return (
    <DesktopStage>
      <TransparentWindowStyle />
      <OrbArea
        onMouseEnter={actions.handleOrbMouseEnter}
        onMouseLeave={actions.handleAreaMouseLeave}
      >
        {statusText ? <StatusText>{statusText}</StatusText> : null}
        <HoverControlArea>
          <KKToolbar
            visible={toolbarVisible}
            voiceOn={voiceControl.enabled}
            voiceInputRecording={voiceInputControl.recording}
            voiceInputDisabled={voiceInputControl.disabled}
            voiceInputStatusText={voiceInputControl.statusText}
            currentModel={modelSwitch.currentModel}
            onButtonClick={actions.handleToolbarClick}
          />
        </HoverControlArea>
        <OrbLayer
          onPointerDown={handleOrbPointerDown}
          onPointerMove={handleOrbPointerMove}
          onPointerUp={handleOrbPointerUp}
          onPointerCancel={handleOrbPointerUp}
        >
          <KKOrb
            ref={orbRef}
            mood={mood}
            detectedTone={detectedTone}
            celebrateTrigger={celebrateTrigger}
            onClick={actions.handleOrbClick}
            onTripleClick={actions.handleOrbTripleClick}
          />
        </OrbLayer>
        <KKDesktopInputBar
          show={inputBarVisible}
          onSend={actions.handleInputSend}
          onMouseEnter={actions.handleInputMouseEnter}
        />
      </OrbArea>
      <LyricsArea>
        <DesktopLyricsOverlay ref={lyricsRef} disableAutoGreeting />
      </LyricsArea>
    </DesktopStage>
  );
};

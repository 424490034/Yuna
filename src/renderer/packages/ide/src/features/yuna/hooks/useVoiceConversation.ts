/**
 * 语音输入状态机：申请麦克风 → 录音（逐帧端点检测）→ 转写 → 按策略提交或填入草稿。
 *
 * 状态：idle → requesting → recording → transcribing → sending → idle。
 * 同一时刻只允许一次录音；静音达到阈值时由端点检测触发自动结束；
 * 取消会作废当前令牌，迟到的转写结果直接忽略，避免重复提交。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SttSubmitTrigger } from '../../../../../../../shared/ide/sttSubmitTrigger';
import { useSttEndpoint, useSttTranscribe, type SttEndpointEvent } from '../apis/voice';
import { createVoiceCapture, type VoiceCapture } from '../utils/voiceAudioCapture';
import {
  ENDPOINT_OPTIONS,
  mapMediaError,
  type UseVoiceConversationParams,
  type VoiceConversationError,
  type VoiceConversationStatus,
} from '../utils/voiceConversationSupport';
import { runVoiceStopFlow } from '../utils/voiceStopFlow';

export type {
  UseVoiceConversationParams,
  VoiceConversationError,
  VoiceConversationStatus,
} from '../utils/voiceConversationSupport';

/** hook 返回值 */
export interface VoiceConversationController {
  /** 当前状态 */
  status: VoiceConversationStatus;
  /** 最近一次错误 */
  error: VoiceConversationError | null;
  /** 开始录音 */
  start: () => Promise<void>;
  /** 结束录音并转写 */
  stop: () => Promise<void>;
  /** 取消录音（不转写） */
  cancel: () => void;
  /** 清除错误提示 */
  clearError: () => void;
}

/** 语音输入状态机 */
export function useVoiceConversation({
  language,
  submitTrigger,
  onTranscript,
  onInsert,
}: UseVoiceConversationParams): VoiceConversationController {
  const [, pushEndpoint] = useSttEndpoint();
  const [, transcribe, cancelTranscribe] = useSttTranscribe();
  const [status, setStatus] = useState<VoiceConversationStatus>('idle');
  const [error, setError] = useState<VoiceConversationError | null>(null);
  /** 状态镜像（事件回调读取最新值） */
  const statusRef = useRef<VoiceConversationStatus>('idle');
  /** 录音采集器 */
  const captureRef = useRef<VoiceCapture | null>(null);
  /** 端点检测会话 id */
  const sessionRef = useRef('');
  /** 端点推送串行链 */
  const tailRef = useRef<Promise<void>>(Promise.resolve());
  /** 自动停止是否已触发 */
  const autoStopRef = useRef(false);
  /** 停止流程重入保护 */
  const stoppingRef = useRef(false);
  /** 录音令牌（取消/卸载后忽略迟到的转写结果） */
  const startTokenRef = useRef(0);
  /** 最新语言设置 */
  const languageRef = useRef(language);
  languageRef.current = language;
  /** 最新提交策略 */
  const submitTriggerRef = useRef<SttSubmitTrigger>(submitTrigger);
  submitTriggerRef.current = submitTrigger;
  /** 最新提交回调 */
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  /** 最新填入草稿回调 */
  const onInsertRef = useRef(onInsert);
  onInsertRef.current = onInsert;

  /** 更新状态（同步镜像） */
  const updateStatus = useCallback((next: VoiceConversationStatus): void => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  /** 清除错误 */
  const clearError = useCallback((): void => {
    setError(null);
  }, []);

  /** 处理端点事件（语音结束自动停止） */
  const handleEvents = useCallback((events: SttEndpointEvent[]): void => {
    for (const event of events) {
      if (event.type === 'speech-end' && !autoStopRef.current) {
        autoStopRef.current = true;
        void stopRef.current();
      }
    }
  }, []);

  /** 串行推送一批能量帧 */
  const pushEnergies = useCallback(
    (energies: number[]): void => {
      const sessionId = sessionRef.current;
      if (!sessionId) {
        return;
      }
      tailRef.current = tailRef.current
        .then(async () => {
          const response = await pushEndpoint({
            data: { action: 'push', sessionId, energies },
          });
          handleEvents(response.data?.events ?? []);
        })
        .catch(() => undefined);
    },
    [handleEvents, pushEndpoint],
  );

  /** 结束录音、转写并按策略提交或填入草稿 */
  const stopInternal = useCallback(async (): Promise<void> => {
    if (statusRef.current !== 'recording' || stoppingRef.current) {
      return;
    }
    stoppingRef.current = true;
    const capture = captureRef.current;
    const sessionId = sessionRef.current;
    const token = startTokenRef.current;
    try {
      if (!capture) {
        setError({ key: 'app.voiceErrEmpty' });
        return;
      }
      await runVoiceStopFlow({
        capture,
        sessionId,
        getLanguage: () => languageRef.current,
        getSubmitTrigger: () => submitTriggerRef.current,
        isCurrent: () => startTokenRef.current === token,
        waitEndpointTail: () => tailRef.current,
        pushEndpoint,
        transcribe,
        onTranscript: (text) => onTranscriptRef.current(text),
        onInsert: (text) => onInsertRef.current(text),
        setError,
        updateStatus,
      });
    } finally {
      if (captureRef.current === capture) {
        captureRef.current = null;
      }
      if (sessionRef.current === sessionId) {
        sessionRef.current = '';
      }
      // info 仅当前令牌可收尾，避免取消后旧流程覆盖新录音状态
      if (startTokenRef.current === token) {
        stoppingRef.current = false;
        updateStatus('idle');
      }
    }
  }, [pushEndpoint, transcribe, updateStatus]);

  /** 停止函数镜像（供端点事件回调使用） */
  const stopRef = useRef(stopInternal);
  stopRef.current = stopInternal;

  /** 结束录音并转写 */
  const stop = useCallback(async (): Promise<void> => {
    await stopInternal();
  }, [stopInternal]);

  /** 开始录音 */
  const start = useCallback(async (): Promise<void> => {
    if (statusRef.current !== 'idle') {
      return;
    }
    const token = startTokenRef.current + 1;
    startTokenRef.current = token;
    setError(null);
    autoStopRef.current = false;
    stoppingRef.current = false;
    updateStatus('requesting');
    const sessionId = `yuna-voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sessionRef.current = sessionId;
    try {
      await pushEndpoint({ data: { action: 'start', sessionId, options: ENDPOINT_OPTIONS } });
    } catch {
      // info 端点检测不可用不影响手动录音
    }
    const capture = createVoiceCapture();
    captureRef.current = capture;
    try {
      await capture.start({ onEnergies: pushEnergies });
    } catch (mediaError) {
      capture.cancel();
      captureRef.current = null;
      sessionRef.current = '';
      void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
      setError(mapMediaError(mediaError));
      updateStatus('idle');
      return;
    }
    // info 申请期间被取消或卸载：立即释放已打开的麦克风
    if (startTokenRef.current !== token) {
      capture.cancel();
      captureRef.current = null;
      sessionRef.current = '';
      void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
      updateStatus('idle');
      return;
    }
    updateStatus('recording');
  }, [pushEndpoint, pushEnergies, updateStatus]);

  /** 取消当前录音或转写（中止在途请求，不提交、不回填） */
  const cancel = useCallback((): void => {
    startTokenRef.current += 1;
    stoppingRef.current = false;
    // info 中止在途转写请求，避免取消后仍占用服务端资源
    cancelTranscribe();
    const capture = captureRef.current;
    captureRef.current = null;
    capture?.cancel();
    const sessionId = sessionRef.current;
    sessionRef.current = '';
    if (sessionId) {
      void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
    }
    if (statusRef.current !== 'idle') {
      updateStatus('idle');
    }
  }, [cancelTranscribe, pushEndpoint, updateStatus]);

  // info 卸载时中止在途转写，并释放麦克风与端点会话
  useEffect(() => {
    return () => {
      startTokenRef.current += 1;
      cancelTranscribe();
      const capture = captureRef.current;
      captureRef.current = null;
      capture?.cancel();
      const sessionId = sessionRef.current;
      sessionRef.current = '';
      if (sessionId) {
        void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
      }
    };
  }, [cancelTranscribe, pushEndpoint]);

  return { status, error, start, stop, cancel, clearError };
}

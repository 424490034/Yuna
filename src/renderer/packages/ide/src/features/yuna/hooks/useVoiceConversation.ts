/**
 * 语音输入状态机：申请麦克风 → 录音（逐帧端点检测）→ 转写 → 交给发送回调。
 *
 * 状态：idle → requesting → recording → transcribing → sending → idle。
 * 同一时刻只允许一次录音；静音达到阈值时由端点检测触发自动结束。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveSttLanguageCode } from '../../../../../../../shared/ide/sttSettings';
import { useSttEndpoint, useSttTranscribe, type SttEndpointEvent } from '../apis/voice';
import { createVoiceCapture, type VoiceCapture } from '../utils/voiceAudioCapture';
import {
  ENDPOINT_OPTIONS,
  MIN_RECORD_MS,
  MIN_VOICE_RMS,
  mapMediaError,
  mapTranscribeError,
  readBlobAsBase64,
  type UseVoiceConversationParams,
  type VoiceConversationError,
  type VoiceConversationStatus,
} from '../utils/voiceConversationSupport';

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
  onTranscript,
}: UseVoiceConversationParams): VoiceConversationController {
  const [, pushEndpoint] = useSttEndpoint();
  const [, transcribe] = useSttTranscribe();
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
  /** 启动令牌（取消/卸载后忽略迟到的启动结果） */
  const startTokenRef = useRef(0);
  /** 最新语言设置 */
  const languageRef = useRef(language);
  languageRef.current = language;
  /** 最新转写回调 */
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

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

  /** 结束录音并转写 */
  const stopInternal = useCallback(async (): Promise<void> => {
    if (statusRef.current !== 'recording' || stoppingRef.current) {
      return;
    }
    stoppingRef.current = true;
    const capture = captureRef.current;
    const sessionId = sessionRef.current;
    updateStatus('transcribing');
    try {
      if (!capture) {
        setError({ key: 'app.voiceErrEmpty' });
        return;
      }
      // info 过短或全程无能量视为噪声，直接丢弃
      if (capture.getElapsedMs() < MIN_RECORD_MS || capture.getMaxEnergy() < MIN_VOICE_RMS) {
        capture.cancel();
        if (sessionId) {
          void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
        }
        setError({ key: 'app.voiceErrEmpty' });
        return;
      }
      const blob = await capture.stop();
      if (sessionId) {
        await tailRef.current;
        try {
          await pushEndpoint({ data: { action: 'finish', sessionId } });
        } catch {
          // info 端点会话回收失败不阻断转写
        }
      }
      if (blob.size === 0) {
        setError({ key: 'app.voiceErrEmpty' });
        return;
      }
      const audioBase64 = await readBlobAsBase64(blob);
      const languageCode = resolveSttLanguageCode(languageRef.current);
      let text = '';
      try {
        const response = await transcribe({
          data: {
            audioBase64,
            audioFileName: 'voice.webm',
            ...(languageCode ? { language: languageCode } : {}),
          },
        });
        text = (response.data?.text ?? '').trim();
      } catch (transcribeError) {
        setError(mapTranscribeError(transcribeError));
        return;
      }
      if (!text) {
        setError({ key: 'app.voiceErrEmpty' });
        return;
      }
      updateStatus('sending');
      await onTranscriptRef.current(text);
    } catch {
      setError({ key: 'app.voiceErrTranscribe' });
    } finally {
      captureRef.current = null;
      sessionRef.current = '';
      stoppingRef.current = false;
      updateStatus('idle');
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

  /** 取消录音（不转写） */
  const cancel = useCallback((): void => {
    startTokenRef.current += 1;
    const capture = captureRef.current;
    if (!capture) {
      return;
    }
    capture.cancel();
    captureRef.current = null;
    const sessionId = sessionRef.current;
    sessionRef.current = '';
    if (sessionId) {
      void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
    }
    if (statusRef.current !== 'idle') {
      updateStatus('idle');
    }
  }, [pushEndpoint, updateStatus]);

  // info 卸载时释放麦克风与端点会话
  useEffect(() => {
    return () => {
      startTokenRef.current += 1;
      const capture = captureRef.current;
      captureRef.current = null;
      capture?.cancel();
      const sessionId = sessionRef.current;
      sessionRef.current = '';
      if (sessionId) {
        void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
      }
    };
  }, [pushEndpoint]);

  return { status, error, start, stop, cancel, clearError };
}

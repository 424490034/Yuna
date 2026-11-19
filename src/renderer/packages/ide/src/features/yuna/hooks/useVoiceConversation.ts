/**
 * 语音输入状态机：申请麦克风 → 录音（逐帧端点检测）→ 转写 → 按策略提交或填入草稿。
 *
 * 状态：idle → requesting → recording → transcribing → sending → idle。
 * 同一时刻只允许一次录音；静音达到阈值时由端点检测触发自动结束；
 * 取消会作废当前令牌，迟到的转写结果直接忽略，避免重复提交。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SttSubmitTrigger } from '../../../../../../../shared/ide/sttSubmitTrigger';
import { useDuckVoice, useSttEndpoint, useSttTranscribe, useUnduckVoice } from '../apis/voice';
import { createVoiceEndpointPusher } from '../utils/voiceEndpointPusher';
import { useVoicePreview } from './useVoicePreview';
import { createVoiceCapture, type VoiceCapture } from '../utils/voiceAudioCapture';
import {
  type UseVoiceConversationParams,
  type VoiceConversationError,
  type VoiceConversationStatus,
} from '../utils/voiceConversationSupport';
import { releaseVoiceSession } from '../utils/voiceSessionRelease';
import { runVoiceSessionStart } from '../utils/voiceSessionStart';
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
  /** 录音期间的本地预览文本 */
  preview: string;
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
  const [, duckVoice] = useDuckVoice();
  const [, unduckVoice] = useUnduckVoice();
  const [status, setStatus] = useState<VoiceConversationStatus>('idle');
  const [error, setError] = useState<VoiceConversationError | null>(null);
  /** 状态镜像（事件回调读取最新值） */
  const statusRef = useRef<VoiceConversationStatus>('idle');
  /** 录音采集器 */
  const captureRef = useRef<VoiceCapture | null>(null);
  /** 端点检测会话 id */
  const sessionRef = useRef('');
  /** 自动停止是否已触发 */
  const autoStopRef = useRef(false);
  /** 停止函数镜像（供端点事件回调使用） */
  const stopRef = useRef<() => Promise<void>>(async () => undefined);
  /** 停止流程重入保护 */
  const stoppingRef = useRef(false);
  /** 录音令牌（取消/卸载后忽略迟到的转写结果） */
  const startTokenRef = useRef(0);
  /** 最新语言设置 */
  const languageRef = useRef(language);
  languageRef.current = language;
  /** 录音预览（本地转写，慢预览自动停用） */
  const voicePreview = useVoicePreview({ getLanguage: () => languageRef.current });
  const {
    begin: beginVoicePreview,
    pushAudio: pushVoicePreviewAudio,
    dispose: disposeVoicePreview,
  } = voicePreview;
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

  /** 恢复朗读增益（录音结束或失败后统一调用，失败不阻断语音流程） */
  const restorePlaybackGain = useCallback((): void => {
    void Promise.resolve(unduckVoice()).catch(() => undefined);
  }, [unduckVoice]);

  /** 清除错误 */
  const clearError = useCallback((): void => {
    setError(null);
  }, []);

  /** 端点能量推送串行器（语音结束自动停止） */
  const endpointPusher = useMemo(
    () =>
      createVoiceEndpointPusher({
        push: pushEndpoint,
        getSessionId: () => sessionRef.current,
        onSpeechEnd: () => {
          if (autoStopRef.current) {
            return;
          }
          autoStopRef.current = true;
          void stopRef.current();
        },
      }),
    [pushEndpoint],
  );
  const { pushEnergies } = endpointPusher;

  /** 结束录音、转写并按策略提交或填入草稿 */
  const stopInternal = useCallback(async (): Promise<void> => {
    if (statusRef.current !== 'recording' || stoppingRef.current) {
      return;
    }
    stoppingRef.current = true;
    // info 先停预览，避免收尾分片触发新的预览请求与最终转写抢资源
    disposeVoicePreview();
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
        waitEndpointTail: () => endpointPusher.tail,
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
      // info 录音结束后恢复朗读增益，避免避让状态残留
      restorePlaybackGain();
    }
  }, [pushEndpoint, transcribe, updateStatus, disposeVoicePreview, endpointPusher.tail, restorePlaybackGain]);

  stopRef.current = stopInternal;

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
    const capture = createVoiceCapture();
    captureRef.current = capture;
    // info 听写/插话入口：录音期间避让当前朗读，不清空播放队列
    void Promise.resolve(duckVoice({ data: {} })).catch(() => undefined);
    await runVoiceSessionStart({
      capture,
      sessionId,
      isCurrent: () => startTokenRef.current === token,
      callbacks: {
        pushEndpoint,
        pushEnergies,
        beginPreview: beginVoicePreview,
        pushPreviewAudio: pushVoicePreviewAudio,
        disposePreview: disposeVoicePreview,
        clearSessionRefs: () => {
          captureRef.current = null;
          sessionRef.current = '';
        },
        setError,
        updateStatus,
      },
    });
    // info 申请麦克风失败或被取消时立即恢复增益
    const currentStatus = statusRef.current as VoiceConversationStatus;
    if (currentStatus !== 'recording') {
      restorePlaybackGain();
    }
  }, [
    pushEndpoint,
    pushEnergies,
    updateStatus,
    beginVoicePreview,
    pushVoicePreviewAudio,
    disposeVoicePreview,
    duckVoice,
    restorePlaybackGain,
  ]);

  /** 释放录音、预览、在途转写与端点会话 */
  const release = useCallback((): void => {
    releaseVoiceSession({
      getCapture: () => captureRef.current,
      clearCapture: () => {
        captureRef.current = null;
      },
      getSessionId: () => sessionRef.current,
      clearSessionId: () => {
        sessionRef.current = '';
      },
      cancelTranscribe,
      disposePreview: disposeVoicePreview,
      pushEndpoint,
    });
    // info 释放录音时同步恢复朗读增益
    restorePlaybackGain();
  }, [cancelTranscribe, disposeVoicePreview, pushEndpoint, restorePlaybackGain]);

  /** 取消当前录音或转写（中止在途请求，不提交、不回填） */
  const cancel = useCallback((): void => {
    startTokenRef.current += 1;
    stoppingRef.current = false;
    release();
    if (statusRef.current !== 'idle') {
      updateStatus('idle');
    }
  }, [release, updateStatus]);

  // info 卸载时释放录音、预览与端点会话
  useEffect(() => {
    return () => {
      startTokenRef.current += 1;
      release();
    };
  }, [release]);

  return {
    status,
    error,
    preview: voicePreview.preview,
    start,
    stop: stopInternal,
    cancel,
    clearError,
  };
}

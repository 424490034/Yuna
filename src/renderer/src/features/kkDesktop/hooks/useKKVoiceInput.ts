import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAIAudioToSTT } from '../../../apis/ai/audio';
import {
  useAIKKRecordingSessionAcquire,
  useAIKKRecordingSessionRelease,
  useAIKKRecordingSessionRenew,
} from '../../../apis/ai/aiKK';
import type {
  KKVoiceInputControl,
  KKVoiceInputStatus,
  UseKKVoiceInputOptions,
} from '../types';
import {
  KK_RECORDING_RENEW_INTERVAL_MS,
  KK_RECORDING_TTL_MS,
  KK_VOICE_OWNER,
  processSpeechToText,
} from '../utils/voiceInput';
import { useKKVoiceEndpointGate } from './useKKVoiceEndpointGate';

/** 使用 KK 语音输入 */
export const useKKVoiceInput = ({
  thinking,
  occupiedByOther,
  occupiedText,
  onSendText,
  onStatusTextChange,
}: UseKKVoiceInputOptions): KKVoiceInputControl => {
  /** 语音状态 */
  const [status, setStatus] = useState<KKVoiceInputStatus>('idle');
  /** 媒体录制器 */
  const recorderRef = useRef<MediaRecorder | null>(null);
  /** 媒体流 */
  const streamRef = useRef<MediaStream | null>(null);
  /** 录音片段 */
  const chunksRef = useRef<Blob[]>([]);
  /** 续期定时器 */
  const renewTimerRef = useRef<number | null>(null);
  /** 是否持有录音锁 */
  const sessionAcquiredRef = useRef(false);
  /** 录音会话 API */
  const [, acquireSession] = useAIKKRecordingSessionAcquire();
  const [, releaseSession] = useAIKKRecordingSessionRelease();
  const [, renewSession] = useAIKKRecordingSessionRenew();
  /** 语音转写 */
  const [, triggerSpeechToText] = useAIAudioToSTT();
  /** 停止录音引用（端点自动切句回调使用，避免闭包顺序问题） */
  const stopRecordingRef = useRef<() => void>(() => {});
  /** 丢弃下次停止结果（过短语音/噪声） */
  const discardNextStopRef = useRef(false);
  /** 端点门控：逐帧能量检测，静音自动切句，过短语音丢弃 */
  const endpointGate = useKKVoiceEndpointGate({
    onSpeechEnd: useCallback(() => {
      stopRecordingRef.current();
    }, []),
  });

  /** 是否正在录音 */
  const recording = status === 'recording';

  /** 停止续期 + 清理录音资源 */
  const stopRenew = useCallback(() => {
    if (renewTimerRef.current !== null) { window.clearInterval(renewTimerRef.current); renewTimerRef.current = null; }
  }, []);

  /** 清理录音资源 */
  const cleanupRecorder = useCallback(() => {
    recorderRef.current = null;
    chunksRef.current = [];
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  /** 释放录音锁 */
  const releaseRecordingSession = useCallback(
    async (reason: 'manual' | 'permission-denied' | 'stt-failed' | 'unmount') => {
      stopRenew();
      if (!sessionAcquiredRef.current) {
        return;
      }
      sessionAcquiredRef.current = false;
      await releaseSession({ data: { owner: KK_VOICE_OWNER, reason } });
    },
    [releaseSession, stopRenew],
  );

  /** 开始续期 */
  const startRenew = useCallback(() => {
    stopRenew();
    renewTimerRef.current = window.setInterval(() => {
      void renewSession({ data: { owner: KK_VOICE_OWNER, ttlMs: KK_RECORDING_TTL_MS } });
    }, KK_RECORDING_RENEW_INTERVAL_MS);
  }, [renewSession, stopRenew]);

  /** 处理录音停止 */
  const handleRecorderStop = useCallback(async () => {
    try {
      // info 端点判定为噪声：丢弃本次录音，不进入转写
      if (discardNextStopRef.current) {
        discardNextStopRef.current = false;
        chunksRef.current = [];
        onStatusTextChange('未识别到语音内容');
        setStatus('idle');
        await releaseRecordingSession('manual');
        cleanupRecorder();
        return;
      }
      const chunks = chunksRef.current;
      if (!chunks.length) {
        onStatusTextChange('未识别到语音内容');
        setStatus('idle');
        await releaseRecordingSession('manual');
        cleanupRecorder();
        return;
      }
      setStatus('transcribing');
      onStatusTextChange('正在识别语音');
      const text = await processSpeechToText({
        chunks,
        triggerSTT: triggerSpeechToText,
      });
      if (!text) {
        onStatusTextChange('未识别到语音内容');
        setStatus('idle');
        await releaseRecordingSession('manual');
        cleanupRecorder();
        return;
      }
      onStatusTextChange('语音识别完成');
      await onSendText(text);
      setStatus('idle');
      await releaseRecordingSession('manual');
      cleanupRecorder();
    } catch {
      setStatus('failed');
      onStatusTextChange('语音识别失败');
      await releaseRecordingSession('stt-failed');
      cleanupRecorder();
    }
  }, [cleanupRecorder, onSendText, onStatusTextChange, releaseRecordingSession, triggerSpeechToText]);

  /** 开始录音 */
  const startRecording = useCallback(async () => {
    if (thinking || occupiedByOther || !['idle', 'failed'].includes(status)) {
      return;
    }
    setStatus('acquiring');
    onStatusTextChange('正在申请麦克风');
    const session = await acquireSession({
      data: {
        owner: KK_VOICE_OWNER,
        sourceKind: 'microphone',
        ttlMs: KK_RECORDING_TTL_MS,
      },
    });
    if (!session?.data?.success) {
      setStatus('occupied');
      onStatusTextChange(
        session?.data?.success === false ? session.data.error : occupiedText,
      );
      return;
    }
    sessionAcquiredRef.current = true;
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('failed');
      onStatusTextChange('当前环境不支持麦克风');
      await releaseRecordingSession('permission-denied');
      cleanupRecorder();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      streamRef.current = stream;
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size > 0) { chunksRef.current.push(event.data); }
      });
      recorder.addEventListener('stop', () => { void handleRecorderStop(); });
      recorder.start();
      startRenew();
      // info 启动逐帧端点检测（失败时降级为纯手动停止，不影响录音）
      await endpointGate.start(stream);
      setStatus('recording');
      onStatusTextChange('正在聆听');
    } catch {
      setStatus('failed');
      onStatusTextChange('麦克风权限获取失败');
      await releaseRecordingSession('permission-denied');
      cleanupRecorder();
    }
  }, [
    acquireSession,
    cleanupRecorder,
    handleRecorderStop,
    occupiedByOther,
    occupiedText,
    onStatusTextChange,
    endpointGate,
    releaseRecordingSession,
    startRenew,
    status,
    thinking,
  ]);

  /** 停止录音（先收尾端点检测：过短语音判为噪声丢弃） */
  const stopRecording = useCallback(async () => {
    if (!recorderRef.current || status !== 'recording') {
      return;
    }
    setStatus('stopping');
    onStatusTextChange('正在停止录音');
    const verdict = await endpointGate.finish();
    if (!recorderRef.current) {
      return;
    }
    if (verdict === 'noise') {
      discardNextStopRef.current = true;
      chunksRef.current = [];
    }
    recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, [endpointGate, onStatusTextChange, status]);

  // info 端点自动切句回调经 ref 调用最新停止逻辑
  stopRecordingRef.current = () => {
    void stopRecording();
  };

  /** 切换录音 */
  const handleToggle = useCallback(() => {
    if (recording) {
      void stopRecording();
      return;
    }
    void startRecording();
  }, [recording, startRecording, stopRecording]);

  /** 清理函数引用（避免 useEffect 依赖 useCallback） */
  const cleanupRef = useRef<() => void>(() => {});
  cleanupRef.current = () => {
    void releaseRecordingSession('unmount');
    stopRenew();
    endpointGate.dispose();
    cleanupRecorder();
  };

  /** 组件卸载时清理录音资源 */
  useEffect(() => {
    return () => {
      cleanupRef.current();
    };
  }, []);

  /** 实际语音状态 */
  const resolvedStatus = useMemo<KKVoiceInputStatus>(() => {
    if (occupiedByOther && status === 'idle') {
      return 'occupied';
    }
    return status;
  }, [occupiedByOther, status]);

  /** 状态文字 */
  const statusText = useMemo(() => {
    if (resolvedStatus === 'occupied') {
      return occupiedText;
    }
    if (resolvedStatus === 'recording') {
      return '停止语音';
    }
    if (resolvedStatus === 'transcribing') {
      return '识别中';
    }
    if (resolvedStatus === 'acquiring') {
      return '申请中';
    }
    return '语音';
  }, [occupiedText, resolvedStatus]);

  /** 是否禁用 */
  const disabled = useMemo(() => {
    return thinking || ['occupied', 'acquiring', 'stopping', 'transcribing'].includes(resolvedStatus);
  }, [resolvedStatus, thinking]);

  return {
    status: resolvedStatus,
    statusText,
    disabled,
    recording,
    onToggle: handleToggle,
  };
};

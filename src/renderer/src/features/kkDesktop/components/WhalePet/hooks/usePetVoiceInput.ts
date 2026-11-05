import { useCallback, useEffect, useRef, useState } from 'react';
import {
  usePetSttTranscribe,
  usePetVoiceStatus,
  type PetVoiceStatus,
} from '../../../../../apis/ai/petDesktop';

/** 麦克风按钮结束录音后的保留时长（ms） */
const MIC_VISIBLE_DELAY_MS = 5000;

/** 录音输出 MIME（浏览器自动协商） */
const RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

/** 协商可用的录音 MIME */
const pickMimeType = (): string =>
  RECORDER_MIME_CANDIDATES.find((m) =>
    typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
  ) ?? 'audio/webm';

/** 语音输入 hook 返回值 */
export type PetVoiceInputState = {
  /** TTS/STT 自检结果（挂载拉取一次） */
  voiceStatus: PetVoiceStatus | null;
  /** STT 是否可用（不可用时按钮隐藏并气泡提醒一次） */
  sttAvailable: boolean;
  /** 是否录音中 */
  recording: boolean;
  /** 是否转写中 */
  transcribing: boolean;
  /** 麦克风按钮是否可见（空闲隐藏；录音/转写及结束保留期内显示） */
  micVisible: boolean;
  /** 开始录音 */
  startRecording: () => Promise<void>;
  /** 结束录音并转写 */
  stopAndTranscribe: () => void;
  /** 切换录音（开始/停止；停止即转写） */
  toggleRecording: () => void;
  /** 最近一次转写文本（空=无） */
  transcript: string;
  /** 清空转写文本 */
  clearTranscript: () => void;
};

/**
 * 桌宠语音输入（麦克风录音 → ide AIAudioSTT 转写）
 * 挂载即自检 TTS/STT 能力（气泡提醒由调用方消费 voiceStatus 变化）
 */
export const usePetVoiceInput = (): PetVoiceInputState => {
  /** 自检请求（挂载即发一次；useRequest manual 默认仅挂载态缓存，需主动触发） */
  const [voiceStatusResp, refetchVoiceStatus] = usePetVoiceStatus();
  /** 挂载即自检一次 */
  const voiceFetchRef = useRef(refetchVoiceStatus);
  voiceFetchRef.current = refetchVoiceStatus;
  /** 自检结果 */
  const voiceStatus = voiceStatusResp?.data ?? null;
  /** 录音中 */
  const [recording, setRecording] = useState(false);
  /** 转写中 */
  const [transcribing, setTranscribing] = useState(false);
  /** 转写文本 */
  const [transcript, setTranscript] = useState('');
  /** 麦克风按钮可见性（录音/转写恒显示，结束后保留 5s 由 timer 收尾） */
  const [micVisible, setMicVisible] = useState(false);
  /** 麦克风按钮隐藏定时器 */
  const micHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 转写请求 */
  const [, transcribe] = usePetSttTranscribe();
  /** 录音运行时引用 */
  const runtimeRef = useRef<{
    recorder: MediaRecorder;
    chunks: Blob[];
    stream: MediaStream;
  } | null>(null);

  /** 清除麦克风按钮隐藏定时器 */
  const clearMicHideTimer = useCallback(() => {
    if (micHideTimerRef.current !== null) {
      clearTimeout(micHideTimerRef.current);
      micHideTimerRef.current = null;
    }
  }, []);

  /** 启动麦克风按钮隐藏定时器（保留期结束后隐藏） */
  const scheduleMicHide = useCallback(() => {
    clearMicHideTimer();
    micHideTimerRef.current = setTimeout(() => {
      micHideTimerRef.current = null;
      setMicVisible(false);
    }, MIC_VISIBLE_DELAY_MS);
  }, [clearMicHideTimer]);

  /** 卸载时清理隐藏定时器 */
  useEffect(() => clearMicHideTimer, [clearMicHideTimer]);

  /** 结束录音并转写 */
  const stopAndTranscribe = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!runtime) {
      return;
    }
    runtimeRef.current = null;
    setRecording(false);
    runtime.recorder.onstop = () => {
      /** 录音数据 */
      const blob = new Blob(runtime.chunks, {
        type: runtime.recorder.mimeType,
      });
      runtime.stream.getTracks().forEach((t) => t.stop());
      if (blob.size === 0) {
        // info 空录音同步收尾：保留 5s 后隐藏，避免按钮滞留
        scheduleMicHide();
        return;
      }
      setTranscribing(true);
      /** 转 base64（去 data: 前缀） */
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result ?? '');
        const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        void transcribe({
          data: {
            audioBase64: base64,
            audioFileName: `pet-voice.${blob.type.includes('ogg') ? 'ogg' : 'webm'}`,
          },
        })
          .then((resp) => {
            const text = resp?.data?.text ?? '';
            if (text) {
              setTranscript(text);
            }
            // info 转写成功后刷新语音能力自检（模型可能在会话间被下载就绪）
            void voiceFetchRef.current().catch(() => undefined);
          })
          .catch(() => undefined)
          .finally(() => {
            setTranscribing(false);
            // info 转写结束：按钮保留 5s 后隐藏
            scheduleMicHide();
          });
      };
      reader.readAsDataURL(blob);
    };
    runtime.recorder.stop();
  }, [transcribe, scheduleMicHide]);

  /** 开始录音 */
  const startRecording = useCallback(async () => {
    if (runtimeRef.current) {
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunks.push(e.data);
        }
      };
      recorder.start();
      runtimeRef.current = { recorder, chunks, stream };
      setRecording(true);
      // info 录音开始：按钮立即显示并取消待执行的隐藏
      clearMicHideTimer();
      setMicVisible(true);
    } catch {
      // info 麦克风权限拒绝/不可用：静默（按钮态不变化）
    }
  }, [clearMicHideTimer]);

  /** 切换录音 */
  const toggleRecording = useCallback(() => {
    if (recording) {
      stopAndTranscribe();
    } else {
      void startRecording();
    }
  }, [recording, startRecording, stopAndTranscribe]);

  /** 清空转写文本 */
  const clearTranscript = useCallback(() => {
    setTranscript('');
  }, []);

  return {
    voiceStatus: voiceStatus ?? null,
    sttAvailable: voiceStatus?.stt.ok ?? false,
    recording,
    transcribing,
    micVisible,
    startRecording,
    stopAndTranscribe,
    toggleRecording,
    transcript,
    clearTranscript,
  };
};

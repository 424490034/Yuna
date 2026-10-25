import { useCallback, useEffect, useRef } from 'react';
import type { SttEndpointEvent } from '../../../../../main/utils/aiRuntime/ide/voice/sttRuntimeCore';
import { useAIAudioSTTEndpoint } from '../../../apis/ai/audio';

/** 端点检测配置（帧时长与静音/最短语音阈值） */
const ENDPOINT_OPTIONS = {
  frameMs: 200,
  silenceMs: 800,
  minSpeechMs: 400,
  speechThreshold: 0.03,
  silenceThreshold: 0.015,
  adaptiveThreshold: true,
} as const;

/** 结束判定 */
export type KKVoiceEndpointVerdict = 'speech' | 'noise' | 'unavailable';

/** 端点门控参数 */
interface UseKKVoiceEndpointGateParams {
  /** 自动检测到一句话结束时回调（渲染层据此停止录音） */
  onSpeechEnd: () => void;
}

/** 端点门控返回�?*/
export interface KKVoiceEndpointGate {
  /** 开始逐帧检测（传入麦克风流�?*/
  start: (stream: MediaStream) => Promise<boolean>;
  /** 结束检测并返回是否包含有效语音 */
  finish: () => Promise<KKVoiceEndpointVerdict>;
  /** 释放资源（组件卸载） */
  dispose: () => void;
}

/** 取浏览器 AudioContext 构造器（兼容旧 webkit 前缀�?*/
function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const candidate = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return candidate.AudioContext ?? candidate.webkitAudioContext ?? null;
}

/** 计算时域帧能量（RMS�?~1�?*/
function frameEnergy(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  return Math.min(1, Math.sqrt(sum / Math.max(1, samples.length)));
}

/**
 * STT 端点门控：录音期间按帧能量调用主进程端点检测，
 * 静音切句自动停录，过短语音判为噪声丢弃�? */
export function useKKVoiceEndpointGate({
  onSpeechEnd,
}: UseKKVoiceEndpointGateParams): KKVoiceEndpointGate {
  /** 端点检�?RPC */
  const [, pushEndpoint] = useAIAudioSTTEndpoint();
  /** 音频上下�?*/
  const contextRef = useRef<AudioContext | null>(null);
  /** 分析节点 */
  const analyserRef = useRef<AnalyserNode | null>(null);
  /** 帧采样缓�?*/
  const samplesRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  /** 采样定时�?*/
  const timerRef = useRef<number | null>(null);
  /** 会话 id */
  const sessionRef = useRef('');
  /** 串行请求链（保证帧顺序且不互相取消） */
  const tailRef = useRef<Promise<void>>(Promise.resolve());
  /** 是否检测到语音 */
  const speechDetectedRef = useRef(false);
  /** 是否收到有效结束边界 */
  const validEndRef = useRef(false);
  /** 自动停录是否已触�?*/
  const autoStopFiredRef = useRef(false);
  /** 结束回调引用（避免重建采样器�?*/
  const onSpeechEndRef = useRef(onSpeechEnd);
  onSpeechEndRef.current = onSpeechEnd;

  /** 停止采样并释放音频节�?*/
  const teardownAudio = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    samplesRef.current = null;
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== 'closed') {
      void context.close().catch(() => {});
    }
  }, []);

  /** 处理端点事件 */
  const handleEvents = useCallback((events: SttEndpointEvent[]) => {
    for (const event of events) {
      if (event.type === 'speech-start') {
        speechDetectedRef.current = true;
      }
      if (event.type === 'speech-end') {
        speechDetectedRef.current = true;
        validEndRef.current = true;
        if (!autoStopFiredRef.current) {
          autoStopFiredRef.current = true;
          onSpeechEndRef.current();
        }
      }
    }
  }, []);

  /** 串行推送一批能量帧 */
  const pushFrames = useCallback(
    (energies: number[]) => {
      if (!sessionRef.current) {
        return;
      }
      tailRef.current = tailRef.current
        .then(async () => {
          const response = await pushEndpoint({
            data: { action: 'push', sessionId: sessionRef.current, energies },
          });
          handleEvents(response.data?.events ?? []);
        })
        .catch(() => {});
    },
    [handleEvents, pushEndpoint],
  );

  /** 开始端点检�?*/
  const start = useCallback(
    async (stream: MediaStream): Promise<boolean> => {
      teardownAudio();
      sessionRef.current = '';
      speechDetectedRef.current = false;
      validEndRef.current = false;
      autoStopFiredRef.current = false;
      const Ctor = getAudioContextCtor();
      if (!Ctor) {
        return false;
      }
      const sessionId = `kk-voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        const response = await pushEndpoint({
          data: { action: 'start', sessionId, options: ENDPOINT_OPTIONS },
        });
        if (!response.data?.ok) {
          return false;
        }
      } catch {
        return false;
      }
      try {
        const context = new Ctor();
        await context.resume();
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        contextRef.current = context;
        analyserRef.current = analyser;
        samplesRef.current = new Float32Array(analyser.fftSize) as Float32Array<ArrayBuffer>;
        sessionRef.current = sessionId;
      } catch {
        sessionRef.current = '';
        teardownAudio();
        return false;
      }
      timerRef.current = window.setInterval(() => {
        const analyser = analyserRef.current;
        const samples = samplesRef.current;
        if (!analyser || !samples) {
          return;
        }
        analyser.getFloatTimeDomainData(samples);
        pushFrames([frameEnergy(samples)]);
      }, ENDPOINT_OPTIONS.frameMs);
      return true;
    },
    [pushEndpoint, pushFrames, teardownAudio],
  );

  /** 结束端点检�?*/
  const finish = useCallback(async (): Promise<KKVoiceEndpointVerdict> => {
    const sessionId = sessionRef.current;
    teardownAudio();
    if (!sessionId) {
      return 'unavailable';
    }
    await tailRef.current;
    let finishEvents: SttEndpointEvent[] = [];
    try {
      const response = await pushEndpoint({
        data: { action: 'finish', sessionId },
      });
      finishEvents = response.data?.events ?? [];
      handleEvents(finishEvents);
    } catch {
      return 'unavailable';
    } finally {
      sessionRef.current = '';
    }
    if (validEndRef.current) {
      return 'speech';
    }
    return speechDetectedRef.current ? 'noise' : 'noise';
  }, [handleEvents, pushEndpoint, teardownAudio]);

  /** 释放资源 */
  const dispose = useCallback(() => {
    const sessionId = sessionRef.current;
    teardownAudio();
    sessionRef.current = '';
    if (sessionId) {
      void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => {});
    }
  }, [pushEndpoint, teardownAudio]);

  useEffect(() => {
    return () => {
      dispose();
    };
  }, [dispose]);

  return { start, finish, dispose };
}

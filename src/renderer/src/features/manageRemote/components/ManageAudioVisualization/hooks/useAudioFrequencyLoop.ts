import { useEffect, useRef } from 'react';
import { useAudioSource } from './useAudioSource';
import {
  AudioFrequencySourceKeys,
  type AudioFrequencySource,
} from '../../../consts/audioConsts';

export type { AudioFrequencySourceKeys, AudioFrequencySource };

// info 创建麦克风音频流（浏览器环境仅支持麦克风）
const createMicrophoneStream = async () => {
  return navigator.mediaDevices.getUserMedia({ audio: true });
};

// info hook选项类型
type UseAudioFrequencyLoopOptions = {
  // info 音频来源（覆盖Context中的值）
  source?: AudioFrequencySource;
};

// info 音频频率循环hook
// info 浏览器环境仅支持麦克风输入，系统音频选项降级为静默循环
export const useAudioFrequencyLoop = (
  onFrame: (voiceHigh: Uint8Array) => void,
  options: UseAudioFrequencyLoopOptions = {},
) => {
  // info 存储帧回调引用，避免useEffect依赖回调函数
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  // info 音频来源优先使用外部传入，其次从Context获取，最后使用默认值
  const contextSource = useAudioSource();
  const activeSource = options.source ?? contextSource;

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let microphoneStream: MediaStream | undefined;
    let ctx: AudioContext | undefined;
    let analyser: AnalyserNode | undefined;
    let microphoneSource: MediaStreamAudioSourceNode | undefined;

    // info 静默循环（无音频数据时使用全零数组）
    const startSilentLoop = () => {
      const fftSize = 2048;
      const data = new Uint8Array(fftSize / 2);
      const loop = () => {
        if (cancelled) return;
        onFrameRef.current(data);
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    };

    // info 启动音频分析
    const start = async () => {
      // info 关闭状态使用静默循环
      if (activeSource === AudioFrequencySourceKeys.Off) {
        startSilentLoop();
        return;
      }

      // info 系统音频在浏览器环境不可用，降级为静默循环
      if (activeSource === AudioFrequencySourceKeys.SystemAudio) {
        startSilentLoop();
        return;
      }

      // info 麦克风和系统音频+麦克风模式均使用麦克风输入
      try {
        microphoneStream = await createMicrophoneStream();
      } catch {
        // info 麦克风获取失败时降级为静默循环
        startSilentLoop();
        return;
      }

      if (cancelled) {
        microphoneStream.getTracks().forEach((track) => track.stop());
        return;
      }

      // info 创建AudioContext和AnalyserNode
      ctx = new AudioContext();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;

      // info 连接麦克风音频源到分析器
      microphoneSource = ctx.createMediaStreamSource(microphoneStream);
      microphoneSource.connect(analyser);

      // info 频率数据数组
      const data = new Uint8Array(analyser.frequencyBinCount);

      // info 帧循环：读取频率数据并回调
      const loop = () => {
        if (cancelled || !analyser) return;
        analyser.getByteFrequencyData(data);
        onFrameRef.current(data);
        rafId = requestAnimationFrame(loop);
      };

      rafId = requestAnimationFrame(loop);
    };

    void start();

    // info 清理函数：取消动画帧、断开音频节点、关闭AudioContext
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      try {
        microphoneSource?.disconnect();
      } catch {
        // 忽略断开错误
      }
      try {
        analyser?.disconnect();
      } catch {
        // 忽略断开错误
      }
      microphoneStream?.getTracks().forEach((track) => track.stop());
      void ctx?.close();
    };
  }, [activeSource]);
};

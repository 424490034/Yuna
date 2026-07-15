import { useEffect, useRef } from 'react';
import { useAudioSource } from './useAudioSource';
import {
  AudioFrequencySourceKeys,
  type AudioFrequencySource,
} from '../../../consts/audioConsts';

export type { AudioFrequencySourceKeys, AudioFrequencySource };

// info 创建麦克风音频流
const createMicrophoneStream = async () => {
  return navigator.mediaDevices.getUserMedia({ audio: true });
};

// info 创建系统音频流（通过浏览器屏幕共享API getDisplayMedia 捕获系统音频）
const createSystemAudioStream = async () => {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    audio: true,
    video: true,
  });
  // info 仅需音频轨道，获取后立即停止视频轨道
  stream.getVideoTracks().forEach((track) => track.stop());
  return stream;
};

// info hook选项类型
type UseAudioFrequencyLoopOptions = {
  // info 音频来源（覆盖Context中的值）
  source?: AudioFrequencySource;
};

// info 音频频率循环hook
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
    let systemAudioStream: MediaStream | undefined;
    let ctx: AudioContext | undefined;
    let analyser: AnalyserNode | undefined;
    let microphoneSource: MediaStreamAudioSourceNode | undefined;
    let systemAudioSource: MediaStreamAudioSourceNode | undefined;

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

      try {
        // info 系统音频：通过 getDisplayMedia 捕获浏览器系统音频
        if (activeSource === AudioFrequencySourceKeys.SystemAudio) {
          try {
            systemAudioStream = await createSystemAudioStream();
          } catch {
            // info 系统音频获取失败（用户取消共享等），降级为静默循环
            startSilentLoop();
            return;
          }

          if (cancelled) {
            systemAudioStream.getTracks().forEach((track) => track.stop());
            return;
          }

          ctx = new AudioContext();
          analyser = ctx.createAnalyser();
          analyser.fftSize = 2048;
          systemAudioSource = ctx.createMediaStreamSource(systemAudioStream);
          systemAudioSource.connect(analyser);
        }

        // info 麦克风：通过 getUserMedia 获取麦克风输入
        if (activeSource === AudioFrequencySourceKeys.Microphone) {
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

          ctx = new AudioContext();
          analyser = ctx.createAnalyser();
          analyser.fftSize = 2048;
          microphoneSource = ctx.createMediaStreamSource(microphoneStream);
          microphoneSource.connect(analyser);
        }

        // info 系统音频和麦克风：同时使用两个来源
        if (activeSource === AudioFrequencySourceKeys.SystemAudioAndMicrophone) {
          let hasValidStream = false;

          // info 尝试获取系统音频（允许失败）
          try {
            systemAudioStream = await createSystemAudioStream();
            if (!cancelled) {
              hasValidStream = true;
            }
          } catch {
            // info 系统音频获取失败，继续尝试麦克风
          }

          // info 尝试获取麦克风（允许失败）
          try {
            microphoneStream = await createMicrophoneStream();
            if (!cancelled) {
              hasValidStream = true;
            }
          } catch {
            // info 麦克风获取失败，继续使用已有流
          }

          if (cancelled) {
            systemAudioStream?.getTracks().forEach((track) => track.stop());
            microphoneStream?.getTracks().forEach((track) => track.stop());
            return;
          }

          // info 两个来源都失败时降级为静默循环
          if (!hasValidStream) {
            startSilentLoop();
            return;
          }

          ctx = new AudioContext();
          analyser = ctx.createAnalyser();
          analyser.fftSize = 2048;

          if (systemAudioStream) {
            systemAudioSource = ctx.createMediaStreamSource(systemAudioStream);
            systemAudioSource.connect(analyser);
          }
          if (microphoneStream) {
            microphoneSource = ctx.createMediaStreamSource(microphoneStream);
            microphoneSource.connect(analyser);
          }
        }

        // info 确保 analyser 已创建
        if (!analyser) {
          startSilentLoop();
          return;
        }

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
      } catch {
        // info 兜底错误处理，降级为静默循环
        startSilentLoop();
      }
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
        systemAudioSource?.disconnect();
      } catch {
        // 忽略断开错误
      }
      try {
        analyser?.disconnect();
      } catch {
        // 忽略断开错误
      }
      microphoneStream?.getTracks().forEach((track) => track.stop());
      systemAudioStream?.getTracks().forEach((track) => track.stop());
      void ctx?.close();
    };
  }, [activeSource]);
};

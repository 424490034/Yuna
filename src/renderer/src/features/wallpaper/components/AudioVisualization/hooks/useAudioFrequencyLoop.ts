import { useEffect, useRef } from 'react';
import { useAudioSource } from './useAudioSource';
import {
  AudioFrequencySourceKeys,
  AudioFrequencySource,
} from '../types/audioFrequencyConsts';

export type { AudioFrequencySourceKeys, AudioFrequencySource };

const createDesktopStream = async () => {
  const constraints = {
    audio: { mandatory: { chromeMediaSource: 'desktop' } },
    video: { mandatory: { chromeMediaSource: 'desktop' } },
  } as unknown as MediaStreamConstraints;

  return navigator.mediaDevices.getUserMedia(constraints);
};

const createMicrophoneStream = async () => {
  return navigator.mediaDevices.getUserMedia({ audio: true });
};

type UseAudioFrequencyLoopOptions = {
  source?: AudioFrequencySource;
};

export const useAudioFrequencyLoop = (
  onFrame: (voiceHigh: Uint8Array) => void,
  options: UseAudioFrequencyLoopOptions = {},
) => {
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  // info 音频来源优先使用外部传入 其次从Context获取 最后使用默认值
  const contextSource = useAudioSource();
  const activeSource = options.source ?? contextSource;

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let desktopStream: MediaStream | undefined;
    let microphoneStream: MediaStream | undefined;
    let ctx: AudioContext | undefined;
    let analyser: AnalyserNode | undefined;
    let desktopSource: MediaStreamAudioSourceNode | undefined;
    let microphoneSource: MediaStreamAudioSourceNode | undefined;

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

    const start = async () => {
      if (activeSource === AudioFrequencySourceKeys.Off) {
        startSilentLoop();
        return;
      }

      if (activeSource === AudioFrequencySourceKeys.Microphone) {
        try {
          microphoneStream = await createMicrophoneStream();
        } catch {
          startSilentLoop();
          return;
        }
        if (cancelled) {
          microphoneStream.getTracks().forEach((t) => t.stop());
          return;
        }
      } else {
        try {
          desktopStream = await createDesktopStream();
        } catch {
          startSilentLoop();
          return;
        }
        if (cancelled) {
          desktopStream.getTracks().forEach((t) => t.stop());
          return;
        }
      }

      if (activeSource === AudioFrequencySourceKeys.SystemAudioAndMicrophone) {
        try {
          microphoneStream = await createMicrophoneStream();
        } catch {
          microphoneStream = undefined;
        }
      }

      ctx = new AudioContext();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      if (desktopStream) {
        desktopSource = ctx.createMediaStreamSource(desktopStream);
        desktopSource.connect(analyser);
      }
      if (microphoneStream) {
        microphoneSource = ctx.createMediaStreamSource(microphoneStream);
        microphoneSource.connect(analyser);
      }

      const data = new Uint8Array(analyser.frequencyBinCount);

      const loop = () => {
        if (cancelled || !analyser) return;
        analyser.getByteFrequencyData(data);
        onFrameRef.current(data);
        rafId = requestAnimationFrame(loop);
      };

      rafId = requestAnimationFrame(loop);
    };

    start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      try {
        desktopSource?.disconnect();
      } catch {
        void 0;
      }
      try {
        microphoneSource?.disconnect();
      } catch {
        void 0;
      }
      try {
        analyser?.disconnect();
      } catch {
        void 0;
      }
      desktopStream?.getTracks().forEach((t) => t.stop());
      microphoneStream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
    };
  }, [activeSource]);
};

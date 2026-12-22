/**
 * 自动朗读：语音设置开启后，模型回复完成即朗读（各段 WAV 顺序播放）。
 */
import { useCallback, useEffect, useRef } from 'react';
import { localLlmApi } from '../apis/localLlmApi';

// 返回朗读函数
export function useVoiceAutoRead(): (text: string) => void {
  // 是否自动朗读
  const enabledRef = useRef(false);
  // 当前播放的音频
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // 打开时读取语音设置
  useEffect(() => {
    void localLlmApi
      .voiceSettingsGet()
      .then((settings) => {
        enabledRef.current = settings.autoRead;
      })
      .catch(() => undefined);
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  // 朗读一段文本
  return useCallback((text: string) => {
    if (!enabledRef.current || !text.trim()) return;
    void (async () => {
      try {
        const result = await localLlmApi.voiceSpeak(`auto-${Date.now()}`, text);
        if (!result.ok) return;
        // 逐段播放
        const play = (index: number): void => {
          const part = result.parts[index];
          if (!part) return;
          const audio = new Audio(`data:audio/wav;base64,${part.wavBase64}`);
          audioRef.current = audio;
          audio.onended = () => play(index + 1);
          void audio.play().catch(() => undefined);
        };
        audioRef.current?.pause();
        play(0);
      } catch {
        // 朗读失败不影响对话
      }
    })();
  }, []);
}

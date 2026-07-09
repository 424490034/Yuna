import { createContext, useContext, type ReactNode } from 'react';
import {
  AudioFrequencySourceKeys,
  type AudioFrequencySource,
} from '../../../consts/audioConsts';

// info 音频来源Context（浏览器环境默认仅支持麦克风）
const AudioSourceContext = createContext<AudioFrequencySource>(
  AudioFrequencySourceKeys.Microphone,
);

// info 音频来源Provider属性类型
type AudioSourceProviderProps = {
  // info 子组件
  children: ReactNode;
  // info 音频来源
  source: AudioFrequencySource;
};

// info 音频来源Provider
export const AudioSourceProvider = ({
  children,
  source,
}: AudioSourceProviderProps) => {
  return (
    <AudioSourceContext.Provider value={source}>
      {children}
    </AudioSourceContext.Provider>
  );
};

// info 获取音频来源
export const useAudioSource = () => useContext(AudioSourceContext);

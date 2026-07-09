import { createContext, useContext, ReactNode } from 'react';
import {
  AudioFrequencySourceKeys,
  AudioFrequencySource,
} from '../types/audioFrequencyConsts';

// info 音频来源Context
const AudioSourceContext = createContext<AudioFrequencySource>(
  AudioFrequencySourceKeys.SystemAudioAndMicrophone,
);

// info 音频来源Provider
export const AudioSourceProvider = ({
  children,
  source,
}: {
  children: ReactNode;
  source: AudioFrequencySource;
}) => {
  return (
    <AudioSourceContext.Provider value={source}>
      {children}
    </AudioSourceContext.Provider>
  );
};

// info 获取音频来源
export const useAudioSource = () => useContext(AudioSourceContext);

// info 音频来源常量
export const AudioFrequencySourceKeys = {
  SystemAudio: 'system-audio',
  SystemAudioAndMicrophone: 'system-audio-and-microphone',
  Microphone: 'microphone',
  Off: 'off',
} as const;

// info 音频来源类型
export type AudioFrequencySource =
  (typeof AudioFrequencySourceKeys)[keyof typeof AudioFrequencySourceKeys];

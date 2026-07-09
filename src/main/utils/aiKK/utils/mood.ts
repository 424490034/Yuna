const MOOD_MAP: Record<string, string> = {
  happy: 'happy',
  sad: 'sad',
  angry: 'angry',
  surprised: 'surprised',
  fearful: 'fearful',
  disgusted: 'angry',
  thinking: 'thinking',
  calm: 'calm',
};

const MOOD_DURATION_MAP: Record<string, number> = {
  thinking: 8000,
  sad: 7000,
  fearful: 6000,
  angry: 5000,
  surprised: 4000,
  happy: 5000,
  calm: 5000,
};

/** 转换情绪为 mood */
export const emotionToAIKKMood = (emotion: string): string => {
  return MOOD_MAP[emotion] ?? 'happy';
};

/** 获取 mood 持续时间 */
export const getAIKKMoodDuration = (emotion: string): number => {
  return MOOD_DURATION_MAP[emotion] ?? 5000;
};

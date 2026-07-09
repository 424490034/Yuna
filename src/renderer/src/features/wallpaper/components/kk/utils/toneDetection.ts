import type { ToneType, MoodType } from '../types/types';

export type { ToneType };

/** 语气正则匹配模式 */
const TONE_PATTERNS: Record<ToneType, RegExp> = {
  cheerful: /哈哈|嘻嘻|😄|😆|笑|开心|太好了|棒|厉害|不错|好耶/,
  shy: /害羞|脸红|嘿嘿|😳|😊|人家/,
  annoyed: /生气|可恶|气死|哼|😠|😤|讨厌/,
  sad: /难过|伤心|唉|😢|😭|呜呜|抱歉|对不起/,
  curious: /好奇|为什么|怎么|吗？|呢？|🤔|想想/,
  encourage: /加油|冲|💪|努力|一定可以|相信/,
  tired: /困|累|😴|哈欠|想睡|好困/,
  surprised: /惊|天哪|什么|😱|😮|不会吧|哇/,
  calm: /嗯|好的|了解|明白|知道了|收到/,
  neutral: /^$/,
};

/** 检测文本语气 */
export const detectTone = (text: string): ToneType => {
  if (!text) {
    return 'neutral';
  }

  for (const [tone, pattern] of Object.entries(TONE_PATTERNS)) {
    if (tone !== 'neutral' && pattern.test(text)) {
      return tone as ToneType;
    }
  }

  return 'neutral';
};

/** 语气显示名称 */
export const TONE_NAMES: Record<ToneType, string> = {
  neutral: '中性',
  cheerful: '开心',
  shy: '害羞',
  annoyed: '生气',
  sad: '伤心',
  curious: '好奇',
  encourage: '鼓励',
  tired: '疲惫',
  surprised: '惊讶',
  calm: '平静',
};

/** 获取语气显示名称 */
export const getToneName = (tone: ToneType): string => {
  return TONE_NAMES[tone];
};

/** emotion 字段到 MoodType 的映射 */
export const emotionToMoodMap: Record<string, MoodType> = {
  happy: 'happy',
  surprised: 'surprised',
  sad: 'sad',
  fearful: 'fearful',
  angry: 'angry',
  thinking: 'thinking',
  calm: 'calm',
  disgusted: 'angry',
  excited: 'excited',
  love: 'love',
  focused: 'focused',
};

/** 将后端 emotion 映射为 MoodType */
export const emotionToMood = (emotion: string): MoodType =>
  emotionToMoodMap[emotion] || 'idle';

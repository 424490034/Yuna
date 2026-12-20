import { truncateWithoutSplittingSurrogatePair } from '@deepseek-ai/dsh-output-retention';

export function truncateText(params: {
  text: string;
  maxChars: number;
}): {
  text: string;
  truncated: boolean;
  originalLength: number;
  keptLength: number;
} {
  const text = params.text ?? '';
  const maxChars = Number.isFinite(params.maxChars) ? params.maxChars : 0;

  const originalLength = text.length;
  if (maxChars <= 0 || originalLength <= maxChars) {
    return {
      text,
      truncated: false,
      originalLength,
      keptLength: originalLength,
    };
  }

  /** 不劈开 UTF-16 代理对的安全前缀 */
  const capped = truncateWithoutSplittingSurrogatePair(text, Math.max(0, Math.floor(maxChars)));
  return {
    text: capped,
    truncated: true,
    originalLength,
    keptLength: capped.length,
  };
}


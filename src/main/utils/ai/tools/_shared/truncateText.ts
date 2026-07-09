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

  return {
    text: text.slice(0, Math.max(0, Math.floor(maxChars))),
    truncated: true,
    originalLength,
    keptLength: Math.max(0, Math.floor(maxChars)),
  };
}


export interface AIKKExtractedMessage {
  /** 回复内容 */
  reply: string;
  /** 情绪 */
  emotion: string | null;
}

/** 提取 AI 回复内容 */
export const extractAIKKReplyContent = (result: unknown): string => {
  if (typeof result === 'string') {
    return result;
  }
  if (Array.isArray(result)) {
    return result
      .map((item) => extractAIKKReplyContent(item))
      .filter(Boolean)
      .join('\n')
      .trim();
  }
  if (!result || typeof result !== 'object') {
    return '';
  }

  const obj = result as Record<string, unknown>;
  const fields = ['content', 'text', 'message', 'reply', 'output_text', 'parts'];
  for (const field of fields) {
    const value = obj[field];
    if (typeof value === 'string') {
      return value;
    }
    if (value && typeof value === 'object') {
      const content = extractAIKKReplyContent(value);
      if (content) {
        return content;
      }
    }
  }

  if (obj.response && typeof obj.response === 'object') {
    return extractAIKKReplyContent(obj.response);
  }

  if (Array.isArray(obj.choices)) {
    for (const choice of obj.choices) {
      if (!choice || typeof choice !== 'object') {
        continue;
      }
      const choiceObj = choice as Record<string, unknown>;
      const message = choiceObj.message;
      if (message && typeof message === 'object') {
        const content = extractAIKKReplyContent(message);
        if (content) {
          return content;
        }
      }
      if (typeof choiceObj.text === 'string') {
        return choiceObj.text;
      }
    }
  }

  return '';
};

/** 提取 AI 回复情绪 */
export const extractAIKKReplyEmotion = (result: unknown): string | null => {
  if (!result || typeof result !== 'object') {
    return null;
  }

  const obj = result as Record<string, unknown>;
  if (typeof obj.emotion === 'string') {
    return obj.emotion;
  }
  if (typeof obj.mood === 'string') {
    return obj.mood;
  }
  if (obj.response && typeof obj.response === 'object') {
    return extractAIKKReplyEmotion(obj.response);
  }

  return null;
};

/** 提取 AI 消息 */
export const extractAIKKMessage = (result: unknown): AIKKExtractedMessage => {
  return {
    reply: extractAIKKReplyContent(result),
    emotion: extractAIKKReplyEmotion(result),
  };
};

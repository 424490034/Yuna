// 消息 parts 提取工具函数 — 从 YuanMessagePart 数组中提取各类内容
// info 格式化逻辑已迁至 formatToolContent.ts（提取与格式化职责分离）
import type {
  YuanMessagePart,
  ToolCallPart,
  ToolResultPart,
  TextPart,
} from '../../types/parts';
import { isToolCallPart, isToolResultPart } from '../../types/parts';

/** 从 parts 中提取工具调用和工具结果 */
export const extractToolParts = (
  parts: YuanMessagePart[],
): (ToolCallPart | ToolResultPart)[] => {
  return parts.filter(
    (p): p is ToolCallPart | ToolResultPart =>
      isToolCallPart(p) || isToolResultPart(p),
  );
};

/** 提取文本内容 — 过滤空白 part 避免多余空行，回退到 fallback 字段 */
export const extractTextContent = (
  parts: YuanMessagePart[],
  fallback: string,
): string => {
  const textParts = parts.filter(
    (p): p is TextPart => p.type === 'text' && p.text.trim().length > 0,
  );
  if (textParts.length > 0) {
    return textParts.map((p) => p.text).join('\n\n');
  }
  return fallback;
};

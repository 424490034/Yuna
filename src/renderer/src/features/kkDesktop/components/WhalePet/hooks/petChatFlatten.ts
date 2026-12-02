/**
 * petChatFlatten — 桌宠助手内容扁平化（结构化 JSON 包络不外泄，纯文本原样返回）。
 *
 * 落库助手消息可能是 `_asyncAssistant` JSON 包络、{content} 包裹或数组节点，
 * 气泡只消费可读正文，工具轨迹与协议字段不进入展示。
 * 解析逻辑在本模块内以纯函数实现：桌宠窗只需「取文本块」这一最小能力，
 * 不引入对话面板组件依赖，保持渲染层独立可测。
 */

/** 结构化包络的 parts 元素（仅文本块参与展示） */
interface StructuredTextPart {
  /** 块类型 */
  type: 'text';
  /** 正文 */
  text: string;
}

/** 判断字符串是否为结构化助手包络 */
const isStructuredAssistantMessage = (raw: string): boolean => {
  const trimmed = raw.trimStart();
  return trimmed.startsWith('{') && trimmed.includes('"_asyncAssistant":1');
};

/** 解析结构化包络，返回文本块数组（结构非法返回 null） */
const parseTextParts = (raw: string): StructuredTextPart[] | null => {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const envelope = parsed as Record<string, unknown>;
    if (envelope._asyncAssistant !== 1 || !Array.isArray(envelope.parts)) {
      return null;
    }
    /** 文本块收集 */
    const texts: StructuredTextPart[] = [];
    for (const part of envelope.parts as unknown[]) {
      if (!part || typeof part !== 'object' || Array.isArray(part)) {
        return null;
      }
      const block = part as Record<string, unknown>;
      if (block.type === 'text' && typeof block.text === 'string') {
        texts.push({ type: 'text', text: block.text });
      }
    }
    return texts;
  } catch {
    return null;
  }
};

/** 包络闭合样式的候选截断点（从尾部向头部回扫） */
const STRUCTURED_CLOSE_PATTERN = /"\}?\]?\}|\]\}/g;

/** 修复性解析：历史数据可能存在「合法包络 + 尾部裸文本」，取最长可解析前缀恢复 */
const parseTextPartsRepaired = (raw: string): StructuredTextPart[] | null => {
  if (!isStructuredAssistantMessage(raw)) {
    return null;
  }
  const strict = parseTextParts(raw);
  if (strict) {
    return strict;
  }
  STRUCTURED_CLOSE_PATTERN.lastIndex = 0;
  const cuts: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = STRUCTURED_CLOSE_PATTERN.exec(raw)) !== null) {
    cuts.push(match.index + match[0].length);
  }
  for (let i = cuts.length - 1; i >= 0; i -= 1) {
    const cut = cuts[i];
    if (cut < raw.length) {
      const parsed = parseTextParts(raw.slice(0, cut));
      if (parsed) {
        return parsed;
      }
    }
  }
  return null;
};

/** 折叠多余空行（段内换行保留，首尾空白裁掉） */
const normalizeFlattenedText = (text: string): string =>
  text.replace(/\n[ \t]+\n/g, '\n\n').trim();

/** 递归展平任意内容节点（string / 文本块 / content 包裹 / 数组 / 结构化包络） */
const flattenContentNode = (value: unknown, depth: number): string => {
  if (depth > 8 || value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    /** 文本原文 */
    const content = value.trim();
    if (!content) {
      return '';
    }
    // info 结构化包络（_asyncAssistant）逐块展平，工具块不产出正文
    if (isStructuredAssistantMessage(content)) {
      const parts = parseTextParts(content) ?? parseTextPartsRepaired(content);
      return parts ? parts.map((part) => part.text).join('') : '';
    }
    return content;
  }
  if (Array.isArray(value)) {
    return value.map((item) => flattenContentNode(item, depth + 1)).join('');
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    // info 文本块 {type:'text', text}
    if (typeof record.text === 'string') {
      return record.text;
    }
    // info 结构化包络或 {content} 包裹形态
    if (record.parts !== undefined) {
      return flattenContentNode(record.parts, depth + 1);
    }
    if (record.content !== undefined) {
      return flattenContentNode(record.content, depth + 1);
    }
  }
  return '';
};

/** 助手内容扁平化为可读纯文本（结构化 JSON 包络不外泄，纯文本原样返回） */
export const flattenAssistantContent = (raw: unknown): string =>
  normalizeFlattenedText(flattenContentNode(raw, 0));

// info 错误分类映射函数 - 根据 ErrorPart 的 code 和 message 推断错误分类
import type { ErrorPart } from '../../../types/parts';
import type { ErrorCategory, ErrorCategoryInfo } from './ErrorBlock.types';

/** 分类默认信息表 - 每个分类的标签/图标/默认可重试性 */
const CATEGORY_DEFAULTS: Record<ErrorCategory, Omit<ErrorCategoryInfo, 'category'>> = {
  /** 网络错误 - 可重试 */
  network: { label: '网络错误', icon: 'wifi', retryable: true },
  /** 超时错误 - 可重试 */
  timeout: { label: '请求超时', icon: 'clock', retryable: true },
  /** 模型不可用 - 默认不可重试 */
  model: { label: '模型不可用', icon: 'robot', retryable: false },
  /** 配额超限 - 可重试 */
  quota: { label: '配额超限', icon: 'stop', retryable: true },
  /** 内容审核 - 默认不可重试 */
  moderation: { label: '内容审核', icon: 'safety', retryable: false },
  /** 流式中断 - 默认不可重试 */
  interrupt: { label: '流式中断', icon: 'pause', retryable: false },
  /** 未知错误 - 默认不可重试 */
  unknown: { label: '未知错误', icon: 'warning', retryable: false },
};

/** 分类匹配规则表 - 按优先级排序，逐个匹配 code/message 关键词 */
const CATEGORY_RULES: { category: ErrorCategory; codePatterns: string[]; messagePatterns: string[] }[] = [
  {
    category: 'network',
    codePatterns: ['NETWORK', 'ECONNREFUSED', 'ENOTFOUND'],
    messagePatterns: ['网络', 'network', 'connection'],
  },
  {
    category: 'timeout',
    codePatterns: ['TIMEOUT', 'ETIMEDOUT'],
    messagePatterns: ['超时', 'timeout'],
  },
  {
    category: 'model',
    codePatterns: ['MODEL', 'NOT_FOUND'],
    messagePatterns: ['模型', 'model', 'not found'],
  },
  {
    category: 'quota',
    codePatterns: ['QUOTA', 'RATE_LIMIT', '429'],
    messagePatterns: ['配额', 'quota', 'rate limit', '频率'],
  },
  {
    category: 'moderation',
    codePatterns: ['MODERATION', 'CONTENT_FILTER'],
    messagePatterns: ['审核', 'moderation', 'content filter'],
  },
  {
    category: 'interrupt',
    codePatterns: ['INTERRUPT', 'ABORT', 'CANCEL'],
    messagePatterns: ['中断', 'interrupt', 'abort', 'cancel'],
  },
];

/** 将文本转为大写用于不区分大小写匹配 */
function toUpper(value: string | undefined): string {
  return (value ?? '').toUpperCase();
}

/** 错误分类映射函数 - 根据 ErrorPart 的 code 和 message 推断错误分类 */
export function classifyError(part: ErrorPart): ErrorCategoryInfo {
  // info 获取大写的 code 和 message 用于匹配（payload 位于 data 中）
  const upperCode = toUpper(part.data.code);
  const upperMessage = toUpper(part.data.message);

  // info 遍历规则表，找到第一个匹配的分类
  let matchedCategory: ErrorCategory = 'unknown';
  for (const rule of CATEGORY_RULES) {
    const codeMatch = rule.codePatterns.some((p) => upperCode.includes(p.toUpperCase()));
    const messageMatch = rule.messagePatterns.some((p) => upperMessage.includes(p.toUpperCase()));
    if (codeMatch || messageMatch) {
      matchedCategory = rule.category;
      break;
    }
  }

  // info 获取分类默认信息
  const defaults = CATEGORY_DEFAULTS[matchedCategory];

  // info 如果 part.data.retryable 显式设置（true 或 false），使用该值；否则使用分类默认值
  const retryable = part.data.retryable !== undefined ? part.data.retryable : defaults.retryable;

  return {
    category: matchedCategory,
    label: defaults.label,
    icon: defaults.icon,
    retryable,
  };
}

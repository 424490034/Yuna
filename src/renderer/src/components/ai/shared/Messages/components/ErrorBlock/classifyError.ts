// info 错误分类映射函数 - 根据 ErrorPart 的 code、message、statusCode 推断错误分类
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
  /** 认证错误 - 不可重试 */
  auth: { label: '认证失败', icon: 'warning', retryable: false },
  /** 服务端错误 - 可重试 */
  server: { label: '服务异常', icon: 'warning', retryable: true },
  /** 未知错误 - 默认不可重试 */
  unknown: { label: '未知错误', icon: 'warning', retryable: false },
};

/** 分类匹配规则表 - 按优先级排序，逐个匹配 code/message 关键词 */
const CATEGORY_RULES: { category: ErrorCategory; codePatterns: string[]; messagePatterns: string[] }[] = [
  {
    category: 'network',
    codePatterns: ['NETWORK', 'ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'AIRUNTIME_NETWORK_ERROR'],
    messagePatterns: ['网络', 'network', 'connection', 'fetch failed'],
  },
  {
    category: 'timeout',
    codePatterns: ['TIMEOUT', 'ETIMEDOUT', 'STREAM_IDLE_TIMEOUT'],
    messagePatterns: ['超时', 'timeout'],
  },
  {
    category: 'auth',
    codePatterns: ['AUTH', 'UNAUTHORIZED', 'AIRUNTIME_UNAUTHORIZED', '401', '403'],
    messagePatterns: ['认证', 'auth', 'unauthorized', 'api key', 'api_key'],
  },
  {
    category: 'model',
    codePatterns: ['MODEL', 'NOT_FOUND', 'MODEL_NOT_FOUND'],
    messagePatterns: ['模型', 'model', 'not found'],
  },
  {
    category: 'quota',
    codePatterns: ['QUOTA', 'RATE_LIMIT', '429', 'AIRUNTIME_RATE_LIMITED'],
    messagePatterns: ['配额', 'quota', 'rate limit', '频率', 'too many requests'],
  },
  {
    category: 'moderation',
    codePatterns: ['MODERATION', 'CONTENT_FILTER', 'CONTENT'],
    messagePatterns: ['审核', 'moderation', 'content filter'],
  },
  {
    category: 'server',
    codePatterns: ['SERVER_ERROR', 'AIRUNTIME_SERVER_ERROR', '500', '502', '503', '504'],
    messagePatterns: ['服务异常', 'server error', 'overloaded', 'unavailable'],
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

/** 根据 HTTP 状态码快速分类（优先级高于文本匹配） */
function classifyByStatusCode(statusCode: number | undefined): ErrorCategory | null {
  if (statusCode === undefined) return null;
  if (statusCode === 401 || statusCode === 403) return 'auth';
  if (statusCode === 404) return 'model';
  if (statusCode === 429) return 'quota';
  if (statusCode >= 500 && statusCode < 600) return 'server';
  return null;
}

/** 错误分类映射函数 - 根据 ErrorPart 的 code、message、statusCode 推断错误分类 */
export function classifyError(part: ErrorPart): ErrorCategoryInfo {
  // info 获取大写的 code 和 message 用于匹配（payload 位于 data 中）
  const upperCode = toUpper(part.data.code);
  const upperMessage = toUpper(part.data.message);

  // info 优先使用 HTTP 状态码分类（结构化，准确率最高）
  let matchedCategory: ErrorCategory = classifyByStatusCode(part.data.statusCode) ?? 'unknown';

  // info 状态码未命中时，遍历规则表做文本匹配
  if (matchedCategory === 'unknown') {
    for (const rule of CATEGORY_RULES) {
      const codeMatch = rule.codePatterns.some((p) => upperCode.includes(p.toUpperCase()));
      const messageMatch = rule.messagePatterns.some((p) => upperMessage.includes(p.toUpperCase()));
      if (codeMatch || messageMatch) {
        matchedCategory = rule.category;
        break;
      }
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

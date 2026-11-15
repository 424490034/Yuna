/**
 * aria2 任务错误分类
 * 结合退出码、HTTP 状态码与常见错误文案输出可操作建议。
 */
import {
  ARIA2_CODE_CATEGORY,
  ARIA2_CODE_RETRYABLE,
  CATEGORY_TEMPLATES,
  CERTIFICATE_PATTERN,
  CERTIFICATE_SUGGESTION,
  DISK_PATTERN,
  HTTP_STATUS_PATTERNS,
  MESSAGE_RULES,
  type HttpStatusClassification,
  type MessageRule,
} from './templates';
import { sanitizeErrorDetail } from './sanitize';
import type {
  Aria2TaskErrorCategory,
  Aria2TaskErrorDiagnosis,
  Aria2TaskErrorInput,
} from './types';

/**
 * 解析 aria2 退出码
 * @param value 原始退出码
 * @returns 非负整数退出码，无法解析时返回 null
 */
const parseErrorCode = (
  value: string | number | null | undefined,
): number | null => {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
};

/**
 * 从错误文案中提取 HTTP 状态码
 * @param message 错误文案
 * @returns HTTP 状态码，未命中时返回 null
 */
export const extractHttpStatus = (message: string): number | null => {
  for (const pattern of HTTP_STATUS_PATTERNS) {
    const match = pattern.exec(message);
    if (!match) {
      continue;
    }
    const status = Number(match[1]);
    if (status >= 100 && status <= 599) {
      return status;
    }
  }
  return null;
};

/**
 * 按 HTTP 状态码判定分类与重试策略
 * @param status HTTP 状态码
 * @returns 分类结果，非错误状态码返回 null
 */
const classifyHttpStatus = (
  status: number,
): HttpStatusClassification | null => {
  if (status === 401 || status === 403) {
    return { category: 'auth', retryable: false };
  }
  if (status === 404 || status === 410) {
    return { category: 'not-found', retryable: false };
  }
  if (status === 408) {
    return { category: 'timeout', retryable: true };
  }
  if (status === 425 || status === 429) {
    return { category: 'http', retryable: true };
  }
  if (status >= 500 && status <= 599) {
    return { category: 'http', retryable: true };
  }
  if (status >= 400 && status <= 499) {
    return { category: 'http', retryable: false };
  }
  if (status >= 300 && status <= 399) {
    return { category: 'http', retryable: false };
  }
  return null;
};

/**
 * 匹配常见错误文案
 * @param message 错误文案
 * @returns 命中的规则，未命中时返回 null
 */
const matchMessageRule = (message: string): MessageRule | null => {
  for (const rule of MESSAGE_RULES) {
    if (rule.pattern.test(message)) {
      return rule;
    }
  }
  return null;
};

/** 构造诊断结果的参数 */
interface BuildDiagnosisParams {
  /** 错误分类 */
  category: Aria2TaskErrorCategory;
  /** 脱敏后的技术详情 */
  technicalDetail: string;
  /** HTTP 状态码 */
  httpStatus: number | null;
  /** aria2 退出码 */
  aria2ErrorCode: number | null;
  /** 重试策略覆盖 */
  retryable?: boolean;
  /** 修复建议覆盖 */
  suggestion?: string;
}

/**
 * 按分类模板构造诊断结果
 * @param params 构造参数
 * @returns 诊断结果
 */
const buildDiagnosis = (
  params: BuildDiagnosisParams,
): Aria2TaskErrorDiagnosis => {
  const template = CATEGORY_TEMPLATES[params.category];
  return {
    category: params.category,
    retryable: params.retryable ?? template.retryable,
    title: template.title,
    reason: template.reason,
    suggestion: params.suggestion ?? template.suggestion,
    technicalDetail: params.technicalDetail,
    httpStatus: params.httpStatus,
    aria2ErrorCode: params.aria2ErrorCode,
  };
};

/**
 * 分类 aria2 任务错误
 * @param input 退出码与错误文案
 * @returns 可展示的错误诊断
 */
export const classifyAria2TaskError = (
  input: Aria2TaskErrorInput,
): Aria2TaskErrorDiagnosis => {
  const message = typeof input.errorMessage === 'string' ? input.errorMessage : '';
  const technicalDetail = sanitizeErrorDetail(message);
  const aria2ErrorCode = parseErrorCode(input.errorCode);
  const httpStatus = extractHttpStatus(message);

  // 退出码 7 表示程序退出时仍有未完成任务，手动重试可继续
  if (aria2ErrorCode === 7) {
    return buildDiagnosis({
      category: 'cancelled',
      technicalDetail,
      httpStatus,
      aria2ErrorCode,
      retryable: true,
    });
  }

  // HTTP 状态码比 aria2 退出码更具体，优先采用
  if (httpStatus !== null) {
    const classification = classifyHttpStatus(httpStatus);
    if (classification) {
      return buildDiagnosis({
        category: classification.category,
        technicalDetail,
        httpStatus,
        aria2ErrorCode,
        retryable: classification.retryable,
      });
    }
  }

  // 磁盘耗尽文案优先于通用文件错误码，避免误判为资源异常
  if (DISK_PATTERN.test(message)) {
    return buildDiagnosis({
      category: 'disk',
      technicalDetail,
      httpStatus,
      aria2ErrorCode,
    });
  }

  // 已知 aria2 退出码直接映射分类
  if (aria2ErrorCode !== null && aria2ErrorCode > 0) {
    const category = ARIA2_CODE_CATEGORY[aria2ErrorCode];
    if (category) {
      return buildDiagnosis({
        category,
        technicalDetail,
        httpStatus,
        aria2ErrorCode,
        retryable: ARIA2_CODE_RETRYABLE[aria2ErrorCode],
      });
    }
  }

  // 常见错误文案兜底
  const matched = matchMessageRule(message);
  if (matched) {
    const isCertificateError =
      matched.category === 'network' && CERTIFICATE_PATTERN.test(message);
    return buildDiagnosis({
      category: matched.category,
      technicalDetail,
      httpStatus,
      aria2ErrorCode,
      retryable: isCertificateError ? false : undefined,
      suggestion: isCertificateError ? CERTIFICATE_SUGGESTION : undefined,
    });
  }

  return buildDiagnosis({
    category: 'unknown',
    technicalDetail,
    httpStatus,
    aria2ErrorCode,
  });
};

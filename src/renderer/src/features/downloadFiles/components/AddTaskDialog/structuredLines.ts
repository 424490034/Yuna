import { analyzeDownloadInput } from '../../../../../../shared/lib/download-source-input';
import type { SourceReason } from '../../../../../../shared/schemas/download-source';
import { SOURCE_REASON_MESSAGES } from './sourceMessages';

/** 结构化行校验错误码 */
export type StructuredLineErrorCode =
  | 'header-required'
  | 'header-format'
  | 'url-invalid';

/** 结构化行校验结果 */
export interface StructuredLineValidation {
  /** 错误码 */
  code: StructuredLineErrorCode;
  /** 具体原因 */
  message?: string;
}

/** HTTP 请求头名称合法字符 */
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * 拆分结构化行文本
 * @param value 原始文本
 * @returns 行数组
 */
export const splitStructuredLines = (value?: string): string[] => {
  if (!value) {
    return [];
  }
  const lines = value.split(/\r?\n/);
  while (lines.length > 0 && !lines[lines.length - 1].trim()) {
    lines.pop();
  }
  return lines;
};

/**
 * 合并结构化行文本
 * @param lines 行数组
 * @returns 原始文本
 */
export const joinStructuredLines = (lines: string[]): string =>
  lines.join('\n');

/**
 * 校验自定义请求头行
 * @param line 行文本
 * @returns 校验结果
 */
export const validateHeaderLine = (
  line: string,
): StructuredLineValidation | null => {
  const trimmed = line.trim();
  if (!trimmed) {
    return { code: 'header-required' };
  }
  const separator = trimmed.indexOf(':');
  if (separator <= 0) {
    return { code: 'header-format' };
  }
  const name = trimmed.slice(0, separator).trim();
  if (!HEADER_NAME_PATTERN.test(name)) {
    return { code: 'header-format' };
  }
  return null;
};

/**
 * 校验附加链接行，复用下载源解析结果
 * @param line 行文本
 * @returns 校验结果
 */
export const validateUrlLine = (
  line: string,
): StructuredLineValidation | null => {
  const trimmed = line.trim();
  if (!trimmed) {
    return { code: 'url-invalid' };
  }
  const [analyzed] = analyzeDownloadInput(trimmed);
  if (analyzed?.valid) {
    return null;
  }
  const reason =
    analyzed && analyzed.analysis.status !== 'accepted'
      ? analyzed.analysis.diagnostic.reason
      : 'unsupportedInput';
  return {
    code: 'url-invalid',
    message: SOURCE_REASON_MESSAGES[reason as SourceReason],
  };
};

/**
 * 批量校验结构化行
 * @param lines 行数组
 * @param validate 单行校验器
 * @returns 行号到校验结果的映射
 */
export const validateStructuredLines = (
  lines: string[],
  validate: (line: string) => StructuredLineValidation | null,
): Map<number, StructuredLineValidation> => {
  const errors = new Map<number, StructuredLineValidation>();
  lines.forEach((line, index) => {
    const result = validate(line);
    if (result) {
      errors.set(index, result);
    }
  });
  return errors;
};

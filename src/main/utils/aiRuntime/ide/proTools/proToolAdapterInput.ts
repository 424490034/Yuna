/**
 * proToolAdapterInput — 专业工具适配器输入校验
 *
 * 负责参数、工作目录与环境变量的归一化与注入拒绝，
 * 保证后续运行器只接收到安全字符串。
 */

import path from 'node:path';

/** 最大参数数量 */
const PRO_TOOL_ADAPTER_MAX_ARGS = 128;

/** 单个参数最大长度 */
const PRO_TOOL_ADAPTER_MAX_ARG_LENGTH = 32_768;

/** 环境变量名格式 */
const PRO_TOOL_ADAPTER_ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** 禁止注入的环境变量 */
const PRO_TOOL_ADAPTER_FORBIDDEN_ENV = new Set([
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'DYLD_INSERT_LIBRARIES',
  'BASH_ENV',
  'ENV',
]);

/** Shell 元字符 */
const PRO_TOOL_ADAPTER_UNSAFE_TEXT = /[;|&`<>]|\$\(/;

/** 请求校验错误 */
export class ProToolAdapterValidationError extends Error {
  /** 创建校验错误 */
  constructor(message: string) {
    super(message);
    this.name = 'ProToolAdapterValidationError';
  }
}

/** 判断文本是否含控制字符 */
export function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

/** 归一化参数数组 */
export function normalizeArgs(raw: readonly string[] | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new ProToolAdapterValidationError('参数必须是字符串数组');
  }
  if (raw.length > PRO_TOOL_ADAPTER_MAX_ARGS) {
    throw new ProToolAdapterValidationError(
      `参数数量超过上限（${raw.length} > ${PRO_TOOL_ADAPTER_MAX_ARGS}）`,
    );
  }
  return raw.map((item) => {
    if (typeof item !== 'string') {
      throw new ProToolAdapterValidationError('参数必须是字符串');
    }
    if (item.length > PRO_TOOL_ADAPTER_MAX_ARG_LENGTH) {
      throw new ProToolAdapterValidationError('单个参数长度超过上限');
    }
    if (hasControlCharacter(item) || PRO_TOOL_ADAPTER_UNSAFE_TEXT.test(item)) {
      throw new ProToolAdapterValidationError(`参数包含非法字符：${item}`);
    }
    return item;
  });
}

/** 归一化工作目录 */
export function normalizeCwd(raw: string | undefined): string | null {
  if (raw === undefined) {
    return null;
  }
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new ProToolAdapterValidationError('工作目录必须是非空字符串');
  }
  if (hasControlCharacter(raw) || PRO_TOOL_ADAPTER_UNSAFE_TEXT.test(raw)) {
    throw new ProToolAdapterValidationError(`工作目录包含非法字符：${raw}`);
  }
  return path.resolve(raw);
}

/** 合并并归一化环境变量 */
export function normalizeEnv(
  base: Readonly<Record<string, string | undefined>>,
  overrides: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(base)) {
    if (typeof value === 'string') {
      output[key] = value;
    }
  }
  if (overrides === undefined) {
    return output;
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!PRO_TOOL_ADAPTER_ENV_KEY.test(key)) {
      throw new ProToolAdapterValidationError(`环境变量名不合法：${key}`);
    }
    if (PRO_TOOL_ADAPTER_FORBIDDEN_ENV.has(key.toUpperCase())) {
      throw new ProToolAdapterValidationError(`环境变量被禁止：${key}`);
    }
    if (typeof value !== 'string' || value.includes('\0')) {
      throw new ProToolAdapterValidationError(`环境变量值不合法：${key}`);
    }
    output[key] = value;
  }
  return output;
}

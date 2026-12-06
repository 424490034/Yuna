/**
 * 令牌分隔形状与键值对形状的调用体解析（kimi 复用通用解码器的参数化实现）
 *
 * 口径：
 * - deepseek-token：正文为「名字 + 分隔标记 + 单个 JSON 参数对象」；
 * - kimi-token：正文为「functions.名字:序号 + 参数开始标记 + 单个 JSON 参数对象」；
 * - glm-key-value：正文为「名字 + 换行 + 若干 arg_key/arg_value 键值对」；
 *   字符串值为原始字面文本（不做 HTML 转义还原），其余值按 JSON 解码，失败保留原文。
 */

import type { DialectProfile, DialectToolCall } from './types';
import { invalidToolCallArguments } from './incompleteCall';

/** 从调用体解析「名字 + 分隔标记 + JSON」形状（deepseek/kimi 共用） */
function parseTokenBody(
  body: string,
  separator: string,
  toName: (header: string) => string,
): DialectToolCall | null {
  const sepIndex = body.indexOf(separator);
  if (sepIndex < 0) {
    return null;
  }
  const name = toName(body.slice(0, sepIndex).trim());
  if (!name) {
    return null;
  }
  const rawArgs = body.slice(sepIndex + separator.length).trim();
  if (!rawArgs) {
    return { name, args: {}, valid: true };
  }
  try {
    return { name, args: JSON.parse(rawArgs) as unknown, valid: true };
  } catch (error) {
    return { name, args: invalidToolCallArguments(rawArgs, error), valid: false };
  }
}

/** deepseek 调用体解析（名字原样） */
export function parseDeepSeekCallBody(
  body: string,
  profile: DialectProfile,
): DialectToolCall | null {
  const separator = profile.argSeparator;
  if (!separator) {
    return null;
  }
  return parseTokenBody(body, separator, (header) => header);
}

/** kimi 调用体解析（functions.名字:序号 提取名字） */
export function parseKimiCallBody(
  body: string,
  profile: DialectProfile,
): DialectToolCall | null {
  const separator = profile.argSeparator;
  if (!separator) {
    return null;
  }
  return parseTokenBody(body, separator, extractKimiName);
}

/** 从 kimi 调用头提取函数名（`functions.read:0` → `read`；异常形态按原文） */
function extractKimiName(header: string): string {
  const match = /^functions\.([^:]+):\d+$/u.exec(header);
  if (match) {
    return match[1] ?? '';
  }
  return header;
}

/** glm 调用体解析（名字 + arg_key/arg_value 键值对） */
export function parseGlmCallBody(
  body: string,
  profile: DialectProfile,
): DialectToolCall | null {
  const { argKeyOpen, argKeyClose, argValueOpen, argValueClose } = profile;
  if (!argKeyOpen || !argKeyClose || !argValueOpen || !argValueClose) {
    return null;
  }
  // info 名字位于正文开头到首个键标记/换行之前
  const keyIndex = body.indexOf(argKeyOpen);
  const lineBreak = body.indexOf('\n');
  let nameEnd = keyIndex >= 0 ? keyIndex : lineBreak;
  if (lineBreak >= 0 && (nameEnd < 0 || lineBreak < nameEnd)) {
    nameEnd = lineBreak;
  }
  const name = (nameEnd >= 0 ? body.slice(0, nameEnd) : body).trim();
  if (!name) {
    return null;
  }
  const args: Record<string, unknown> = {};
  const pattern = new RegExp(
    `${escapeRegExp(argKeyOpen)}([\\s\\S]*?)${escapeRegExp(argKeyClose)}\\s*${escapeRegExp(argValueOpen)}([\\s\\S]*?)${escapeRegExp(argValueClose)}`,
    'gu',
  );
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body)) !== null) {
    const key = (match[1] ?? '').trim();
    if (!key) {
      continue;
    }
    args[key] = decodeGlmValue(match[2] ?? '');
  }
  return { name, args, valid: true };
}

/** 解码 glm 参数值：JSON 可解析按解码值，否则保留原始字面文本 */
function decodeGlmValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return raw;
  }
}

/** 正则元字符转义（动态构建键值对模式用） */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

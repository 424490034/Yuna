/**
 * recallFailureNoticeCore — 记忆召回失败提示的脱敏、有界与去重
 *
 * 召回/embedding 失败信息可能携带服务端响应、请求 URL 或凭据原文，
 * 且同一失败会随每轮自动召回重复出现。此核统一做：
 * 1. 去控制字符/换行，避免污染日志或伪造提示；
 * 2. 凭据脱敏，提示中不出现原始凭证；
 * 3. 长度截断，避免超长响应体撑爆日志；
 * 4. 冷却窗口内相同失败只提示一次，连续失败不刷屏。
 */

import { redactCredentials } from '../../core/credentialPatternsCore';

/** 失败提示正文最大字符数（去重键也基于该有界文本） */
export const RECALL_ERROR_MAX_CHARS = 200;

/** 相同失败提示的默认去重冷却时长（毫秒） */
export const RECALL_ERROR_NOTICE_COOLDOWN_MS = 5 * 60_000;

/** 去重键容量上限（防止长会话内不同失败无限累积） */
const RECALL_ERROR_NOTICE_MAX_KEYS = 32;

/**
 * 去除 ANSI 转义序列与控制字符（统一替换为空格，随后折叠空白）
 *
 * @param text 原始文本
 * @returns 不含控制字符的文本
 */
function stripAnsiAndControls(text: string): string {
  let output = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 0x1b) {
      // info CSI 序列：ESC [ 参数... 终止字节（0x40~0x7e）
      if (text[index + 1] === '[') {
        index += 2;
        while (index < text.length) {
          const current = text.charCodeAt(index);
          if (current >= 0x40 && current <= 0x7e) {
            break;
          }
          index += 1;
        }
      } else {
        index += 1;
      }
      output += ' ';
      continue;
    }
    // info 制表/换行统一折叠为空格；其余控制字符直接丢弃为空格
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0b ||
      code === 0x0c ||
      code === 0x0d ||
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f)
    ) {
      output += ' ';
      continue;
    }
    output += text[index];
  }
  return output;
}

/**
 * 脱敏键值形态的口令与密钥（redactCredentials 未覆盖 password= 等形态）
 *
 * @param text 原文
 * @returns 键值凭据已替换为占位符的文本
 */
function redactKeyValueSecrets(text: string): string {
  return text
    .replace(
      /\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&]+)/gi,
      '$1=***',
    )
    .replace(
      /\b(authorization|proxy-authorization)\s*[:=]\s*(bearer|basic)?\s*[^\s,;]+/gi,
      '$1: ***',
    );
}

/**
 * 清洗失败文本：去控制字符、折叠空白、凭据脱敏、按字符数截断
 *
 * @param text 原始失败文本
 * @param maxChars 最大字符数
 * @returns 可直接写日志/提示的有界文本
 */
export function sanitizeRecallErrorText(
  text: string,
  maxChars: number = RECALL_ERROR_MAX_CHARS,
): string {
  const flattened = stripAnsiAndControls(text).replace(/\s+/g, ' ').trim();
  // info 先脱敏再截断：截断可能切断凭据形态，导致后半段绕过脱敏
  const redacted = redactKeyValueSecrets(redactCredentials(flattened).text);
  const bounded = Math.max(1, maxChars);
  return redacted.length > bounded ? `${redacted.slice(0, bounded - 1)}…` : redacted;
}

/**
 * 把任意错误值转换为有界的提示文本
 *
 * @param error 错误对象/字符串/未知值
 * @param maxChars 最大字符数
 * @returns 脱敏且有界的提示文本
 */
export function formatRecallErrorText(
  error: unknown,
  maxChars: number = RECALL_ERROR_MAX_CHARS,
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error ?? '');
  const sanitized = sanitizeRecallErrorText(raw, maxChars);
  return sanitized || 'unknown recall error';
}

/** 提示去重选项 */
export interface RecallFailureNoticeOptions {
  /** 相同提示的去重冷却时长（毫秒） */
  cooldownMs?: number;
  /** 去重键容量上限 */
  maxKeys?: number;
}

/**
 * 召回失败提示去重闸
 *
 * 相同提示在冷却窗口内只放行一次；不同失败仍会提示。
 * 键按最近出现时间排序，超过容量上限时淘汰最旧键，保证长会话内存有界。
 */
export class RecallFailureNoticeGate {
  /** 去重冷却时长（毫秒） */
  private readonly cooldownMs: number;

  /** 去重键容量上限 */
  private readonly maxKeys: number;

  /** 提示键 → 最近放行时间（Map 顺序即 LRU 顺序） */
  private readonly lastNotifiedAt = new Map<string, number>();

  constructor(options: RecallFailureNoticeOptions = {}) {
    this.cooldownMs = Math.max(0, options.cooldownMs ?? RECALL_ERROR_NOTICE_COOLDOWN_MS);
    this.maxKeys = Math.max(1, options.maxKeys ?? RECALL_ERROR_NOTICE_MAX_KEYS);
  }

  /**
   * 判断该提示是否可以输出
   *
   * @param message 已脱敏/有界的提示文本
   * @param now 时间源（毫秒）
   * @returns 冷却窗口外的新提示为 true
   */
  shouldNotify(message: string, now: number = Date.now()): boolean {
    const last = this.lastNotifiedAt.get(message);
    if (last !== undefined && now - last < this.cooldownMs) {
      return false;
    }
    this.lastNotifiedAt.delete(message);
    this.lastNotifiedAt.set(message, now);
    while (this.lastNotifiedAt.size > this.maxKeys) {
      const oldest = this.lastNotifiedAt.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.lastNotifiedAt.delete(oldest);
    }
    return true;
  }

  /** 清空去重状态（新会话/测试重置） */
  reset(): void {
    this.lastNotifiedAt.clear();
  }
}

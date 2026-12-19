/**
 * 导出回退原因脱敏核心
 *
 * 口径：
 * - 处理模型回退原因 `{from,trigger,reason}`：from/trigger 保结构，reason 走文本脱敏；
 * - 未知来源不丢上下文：from 给占位、trigger 归一 unknown，其余键保留但值脱敏；
 * - 文本扫描只改写 `"fallback"` 后的平衡 JSON 对象，解析失败保持原样。
 */

/** 已知回退触发原因（与运行期 model_change 同口径） */
const FALLBACK_TRIGGERS: ReadonlySet<string> = new Set([
  'request-error',
  'agent-loop',
  'usage-preflight',
  'missing-credential',
]);

/** 未知来源占位 */
export const FALLBACK_UNKNOWN_SOURCE = '[REDACTED_FALLBACK]';

/** 脱敏后的回退原因结构 */
export interface AnonymizedFallbackCause {
  /** 离开的模型或未知来源占位 */
  from: string;
  /** 触发原因（已知枚举或 unknown） */
  trigger: string;
  /** 脱敏后的原因说明 */
  reason?: string;
  /** 其余明细（键保留，值脱敏） */
  [key: string]: unknown;
}

/** 回退原因脱敏结论 */
export interface AnonymizedFallbackCauseResult {
  /** 脱敏后的结构 */
  cause: AnonymizedFallbackCause;
  /** 是否发生脱敏或降级 */
  redacted: boolean;
}

/** 文本脱敏函数 */
export type RedactTextFn = (text: string) => string;

/** 判断普通对象 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 递归脱敏未知值（保留键与结构，只替换字符串内容）。
 * @param value 原始值
 * @param redact 文本脱敏函数
 * @returns 脱敏值与是否变化
 */
function redactUnknownValue(
  value: unknown,
  redact: RedactTextFn,
): { value: unknown; changed: boolean } {
  if (typeof value === 'string') {
    const out = redact(value);
    return { value: out, changed: out !== value };
  }
  if (Array.isArray(value)) {
    let changed = false;
    const items = value as unknown[];
    const next = items.map((item) => {
      const result = redactUnknownValue(item, redact);
      changed = changed || result.changed;
      return result.value;
    });
    return { value: next, changed };
  }
  if (isPlainObject(value)) {
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const result = redactUnknownValue(item, redact);
      changed = changed || result.changed;
      next[key] = result.value;
    }
    return { value: next, changed };
  }
  return { value, changed: false };
}

/**
 * 脱敏模型回退原因 `{from,trigger,reason}`。
 * @param cause 原始回退原因
 * @param redact 文本脱敏函数
 * @returns 脱敏结构与是否变化
 */
export function anonymizeFallbackCause(
  cause: unknown,
  redact: RedactTextFn,
): AnonymizedFallbackCauseResult {
  // info 非对象来源：保留内容并脱敏，不直接丢弃
  if (!isPlainObject(cause)) {
    if (typeof cause === 'string' && cause.trim().length > 0) {
      return { cause: { from: redact(cause), trigger: 'unknown' }, redacted: true };
    }
    return { cause: { from: FALLBACK_UNKNOWN_SOURCE, trigger: 'unknown' }, redacted: true };
  }
  let redacted = false;
  const rawFrom = cause.from;
  let from = FALLBACK_UNKNOWN_SOURCE;
  if (typeof rawFrom === 'string' && rawFrom.trim().length > 0) {
    from = redact(rawFrom);
    redacted = redacted || from !== rawFrom;
  } else {
    redacted = true;
  }
  const rawTrigger = cause.trigger;
  let trigger = 'unknown';
  if (typeof rawTrigger === 'string' && FALLBACK_TRIGGERS.has(rawTrigger)) {
    trigger = rawTrigger;
  } else {
    redacted = true;
  }
  const result: AnonymizedFallbackCause = { from, trigger };
  if (cause.reason !== undefined && cause.reason !== null) {
    const reasonText = typeof cause.reason === 'string' ? cause.reason : String(cause.reason);
    result.reason = redact(reasonText);
    redacted = redacted || result.reason !== cause.reason;
  }
  // info 其余明细保留键名，值统一脱敏，避免未知来源导致上下文丢失
  for (const [key, value] of Object.entries(cause)) {
    if (key === 'from' || key === 'trigger' || key === 'reason') {
      continue;
    }
    const outcome = redactUnknownValue(value, redact);
    result[key] = outcome.value;
    redacted = redacted || outcome.changed;
  }
  return { cause: result, redacted };
}

/** 从 start 处的 `{` 起读取平衡 JSON 对象（正确处理字符串转义） */
function readBalancedJsonObject(text: string, start: number): { raw: string; end: number } | null {
  if (text[start] !== '{') {
    return null;
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return { raw: text.slice(start, index + 1), end: index + 1 };
      }
    }
  }
  return null;
}

/**
 * 扫描文本中的 fallback JSON 对象并脱敏（解析失败保持原样）。
 * @param text 原始文本
 * @param redact 文本脱敏函数
 * @returns 处理后的文本与命中次数
 */
export function sanitizeFallbackCausesInText(
  text: string,
  redact: RedactTextFn,
): { text: string; count: number } {
  const marker = /"fallback"\s*:\s*/g;
  let output = '';
  let last = 0;
  let count = 0;
  while (marker.exec(text) !== null) {
    const braceStart = marker.lastIndex;
    const object = readBalancedJsonObject(text, braceStart);
    if (!object) {
      continue;
    }
    try {
      const parsed = JSON.parse(object.raw) as unknown;
      const sanitized = anonymizeFallbackCause(parsed, redact);
      output += text.slice(last, braceStart) + JSON.stringify(sanitized.cause);
      last = object.end;
      count += 1;
      marker.lastIndex = object.end;
    } catch {
      // info 非法 JSON：保持原样，交由基础文本脱敏处理
    }
  }
  if (count === 0) {
    return { text, count };
  }
  return { text: output + text.slice(last), count };
}

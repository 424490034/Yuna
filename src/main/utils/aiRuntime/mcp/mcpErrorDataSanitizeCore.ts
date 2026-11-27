/**
 * mcpErrorDataSanitizeCore — MCP 错误 data 的结构化脱敏纯核心。
 *
 * 语义：
 * - 按键名递归脱敏（token/key/secret/password/authorization 等），保留对象/数组结构；
 * - 字符串值经注入的文本清洗器处理（凭据文本脱敏 + 截断）；
 * - 深度、条目数与序列化长度均有上限，循环引用标记为 [circular]。
 */

/** 序列化后 data 的字符上限 */
export const MCP_ERROR_DATA_MAX_CHARS = 2_000;

/** 递归深度上限 */
const MAX_DATA_DEPTH = 5;

/** 单层条目上限（对象键 / 数组元素） */
const MAX_DATA_ENTRIES = 30;

/** 敏感键名匹配（复合名如 client_secret / access_token 同样命中） */
const SECRET_KEY =
  /(?:authorization|bearer|cookie|secret|passw(?:or)?d|pwd|token|credential|api[-_]?key|private[-_]?key|access[-_]?key|signature)/i;

/** 错误 data 脱敏选项 */
export interface McpErrorDataSanitizeOptions {
  /** 字符串值文本清洗（凭据脱敏 + 单值截断） */
  sanitizeText: (value: string) => string;
  /** 序列化字符上限（缺省 MCP_ERROR_DATA_MAX_CHARS） */
  maxChars?: number;
}

/** 递归上下文（循环引用防护集 + 文本清洗器） */
interface SanitizeContext {
  /** 已访问对象集合（防循环引用） */
  seen: WeakSet<object>;
  /** 字符串文本清洗器 */
  sanitizeText: (text: string) => string;
}

/** 判断普通对象（排除数组与 null） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 递归脱敏单个值（保留结构，循环引用与超深层截断） */
function sanitizeValue(value: unknown, depth: number, ctx: SanitizeContext): unknown {
  if (depth > MAX_DATA_DEPTH) {
    return '[truncated]';
  }
  if (typeof value === 'string') {
    return ctx.sanitizeText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    if (ctx.seen.has(value)) {
      return '[circular]';
    }
    ctx.seen.add(value);
    const items = value.slice(0, MAX_DATA_ENTRIES).map((item) =>
      sanitizeValue(item, depth + 1, ctx),
    );
    ctx.seen.delete(value);
    return items;
  }
  if (!isRecord(value)) {
    return ctx.sanitizeText(String(value));
  }
  if (ctx.seen.has(value)) {
    return '[circular]';
  }
  ctx.seen.add(value);
  const result: Record<string, unknown> = {};
  let count = 0;
  for (const key of Object.keys(value)) {
    if (count >= MAX_DATA_ENTRIES) {
      break;
    }
    count += 1;
    // info 敏感键只保留键名，值替换为占位符
    const clean = SECRET_KEY.test(key) ? '[redacted]' : sanitizeValue(value[key], depth + 1, ctx);
    // info __proto__ 走 defineProperty，避免原型链污染
    if (key === '__proto__') {
      Object.defineProperty(result, key, {
        value: clean,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    } else {
      result[key] = clean;
    }
  }
  ctx.seen.delete(value);
  return result;
}

/** 序列化脱敏后的 data（超长按预览截断，仍保持合法 JSON） */
export function serializeMcpErrorData(
  value: unknown,
  options: McpErrorDataSanitizeOptions,
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const maxChars = Math.max(64, options.maxChars ?? MCP_ERROR_DATA_MAX_CHARS);
  try {
    const serialized = JSON.stringify(sanitizeValue(value, 0, { seen: new WeakSet(), sanitizeText: options.sanitizeText }));
    if (serialized.length <= maxChars) {
      return serialized;
    }
    let previewChars = maxChars - 64;
    for (;;) {
      const bounded = JSON.stringify({ truncated: true, preview: serialized.slice(0, Math.max(0, previewChars)) });
      if (bounded.length <= maxChars) {
        return bounded;
      }
      previewChars -= bounded.length - maxChars;
    }
  } catch {
    return undefined;
  }
}

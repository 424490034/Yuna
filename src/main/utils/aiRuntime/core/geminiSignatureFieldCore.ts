/**
 * Gemini 思考签名字段核心
 *
 * 口径：
 * - extra_content 支持 google / vertex 两个命名空间，未知命名空间不识别；
 * - 消息级签名兼容 thinking_signature / thought_signature / reasoning_signature 三种别名；
 * - 读取只返回首个非空签名，构造保持最小字段，未知字段原样不动。
 */

/** Gemini extra_content 命名空间 */
export type GeminiSignatureNamespace = 'google' | 'vertex';

/** 消息级签名字段别名 */
export type GeminiMessageSignatureField =
  | 'thinking_signature'
  | 'thought_signature'
  | 'reasoning_signature';

/** 是否为普通对象 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 读取 Gemini extra_content 中的思考签名 */
export function readGeminiExtraContentSignature(
  value: unknown,
): { namespace: GeminiSignatureNamespace; signature: string } | undefined {
  if (!isPlainRecord(value)) return undefined;
  for (const namespace of ['google', 'vertex'] as const) {
    const bucket = value[namespace];
    if (!isPlainRecord(bucket)) continue;
    const signature = bucket.thought_signature;
    if (typeof signature === 'string' && signature.length > 0) {
      return { namespace, signature };
    }
  }
  return undefined;
}

/** 构造 Gemini extra_content 思考签名对象 */
export function buildGeminiExtraContentSignature(
  namespace: GeminiSignatureNamespace,
  signature: string,
): Record<string, unknown> {
  return { [namespace]: { thought_signature: signature } };
}

/** 读取消息级签名别名（thinking_signature / thought_signature / reasoning_signature） */
export function readGeminiMessageSignature(
  value: unknown,
): { field: GeminiMessageSignatureField; signature: string } | undefined {
  if (!isPlainRecord(value)) return undefined;
  for (const field of [
    'thinking_signature',
    'thought_signature',
    'reasoning_signature',
  ] as const) {
    const signature = value[field];
    if (typeof signature === 'string' && signature.length > 0) {
      return { field, signature };
    }
  }
  return undefined;
}

/** 构造消息级签名字段对象 */
export function buildGeminiMessageSignatureField(
  field: GeminiMessageSignatureField,
  signature: string,
): Record<string, string> {
  return { [field]: signature };
}

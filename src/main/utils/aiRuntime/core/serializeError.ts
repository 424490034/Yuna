// info 错误序列化 — 将任意错误转为 IPC/JSON 安全的纯对象
// info 设计：
// info   - 兼容 AI SDK 各类错误（AI_APICallError / AI_NoSuchToolError 等），提取其专属字段
// info   - 兼容 yuan-platform 的 AiRuntimeError（code/detail/retryable/statusCode）
// info   - 处理循环引用和 bigint，保证 JSON.stringify 安全
// info   - 字段提取顺序与 renderer 端 type guards 一致（discriminant 字段必传）

// info 可序列化的值类型
export type Serializable =
  | null
  | boolean
  | number
  | string
  | Serializable[]
  | { [key: string]: Serializable };

// info 序列化后的错误对象
export interface SerializedError {
  // info 错误名（如 "Error"/"AiRuntimeError"）
  name: string | null;
  // info 错误消息
  message: string | null;
  // info 调用栈
  stack: string | null;
  // info cause 字段（字符串化）
  cause?: string | null;
  // info AI SDK 错误专属字段
  url?: string;
  requestBodyValues?: Serializable;
  statusCode?: number | null;
  responseBody?: string | null;
  isRetryable?: boolean;
  data?: Serializable;
  responseHeaders?: Record<string, string> | null;
  statusText?: string | null;
  parameter?: string;
  value?: Serializable;
  content?: Serializable;
  role?: string;
  prompt?: Serializable;
  toolName?: string | null;
  toolInput?: string;
  text?: string | null;
  originalMessage?: Serializable;
  response?: Serializable;
  usage?: Serializable;
  finishReason?: string | null;
  modelId?: string;
  modelType?: string;
  providerId?: string;
  availableProviders?: string[];
  availableTools?: string[] | null;
  reason?: string;
  lastError?: Serializable;
  errors?: Serializable[];
  originalError?: Serializable;
  functionality?: string;
  provider?: string;
  responses?: string[];
  maxEmbeddingsPerCall?: number | null;
  values?: Serializable[];
  i18nKey?: string;
}

// info 宽松 JSON 序列化（带循环引用保护）
// info null/undefined 返回 null，保持 string | null 契约
function toSerializable(value: unknown): Serializable {
  if (value == null) return null;
  const seen = new WeakSet<object>();
  try {
    return JSON.parse(
      JSON.stringify(value, (_key, val) => {
        // info 对象类型检查循环引用
        if (typeof val === 'object' && val !== null) {
          if (seen.has(val)) return '[Circular]';
          seen.add(val);
        }
        // info bigint 转字符串
        if (typeof val === 'bigint') return val.toString();
        return val;
      }),
    ) as Serializable;
  } catch {
    // info 兜底转字符串
    return String(value);
  }
}

// info cause 摘要长度上限（有界输出，防体积膨胀）
const CAUSE_SUMMARY_MAX_LENGTH = 300;

// info 有界字符串截断（超长追加省略号）
function truncateCauseText(text: string): string {
  return text.length <= CAUSE_SUMMARY_MAX_LENGTH
    ? text
    : `${text.slice(0, CAUSE_SUMMARY_MAX_LENGTH)}…`;
}

// info cause 摘要：单层提取 type + message + code（有界输出，防循环引用与体积膨胀）
// info 仅读 cause 首层字段，不递归走查——链式循环在此天然安全
function summarizeErrorCause(cause: unknown): string | null {
  if (cause == null) {
    return null;
  }
  if (typeof cause === 'string') {
    return truncateCauseText(cause);
  }
  if (typeof cause !== 'object') {
    return truncateCauseText(String(cause));
  }
  const record = cause as Record<string, unknown>;
  const type =
    typeof record.name === 'string' && record.name
      ? record.name
      : (cause as { constructor?: { name?: string } }).constructor?.name || 'Object';
  const message = typeof record.message === 'string' ? record.message : '';
  const code = typeof record.code === 'string' && record.code ? ` (code=${record.code})` : '';
  const summary = `${type}: ${message}${code}`;
  return truncateCauseText(summary.trim());
}

// info 序列化任意错误为 SerializedError 纯对象
// info 提取 AI SDK 错误类型的专属字段（statusCode/responseBody 等）
// info renderer 端 type guards 据此判别具体错误类型
export function serializeError(error: unknown): SerializedError {
  if (error instanceof Error) {
    // info 转为 Record 访问额外字段
    const e = error as unknown as Record<string, unknown>;

    const serialized: SerializedError = {
      name: error.name ?? null,
      message: error.message ?? null,
      stack: error.stack ?? null,
      cause: summarizeErrorCause(e.cause),
    };

    // info AI SDK API 调用错误字段
    if ('url' in e) serialized.url = String(e.url ?? '');
    if ('requestBodyValues' in e) serialized.requestBodyValues = toSerializable(e.requestBodyValues);
    if ('statusCode' in e) serialized.statusCode = (e.statusCode as number) ?? null;
    if ('responseBody' in e) serialized.responseBody = e.responseBody != null ? String(e.responseBody) : null;
    if ('isRetryable' in e) serialized.isRetryable = Boolean(e.isRetryable);
    // info yuan-platform AiRuntimeError 用 retryable 字段名（不带 is 前缀）
    else if ('retryable' in e) serialized.isRetryable = Boolean(e.retryable);
    if ('data' in e) serialized.data = toSerializable(e.data);
    if ('responseHeaders' in e) serialized.responseHeaders = (e.responseHeaders as Record<string, string>) ?? null;
    if ('statusText' in e) serialized.statusText = (e.statusText as string) ?? null;
    if ('response' in e) serialized.response = toSerializable(e.response);
    if ('usage' in e) serialized.usage = toSerializable(e.usage);

    // info AI NoSuchToolError / InvalidToolArgumentsError
    if ('toolName' in e) serialized.toolName = (e.toolName as string) ?? null;
    if ('toolInput' in e) serialized.toolInput = e.toolInput as string;
    if ('text' in e) serialized.text = (e.text as string) ?? null;

    // info AI GenerateText/StreamText 结果相关
    if ('finishReason' in e) serialized.finishReason = (e.finishReason as string) ?? null;

    // info 模型/Provider 标识字段
    if ('modelId' in e) serialized.modelId = e.modelId as string;
    if ('providerId' in e) serialized.providerId = e.providerId as string;

    // info NoSuchProvider / 类似错误
    if ('availableProviders' in e) serialized.availableProviders = e.availableProviders as string[];
    if ('availableTools' in e) serialized.availableTools = (e.availableTools as string[]) ?? null;

    // info 嵌套错误
    if ('errors' in e && Array.isArray(e.errors)) {
      serialized.errors = (e.errors as unknown[]).map((err) => toSerializable(err));
    }
    if ('originalError' in e) {
      serialized.originalError = serializeError(e.originalError) as unknown as Serializable;
    }
    if ('lastError' in e) serialized.lastError = toSerializable(e.lastError);

    // info 其他常见字段
    if ('reason' in e) serialized.reason = e.reason as string;
    if ('parameter' in e) serialized.parameter = e.parameter as string;
    if ('value' in e) serialized.value = toSerializable(e.value);
    if ('content' in e) serialized.content = toSerializable(e.content);
    if ('role' in e) serialized.role = e.role as string;
    if ('prompt' in e) serialized.prompt = toSerializable(e.prompt);
    if ('originalMessage' in e) serialized.originalMessage = toSerializable(e.originalMessage);
    if ('functionality' in e) serialized.functionality = e.functionality as string;
    if ('provider' in e) serialized.provider = e.provider as string;
    if ('responses' in e) serialized.responses = e.responses as string[];
    if ('maxEmbeddingsPerCall' in e) {
      serialized.maxEmbeddingsPerCall = (e.maxEmbeddingsPerCall as number) ?? null;
    }
    if ('values' in e && Array.isArray(e.values)) {
      serialized.values = (e.values as unknown[]).map((v) => toSerializable(v));
    }
    if ('i18nKey' in e && typeof e.i18nKey === 'string') serialized.i18nKey = e.i18nKey;

    return serialized;
  }

  // info 非 Error 值 → 仅 message 转字符串
  return {
    name: null,
    message: String(error),
    stack: null,
  };
}

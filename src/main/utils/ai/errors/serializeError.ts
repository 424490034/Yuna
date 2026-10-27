// info AI SDK 错误 IPC 安全序列化
// info 将任意 Error 序列化为 IPC/JSON 安全的 plain object
// info 提取 AI SDK 错误字段（statusCode/responseBody/isRetryable 等 25+ 字段）
// info 处理循环引用与 bigint，使前端可精准错误展示和重试决策
// info
// info 适配差异：
// info   - 自包含定义 SerializedError 和 Serializable 类型
// info   - 与现有 errors.ts 的 sanitizeErrorForClient 互补：
// info     errors.ts 侧重 AppError/FailoverError 业务错误分类
// info     serializeError 侧重 AI SDK 结构化字段提取

// info 可序列化值类型 — JSON 安全的数据结构
export type Serializable =
  | string
  | number
  | boolean
  | null
  | Serializable[]
  | { [key: string]: Serializable };

// info 序列化错误类型 — 包含 AI SDK 错误的可选字段
// info 所有字段 nullable，前端可用类型守卫精准识别错误类型
export interface SerializedError {
  // info 基础 Error 字段
  name: string | null;
  message: string | null;
  stack: string | null;
  cause: string | null;

  // info AI SDK 错误字段（按需提取）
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
  originalError?: SerializedError | Serializable;
  functionality?: string;
  provider?: string;
  responses?: string[];
  maxEmbeddingsPerCall?: number | null;
  values?: Serializable[];
}

// info 循环引用安全的 JSON 序列化
// info bigint 转 string，循环引用替换为 '[Circular]'
// info null/undefined 返回 null（保持 string | null 契约）
function toSerializable(value: unknown): Serializable {
  if (value == null) return null;
  const seen = new WeakSet<object>();
  try {
    return JSON.parse(
      JSON.stringify(value, (_key, val) => {
        if (typeof val === 'object' && val !== null) {
          if (seen.has(val)) return '[Circular]';
          seen.add(val);
        }
        if (typeof val === 'bigint') return val.toString();
        return val;
      }),
    ) as Serializable;
  } catch {
    // info JSON.stringify 失败时回退到 String()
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

// info 序列化任意 Error 为 IPC/JSON 安全的 plain object
// info 检测 AI SDK 错误类型并提取其特定字段（statusCode/responseBody 等）
// info 使 Renderer 可用类型守卫精准识别错误类型
export function serializeError(error: unknown): SerializedError {
  if (error instanceof Error) {
    // info 强转为 Record 以访问 AI SDK 错误的扩展字段
    const e = error as unknown as Record<string, unknown>;

    const serialized: SerializedError = {
      name: error.name ?? null,
      message: error.message ?? null,
      stack: error.stack ?? null,
      cause: summarizeErrorCause(e.cause),
    };

    // info AI SDK 错误字段按需提取（字段存在才写入）
    if ('url' in e) serialized.url = String(e.url ?? '');
    if ('requestBodyValues' in e) serialized.requestBodyValues = toSerializable(e.requestBodyValues);
    if ('statusCode' in e) serialized.statusCode = (e.statusCode as number) ?? null;
    if ('responseBody' in e) serialized.responseBody = e.responseBody != null ? String(e.responseBody) : null;
    if ('isRetryable' in e) serialized.isRetryable = Boolean(e.isRetryable);
    if ('data' in e) serialized.data = toSerializable(e.data);
    if ('responseHeaders' in e) serialized.responseHeaders = (e.responseHeaders as Record<string, string>) ?? null;
    if ('statusText' in e) serialized.statusText = (e.statusText as string) ?? null;
    if ('parameter' in e) serialized.parameter = e.parameter as string;
    if ('value' in e) serialized.value = toSerializable(e.value);
    if ('content' in e) serialized.content = toSerializable(e.content);
    if ('role' in e) serialized.role = e.role as string;
    if ('prompt' in e) serialized.prompt = toSerializable(e.prompt);
    if ('toolName' in e) serialized.toolName = (e.toolName as string) ?? null;
    if ('toolInput' in e) serialized.toolInput = e.toolInput as string;
    if ('text' in e) serialized.text = (e.text as string) ?? null;
    if ('originalMessage' in e) serialized.originalMessage = toSerializable(e.originalMessage);
    if ('response' in e) serialized.response = toSerializable(e.response);
    if ('usage' in e) serialized.usage = toSerializable(e.usage);
    if ('finishReason' in e) serialized.finishReason = (e.finishReason as string) ?? null;
    if ('modelId' in e) serialized.modelId = e.modelId as string;
    if ('modelType' in e) serialized.modelType = e.modelType as string;
    if ('providerId' in e) serialized.providerId = e.providerId as string;
    if ('availableProviders' in e) serialized.availableProviders = e.availableProviders as string[];
    if ('availableTools' in e) serialized.availableTools = (e.availableTools as string[]) ?? null;
    if ('reason' in e) serialized.reason = e.reason as string;
    if ('lastError' in e) serialized.lastError = toSerializable(e.lastError);
    if ('errors' in e) serialized.errors = (e.errors as unknown[]).map((err) => toSerializable(err));
    if ('originalError' in e) serialized.originalError = serializeError(e.originalError) as unknown as Serializable;
    if ('functionality' in e) serialized.functionality = e.functionality as string;
    if ('provider' in e) serialized.provider = e.provider as string;
    if ('responses' in e) serialized.responses = e.responses as string[];
    if ('maxEmbeddingsPerCall' in e) serialized.maxEmbeddingsPerCall = (e.maxEmbeddingsPerCall as number) ?? null;
    if ('values' in e) serialized.values = (e.values as unknown[]).map((v) => toSerializable(v));

    return serialized;
  }

  // info 非 Error 类型：仅记录 message
  return {
    name: null,
    message: String(error),
    stack: null,
    cause: null,
  };
}

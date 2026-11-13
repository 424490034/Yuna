/**
 * Anthropic 模型级 404 识别核心（纯函数）
 *
 * 口径：
 * - 仅识别 Anthropic 官方「模型不存在」错误信封：HTTP 404 + `not_found_error` + `model: <id>`；
 * - 必须与本次请求的模型 id 完全一致，避免把线程/端点 404 误判为模型级拒绝；
 * - 非 JSON 或字段缺失一律返回未命中，保持既有 404 快速失败语义。
 */

/** Anthropic 模型错误信封的模型前缀 */
const MODEL_MESSAGE_PREFIX = 'model: ';

/** 从任意文案中截取首个 JSON 对象片段（错误可能带前缀/后缀文本） */
function extractJsonObject(text: string): string | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return undefined;
  }
  return text.slice(start, end + 1);
}

/** 判定 provider 是否属于 Anthropic 系（官方 id 或 Claude 兼容标识） */
export function isAnthropicProvider(providerId: string): boolean {
  const normalized = providerId.trim().toLowerCase();
  return normalized.includes('anthropic') || normalized.includes('claude');
}

/**
 * 解析 Anthropic 模型级 404 信封中的模型 id
 *
 * @param text 响应体或错误文案
 * @returns 信封声明的模型 id；非模型级 404 返回 undefined
 */
export function parseAnthropicModelNotFoundId(text: string): string | undefined {
  const jsonText = extractJsonObject(text);
  if (!jsonText) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return undefined;
  }
  const envelope = parsed as Record<string, unknown>;
  if (envelope.type !== 'error') {
    return undefined;
  }
  const detail = envelope.error;
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) {
    return undefined;
  }
  const record = detail as Record<string, unknown>;
  if (record.type !== 'not_found_error' || typeof record.message !== 'string') {
    return undefined;
  }
  if (!record.message.startsWith(MODEL_MESSAGE_PREFIX)) {
    return undefined;
  }
  const modelId = record.message.slice(MODEL_MESSAGE_PREFIX.length).trim();
  return modelId.length > 0 ? modelId : undefined;
}

/**
 * 判定响应是否为「本次请求模型」的 Anthropic 404
 *
 * @param text 响应体文本
 * @param requestedModel 本次请求的模型 id
 * @returns 命中返回 true
 */
export function isAnthropicModelNotFoundResponse(
  text: string,
  requestedModel: string | undefined,
): boolean {
  if (!requestedModel) {
    return false;
  }
  return parseAnthropicModelNotFoundId(text) === requestedModel;
}

/**
 * 从请求体中提取模型 id（非 JSON / 无 model 字段返回 undefined）
 *
 * @param body 请求体字节
 * @returns 模型 id
 */
export function extractRequestModelFromBody(body: ArrayBuffer | undefined): string | undefined {
  if (!body || body.byteLength === 0) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return undefined;
  }
  const model = (parsed as Record<string, unknown>).model;
  return typeof model === 'string' && model.length > 0 ? model : undefined;
}

/**
 * 判定 HTTP 响应是否为本次请求模型的 Anthropic 模型级 404
 *
 * @param input 判定入参
 * @returns 命中返回 true
 */
export async function isAnthropicModelNotFoundForRequest(input: {
  /** 响应状态码 */
  status: number;
  /** provider 标识 */
  providerId: string;
  /** 请求体字节 */
  body: ArrayBuffer | undefined;
  /** 读取响应文本（消费方负责克隆） */
  readText: () => Promise<string>;
}): Promise<boolean> {
  if (input.status !== 404 || !isAnthropicProvider(input.providerId)) {
    return false;
  }
  const requestedModel = extractRequestModelFromBody(input.body);
  if (!requestedModel) {
    return false;
  }
  const text = await input.readText().catch(() => '');
  return isAnthropicModelNotFoundResponse(text, requestedModel);
}

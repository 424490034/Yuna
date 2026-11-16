/**
 * gatewayExhaustionCore — 识别网关「上游凭证耗尽」类 502。
 *
 * 网关已尝试该模型全部上游 Key 后返回 HTTP 502，且错误信封的 code/type 为
 * upstream_credentials_exhausted。网关密钥变更前重试必然失败，应按持久性拒绝
 * 跳过候选并进入冷却，而不是继续退避重试。
 */

/** 网关耗尽凭证错误码（错误信封 code/type 与响应体共用此标识） */
export const GATEWAY_CREDENTIALS_EXHAUSTED_CODE = 'upstream_credentials_exhausted';

/** 网关耗尽凭证对应的 HTTP 状态码 */
export const GATEWAY_CREDENTIALS_EXHAUSTED_STATUS = 502;

/** 判定普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 读取错误对象携带的 HTTP 状态码（兼容 status 与 statusCode 两种字段）
function readStatus(error: unknown): number | undefined {
  if (!isRecord(error)) {
    return undefined;
  }
  for (const key of ['status', 'statusCode'] as const) {
    const value = error[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

// info 读取字符串字段（空白值忽略）
function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

// info 收集单个错误对象上可能承载错误信封的文本字段
function collectRecordTexts(record: Record<string, unknown>, out: string[]): void {
  for (const key of ['message', 'detail', 'responseBody', 'body', 'responseText', 'code', 'type'] as const) {
    const text = readText(record[key]);
    if (text) {
      out.push(text);
    }
  }
  // info 错误信封嵌套形态：{ error: { code | type | message } }
  const envelope = record.error;
  if (isRecord(envelope)) {
    for (const key of ['code', 'type', 'message'] as const) {
      const text = readText(envelope[key]);
      if (text) {
        out.push(text);
      }
    }
  }
}

/**
 * 收集错误链上的可读文本（含 cause 链，最多 4 层）。
 * @param error 捕获到的错误
 * @returns 文本片段
 */
function collectErrorTexts(error: unknown): string[] {
  const out: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current !== undefined && current !== null; depth += 1) {
    if (typeof current === 'string') {
      out.push(current);
      break;
    }
    if (!isRecord(current)) {
      break;
    }
    collectRecordTexts(current, out);
    current = current.cause;
  }
  return out;
}

/**
 * 判定响应体文本是否为网关耗尽凭证错误。
 * @param body 响应体文本
 * @returns 是否命中耗尽凭证标识
 */
export function isGatewayCredentialsExhaustedBody(body: string | undefined): boolean {
  return typeof body === 'string' && body.includes(GATEWAY_CREDENTIALS_EXHAUSTED_CODE);
}

/**
 * 判定错误是否为网关「上游凭证耗尽」502。
 * @param error 捕获到的错误
 * @returns 是否命中
 */
export function isGatewayCredentialsExhaustedError(error: unknown): boolean {
  if (readStatus(error) !== GATEWAY_CREDENTIALS_EXHAUSTED_STATUS) {
    return false;
  }
  return collectErrorTexts(error).some(isGatewayCredentialsExhaustedBody);
}

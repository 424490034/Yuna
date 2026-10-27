/**
 * 请求体压缩 fetch 包装（真实请求构造点的统一入口）
 *
 * 行为：
 * - 压缩判定通过时 gzip 压缩 body 并附加 Content-Encoding，其余请求原样透传；
 * - 压缩请求遭遇编码拒绝嫌疑时未压缩重发一次：重发成功才锁存该 origin 禁压；
 * - 代理对未压缩请求同样拒绝（同状态非 JSON）时锁存跳过重发，避免每请求双重失败；
 * - 未压缩重发到达 provider 自身（JSON 错误）时不锁存跳过，保持每次重试的机会。
 */

import { aiLogger } from '../../logger';
import type { ModelCapabilities } from './types';
import { recordDispatchOrigin } from './connectionPrewarmCore';
import {
  classifyEncodingRejection,
  compressRequestBody,
  disableCompression,
  hasEncodingUnrelatedRefusal,
  isCompressionDisabled,
  isCompressionTarget,
  isJsonBody,
  markEncodingUnrelatedRefusal,
  resolveCompressionMinBodyBytes,
  type FetchLike,
  type RejectionSuspect,
} from './requestCompressionCore';

/** 压缩 fetch 包装配置 */
export interface RequestCompressionFetchOptions {
  /** vendor ID（provider 自身端点判定的键） */
  vendorId: string;
  /** 端点能力位（压缩声明来源；缺省不压缩） */
  capabilities?: ModelCapabilities;
  /** 日志前缀（定位具体模型链路） */
  label?: string;
}

/** 读取请求头中的 Content-Encoding（兼容对象/Headers/数组三种容器） */
function hasContentEncoding(headers: RequestInit['headers']): boolean {
  if (!headers) return false;
  if (headers instanceof Headers) return headers.has('content-encoding');
  if (Array.isArray(headers)) {
    return headers.some(([name]) => name.toLowerCase() === 'content-encoding');
  }
  return Object.keys(headers).some(
    (name) => name.toLowerCase() === 'content-encoding',
  );
}

/** 追加 Content-Encoding 头（保留原容器形态与既有头） */
function withContentEncoding(
  headers: RequestInit['headers'],
  encoding: string,
): RequestInit['headers'] {
  if (headers instanceof Headers) {
    const copy = new Headers(headers);
    copy.set('Content-Encoding', encoding);
    return copy;
  }
  if (Array.isArray(headers)) {
    return [...headers, ['Content-Encoding', encoding] as [string, string]];
  }
  return { ...headers, 'Content-Encoding': encoding };
}

/** 提取请求 URL 字符串（非字符串输入返回 undefined 走透传） */
function requestUrlOf(input: string | URL | Request): string | undefined {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return undefined;
}

/** 读取响应体文本快照（clone 读取，失败返回 undefined） */
async function peekBodyText(response: Response): Promise<string | undefined> {
  try {
    return await response.clone().text();
  } catch {
    return undefined;
  }
}

/** 包装 fetch：按声明对大请求体启用 gzip 压缩 + 拒绝回退 + 会话级禁压记忆 */
export function wrapFetchForRequestCompression(
  base: FetchLike,
  options: RequestCompressionFetchOptions,
): FetchLike {
  const { vendorId, capabilities, label } = options;
  const prefix = label ?? `RequestCompression/${vendorId}`;
  return async (input, init) => {
    const url = requestUrlOf(input);
    const body = init?.body;
    // info 真实 POST 到达 origin 记录（预热目标的真实性依据；判定前无条件记录）
    if (init?.method === 'POST' && url) {
      recordDispatchOrigin(vendorId, url);
    }
    // info 非字符串 body（已压缩/流式上传）不做二次处理
    if (
      url === undefined ||
      typeof body !== 'string' ||
      init?.method !== 'POST' ||
      hasContentEncoding(init?.headers)
    ) {
      return base(input, init);
    }
    if (!isCompressionTarget(capabilities, vendorId, url)) {
      return base(input, init);
    }
    const origin = new URL(url).origin;
    // info 会话级禁压记忆命中：该端点已确认拒绝压缩体，直接未压缩发送
    if (isCompressionDisabled(origin)) {
      return base(input, init);
    }
    // info UTF-16 长度低估 UTF-8 字节数，作为大小下限判定足够
    if (body.length < resolveCompressionMinBodyBytes()) {
      return base(input, init);
    }

    let compressed: Uint8Array<ArrayBuffer>;
    try {
      compressed = await compressRequestBody(body);
    } catch (error) {
      aiLogger.warn(
        `[${prefix}] 请求体压缩失败，未压缩发送: ${error instanceof Error ? error.message : String(error)}`,
      );
      return base(input, init);
    }

    const response = await base(input, {
      ...init,
      body: compressed,
      headers: withContentEncoding(init?.headers, 'gzip'),
    });
    const suspect = await classifyResponseSuspect(response);
    if (!suspect) return response;
    // info 代理对未压缩请求同样拒绝的锁存命中：跳过重发，直接返回压缩响应
    if (
      suspect === 'proxy' &&
      hasEncodingUnrelatedRefusal(origin, response.status)
    ) {
      return response;
    }

    await response.body?.cancel().catch(() => undefined);
    const plain = await base(input, init);
    if (plain.ok) {
      disableCompression(origin);
      aiLogger.warn(
        `[${prefix}] 端点拒绝压缩请求体，已对该端点禁用压缩（status=${response.status}）`,
      );
    } else if (suspect === 'proxy' && plain.status === response.status) {
      // info 未压缩重发同状态非 JSON：确认前置代理拒绝一切请求，锁存跳过后续重发
      const plainText = await peekBodyText(plain);
      if (plainText !== undefined && !isJsonBody(plainText)) {
        markEncodingUnrelatedRefusal(origin, plain.status);
      }
    }
    return plain;
  };
}

/** 按响应状态与体内容分类编码拒绝嫌疑 */
async function classifyResponseSuspect(
  response: Response,
): Promise<RejectionSuspect | undefined> {
  const text = await peekBodyText(response);
  if (text === undefined) return undefined;
  return classifyEncodingRejection(response.status, text);
}

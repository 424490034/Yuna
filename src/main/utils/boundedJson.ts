/**
 * 有界 JSON 读取
 *
 * 用于不可信来源的响应体：读取在越过上限时立即停止，`truncated` 标记正文仍有
 * 剩余；严格 UTF-8 解码后解析 JSON。另提供文本体的字节上限断言，供本地工具
 * 在解析超大 JSON 前快速拒绝，避免一次性展开造成内存与 CPU 峰值。
 */

/** 读取失败类别 */
export type BoundedJsonReadErrorKind = 'missing-body' | 'empty-body' | 'size' | 'invalid-json';

/** 有界 JSON 读取错误 */
export class BoundedJsonReadError extends Error {
  /** 失败类别 */
  readonly kind: BoundedJsonReadErrorKind;

  constructor(kind: BoundedJsonReadErrorKind, options: ErrorOptions = {}) {
    super(`Bounded JSON read failed: ${kind}`, options);
    this.name = 'BoundedJsonReadError';
    this.kind = kind;
  }
}

/** 有界正文读取结果 */
export interface BoundedBody {
  /** 已读取字节（不超过上限） */
  bytes: Uint8Array;
  /** 正文是否仍有剩余 */
  truncated: boolean;
}

/** 归一化上限（负数/非有限值归零） */
function normalizeLimit(maxBytes: number): number {
  return Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : 0;
}

/**
 * 读取响应体，最多 `maxBytes` 字节
 *
 * 达到上限后取消流并返回已读部分；响应无可读正文时返回 null。`signal` 中止时
 * 取消读取并以中止原因拒绝，避免对端不关闭导致调用方永久等待。
 */
export async function readBoundedBody(
  response: Response,
  maxBytes: number,
  options: { signal?: AbortSignal } = {},
): Promise<BoundedBody | null> {
  const reader = response.body?.getReader();
  if (!reader) {
    return null;
  }
  const limit = normalizeLimit(maxBytes);
  let buffer = new Uint8Array(Math.min(limit, 64 * 1024));
  let size = 0;
  let truncated = false;
  const { signal } = options;
  let rejectAbort: ((reason: unknown) => void) | undefined;
  let abortPromise: Promise<never> | undefined;
  const onAbort = (): void => {
    void reader.cancel().catch(() => {});
    rejectAbort?.(signal?.reason);
  };
  if (signal) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
      throw signal.reason;
    }
    abortPromise = new Promise<never>((_resolve, reject) => {
      rejectAbort = reject;
    });
    signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    for (;;) {
      const read = reader.read();
      const result = abortPromise ? await Promise.race([read, abortPromise]) : await read;
      if (result.done) {
        break;
      }
      const accepted = Math.min(result.value.byteLength, limit - size);
      if (size + accepted > buffer.byteLength) {
        const grown = new Uint8Array(Math.min(limit, Math.max(size + accepted, buffer.byteLength * 2)));
        grown.set(buffer.subarray(0, size));
        buffer = grown;
      }
      buffer.set(result.value.subarray(0, accepted), size);
      size += accepted;
      if (accepted < result.value.byteLength) {
        truncated = true;
        // info 正文源可能永不结算取消 Promise，不等待取消以免报告超大正文时挂起
        void reader.cancel().catch(() => {});
        break;
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      reader.releaseLock();
    } catch {
      // info 中止时读取请求可能尚未结算，先取消再释放，失败不影响结果
      await reader.cancel().catch(() => {});
    }
  }
  if (signal?.aborted) {
    throw signal.reason;
  }
  return { bytes: buffer.subarray(0, size), truncated };
}

/** 读取并解析严格的 UTF-8 JSON 响应体（不超过 `maxBytes`） */
export async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const limit = normalizeLimit(maxBytes);
  const declared = response.headers.get('content-length');
  if (declared && Number(declared) > limit) {
    // info 声明长度已超限：取消不等待，直接报告超大正文
    void response.body?.cancel().catch(() => {});
    throw new BoundedJsonReadError('size');
  }
  const body = await readBoundedBody(response, limit);
  if (!body) {
    throw new BoundedJsonReadError('missing-body');
  }
  if (body.truncated) {
    throw new BoundedJsonReadError('size');
  }
  if (body.bytes.byteLength === 0) {
    throw new BoundedJsonReadError('empty-body');
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(body.bytes);
  } catch (cause) {
    throw new BoundedJsonReadError('invalid-json', { cause });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (cause) {
    throw new BoundedJsonReadError('invalid-json', { cause });
  }
}

/** 计算 UTF-8 字节数（不分配编码缓冲） */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const trail = text.charCodeAt(index + 1);
      if (trail >= 0xdc00 && trail <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** 文本体超过字节上限时抛出 size 错误 */
export function assertBoundedJsonSize(text: string, maxBytes: number): void {
  if (utf8ByteLength(text) > normalizeLimit(maxBytes)) {
    throw new BoundedJsonReadError('size');
  }
}

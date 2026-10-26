// info 错误序列化测试
// info 覆盖：普通 Error、AI SDK 错误类型字段提取、非 Error 值、循环引用、bigint

import { serializeError } from '../serializeError';

describe('serializeError', () => {
  // info 普通 Error → 提取 name/message/stack
  it('should serialize plain Error', () => {
    const err = new Error('boom');
    const serialized = serializeError(err);
    expect(serialized.name).toBe('Error');
    expect(serialized.message).toBe('boom');
    expect(serialized.stack).toEqual(expect.any(String));
  });

  // info 非 Error 值 → 仅 message 转字符串
  it('should serialize non-Error value', () => {
    const serialized = serializeError('string error');
    expect(serialized.name).toBeNull();
    expect(serialized.message).toBe('string error');
    expect(serialized.stack).toBeNull();
  });

  // info 数字错误
  it('should serialize number as message', () => {
    const serialized = serializeError(42);
    expect(serialized.message).toBe('42');
  });

  // info null/undefined
  it('should serialize null/undefined', () => {
    expect(serializeError(null).message).toBe('null');
    expect(serializeError(undefined).message).toBe('undefined');
  });

  // info 提取 statusCode（AI SDK API 调用错误）
  it('should extract statusCode from AI_APICallError', () => {
    const err = new Error('API failed');
    // info 模拟 AI SDK 在 error 上挂的 statusCode 字段
    (err as unknown as { statusCode: number }).statusCode = 429;
    const serialized = serializeError(err);
    expect(serialized.statusCode).toBe(429);
  });

  // info 提取 responseBody
  it('should extract responseBody', () => {
    const err = new Error('API error');
    (err as unknown as { responseBody: string }).responseBody = '{"error":"rate limit"}';
    const serialized = serializeError(err);
    expect(serialized.responseBody).toBe('{"error":"rate limit"}');
  });

  // info 提取 url
  it('should extract url', () => {
    const err = new Error('API error');
    (err as unknown as { url: string }).url = 'https://api.openai.com/v1';
    const serialized = serializeError(err);
    expect(serialized.url).toBe('https://api.openai.com/v1');
  });

  // info 提取 isRetryable
  it('should extract isRetryable', () => {
    const err = new Error('transient');
    (err as unknown as { isRetryable: boolean }).isRetryable = true;
    const serialized = serializeError(err);
    expect(serialized.isRetryable).toBe(true);
  });

  // info 提取 toolName（AI_NoSuchToolError）
  it('should extract toolName', () => {
    const err = new Error('No such tool');
    (err as unknown as { toolName: string }).toolName = 'web_search';
    const serialized = serializeError(err);
    expect(serialized.toolName).toBe('web_search');
  });

  // info 提取 text（AI_InvalidToolArgumentsError）
  it('should extract text', () => {
    const err = new Error('Invalid args');
    (err as unknown as { text: string }).text = 'invalid json';
    const serialized = serializeError(err);
    expect(serialized.text).toBe('invalid json');
  });

  // info 提取 finishReason
  it('should extract finishReason', () => {
    const err = new Error('stopped');
    (err as unknown as { finishReason: string }).finishReason = 'length';
    const serialized = serializeError(err);
    expect(serialized.finishReason).toBe('length');
  });

  // info 循环引用安全
  it('should handle circular references', () => {
    const err = new Error('cyclic');
    // info 制造循环引用
    const cyclic = { err, parent: null as unknown as object };
    cyclic.parent = cyclic;
    (err as unknown as { data: object }).data = cyclic;
    // info 不应抛出
    const serialized = serializeError(err);
    expect(serialized.message).toBe('cyclic');
    expect(serialized.data).toBeDefined();
  });

  // info bigint 安全（转为字符串）
  it('should handle bigint fields', () => {
    const err = new Error('big');
    (err as unknown as { data: { count: bigint } }).data = { count: BigInt(123) };
    const serialized = serializeError(err);
    expect(serialized.data).toEqual({ count: '123' });
  });

  // info 提取 errors 数组（AI SDK 复合错误）
  it('should extract errors array', () => {
    const err = new Error('composite');
    (err as unknown as { errors: unknown[] }).errors = [new Error('sub1'), 'str'];
    const serialized = serializeError(err);
    expect(Array.isArray(serialized.errors)).toBe(true);
    expect(serialized.errors).toHaveLength(2);
  });

  // info 嵌套 originalError
  it('should recursively serialize originalError', () => {
    const inner = new Error('root cause');
    const outer = new Error('wrapper');
    (outer as unknown as { originalError: Error }).originalError = inner;
    const serialized = serializeError(outer);
    expect(serialized.originalError).toBeDefined();
    expect((serialized.originalError as { message: string }).message).toBe('root cause');
  });

  // info 提取 cause 字段
  it('should extract cause as string', () => {
    const err = new Error('outer');
    err.cause = 'something failed';
    const serialized = serializeError(err);
    expect(serialized.cause).toBe('something failed');
  });

  // info AiRuntimeError 兼容性（yuan-platform 现有错误类型）
  it('should serialize AiRuntimeError fields', () => {
    const err = new Error('runtime fail');
    // info AiRuntimeError 在 Error 之上挂了 code/detail/retryable/statusCode 字段
    Object.assign(err, {
      code: 'AIRUNTIME_RATE_LIMITED',
      detail: 'rate limited',
      retryable: true,
      statusCode: 429,
    });
    const serialized = serializeError(err);
    expect(serialized.statusCode).toBe(429);
    expect(serialized.isRetryable).toBe(true);
  });

  // info A2.5: cause 摘要 — Error cause 输出 type+message+code 有界摘要
  it('should summarize Error cause as bounded type+message+code', () => {
    const cause = new TypeError('getaddrinfo ENOTFOUND api.example.com');
    (cause as Error & { code?: string }).code = 'ENOTFOUND';
    const err = new Error('outer');
    err.cause = cause;
    const serialized = serializeError(err);
    expect(serialized.cause).toContain('TypeError');
    expect(serialized.cause).toContain('getaddrinfo ENOTFOUND');
    expect(serialized.cause).toContain('code=ENOTFOUND');
  });

  // info A2.5: cause 摘要有界 — 超长 message 截断防体积膨胀
  it('should truncate oversized cause message', () => {
    const cause = new Error('x'.repeat(2000));
    const err = new Error('outer');
    err.cause = cause;
    const serialized = serializeError(err);
    expect(serialized.cause).toBeDefined();
    expect((serialized.cause as string).length).toBeLessThanOrEqual(400);
  });

  // info A2.5: cause 循环引用安全 — 不抛出、不膨胀
  it('should handle circular cause chain safely', () => {
    const a = new Error('a');
    const b = new Error('b');
    a.cause = b;
    b.cause = a;
    const serialized = serializeError(a);
    expect(serialized.message).toBe('a');
    expect(serialized.cause).toContain('b');
  });
});

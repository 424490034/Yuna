/**
 * @jest-environment node
 */
// info 流内错误帧归一测试：状态码、错误码、RPC details 与响应头随错误对象传递
import { buildInBandStreamError, buildRpcEnvelopeText } from '../inBandStreamErrorCore';

describe('buildInBandStreamError 流内错误帧归一', () => {
  it('字符串载荷直接作为消息且无额外结构字段', () => {
    const error = buildInBandStreamError('model not found');
    expect(error.message).toBe('model not found');
    expect((error as unknown as Record<string, unknown>).statusCode).toBeUndefined();
    expect(buildRpcEnvelopeText(error)).toBeUndefined();
  });

  it('Google 形态（code/message/status/details）归一状态码与结构化细节', () => {
    const error = buildInBandStreamError({
      code: 429,
      message: 'quota exceeded',
      status: 'RESOURCE_EXHAUSTED',
      details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [] }],
    });
    const record = error as unknown as Record<string, unknown>;
    expect(error.message).toBe('quota exceeded');
    expect(record.statusCode).toBe(429);
    expect(record.errorStatus).toBe('RESOURCE_EXHAUSTED');
    expect(record.errorCode).toBe('429');
    const envelope = buildRpcEnvelopeText(error);
    expect(envelope).toContain('RESOURCE_EXHAUSTED');
    expect(envelope).toContain('QuotaFailure');
  });

  it('嵌套 error 载荷优先取内层消息与细节', () => {
    const error = buildInBandStreamError({
      error: {
        code: 'insufficient_quota',
        message: 'Insufficient quota',
        details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'QUOTA_EXHAUSTED' }],
      },
    });
    const record = error as unknown as Record<string, unknown>;
    expect(error.message).toBe('Insufficient quota');
    expect(record.errorCode).toBe('insufficient_quota');
    expect(Array.isArray(record.rpcDetails)).toBe(true);
  });

  it('响应头随错误对象携带（x-should-retry 供统一重试裁决）', () => {
    const headers = new Headers({ 'x-should-retry': 'false' });
    const error = buildInBandStreamError({ message: 'boom' }, { headers });
    expect((error as { headers?: Headers }).headers).toBe(headers);
  });

  it('缺失 message 时保留 JSON 摘要，避免空文案', () => {
    const error = buildInBandStreamError({ code: 500 });
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.message).toContain('500');
  });
});

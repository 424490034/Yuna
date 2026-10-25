/**
 * @jest-environment node
 */
// info 网关限流接线单测：放行时不产生响应、限额拒绝时输出方言错误体
import { rateLimitMiddleware } from '../../../../nodeServer/server/gateway/RateLimitMiddleware';
import { applyGatewayRateLimit } from '../rateLimit';

describe('applyGatewayRateLimit', () => {
  beforeEach(() => {
    rateLimitMiddleware.reset('key-limit');
  });

  // info 未配置限额（静态网关 key）直接放行
  it('无速率限制身份放行', () => {
    const request = new Request('http://127.0.0.1:23333/v1/messages');
    const rejection = applyGatewayRateLimit(request, { keyId: 'gateway-static' });
    expect(rejection).toBeNull();
  });

  // info 超出限额返回 429 方言错误体（Anthropic）
  it('Anthropic 路径返回 rate_limit_error 信封', () => {
    const request = new Request('http://127.0.0.1:23333/v1/messages');
    const identity = { keyId: 'key-limit', rateLimitPerMinute: 1 };

    expect(applyGatewayRateLimit(request, identity)).toBeNull();
    const rejection = applyGatewayRateLimit(request, identity);

    expect(rejection).not.toBeNull();
    expect(rejection?.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(rejection?.body).toEqual({
      type: 'error',
      error: {
        type: 'rate_limit_error',
        message: expect.stringContaining('Rate limit exceeded'),
      },
    });
  });

  // info OpenAI 路径返回 rate_limit_error code
  it('OpenAI 路径返回 rate_limit_exceeded 信封', () => {
    const request = new Request('http://127.0.0.1:23333/v1/chat/completions');
    const identity = { keyId: 'key-limit', rateLimitPerMinute: 1 };

    applyGatewayRateLimit(request, identity);
    const rejection = applyGatewayRateLimit(request, identity);

    expect(rejection?.body).toMatchObject({
      error: { type: 'rate_limit_error', code: 'rate_limit_exceeded' },
    });
  });
});

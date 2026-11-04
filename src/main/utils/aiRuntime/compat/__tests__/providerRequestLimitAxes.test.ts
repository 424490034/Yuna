/**
 * 端点级请求限额兼容轴回归：图片限额与准入判定
 *
 * 断言消费者视角：命中协议/厂商时给出限额与准入判定；未命中时不施加任何限制。
 */
import {
  resolveImageAdmission,
  resolveImageLimitAxes,
} from '../providerRequestLimitAxesCore';

describe('resolveImageLimitAxes · 按协议/厂商命中', () => {
  it('anthropic-messages 命中单图边长与字节上限', () => {
    expect(resolveImageLimitAxes({ apiProtocol: 'anthropic-messages' })).toEqual({
      maxImageDimension: 8000,
      maxImagePayloadBytes: 5_000_000,
    });
  });

  it('google-gemini 只命中字节上限（无独立像素上限）', () => {
    expect(resolveImageLimitAxes({ apiProtocol: 'google-gemini' })).toEqual({
      maxImagePayloadBytes: 20_000_000,
    });
  });

  it('协议未命中时按厂商兜底', () => {
    expect(resolveImageLimitAxes({ apiProtocol: 'unknown', vendorId: 'anthropic' })).toEqual({
      maxImageDimension: 8000,
      maxImagePayloadBytes: 5_000_000,
    });
  });

  it('协议与厂商均未命中时返回空对象（不施加限制）', () => {
    expect(resolveImageLimitAxes({ apiProtocol: 'openai-completions', vendorId: 'openai' })).toEqual({});
    expect(resolveImageLimitAxes({})).toEqual({});
  });
});

describe('resolveImageAdmission · 超限拒绝或降级', () => {
  const anthropicAxes = resolveImageLimitAxes({ apiProtocol: 'anthropic-messages' });

  it('在限额内直接接受', () => {
    expect(resolveImageAdmission({ width: 1024, height: 768, bytes: 900_000 }, anthropicAxes)).toEqual({
      action: 'accept',
    });
  });

  it('长边超限时降级为等比缩放到上限', () => {
    const result = resolveImageAdmission(
      { width: 12_000, height: 6_000, bytes: 1_000_000 },
      anthropicAxes,
    );
    expect(result.action).toBe('downscale');
    if (result.action === 'downscale') {
      expect(result.targetDimension).toBe(8000);
      expect(result.message).toContain('8000px');
    }
  });

  it('字节超限时明确拒绝并给话术', () => {
    const result = resolveImageAdmission(
      { width: 1000, height: 1000, bytes: 7_000_000 },
      anthropicAxes,
    );
    expect(result.action).toBe('reject');
    if (result.action === 'reject') {
      expect(result.reason).toBe('payload');
      expect(result.message).toContain('超过当前模型上限');
    }
  });

  it('无任何限额时不判定超限', () => {
    expect(
      resolveImageAdmission({ width: 20_000, height: 20_000, bytes: 50_000_000 }, {}),
    ).toEqual({ action: 'accept' });
  });
});

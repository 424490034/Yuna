/**
 * 子代理 provider 钉住核心单测。
 *
 * 覆盖：钉住/解钉、同厂商账户池轮换放行、跨 provider 拒绝、
 * 钉住不可用时显式回退或显式失败、worker 侧断言。
 */

import {
  applySubagentProviderPin,
  assertSubagentProviderPin,
  judgeSubagentProviderPin,
  normalizeSubagentProviderPin,
  planSubagentProviderPinRecovery,
  readSubagentProviderPin,
  type SubagentProviderPin,
} from '../subagentProviderPinCore';

/** 钉住记录样例 */
const PIN: SubagentProviderPin = {
  providerKey: 'provider-a',
  vendorId: 'vendor-x',
  modelId: 'model-a',
};

describe('normalizeSubagentProviderPin', () => {
  it('归一合法记录并去除空白', () => {
    expect(
      normalizeSubagentProviderPin({
        providerKey: ' provider-a ',
        vendorId: ' vendor-x ',
        modelId: ' model-a ',
      }),
    ).toEqual(PIN);
  });

  it('非法值或空 providerKey 视为未钉住', () => {
    expect(normalizeSubagentProviderPin(undefined)).toBeUndefined();
    expect(normalizeSubagentProviderPin(null)).toBeUndefined();
    expect(normalizeSubagentProviderPin([])).toBeUndefined();
    expect(normalizeSubagentProviderPin({})).toBeUndefined();
    expect(normalizeSubagentProviderPin({ providerKey: '   ' })).toBeUndefined();
  });
});

describe('钉住记录读写', () => {
  it('写入后可读取，解钉后清除', () => {
    const holder: { providerPin?: SubagentProviderPin } = {};
    applySubagentProviderPin(holder, PIN);
    expect(readSubagentProviderPin(holder)).toEqual(PIN);

    applySubagentProviderPin(holder, undefined);
    expect(holder.providerPin).toBeUndefined();
    expect(readSubagentProviderPin(holder)).toBeUndefined();
  });
});

describe('judgeSubagentProviderPin', () => {
  it('未钉住恒兼容', () => {
    expect(judgeSubagentProviderPin({ resolvedProviderKey: 'provider-b' })).toEqual({
      compatible: true,
      reason: 'unpinned',
    });
  });

  it('providerKey 一致视为钉住命中', () => {
    expect(
      judgeSubagentProviderPin({ pin: PIN, resolvedProviderKey: 'provider-a', resolvedVendorId: 'vendor-x' }),
    ).toEqual({ compatible: true, reason: 'matched' });
  });

  it('同厂商账户池轮换放行', () => {
    expect(
      judgeSubagentProviderPin({
        pin: PIN,
        resolvedProviderKey: 'provider-a-account-2',
        resolvedVendorId: 'vendor-x',
        accountPoolRotation: true,
      }),
    ).toEqual({ compatible: true, reason: 'same-vendor-rotation' });
  });

  it('跨厂商账户池轮换拒绝', () => {
    const verdict = judgeSubagentProviderPin({
      pin: PIN,
      resolvedProviderKey: 'provider-b',
      resolvedVendorId: 'vendor-y',
      accountPoolRotation: true,
    });
    expect(verdict.compatible).toBe(false);
    if (!verdict.compatible) {
      expect(verdict.reason).toContain('provider-a');
      expect(verdict.reason).toContain('provider-b');
      expect(verdict.reason).toContain('跨厂商');
    }
  });

  it('非轮换场景跨 provider 拒绝', () => {
    const verdict = judgeSubagentProviderPin({
      pin: PIN,
      resolvedProviderKey: 'provider-b',
      resolvedVendorId: 'vendor-x',
    });
    expect(verdict.compatible).toBe(false);
    if (!verdict.compatible) {
      expect(verdict.reason).toContain('静默切换已禁止');
    }
  });
});

describe('planSubagentProviderPinRecovery', () => {
  it('钉住相容时直接接受', () => {
    expect(
      planSubagentProviderPinRecovery({
        pin: PIN,
        resolvedProviderKey: 'provider-a',
        pinnedModelAvailable: false,
      }),
    ).toEqual({ action: 'accept', reason: 'matched' });
  });

  it('钉住不可用且钉住模型可解析时显式回退', () => {
    const decision = planSubagentProviderPinRecovery({
      pin: PIN,
      resolvedProviderKey: 'provider-b',
      resolvedVendorId: 'vendor-y',
      pinnedModelAvailable: true,
    });
    expect(decision.action).toBe('fallback');
  });

  it('钉住不可用且钉住模型不可解析时显式失败', () => {
    const decision = planSubagentProviderPinRecovery({
      pin: PIN,
      resolvedProviderKey: 'provider-b',
      resolvedVendorId: 'vendor-y',
      pinnedModelAvailable: false,
    });
    expect(decision.action).toBe('fail');
    if (decision.action === 'fail') {
      expect(decision.reason).toContain('provider-a');
    }
  });
});

describe('assertSubagentProviderPin', () => {
  it('相容时静默通过', () => {
    expect(() =>
      assertSubagentProviderPin({ pin: PIN, resolvedProviderKey: 'provider-a' }),
    ).not.toThrow();
  });

  it('跨 provider 时显式抛错', () => {
    expect(() =>
      assertSubagentProviderPin({ pin: PIN, resolvedProviderKey: 'provider-b' }),
    ).toThrow(/provider 钉住校验失败/);
  });
});

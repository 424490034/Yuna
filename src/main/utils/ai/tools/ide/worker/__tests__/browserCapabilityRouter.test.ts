import { routeBrowserCapability } from '../browserCapabilityRouter';

describe('routeBrowserCapability', () => {
  it('外置成功时不调用内置与 CUA', async () => {
    const builtin = jest.fn();
    const cua = jest.fn();
    const result = await routeBrowserCapability({
      request: { action: 'status' },
      external: async () => ({ kind: 'success', value: 'external' }),
      builtin,
      cua,
    });
    expect(result).toEqual({ kind: 'success', source: 'external', value: 'external' });
    expect(builtin).not.toHaveBeenCalled();
    expect(cua).not.toHaveBeenCalled();
  });

  it('能力不可用时按内置、CUA 顺序降级', async () => {
    const calls: string[] = [];
    const result = await routeBrowserCapability({
      request: { action: 'snapshot' },
      external: async () => { calls.push('external'); return { kind: 'unavailable', reason: 'extension-disabled' }; },
      builtin: async () => { calls.push('builtin'); return { kind: 'unavailable', reason: 'engine-missing' }; },
      cua: async () => { calls.push('cua'); return { kind: 'success', value: 'desktop' }; },
    });
    expect(calls).toEqual(['external', 'builtin', 'cua']);
    expect(result).toEqual({ kind: 'success', source: 'cua', value: 'desktop' });
  });

  it('业务错误立即返回且不降级', async () => {
    const businessError = new Error('login required');
    const builtin = jest.fn();
    const result = await routeBrowserCapability({
      request: { action: 'act' },
      external: async () => ({ kind: 'business-error', error: businessError }),
      builtin,
      cua: jest.fn(),
    });
    expect(result).toEqual({ kind: 'business-error', source: 'external', error: businessError });
    expect(builtin).not.toHaveBeenCalled();
  });

  it('三者均不可用时汇总原因', async () => {
    const result = await routeBrowserCapability({
      request: { action: 'open' },
      external: async () => ({ kind: 'unavailable', reason: 'browser-missing' }),
      builtin: async () => ({ kind: 'unavailable', reason: 'engine-missing' }),
      cua: async () => ({ kind: 'unavailable', reason: 'cua-disabled' }),
    });
    expect(result).toEqual({
      kind: 'unavailable',
      reasons: { external: 'browser-missing', builtin: 'engine-missing', cua: 'cua-disabled' },
    });
  });
});

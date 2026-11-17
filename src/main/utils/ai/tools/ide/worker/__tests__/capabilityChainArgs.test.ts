import { normalizeCapabilityChainArgs } from '../capabilityChainArgs';

describe('normalizeCapabilityChainArgs', () => {
  it('缺省 args 的单步补空数组', () => {
    expect(
      normalizeCapabilityChainArgs({ action: 'call', chain: [{ method: 'windows' }] }),
    ).toEqual({ action: 'call', chain: [{ method: 'windows', args: [] }] });
  });

  it('已有 args 与无链入参原样返回', () => {
    const withArgs = { action: 'call', chain: [{ method: 'click', args: [1, 2] }] };
    expect(normalizeCapabilityChainArgs(withArgs)).toBe(withArgs);
    const noChain = { action: 'capabilities' };
    expect(normalizeCapabilityChainArgs(noChain)).toBe(noChain);
  });

  it('非对象入参与非法链结构不抛错', () => {
    expect(normalizeCapabilityChainArgs(undefined)).toBeUndefined();
    expect(normalizeCapabilityChainArgs('x')).toBe('x');
    const invalidChain = { action: 'call', chain: 'bad' };
    expect(normalizeCapabilityChainArgs(invalidChain)).toBe(invalidChain);
  });
});

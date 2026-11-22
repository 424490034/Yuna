import {
  createRpcSecret,
  hasRpcSecret,
  maskRpcSecret,
} from '../rpcSecret';

describe('rpcSecret helpers', () => {
  it('生成 32 位十六进制密钥且每次不同', () => {
    const first = createRpcSecret();
    const second = createRpcSecret();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toMatch(/^[0-9a-f]{32}$/);
    expect(first).not.toBe(second);
  });

  it('仅对非空密钥返回固定掩码', () => {
    const secret = createRpcSecret();
    expect(hasRpcSecret(secret)).toBe(true);
    expect(hasRpcSecret('  ')).toBe(false);
    expect(hasRpcSecret(undefined)).toBe(false);
    expect(maskRpcSecret(secret)).toBe('••••••••••••');
    expect(maskRpcSecret(secret)).not.toContain(secret);
    expect(maskRpcSecret('')).toBe('');
  });
});

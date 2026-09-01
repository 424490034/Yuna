/**
 * @jest-environment node
 */
// info SSRF 防护单元测试
// info 覆盖字面量校验、DNS 解析校验、内网放行开关与 IPv6 括号归一

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock DNS 解析(用例内按需覆写返回值)
const mockLookup = jest.fn();
jest.mock('node:dns/promises', () => ({
  lookup: mockLookup,
}));

import { PrivateNetworkError, resolveAndValidateHost, validateUrlLiteral } from '../ssrfGuard';

// info 清理 DNS mock 状态
beforeEach(() => {
  mockLookup.mockReset();
});

describe('validateUrlLiteral', () => {
  // info 拒绝非 http/https 协议
  it('拒绝非 http/https 协议', () => {
    expect(() => validateUrlLiteral('ftp://example.com')).toThrow('不允许的协议');
    expect(() => validateUrlLiteral('file:///etc/passwd')).toThrow('不允许的协议');
  });

  // info 拒绝携带凭据的 URL
  it('拒绝携带凭据的 URL', () => {
    expect(() => validateUrlLiteral('http://user:pass@example.com')).toThrow('凭据');
  });

  // info 拒绝本地主机名
  it('拒绝本地主机名', () => {
    expect(() => validateUrlLiteral('http://localhost:3000')).toThrow(PrivateNetworkError);
    expect(() => validateUrlLiteral('http://api.localhost')).toThrow(PrivateNetworkError);
  });

  // info 拒绝内网 IPv4 字面量(含环回/私网/链路本地/未指定地址)
  it('拒绝内网 IPv4 字面量', () => {
    const urls = [
      'http://127.0.0.1',
      'http://10.0.0.1',
      'http://192.168.1.1',
      'http://172.16.0.1',
      'http://169.254.169.254/latest/meta-data/',
      'http://0.0.0.0',
    ];
    for (const url of urls) {
      expect(() => validateUrlLiteral(url)).toThrow(PrivateNetworkError);
    }
  });

  // info 拒绝内网 IPv6 字面量(含 IPv4-mapped 形态)
  it('拒绝内网 IPv6 字面量', () => {
    const urls = [
      'http://[::1]',
      'http://[fc00::1]',
      'http://[fe80::1]',
      'http://[::ffff:192.168.1.1]',
    ];
    for (const url of urls) {
      expect(() => validateUrlLiteral(url)).toThrow(PrivateNetworkError);
    }
  });

  // info 放行公网地址并正常返回 URL
  it('放行公网地址', () => {
    const parsed = validateUrlLiteral('https://example.com/path?q=1');
    expect(parsed.hostname).toBe('example.com');
    expect(validateUrlLiteral('http://1.1.1.1/').hostname).toBe('1.1.1.1');
    expect(validateUrlLiteral('http://[2606:4700::1111]/').hostname).toBe('[2606:4700::1111]');
  });

  // info 放行开关打开时允许内网与本地地址
  it('allowPrivateNetwork=true 放行内网与本地地址', () => {
    const options = { allowPrivateNetwork: true };
    expect(validateUrlLiteral('http://127.0.0.1:8080', options).port).toBe('8080');
    expect(validateUrlLiteral('http://localhost:3000', options).hostname).toBe('localhost');
    expect(validateUrlLiteral('http://192.168.1.1', options).hostname).toBe('192.168.1.1');
  });

  // info 放行开关不影响协议与凭据校验
  it('allowPrivateNetwork=true 仍拒绝非法协议与凭据', () => {
    const options = { allowPrivateNetwork: true };
    expect(() => validateUrlLiteral('ftp://127.0.0.1', options)).toThrow('不允许的协议');
    expect(() => validateUrlLiteral('http://u:p@192.168.1.1', options)).toThrow('凭据');
  });
});

describe('resolveAndValidateHost', () => {
  // info 公网 IP 字面量直接返回,不触发 DNS
  it('公网 IP 字面量直接返回', async () => {
    await expect(resolveAndValidateHost('1.1.1.1')).resolves.toBe('1.1.1.1');
    expect(mockLookup).not.toHaveBeenCalled();
  });

  // info 内网 IP 字面量直接拒绝
  it('内网 IP 字面量直接拒绝', async () => {
    await expect(resolveAndValidateHost('192.168.1.1')).rejects.toThrow(PrivateNetworkError);
  });

  // info 带括号的 IPv6 字面量归一后校验
  it('带括号的 IPv6 字面量归一后校验', async () => {
    await expect(resolveAndValidateHost('[::1]')).rejects.toThrow(PrivateNetworkError);
    await expect(resolveAndValidateHost('[2606:4700::1111]')).resolves.toBe('2606:4700::1111');
  });

  // info 域名解析成功返回首个记录
  it('域名解析成功返回首个记录', async () => {
    mockLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    await expect(resolveAndValidateHost('example.com')).resolves.toBe('93.184.216.34');
    expect(mockLookup).toHaveBeenCalledWith('example.com', { all: true });
  });

  // info 任一解析记录命中内网即拒绝
  it('任一解析记录命中内网即拒绝', async () => {
    mockLookup.mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ]);
    await expect(resolveAndValidateHost('example.com')).rejects.toThrow(PrivateNetworkError);
  });

  // info 解析失败包装为友好错误
  it('解析失败包装为友好错误', async () => {
    mockLookup.mockRejectedValue(new Error('ENOTFOUND'));
    await expect(resolveAndValidateHost('no-such.invalid')).rejects.toThrow('域名解析失败');
  });

  // info 放行开关打开时允许内网解析结果
  it('allowPrivateNetwork=true 放行内网解析结果', async () => {
    mockLookup.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    await expect(
      resolveAndValidateHost('localhost', { allowPrivateNetwork: true }),
    ).resolves.toBe('127.0.0.1');
  });
});

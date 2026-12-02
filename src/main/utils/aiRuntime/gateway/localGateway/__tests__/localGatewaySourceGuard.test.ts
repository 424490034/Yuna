// info 本地模型网关局域网来源守卫单测

import {
  isLoopbackOrPrivateAddress,
  isPrivateIPv4,
  screenLanRequestSource,
} from '../localGatewaySourceGuard';

// info 构造带来源地址与 Host 头的伪请求
function fakeRequest(ip: string | undefined, host: string | undefined): Request {
  const request = {
    ip,
    headers: {
      get: (name: string) => (name.toLowerCase() === 'host' ? host ?? null : null),
    },
  };
  return request as unknown as Request;
}

// info 私有网段识别
describe('isPrivateIPv4', () => {
  it('accepts RFC1918 and link-local ranges', () => {
    expect(isPrivateIPv4('10.0.0.2')).toBe(true);
    expect(isPrivateIPv4('172.16.5.4')).toBe(true);
    expect(isPrivateIPv4('172.31.255.1')).toBe(true);
    expect(isPrivateIPv4('192.168.1.8')).toBe(true);
    expect(isPrivateIPv4('169.254.10.1')).toBe(true);
    expect(isPrivateIPv4('::ffff:192.168.1.8')).toBe(true);
  });

  it('rejects public and malformed addresses', () => {
    expect(isPrivateIPv4('8.8.8.8')).toBe(false);
    expect(isPrivateIPv4('172.32.0.1')).toBe(false);
    expect(isPrivateIPv4('not-an-ip')).toBe(false);
    expect(isPrivateIPv4('999.1.1.1')).toBe(false);
  });
});

// info 来源判定
describe('isLoopbackOrPrivateAddress', () => {
  it('treats missing addresses as loopback', () => {
    expect(isLoopbackOrPrivateAddress(undefined)).toBe(true);
  });

  it('accepts loopback, IPv4-mapped loopback and private ranges', () => {
    expect(isLoopbackOrPrivateAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackOrPrivateAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackOrPrivateAddress('192.168.1.8')).toBe(true);
  });

  it('rejects public addresses', () => {
    expect(isLoopbackOrPrivateAddress('8.8.8.8')).toBe(false);
  });
});

// info 局域网来源筛查
describe('screenLanRequestSource', () => {
  const localHosts = ['127.0.0.1', '192.168.1.8'];

  it('allows loopback clients with a loopback host', () => {
    expect(screenLanRequestSource(fakeRequest('127.0.0.1', '127.0.0.1:23400'), localHosts)).toBeUndefined();
  });

  it('allows LAN clients only when Host is one of the local interfaces', () => {
    expect(screenLanRequestSource(fakeRequest('192.168.1.50', '192.168.1.8:23400'), localHosts)).toBeUndefined();
    expect(screenLanRequestSource(fakeRequest('192.168.1.50', 'evil.example.com'), localHosts)).toBe(
      'Forbidden: unexpected Host header',
    );
  });

  it('rejects public source addresses', () => {
    expect(screenLanRequestSource(fakeRequest('8.8.8.8', '192.168.1.8:23400'), localHosts)).toBe(
      'Forbidden: this gateway only accepts loopback or LAN clients',
    );
  });
});

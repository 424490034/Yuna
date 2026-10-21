/**
 * @jest-environment node
 */
// info 网关来源守卫测试：回环判定 / Host 校验 / 请求筛查

import {
  isAllowedHostHeader,
  isLoopbackAddress,
  readRemoteAddress,
  screenRequestSource,
} from '../sourceGuard';

// info 构造带 peer 地址的请求（Node 适配器把 peer 挂在请求对象上）
function requestWithPeer(url: string, peer?: string, host?: string): Request {
  const headers = host ? { host } : undefined;
  const request = new Request(url, { headers });
  Object.defineProperty(request, 'ip', { value: peer, configurable: true });
  return request;
}

describe('isLoopbackAddress', () => {
  it('缺失地址视为回环（进程内调用）', () => {
    expect(isLoopbackAddress(undefined)).toBe(true);
  });

  it('回环地址族判定', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('127.5.5.5')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.10')).toBe(false);
    expect(isLoopbackAddress('::ffff:192.168.1.10')).toBe(false);
  });
});

describe('readRemoteAddress', () => {
  it('优先读取 ip 字段', () => {
    expect(readRemoteAddress(requestWithPeer('http://localhost/', '127.0.0.1'))).toBe('127.0.0.1');
  });

  it('回退读取 socket.remoteAddress', () => {
    const request = new Request('http://localhost/');
    Object.defineProperty(request, 'runtime', {
      value: { node: { req: { socket: { remoteAddress: '10.0.0.2' } } } },
      configurable: true,
    });
    expect(readRemoteAddress(request)).toBe('10.0.0.2');
  });

  it('无 peer 信息返回 undefined', () => {
    expect(readRemoteAddress(new Request('http://localhost/'))).toBeUndefined();
  });
});

describe('isAllowedHostHeader', () => {
  it('回环 Host 通过（含端口与 IPv6）', () => {
    expect(isAllowedHostHeader('localhost:23333')).toBe(true);
    expect(isAllowedHostHeader('127.0.0.1:23333')).toBe(true);
    expect(isAllowedHostHeader('[::1]:23333')).toBe(true);
    expect(isAllowedHostHeader(undefined)).toBe(true);
  });

  it('外部域名 Host 拒绝（DNS rebinding）', () => {
    expect(isAllowedHostHeader('evil.example.com')).toBe(false);
    expect(isAllowedHostHeader('192.168.1.10:23333')).toBe(false);
  });
});

describe('screenRequestSource', () => {
  it('回环 peer + 回环 Host 放行', () => {
    expect(screenRequestSource(requestWithPeer('http://localhost/', '127.0.0.1', 'localhost:23333'))).toBeUndefined();
  });

  it('非回环 peer 拒绝', () => {
    expect(screenRequestSource(requestWithPeer('http://localhost/', '192.168.1.10', 'localhost'))).toContain(
      'loopback',
    );
  });

  it('非回环 Host 拒绝', () => {
    expect(screenRequestSource(requestWithPeer('http://evil.example.com/', '127.0.0.1', 'evil.example.com'))).toContain(
      'Host',
    );
  });
});

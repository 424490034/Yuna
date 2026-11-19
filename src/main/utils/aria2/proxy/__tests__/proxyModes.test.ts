import { isBypassedHost } from '../bypass';
import {
  maskProxyCredentialsInText,
  proxyToAria2Options,
  proxyToElectronConfig,
  proxyToFetchUrl,
  proxyToUrl,
  redactProxyUrl,
  splitProxyCredentials,
} from '../serializers';
import { normalizeProxySettings } from '../settings';
import { validateBypassRules } from '../validation';
import type { ProxySettings } from '../types';

/**
 * 创建代理设置
 * @param patch 覆盖字段
 * @returns 设置
 */
const createSettings = (patch: Partial<ProxySettings> = {}): ProxySettings =>
  normalizeProxySettings({
    enabled: true,
    protocol: 'http',
    host: '127.0.0.1',
    port: 8080,
    user: '',
    password: '',
    bypass: ['localhost', '.example.com'],
    scopes: {
      download: true,
      updateApp: true,
      updateTrackers: true,
      plugins: false,
    },
    ...patch,
  });

describe('HTTP 代理参数映射', () => {
  it('生成 aria2 all-proxy 与 no-proxy', () => {
    const settings = createSettings();
    expect(proxyToAria2Options(settings)).toEqual({
      allProxy: 'http://127.0.0.1:8080',
      noProxy: 'localhost,.example.com',
    });
  });

  it('认证信息编码后进入代理地址，并可拆分为独立凭据', () => {
    const settings = createSettings({
      user: 'user name',
      password: 'p@ss:word',
    });
    const url = proxyToUrl(settings);
    expect(url).toBe(
      'http://user%20name:p%40ss%3Aword@127.0.0.1:8080',
    );
    expect(splitProxyCredentials(url)).toEqual({
      url: 'http://127.0.0.1:8080',
      user: 'user name',
      password: 'p@ss:word',
    });
  });

  it('拒绝包含控制字符的代理字段', () => {
    const settings = { ...createSettings(), host: '127.0.0.1\n' };
    expect(() => proxyToUrl(settings)).toThrow();
  });
});

describe('SOCKS 代理参数映射', () => {
  it('下载交给本地桥接，抓取与应用更新保留 SOCKS5 地址', () => {
    const settings = createSettings({ protocol: 'socks5', port: 1080 });
    expect(proxyToAria2Options(settings)).toBeNull();
    expect(proxyToFetchUrl(settings)).toBe('socks5://127.0.0.1:1080');
    expect(proxyToElectronConfig(settings)).toEqual({
      proxyRules: 'socks5=socks5://127.0.0.1:1080',
      proxyBypassRules: 'localhost,.example.com',
    });
  });
});

describe('no-proxy 规则', () => {
  it('接受域名、后缀、IPv4/IPv6 与 CIDR', () => {
    expect(
      validateBypassRules([
        'localhost',
        '.example.com',
        '192.168.1.0/24',
        '2001:db8::/32',
        '[::1]',
      ]),
    ).toEqual({ ok: true, reason: '' });
  });

  it('拒绝协议、路径、越界 CIDR 与通配符', () => {
    for (const entry of [
      'http://example.com',
      'example.com/path',
      '1.2.3.4/33',
      '*.example.com',
      '-bad.example.com',
    ]) {
      expect(validateBypassRules([entry]).ok).toBe(false);
    }
  });

  it('命中精确域名、后缀域名与网段', () => {
    expect(isBypassedHost('localhost', ['localhost'])).toBe(true);
    expect(isBypassedHost('a.example.com', ['.example.com'])).toBe(true);
    expect(isBypassedHost('192.168.1.9', ['192.168.1.0/24'])).toBe(true);
    expect(isBypassedHost('10.0.0.1', ['192.168.1.0/24'])).toBe(false);
  });
});

describe('认证脱敏', () => {
  it('日志中的代理地址不保留用户名与密码', () => {
    const redacted = redactProxyUrl('http://user:secret@127.0.0.1:8080');
    expect(redacted).not.toContain('user');
    expect(redacted).not.toContain('secret');
    expect(redacted).toContain('127.0.0.1:8080');
  });

  it('任意文本中的代理凭据被替换', () => {
    const text = 'connect socks5://user:secret@127.0.0.1:1080 failed';
    const masked = maskProxyCredentialsInText(text);
    expect(masked).not.toContain('user');
    expect(masked).not.toContain('secret');
    expect(masked).toContain('***:***@');
  });
});

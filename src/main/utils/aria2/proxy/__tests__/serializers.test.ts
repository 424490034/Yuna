import { isBypassedHost } from '../bypass';
import {
  proxyToAria2Options,
  proxyToElectronConfig,
  proxyToFetchUrl,
  proxyToUrl,
} from '../serializers';
import { normalizeProxySettings } from '../settings';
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
    bypass: ['localhost', '.example.com'],
    scopes: {
      download: true,
      updateApp: true,
      updateTrackers: true,
      plugins: false,
    },
    ...patch,
  });

describe('proxy serializers', () => {
  it('按作用域生成不同代理配置', () => {
    const settings = createSettings();
    expect(proxyToAria2Options(settings)).toEqual({
      allProxy: 'http://127.0.0.1:8080',
      noProxy: 'localhost,.example.com',
    });
    expect(proxyToElectronConfig(settings)).toEqual({
      proxyRules: 'http://127.0.0.1:8080',
      proxyBypassRules: 'localhost,.example.com',
    });
    expect(proxyToFetchUrl(settings)).toBe('http://127.0.0.1:8080');
  });

  it('关闭作用域后不返回代理', () => {
    const settings = createSettings({
      scopes: {
        download: false,
        updateApp: false,
        updateTrackers: false,
        plugins: false,
      },
    });
    expect(proxyToAria2Options(settings)).toBeNull();
    expect(proxyToElectronConfig(settings)).toBeNull();
    expect(proxyToFetchUrl(settings)).toBeNull();
  });

  it('SOCKS5 下载代理交给桥接处理', () => {
    const settings = createSettings({ protocol: 'socks5' });
    expect(proxyToAria2Options(settings)).toBeNull();
    expect(proxyToFetchUrl(settings)).toBe('socks5://127.0.0.1:8080');
  });

  it('拒绝控制字符', () => {
    const settings = { ...createSettings(), host: '127.0.0.1\n' };
    expect(() => proxyToUrl(settings)).toThrow();
  });
});

describe('isBypassedHost', () => {
  it('支持精确域名、后缀域名与 CIDR', () => {
    expect(isBypassedHost('localhost', ['localhost'])).toBe(true);
    expect(isBypassedHost('a.example.com', ['.example.com'])).toBe(true);
    expect(isBypassedHost('192.168.1.5', ['192.168.1.0/24'])).toBe(true);
    expect(isBypassedHost('10.0.0.1', ['192.168.1.0/24'])).toBe(false);
  });
});

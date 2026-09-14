import {
  isValidProxyUrl,
  resolveProxyFetch,
  clearProxyFetchCacheForTest,
} from '../proxyFetch';

describe('proxyFetch', () => {
  beforeEach(() => {
    clearProxyFetchCacheForTest();
  });

  describe('isValidProxyUrl', () => {
    it('接受标准 http 代理地址', () => {
      expect(isValidProxyUrl('http://127.0.0.1:7890')).toBe(true);
    });

    it('接受 https 代理地址', () => {
      expect(isValidProxyUrl('https://proxy.example.com:8443')).toBe(true);
    });

    it('接受 socks5 代理地址', () => {
      expect(isValidProxyUrl('socks5://127.0.0.1:1080')).toBe(true);
    });

    it('接受 socks5h 代理地址', () => {
      expect(isValidProxyUrl('socks5h://127.0.0.1:1080')).toBe(true);
    });

    it('接受裸 host:port（Chromium fixed_servers 全协议）', () => {
      expect(isValidProxyUrl('127.0.0.1:7890')).toBe(true);
    });

    it('拒绝空串与纯空白', () => {
      expect(isValidProxyUrl('')).toBe(false);
      expect(isValidProxyUrl('   ')).toBe(false);
    });

    it('拒绝不支持的 scheme', () => {
      expect(isValidProxyUrl('ftp://127.0.0.1:21')).toBe(false);
      expect(isValidProxyUrl('file:///etc/passwd')).toBe(false);
    });

    it('拒绝缺少端口的 scheme 地址', () => {
      expect(isValidProxyUrl('http://127.0.0.1')).toBe(false);
    });
  });

  describe('resolveProxyFetch', () => {
    it('未配置代理时返回 null（走默认 fetch 链）', async () => {
      expect(await resolveProxyFetch(undefined)).toBeNull();
      expect(await resolveProxyFetch('')).toBeNull();
      expect(await resolveProxyFetch('   ')).toBeNull();
    });

    it('非法代理地址返回 null 且不抛异常', async () => {
      expect(await resolveProxyFetch('ftp://127.0.0.1:21')).toBeNull();
    });

    it('非 Electron 环境返回可调用的 fetch（undici dispatcher 兜底）', async () => {
      // info jsdom 环境缺 MessagePort 全局（undici 7 加载依赖），生产主进程为 Node 15+ 自带，无需处理
      (globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
      // info 测试环境无 Electron → 走 globalThis.fetch + ProxyAgent 分支，仍应产出可用 fetch
      const fetchFn = await resolveProxyFetch('http://127.0.0.1:7890');
      expect(fetchFn).not.toBeNull();
      expect(typeof fetchFn).toBe('function');
    });
  });
});

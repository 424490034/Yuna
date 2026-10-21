import {
  checkBrowserAppPath,
  checkBrowserCdpUrl,
  checkCapabilityInput,
} from '../capabilityInputGuard';

describe('capabilityInputGuard', () => {
  describe('checkBrowserAppPath', () => {
    it('缺省路径放行', () => {
      expect(checkBrowserAppPath(undefined).ok).toBe(true);
      expect(checkBrowserAppPath('').ok).toBe(true);
    });

    it('允许已安装浏览器的可执行文件', () => {
      expect(checkBrowserAppPath('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe').ok).toBe(true);
      expect(checkBrowserAppPath('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe').ok).toBe(true);
      expect(checkBrowserAppPath('brave.exe').ok).toBe(true);
    });

    it('拒绝任意可执行文件', () => {
      const check = checkBrowserAppPath('C:\\Windows\\System32\\cmd.exe');
      expect(check.ok).toBe(false);
      expect(check.reason).toContain('仅允许启动已安装的浏览器可执行文件');
    });

    it('拒绝目录逃逸片段', () => {
      const check = checkBrowserAppPath('C:\\browsers\\..\\..\\Windows\\System32\\cmd.exe');
      expect(check.ok).toBe(false);
      expect(check.reason).toContain('上级目录');
    });

    it('拒绝非字符串入参', () => {
      expect(checkBrowserAppPath(123).ok).toBe(false);
    });
  });

  describe('checkBrowserCdpUrl', () => {
    it('缺省端点放行', () => {
      expect(checkBrowserCdpUrl(undefined).ok).toBe(true);
    });

    it('允许回环端点', () => {
      expect(checkBrowserCdpUrl('http://127.0.0.1:9222').ok).toBe(true);
      expect(checkBrowserCdpUrl('http://localhost:9222/json/version').ok).toBe(true);
    });

    it('拒绝远端调试端点', () => {
      const check = checkBrowserCdpUrl('http://192.168.1.10:9222');
      expect(check.ok).toBe(false);
      expect(check.reason).toContain('回环地址');
    });

    it('拒绝非 http 协议与非法 URL', () => {
      expect(checkBrowserCdpUrl('ws://127.0.0.1:9222').ok).toBe(false);
      expect(checkBrowserCdpUrl('not-a-url').ok).toBe(false);
    });
  });

  describe('checkCapabilityInput', () => {
    it('浏览器入参按高风险字段校验', () => {
      expect(
        checkCapabilityInput('browser', { action: 'open', app: { path: 'C:\\x\\cmd.exe' } }).ok,
      ).toBe(false);
      expect(
        checkCapabilityInput('browser', { action: 'open', app: { cdp_url: 'http://10.0.0.1:9222' } })
          .ok,
      ).toBe(false);
      expect(
        checkCapabilityInput('browser', {
          action: 'open',
          app: { path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
        }).ok,
      ).toBe(true);
    });

    it('电脑操作不做浏览器入参校验', () => {
      expect(checkCapabilityInput('computer', { action: 'run' }).ok).toBe(true);
    });
  });
});

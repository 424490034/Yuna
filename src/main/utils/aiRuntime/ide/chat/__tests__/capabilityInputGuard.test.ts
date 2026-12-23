// info 能力工具入参安全校验：浏览器 app 仅接受关键字、回环 CDP 端点或白名单浏览器可执行文件

import {
  checkBrowserApp,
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
      expect(checkBrowserCdpUrl('http://[::1]:9222/json/version').ok).toBe(true);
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

  describe('checkBrowserApp', () => {
    it('缺省 app 放行', () => {
      expect(checkBrowserApp(undefined).ok).toBe(true);
      expect(checkBrowserApp('').ok).toBe(true);
    });

    it('后端关键字放行', () => {
      for (const keyword of ['relay', 'webkit', 'chromium', 'own', 'auto']) {
        expect(checkBrowserApp(keyword).ok).toBe(true);
      }
      expect(checkBrowserApp('tern').ok).toBe(false);
    });

    it('CDP 端点 URL 走回环校验', () => {
      expect(checkBrowserApp('http://127.0.0.1:9222').ok).toBe(true);
      expect(checkBrowserApp('http://10.0.0.1:9222').ok).toBe(false);
      expect(checkBrowserApp('ws://127.0.0.1:9222').ok).toBe(false);
    });

    it('可执行文件路径走白名单校验', () => {
      expect(checkBrowserApp('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe').ok).toBe(true);
      expect(checkBrowserApp('C:\\x\\cmd.exe').ok).toBe(false);
      expect(checkBrowserApp('C:\\browsers\\..\\..\\cmd.exe').ok).toBe(false);
    });

    it('拒绝非字符串与对象形态 app', () => {
      expect(checkBrowserApp(123).ok).toBe(false);
      const objectCheck = checkBrowserApp({ path: 'C:\\x\\chrome.exe' });
      expect(objectCheck.ok).toBe(false);
      expect(objectCheck.reason).toContain('字符串');
    });
  });

  describe('checkCapabilityInput', () => {
    it('浏览器入参按字符串 app 校验', () => {
      expect(checkCapabilityInput('browser', { action: 'open', app: 'relay' }).ok).toBe(true);
      expect(checkCapabilityInput('browser', { action: 'open', app: 'auto' }).ok).toBe(true);
      expect(checkCapabilityInput('browser', { action: 'open', app: 'C:\\x\\cmd.exe' }).ok).toBe(false);
      expect(
        checkCapabilityInput('browser', { action: 'open', app: 'http://10.0.0.1:9222' }).ok,
      ).toBe(false);
      expect(
        checkCapabilityInput('browser', {
          action: 'open',
          app: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        }).ok,
      ).toBe(true);
    });

    it('拒绝对象形态 app（上游只接受字符串）', () => {
      const check = checkCapabilityInput('browser', {
        action: 'open',
        app: { path: 'C:\\x\\chrome.exe' },
      });
      expect(check.ok).toBe(false);
      expect(check.reason).toContain('字符串');
    });

    it('非浏览器能力工具不做浏览器入参校验', () => {
      expect(checkCapabilityInput('computer', { action: 'run' }).ok).toBe(true);
    });
  });
});

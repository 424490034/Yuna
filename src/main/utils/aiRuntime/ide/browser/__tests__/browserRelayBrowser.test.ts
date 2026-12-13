/**
 * @jest-environment node
 */
// info 中继目标浏览器识别：偏好指定浏览器只识别该浏览器，未安装不回退其他浏览器

import { detectDefaultBrowser } from '../browserRelayBrowser';

/** 以路径片段构造存在判断替身 */
function existsFor(fragment: string): (target: string) => Promise<boolean> {
  return async (target) => target.replace(/\\/g, '/').endsWith(fragment);
}

describe('detectDefaultBrowser 偏好识别', () => {
  it('指定 Helium 且已安装时返回 helium 可执行文件', async () => {
    const info = await detectDefaultBrowser('helium', {
      pathExists: existsFor('imput/Helium/Application/chrome.exe'),
    });
    expect(info).toMatchObject({
      kind: 'helium',
      label: 'Helium',
      exePath: expect.stringContaining('chrome.exe'),
    });
    expect(info.missingPreferred).toBeUndefined();
  });

  it('指定浏览器未安装时返回 unsupported 并标记缺失，不回退其他浏览器', async () => {
    const info = await detectDefaultBrowser('helium', {
      pathExists: async () => false,
      readProgId: async () => 'ChromeHTML',
    });
    expect(info).toMatchObject({
      kind: 'unsupported',
      label: 'Helium',
      missingPreferred: true,
      preferred: 'helium',
    });
    expect(info.exePath).toBeUndefined();
  });

  it('指定 Chromium 且已安装时返回 chromium', async () => {
    const info = await detectDefaultBrowser('chromium', {
      pathExists: existsFor('Chromium/Application/chrome.exe'),
    });
    expect(info.kind).toBe('chromium');
    expect(info.exePath).toBeDefined();
  });
});

describe('detectDefaultBrowser 自动识别', () => {
  it('默认浏览器为 Chrome 且存在时返回 chrome', async () => {
    const info = await detectDefaultBrowser('auto', {
      readProgId: async () => 'ChromeHTML',
      pathExists: existsFor('Google/Chrome/Application/chrome.exe'),
    });
    expect(info).toMatchObject({ kind: 'chrome', label: 'Google Chrome' });
    expect(info.exePath).toBeDefined();
  });

  it('默认浏览器为 Edge 但可执行文件缺失时仍返回 edge 且无路径', async () => {
    const info = await detectDefaultBrowser('auto', {
      readProgId: async () => 'MSEdgeHTM',
      pathExists: async () => false,
    });
    expect(info).toMatchObject({ kind: 'edge', label: 'Microsoft Edge' });
    expect(info.exePath).toBeUndefined();
  });

  it('无法识别的默认浏览器返回 unsupported', async () => {
    const info = await detectDefaultBrowser('auto', {
      readProgId: async () => 'FirefoxURL',
    });
    expect(info.kind).toBe('unsupported');
  });
});

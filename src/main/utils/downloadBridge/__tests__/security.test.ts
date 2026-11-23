import {
  assertExtensionOrigin,
  assertSafeDownloadUrl,
  isClientOriginValid,
  isPrivateAddress,
  isPrivateHostname,
  isValidHostHeader,
  sanitizeFilename,
  sanitizeReferer,
  sanitizeUserAgent,
} from '../security';

/** Chromium 扩展 ID */
const EXT_ID = 'a'.repeat(32);

describe('扩展来源校验', () => {
  it('接受与扩展 ID 匹配的 Chromium 来源', () => {
    expect(
      assertExtensionOrigin({
        origin: `chrome-extension://${EXT_ID}`,
        browser: 'chromium',
        extensionId: EXT_ID,
      }),
    ).toBe(`chrome-extension://${EXT_ID}`);
  });

  it('拒绝扩展 ID 与来源不一致的请求', () => {
    expect(() =>
      assertExtensionOrigin({
        origin: `chrome-extension://${'b'.repeat(32)}`,
        browser: 'chromium',
        extensionId: EXT_ID,
      }),
    ).toThrow('扩展 ID 与来源不一致');
  });

  it('拒绝网页与非法来源', () => {
    expect(() =>
      assertExtensionOrigin({
        origin: 'https://example.com',
        browser: 'chromium',
        extensionId: EXT_ID,
      }),
    ).toThrow('扩展来源无效');
    expect(() =>
      assertExtensionOrigin({
        browser: 'chromium',
        extensionId: EXT_ID,
        origin: undefined,
      }),
    ).toThrow('扩展来源无效');
  });

  it('Firefox 来源 UUID 与扩展 ID 必须一致', () => {
    const origin =
      'moz-extension://11111111-2222-3333-4444-555555555555';
    const extensionId = '11111111-2222-3333-4444-555555555555';
    expect(
      assertExtensionOrigin({
        origin,
        browser: 'firefox',
        extensionId,
      }),
    ).toBe(origin);
    expect(
      isClientOriginValid({
        origin,
        browser: 'firefox',
        extensionId,
        storedOrigin: origin,
      }),
    ).toBe(true);
    expect(() =>
      assertExtensionOrigin({
        origin,
        browser: 'firefox',
        extensionId: 'download-bridge@yuna.local',
      }),
    ).toThrow('Firefox 扩展身份必须使用来源 UUID');
  });

  it('校验 Host 头只允许回环地址', () => {
    expect(isValidHostHeader('127.0.0.1:17832', 17832)).toBe(true);
    expect(isValidHostHeader('localhost:17832', 17832)).toBe(true);
    expect(isValidHostHeader('evil.example:17832', 17832)).toBe(false);
    expect(isValidHostHeader('127.0.0.1:17833', 17832)).toBe(false);
  });
});

describe('私网与 SSRF 防护', () => {
  it('识别私网地址与域名', () => {
    expect(isPrivateAddress('127.0.0.1')).toBe(true);
    expect(isPrivateAddress('10.1.2.3')).toBe(true);
    expect(isPrivateAddress('192.168.1.5')).toBe(true);
    expect(isPrivateAddress('172.20.0.1')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateHostname('localhost')).toBe(true);
    expect(isPrivateHostname('nas.local')).toBe(true);
    expect(isPrivateHostname('[::1]')).toBe(true);
    expect(isPrivateHostname('example.com')).toBe(false);
  });

  it('拒绝非白名单协议、凭据与私网地址', async () => {
    await expect(assertSafeDownloadUrl('file:///etc/passwd')).rejects.toThrow(
      '不支持的下载协议',
    );
    await expect(
      assertSafeDownloadUrl('https://user:pass@example.com/file.bin'),
    ).rejects.toThrow('下载地址不允许携带凭据');
    await expect(assertSafeDownloadUrl('http://127.0.0.1/a')).rejects.toThrow(
      '拒绝访问私网或回环地址',
    );
    await expect(assertSafeDownloadUrl('http://[::1]/a')).rejects.toThrow(
      '拒绝访问私网或回环地址',
    );
  });

  it('域名解析到私网时拒绝', async () => {
    await expect(
      assertSafeDownloadUrl('https://downloads.example.com/a.bin', {
        resolveHost: async () => ['10.0.0.8'],
      }),
    ).rejects.toThrow('域名解析结果包含私网地址');
  });

  it('接受公网地址与合法磁力链接', async () => {
    await expect(
      assertSafeDownloadUrl('https://downloads.example.com/a.bin', {
        resolveHost: async () => ['93.184.216.34'],
      }),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      assertSafeDownloadUrl('magnet:?xt=urn:btih:abcdef&dn=demo'),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      assertSafeDownloadUrl('magnet:?dn=demo'),
    ).rejects.toThrow('磁力链接缺少有效 xt 参数');
    await expect(
      assertSafeDownloadUrl('http://192.168.1.10/a.bin', {
        allowPrivateHosts: true,
      }),
    ).resolves.toBeInstanceOf(URL);
  });
});

describe('字段清理', () => {
  it('清理文件名', () => {
    expect(sanitizeFilename('../../evil.bin')).toBe('evil.bin');
    expect(sanitizeFilename('a<b>c.bin')).toBe('a_b_c.bin');
    expect(sanitizeFilename('CON')).toBe('_CON');
  });

  it('拒绝换行注入并过滤私网 Referer', () => {
    expect(sanitizeUserAgent('Agent\r\nX-Injected: 1')).toBe('AgentX-Injected: 1');
    expect(sanitizeUserAgent('x'.repeat(600))).toBeUndefined();
    expect(sanitizeReferer('http://127.0.0.1/page')).toBeUndefined();
    expect(sanitizeReferer('https://example.com/page')).toBe(
      'https://example.com/page',
    );
  });
});

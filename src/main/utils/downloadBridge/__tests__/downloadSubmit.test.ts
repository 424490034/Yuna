import { buildAria2Request } from '../downloadSubmit';

jest.mock('../../aria2/Aria2Application', () => ({
  Aria2Application: {
    configManager: undefined,
    engineClient: undefined,
  },
}));

jest.mock('../../aria2/storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => ({ upsertTaskUris: jest.fn(), findTaskGidsByUri: () => [] }),
}));

/** 公网解析结果 */
const resolvePublic = async (): Promise<string[]> => ['93.184.216.34'];

describe('buildAria2Request', () => {
  it('仅生成白名单字段与引擎选项', async () => {
    const result = await buildAria2Request(
      {
        url: 'https://downloads.example.com/a.bin',
        filename: '../../evil.bin',
        referrer: 'https://example.com/page',
        userAgent: 'TestAgent/1.0',
        cookies: [{ name: 'sid', value: 'secret' }],
        options: { 'on-download-complete': 'rm -rf /' },
      } as never,
      { getDefaultDir: () => '/downloads', resolveHost: resolvePublic },
    );

    expect(result.url).toBe('https://downloads.example.com/a.bin');
    expect(result.outs).toEqual(['evil.bin']);
    expect(result.options).toEqual({
      dir: '/downloads',
      referer: 'https://example.com/page',
      'user-agent': 'TestAgent/1.0',
      header: ['Cookie: sid=secret'],
    });
    expect(Object.keys(result.options).sort()).toEqual([
      'dir',
      'header',
      'referer',
      'user-agent',
    ]);
    expect(result.hasCookies).toBe(true);
  });

  it('显式允许时才接受私网地址', async () => {
    const result = await buildAria2Request(
      { url: 'http://192.168.1.10/file.bin' },
      { resolveHost: resolvePublic, allowPrivateHosts: true },
    );
    expect(result.url).toBe('http://192.168.1.10/file.bin');
  });

  it('拒绝私网地址与非白名单协议', async () => {
    await expect(
      buildAria2Request(
        { url: 'http://192.168.1.10/file.bin' },
        { resolveHost: resolvePublic },
      ),
    ).rejects.toMatchObject({ reason: 'private-url' });
    await expect(
      buildAria2Request(
        { url: 'javascript:alert(1)' },
        { resolveHost: resolvePublic },
      ),
    ).rejects.toMatchObject({
      reason: 'unsupported-protocol',
      code: 'INVALID_URL_SCHEME',
    });
  });

  it('过滤 Cookie 注入与非法格式', async () => {
    const result = await buildAria2Request(
      {
        url: 'https://downloads.example.com/a.bin',
        cookies: [
          { name: 'sid', value: 'bad;value' },
          { name: 'bad name', value: 'x' },
          { name: 'ok', value: '1' },
        ],
        userAgent: 'Agent\r\nInjected: 1',
      },
      { resolveHost: resolvePublic },
    );
    expect(result.options.header).toEqual(['Cookie: ok=1']);
    expect(result.options['user-agent']).toBe('AgentInjected: 1');
    await expect(
      buildAria2Request(
        {
          url: 'https://downloads.example.com/a.bin',
          cookies: { name: 'sid', value: 'x' },
        } as never,
        { resolveHost: resolvePublic },
      ),
    ).rejects.toMatchObject({ reason: 'invalid-url' });
  });

  it('接受磁力链接', async () => {
    const result = await buildAria2Request({
      url: 'magnet:?xt=urn:btih:abcdef&dn=demo',
    });
    expect(result.url).toContain('magnet:?xt=urn:btih:');
    expect(result.options).toEqual({});
  });
});

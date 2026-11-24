import { buildAria2Request } from '../downloadSubmit';
import { createMediaRateLimiter } from '../mediaRateLimit';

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

describe('媒体流下载策略', () => {
  it('携带安全头并生成清单文件名', async () => {
    const result = await buildAria2Request(
      {
        url: 'https://cdn.example.com/path/index.m3u8?token=1',
        referrer: 'https://example.com/watch',
        headers: {
          accept: '*/*',
          origin: 'https://example.com',
          'x-bad': 'drop',
          range: 'bytes=0-1',
        },
        media: { kind: 'hls', playlistType: 'master', variantCount: 3 },
      },
      { resolveHost: resolvePublic },
    );
    expect(result.outs).toEqual(['index.m3u8']);
    expect(result.media).toEqual({
      kind: 'hls',
      playlistType: 'master',
      variantCount: 3,
      masterUrl: undefined,
      drm: undefined,
      encrypted: undefined,
      sourcePage: undefined,
    });
    expect(result.options.header).toEqual([
      'Accept: */*',
      'Origin: https://example.com',
      'Range: bytes=0-1',
    ]);
    expect(result.options.referer).toBe('https://example.com/watch');
  });

  it('拒绝 DRM、非清单地址与非法请求头', async () => {
    await expect(
      buildAria2Request(
        {
          url: 'https://cdn.example.com/index.m3u8',
          media: { kind: 'hls', drm: true },
        },
        { resolveHost: resolvePublic },
      ),
    ).rejects.toMatchObject({ reason: 'media-protected' });

    await expect(
      buildAria2Request(
        {
          url: 'https://cdn.example.com/index.mp4',
          media: { kind: 'hls' },
        },
        { resolveHost: resolvePublic },
      ),
    ).rejects.toMatchObject({ reason: 'media-unsupported' });

    await expect(
      buildAria2Request(
        {
          url: 'https://cdn.example.com/index.m3u8',
          headers: { accept: 'ok\r\nInjected: 1' },
          media: { kind: 'hls' },
        },
        { resolveHost: resolvePublic },
      ),
    ).rejects.toMatchObject({ reason: 'protocol' });
  });
});

describe('媒体流限流', () => {
  it('限制窗口内次数与并发数', () => {
    let now = 1_000;
    const limiter = createMediaRateLimiter({
      now: () => now,
      windowMs: 1_000,
      maxRequests: 2,
      maxConcurrent: 1,
    });
    const release = limiter.begin('client');
    expect(() => limiter.begin('client')).toThrow('媒体流提交过于频繁');
    release();
    const second = limiter.begin('client');
    expect(() => limiter.begin('client')).toThrow('媒体流提交过于频繁');
    second();
    now = 3_000;
    const third = limiter.begin('client');
    third();
  });
});

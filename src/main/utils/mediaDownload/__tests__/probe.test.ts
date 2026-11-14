import {
  MediaProbeError,
  probeMediaManifest,
  type MediaProbeFetcher,
} from '../probe';

/** 创建按地址返回文本的抓取器 */
const createFetcher = (
  contents: Record<string, string>,
  calls: string[] = [],
): MediaProbeFetcher => async (url) => {
  calls.push(url);
  const text = contents[url];
  if (text === undefined) {
    throw new MediaProbeError('media-network', `未配置地址：${url}`);
  }
  return { text, finalUrl: url };
};

/** 媒体清单样例 */
const MEDIA_PLAYLIST = [
  '#EXTM3U',
  '#EXTINF:4,',
  'seg-1.ts',
  '#EXTINF:4,',
  'seg-2.ts',
  '#EXT-X-ENDLIST',
].join('\n');

/** 主清单样例 */
const MASTER_PLAYLIST = [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=800000',
  'low.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2000000',
  'high.m3u8',
].join('\n');

describe('媒体清单探查', () => {
  it('解析媒体清单并校验分片地址', async () => {
    const guard = jest.fn(async () => undefined);
    const result = await probeMediaManifest(
      'https://cdn.example.com/media.m3u8',
      'hls',
      {
        fetcher: createFetcher({
          'https://cdn.example.com/media.m3u8': MEDIA_PLAYLIST,
        }),
        guardUrl: guard,
      },
    );
    expect(result.segmentCount).toBe(2);
    expect(result.durationMs).toBe(8000);
    expect(result.drm).toBe(false);
    expect(result.live).toBe(false);
    expect(guard).toHaveBeenCalledWith(
      'https://cdn.example.com/media.m3u8',
    );
    expect(guard).toHaveBeenCalledWith(
      'https://cdn.example.com/seg-1.ts',
    );
  });

  it('主清单选择最高码率变体并合并结果', async () => {
    const calls: string[] = [];
    const result = await probeMediaManifest(
      'https://cdn.example.com/master.m3u8',
      'hls',
      {
        fetcher: createFetcher(
          {
            'https://cdn.example.com/master.m3u8': MASTER_PLAYLIST,
            'https://cdn.example.com/high.m3u8': MEDIA_PLAYLIST,
          },
          calls,
        ),
        guardUrl: async () => undefined,
      },
    );
    expect(calls).toContain('https://cdn.example.com/high.m3u8');
    expect(calls).not.toContain('https://cdn.example.com/low.m3u8');
    expect(result.variantCount).toBe(2);
    expect(result.segmentCount).toBe(2);
  });

  it('拒绝 DRM 与直播清单', async () => {
    const drmFetcher = createFetcher({
      'https://cdn.example.com/drm.m3u8': [
        '#EXTM3U',
        '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key"',
        '#EXTINF:4,',
        'seg-1.ts',
        '#EXT-X-ENDLIST',
      ].join('\n'),
    });
    await expect(
      probeMediaManifest('https://cdn.example.com/drm.m3u8', 'hls', {
        fetcher: drmFetcher,
        guardUrl: async () => undefined,
      }),
    ).rejects.toMatchObject({ reason: 'media-protected' });

    const liveFetcher = createFetcher({
      'https://cdn.example.com/live.m3u8': [
        '#EXTM3U',
        '#EXTINF:4,',
        'seg-1.ts',
      ].join('\n'),
    });
    await expect(
      probeMediaManifest('https://cdn.example.com/live.m3u8', 'hls', {
        fetcher: liveFetcher,
        guardUrl: async () => undefined,
      }),
    ).rejects.toMatchObject({ reason: 'media-unsupported' });
  });

  it('拒绝超过分片上限的清单', async () => {
    await expect(
      probeMediaManifest('https://cdn.example.com/media.m3u8', 'hls', {
        fetcher: createFetcher({
          'https://cdn.example.com/media.m3u8': MEDIA_PLAYLIST,
        }),
        guardUrl: async () => undefined,
        limits: {
          manifestBytes: 1024 * 1024,
          maxSegments: 1,
          requestTimeoutMs: 1000,
          redirects: 3,
        },
      }),
    ).rejects.toMatchObject({ reason: 'media-limit' });
  });

  it('拒绝私网分片地址', async () => {
    const guard = jest.fn(async (url: string) => {
      if (new URL(url).hostname === '10.0.0.8') {
        throw new MediaProbeError('media-invalid-request', '私网分片');
      }
    });
    await expect(
      probeMediaManifest('https://cdn.example.com/media.m3u8', 'hls', {
        fetcher: createFetcher({
          'https://cdn.example.com/media.m3u8': [
            '#EXTM3U',
            '#EXTINF:4,',
            'https://10.0.0.8/seg-1.ts',
            '#EXT-X-ENDLIST',
          ].join('\n'),
        }),
        guardUrl: guard,
      }),
    ).rejects.toMatchObject({ reason: 'media-invalid-request' });
  });

  it('无法识别的清单返回解析错误', async () => {
    await expect(
      probeMediaManifest('https://cdn.example.com/x.m3u8', 'hls', {
        fetcher: createFetcher({
          'https://cdn.example.com/x.m3u8': 'not a playlist',
        }),
        guardUrl: async () => undefined,
      }),
    ).rejects.toMatchObject({ reason: 'media-parse' });
  });
});

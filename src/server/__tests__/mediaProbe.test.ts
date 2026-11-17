/**
 * @jest-environment node
 */
import { MediaProbeError } from '../../main/utils/mediaDownload/probeTypes';
import type { MediaProbeFetcher } from '../../main/utils/mediaDownload/probeTypes';
import {
  assertSafeMediaUrl,
  mergeMediaLimits,
  probeHeadlessMedia,
} from '../core/media';

/** 媒体清单内容 */
const HLS_PLAYLIST = [
  '#EXTM3U',
  '#EXTINF:4,',
  'seg-1.ts',
  '#EXTINF:4,',
  'seg-2.ts',
  '#EXT-X-ENDLIST',
].join('\n');

/** DASH 清单内容 */
const DASH_MANIFEST = [
  '<MPD mediaPresentationDuration="PT10S">',
  '<Period>',
  '<AdaptationSet contentType="video" mimeType="video/mp4">',
  '<Representation id="v1" bandwidth="2000000" width="1280" height="720">',
  '<SegmentTemplate media="seg-$Number$.m4s" initialization="init.mp4" duration="2" timescale="1" />',
  '</Representation>',
  '</AdaptationSet>',
  '</Period>',
  '</MPD>',
].join('');

/**
 * 创建清单抓取器
 * @param contents 地址与内容映射
 * @returns 抓取器
 */
const createFetcher = (
  contents: Record<string, string>,
): MediaProbeFetcher => async (url) => {
  const text = contents[url];
  if (text === undefined) {
    throw new MediaProbeError('media-network', `未命中地址：${url}`);
  }
  return { text, finalUrl: url };
};

/** 媒体限制 */
const limits = mergeMediaLimits();

describe('Headless 媒体探测', () => {
  it('解析 HLS 媒体清单', async () => {
    const result = await probeHeadlessMedia(
      'https://cdn.example.com/media.m3u8',
      'hls',
      {
        headers: {},
        limits,
        fetcher: createFetcher({
          'https://cdn.example.com/media.m3u8': HLS_PLAYLIST,
        }),
      },
    );
    expect(result.kind).toBe('hls');
    expect(result.segmentCount).toBe(2);
    expect(result.durationMs).toBe(8000);
    expect(result.drm).toBe(false);
    expect(result.live).toBe(false);
  });

  it('解析 DASH 清单并计算分片', async () => {
    const result = await probeHeadlessMedia(
      'https://cdn.example.com/media.mpd',
      'dash',
      {
        headers: {},
        limits,
        fetcher: createFetcher({
          'https://cdn.example.com/media.mpd': DASH_MANIFEST,
        }),
      },
    );
    expect(result.kind).toBe('dash');
    expect(result.variantCount).toBe(1);
    expect(result.segmentCount).toBe(5);
    expect(result.durationMs).toBe(10000);
  });

  it('拒绝 DRM 与直播清单', async () => {
    await expect(
      probeHeadlessMedia('https://cdn.example.com/drm.m3u8', 'hls', {
        headers: {},
        limits,
        fetcher: createFetcher({
          'https://cdn.example.com/drm.m3u8': [
            '#EXTM3U',
            '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key"',
            '#EXTINF:4,',
            'seg-1.ts',
            '#EXT-X-ENDLIST',
          ].join('\n'),
        }),
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_DRM_PROTECTED' });

    await expect(
      probeHeadlessMedia('https://cdn.example.com/live.m3u8', 'hls', {
        headers: {},
        limits,
        fetcher: createFetcher({
          'https://cdn.example.com/live.m3u8': [
            '#EXTM3U',
            '#EXTINF:4,',
            'seg-1.ts',
          ].join('\n'),
        }),
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_UNSUPPORTED' });
  });

  it('拒绝私网入口地址', async () => {
    await expect(
      assertSafeMediaUrl('http://127.0.0.1/media.m3u8'),
    ).rejects.toMatchObject({ code: 'MEDIA_PRIVATE_HOST' });

    await expect(
      assertSafeMediaUrl('ftp://cdn.example.com/media.m3u8'),
    ).rejects.toMatchObject({ code: 'MEDIA_INVALID_REQUEST' });
  });
});

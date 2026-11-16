import { isMediaLink, resolveMediaKindFromUrl } from '../mediaUrl';

describe('媒体链接识别', () => {
  it('识别 HLS 清单', () => {
    expect(resolveMediaKindFromUrl('https://cdn.example.com/master.m3u8')).toBe(
      'hls',
    );
    expect(
      resolveMediaKindFromUrl('https://cdn.example.com/master.M3U8?token=1'),
    ).toBe('hls');
    expect(isMediaLink('https://cdn.example.com/master.m3u8')).toBe(true);
  });

  it('识别 DASH 清单', () => {
    expect(resolveMediaKindFromUrl('https://cdn.example.com/video.mpd')).toBe(
      'dash',
    );
    expect(resolveMediaKindFromUrl('https://cdn.example.com/a/v.mpd?a=1')).toBe(
      'dash',
    );
  });

  it('忽略非媒体与非 http 链接', () => {
    expect(resolveMediaKindFromUrl('https://cdn.example.com/video.mp4')).toBe(
      null,
    );
    expect(resolveMediaKindFromUrl('magnet:?xt=urn:btih:abc')).toBe(null);
    expect(resolveMediaKindFromUrl('file:///C:/video.m3u8')).toBe(null);
    expect(resolveMediaKindFromUrl('not a url')).toBe(null);
    expect(resolveMediaKindFromUrl('')).toBe(null);
    expect(isMediaLink('https://cdn.example.com/video.mp4')).toBe(false);
  });
});

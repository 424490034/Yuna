import { createRequire } from 'node:module';
import path from 'node:path';

/** HLS 解析结果 */
interface ParsedMedia {
  /** 清单类型 */
  playlistType: string;
  /** 变体列表 */
  variants: Array<{ url: string; bandwidth: number }>;
  /** 提交地址 */
  mediaUrl: string;
  /** 主清单地址 */
  masterUrl?: string;
  /** 是否加密 */
  encrypted: boolean;
  /** 是否 DRM */
  drm: boolean;
  /** 是否直播 */
  dynamic?: boolean;
}

/** 媒体策略模块 */
interface MediaPolicy {
  /** 识别媒体地址 */
  classifyMediaUrl: (
    url: string,
  ) => { kind: string; stream?: string } | null;
  /** 解析 HLS */
  parseHlsPlaylist: (text: string, baseUrl: string) => ParsedMedia | null;
  /** 解析 DASH */
  parseDashManifest: (text: string, baseUrl: string) => ParsedMedia | null;
  /** 生成文件名 */
  buildFilename: (sourcePage: string, stream: string) => string;
  /** 过滤安全请求头 */
  pickSafeRequestHeaders: (
    headers: Array<{ name: string; value: string }>,
  ) => Record<string, string> | undefined;
  /** 构建去重键 */
  buildDedupKey: (tabId: number, url: string) => string;
  /** 内容类型识别 */
  streamFromContentType: (value: string) => string | null;
}

/** Node 环境 require */
const nodeRequire = createRequire(__filename);

/** 媒体策略模块 */
const policy = nodeRequire(
  path.join(
    __dirname,
    '../../../../../resources/download-extension/shared/media-policy.js',
  ),
) as MediaPolicy;

/** HLS 主清单 */
const HLS_MASTER = [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360',
  'low/index.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1920x1080',
  'high/index.m3u8',
].join('\n');

/** HLS 媒体清单 */
const HLS_MEDIA = [
  '#EXTM3U',
  '#EXT-X-TARGETDURATION:6',
  '#EXTINF:6.0,',
  'segment-1.ts',
  '#EXTINF:6.0,',
  'segment-2.ts',
  '#EXT-X-ENDLIST',
].join('\n');

describe('扩展媒体策略', () => {
  it('识别清单与分片，忽略普通文件', () => {
    expect(policy.classifyMediaUrl('https://cdn.example.com/a.m3u8?token=1')).toEqual({
      kind: 'manifest',
      stream: 'hls',
    });
    expect(policy.classifyMediaUrl('https://cdn.example.com/a.mpd')).toEqual({
      kind: 'manifest',
      stream: 'dash',
    });
    expect(policy.classifyMediaUrl('https://cdn.example.com/a.ts')).toEqual({
      kind: 'segment',
    });
    expect(policy.classifyMediaUrl('https://cdn.example.com/a.bin')).toBeNull();
    expect(policy.streamFromContentType('application/vnd.apple.mpegurl')).toBe(
      'hls',
    );
    expect(policy.streamFromContentType('application/dash+xml')).toBe('dash');
  });

  it('提取 HLS 主清单最高码率并解析相对地址', () => {
    const parsed = policy.parseHlsPlaylist(
      HLS_MASTER,
      'https://cdn.example.com/path/master.m3u8',
    );
    expect(parsed?.playlistType).toBe('master');
    expect(parsed?.variants).toHaveLength(2);
    expect(parsed?.mediaUrl).toBe(
      'https://cdn.example.com/path/high/index.m3u8',
    );
    expect(parsed?.masterUrl).toBe(
      'https://cdn.example.com/path/master.m3u8',
    );
    expect(parsed?.drm).toBe(false);
  });

  it('识别 HLS 媒体清单与加密 / DRM', () => {
    const media = policy.parseHlsPlaylist(
      HLS_MEDIA,
      'https://cdn.example.com/media.m3u8',
    );
    expect(media?.playlistType).toBe('media');
    expect(media?.mediaUrl).toBe('https://cdn.example.com/media.m3u8');
    expect(media?.encrypted).toBe(false);

    const encrypted = policy.parseHlsPlaylist(
      [
        '#EXTM3U',
        '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
        '#EXTINF:4,',
        'a.ts',
      ].join('\n'),
      'https://cdn.example.com/e.m3u8',
    );
    expect(encrypted?.encrypted).toBe(true);
    expect(encrypted?.drm).toBe(false);

    const drm = policy.parseHlsPlaylist(
      [
        '#EXTM3U',
        '#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT="com.apple.streamingkeydelivery"',
        '#EXTINF:4,',
        'a.ts',
      ].join('\n'),
      'https://cdn.example.com/d.m3u8',
    );
    expect(drm?.drm).toBe(true);
  });

  it('拒绝非清单文本并识别 DASH 保护', () => {
    expect(
      policy.parseHlsPlaylist('not a playlist', 'https://example.com/a.m3u8'),
    ).toBeNull();
    const dash = policy.parseDashManifest(
      [
        '<MPD type="static">',
        '<ContentProtection schemeIdUri="urn:uuid:edef8ba9" />',
        '<Representation id="1" />',
        '</MPD>',
      ].join(''),
      'https://cdn.example.com/stream.mpd',
    );
    expect(dash?.drm).toBe(true);
    expect(dash?.playlistType).toBe('master');
    expect(
      policy.parseDashManifest('<html></html>', 'https://example.com/a.mpd'),
    ).toBeNull();
  });

  it('生成安全文件名、请求头与去重键', () => {
    expect(
      policy.buildFilename('https://example.com/watch/My%20Video.html', 'hls'),
    ).toBe('My Video.m3u8');
    expect(policy.buildFilename('https://example.com/', 'dash')).toBe(
      'media.mpd',
    );
    expect(
      policy.pickSafeRequestHeaders([
        { name: 'Accept', value: '*/*' },
        { name: 'Referer', value: 'https://example.com/page' },
        { name: 'X-Bad', value: '1' },
        { name: 'Range', value: 'bytes=0-1\r\nX: 1' },
      ]),
    ).toEqual({ accept: '*/*', referer: 'https://example.com/page' });
    expect(policy.buildDedupKey(3, 'https://cdn.example.com/a.m3u8#frag')).toBe(
      '3|https://cdn.example.com/a.m3u8',
    );
  });
});

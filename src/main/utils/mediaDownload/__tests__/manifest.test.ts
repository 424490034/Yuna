import {
  inspectDashManifest,
  inspectHlsManifest,
  parseIsoDurationMs,
} from '../manifest';

describe('HLS 清单解析', () => {
  it('统计分片、时长与 AES-128 密钥地址', () => {
    const result = inspectHlsManifest(
      [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
        '#EXTINF:3.5,',
        'seg-1.ts',
        '#EXTINF:2.5,',
        'seg-2.ts',
        '#EXT-X-ENDLIST',
      ].join('\n'),
    );
    expect(result.playlistType).toBe('media');
    expect(result.segmentCount).toBe(2);
    expect(result.durationMs).toBe(6000);
    expect(result.encrypted).toBe(true);
    expect(result.drm).toBe(false);
    expect(result.live).toBe(false);
    expect(result.urls).toEqual(
      expect.arrayContaining(['key.bin', 'seg-1.ts', 'seg-2.ts']),
    );
  });

  it('识别 SAMPLE-AES 与 DRM 关键字', () => {
    const result = inspectHlsManifest(
      [
        '#EXTM3U',
        '#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="skd://key"',
        '#EXTINF:4,',
        'seg-1.ts',
        '#EXT-X-ENDLIST',
      ].join('\n'),
    );
    expect(result.encrypted).toBe(true);
    expect(result.drm).toBe(true);
  });

  it('识别主清单与变体码率', () => {
    const result = inspectHlsManifest(
      [
        '#EXTM3U',
        '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720',
        'low/index.m3u8',
        '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1920x1080',
        'high/index.m3u8',
      ].join('\n'),
    );
    expect(result.playlistType).toBe('master');
    expect(result.variantCount).toBe(2);
    expect(result.variants[1]).toEqual({
      url: 'high/index.m3u8',
      bandwidth: 2000000,
      resolution: '1920x1080',
    });
  });

  it('缺少 ENDLIST 时标记为直播', () => {
    const result = inspectHlsManifest(
      ['#EXTM3U', '#EXTINF:4,', 'seg-1.ts'].join('\n'),
    );
    expect(result.live).toBe(true);
  });
});

describe('DASH 清单解析', () => {
  it('识别 DRM、动态清单与分片数量', () => {
    const result = inspectDashManifest(
      [
        '<MPD type="dynamic" mediaPresentationDuration="PT12S">',
        '<ContentProtection schemeIdUri="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed" />',
        '<BaseURL>https://cdn.example.com/</BaseURL>',
        '<SegmentTemplate timescale="1000" duration="4000" media="seg-$Number$.m4s" />',
        '<Representation id="1" bandwidth="1000000" />',
        '</MPD>',
      ].join(''),
    );
    expect(result.playlistType).toBe('master');
    expect(result.drm).toBe(true);
    expect(result.encrypted).toBe(true);
    expect(result.live).toBe(true);
    expect(result.variantCount).toBe(1);
    expect(result.segmentCount).toBe(3);
    expect(result.urls).toEqual(
      expect.arrayContaining([
        'https://cdn.example.com/',
        'seg-$Number$.m4s',
      ]),
    );
  });

  it('叠加 SegmentTimeline 重复次数', () => {
    const result = inspectDashManifest(
      [
        '<MPD mediaPresentationDuration="PT10S">',
        '<SegmentTemplate timescale="1000" media="seg.m4s">',
        '<SegmentTimeline><S d="2000" r="2" /><S d="2000" /></SegmentTimeline>',
        '</SegmentTemplate>',
        '</MPD>',
      ].join(''),
    );
    expect(result.segmentCount).toBe(4);
  });

  it('解析 ISO8601 时长', () => {
    expect(parseIsoDurationMs('PT1H2M3.5S')).toBe(3_723_500);
    expect(parseIsoDurationMs('P1DT1S')).toBe(86_401_000);
    expect(parseIsoDurationMs('invalid')).toBe(0);
  });
});

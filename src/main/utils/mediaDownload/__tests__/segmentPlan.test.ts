import { parseDashSegmentPlan } from '../dashSegmentPlan';
import { parseHlsMediaPlan, selectHlsVariant } from '../hlsSegmentPlan';

/** HLS 媒体清单 */
const HLS_MEDIA = `#EXTM3U
#EXT-X-VERSION:4
#EXT-X-TARGETDURATION:6
#EXT-X-MEDIA-SEQUENCE:7
#EXT-X-MAP:URI="init.mp4"
#EXT-X-KEY:METHOD=AES-128,URI="https://cdn.example.com/key",IV=0x0102030405060708090a0b0c0d0e0f10
#EXTINF:6,
#EXT-X-BYTERANGE:1000@0
seg.ts
#EXTINF:4,
#EXT-X-BYTERANGE:500
seg.ts
#EXT-X-ENDLIST
`;

describe('HLS 分段计划', () => {
  it('解析初始化分片、字节范围、序号与 AES-128 密钥', () => {
    const plan = parseHlsMediaPlan(HLS_MEDIA, 'https://cdn.example.com/a.m3u8');
    expect(plan.kind).toBe('hls');
    expect(plan.tracks).toHaveLength(1);
    const track = plan.tracks[0];
    expect(track.container).toBe('mp4');
    expect(track.init?.url).toBe('https://cdn.example.com/init.mp4');
    expect(track.segments).toHaveLength(2);
    expect(track.segments[0].range).toEqual({ offset: 0, length: 1000 });
    expect(track.segments[1].range).toEqual({ offset: 1000, length: 500 });
    expect(track.segments[0].sequence).toBe(7);
    expect(track.segments[1].sequence).toBe(8);
    expect(track.segments[0].key?.method).toBe('AES-128');
    expect(track.segments[0].key?.iv).toBe(
      '0102030405060708090a0b0c0d0e0f10',
    );
    expect(plan.durationMs).toBe(10000);
  });

  it('选择最高码率变体并解析音频组', () => {
    const master = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=800000,AUDIO="aac"
low.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2000000,AUDIO="aac"
high.m3u8
`;
    const selection = selectHlsVariant(
      master,
      'https://cdn.example.com/master.m3u8',
    );
    expect(selection).toEqual({
      videoUrl: 'https://cdn.example.com/high.m3u8',
      audioUrl: 'https://cdn.example.com/audio.m3u8',
    });
  });

  it('拒绝 SAMPLE-AES 与直播清单', () => {
    expect(() =>
      parseHlsMediaPlan(
        '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k"\n#EXTINF:6,\nseg.ts\n#EXT-X-ENDLIST\n',
        'https://cdn.example.com/a.m3u8',
      ),
    ).toThrow('SAMPLE-AES');
    expect(() =>
      parseHlsMediaPlan(
        '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nseg.ts\n',
        'https://cdn.example.com/a.m3u8',
      ),
    ).toThrow('直播');
  });
});

describe('DASH 分段计划', () => {
  it('解析模板与时间线分片', () => {
    const mpd = `<?xml version="1.0"?>
<MPD type="static" mediaPresentationDuration="PT12S">
  <Period>
    <AdaptationSet contentType="video">
      <SegmentTemplate timescale="1" duration="4" startNumber="1"
        initialization="init-$RepresentationID$.mp4"
        media="seg-$Number$.m4s" />
      <Representation id="v1" bandwidth="2000000" codecs="avc1" width="1280" height="720" />
    </AdaptationSet>
    <AdaptationSet contentType="audio">
      <SegmentTemplate timescale="1" duration="6" startNumber="1"
        initialization="a-init.mp4" media="a-$Number$.m4s" />
      <Representation id="a1" bandwidth="128000" codecs="mp4a" />
    </AdaptationSet>
  </Period>
</MPD>`;
    const plan = parseDashSegmentPlan(mpd, 'https://cdn.example.com/stream.mpd');
    expect(plan.kind).toBe('dash');
    expect(plan.tracks).toHaveLength(2);
    const video = plan.tracks.find((track) => track.role === 'video');
    const audio = plan.tracks.find((track) => track.role === 'audio');
    expect(video?.init?.url).toBe(
      'https://cdn.example.com/init-v1.mp4',
    );
    expect(video?.segments.map((segment) => segment.url)).toEqual([
      'https://cdn.example.com/seg-1.m4s',
      'https://cdn.example.com/seg-2.m4s',
      'https://cdn.example.com/seg-3.m4s',
    ]);
    expect(audio?.segments).toHaveLength(2);
  });

  it('拒绝动态清单与 DRM 保护清单', () => {
    expect(() =>
      parseDashSegmentPlan(
        '<MPD type="dynamic"><Period></Period></MPD>',
        'https://cdn.example.com/live.mpd',
      ),
    ).toThrow('直播');
    expect(() =>
      parseDashSegmentPlan(
        '<MPD type="static"><Period><ContentProtection /></Period></MPD>',
        'https://cdn.example.com/drm.mpd',
      ),
    ).toThrow('DRM');
  });
});

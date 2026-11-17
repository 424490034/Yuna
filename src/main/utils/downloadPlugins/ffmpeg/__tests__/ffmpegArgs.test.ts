import {
  buildExtractAudioArgs,
  buildMergeStreamsArgs,
  buildProbeArgs,
  buildThumbnailArgs,
  buildTranscodeArgs,
  readTimeoutMs,
} from '../ffmpegArgs';
import { assertSafeFfmpegArgs } from '../ffmpegArgsValidation';

describe('FFmpeg 参数构造', () => {
  it('转码参数包含本地输入白名单且禁止覆盖', () => {
    const argv = buildTranscodeArgs('/tmp/in.mp4', '/tmp/out.mp4', {});
    expect(argv).toContain('-nostdin');
    expect(argv).toContain('-protocol_whitelist');
    expect(argv).toContain('-format_whitelist');
    expect(argv).toContain('-n');
    expect(argv).not.toContain('-y');
    expect(argv).toContain('libx264');
    expect(argv).toContain('aac');
  });

  it('音轨提取与合并使用受控参数', () => {
    const audio = buildExtractAudioArgs('/tmp/in.mp4', '/tmp/out.mp3', 'mp3');
    expect(audio).toContain('libmp3lame');
    expect(audio).toContain('-vn');
    const merged = buildMergeStreamsArgs(
      '/tmp/v.mp4',
      '/tmp/a.m4a',
      '/tmp/out.mp4',
    );
    expect(merged.filter((item) => item === '-i')).toHaveLength(2);
    expect(merged).toContain('0:v:0');
    expect(merged).toContain('1:a:0');
  });

  it('缩略图参数由宿主生成缩放表达式', () => {
    const argv = buildThumbnailArgs('/tmp/in.mp4', '/tmp/out.jpg', {
      timestampSec: 3,
      width: 320,
    });
    expect(argv).toContain('-ss');
    expect(argv).toContain('3');
    expect(argv).toContain('-frames:v');
    expect(argv).toContain('scale=320:-1');
  });

  it('探测参数不包含输出文件', () => {
    expect(buildProbeArgs('/tmp/in.mp4')).toEqual([
      '-nostdin',
      '-protocol_whitelist',
      'file',
      '-format_whitelist',
      'mov,matroska,webm,avi,mpegts,mpegvideo,mpeg,aac,mp3,flac,ogg,wav,flv',
      '-i',
      '/tmp/in.mp4',
    ]);
  });

  it('拒绝危险参数与非法编码', () => {
    expect(() => assertSafeFfmpegArgs(['-y'])).toThrow('被禁止');
    expect(() => assertSafeFfmpegArgs(['-filter_complex'])).toThrow('被禁止');
    expect(() => assertSafeFfmpegArgs(['movie=/tmp/a.mp4'])).toThrow(
      '被禁止',
    );
    expect(() => assertSafeFfmpegArgs(['https://example.com/a.mp4'])).toThrow(
      '被禁止',
    );
    expect(() =>
      buildTranscodeArgs('/tmp/in.mp4', '/tmp/out.mp4', {
        videoCodec: 'copy;rm',
      }),
    ).toThrow('视频编码不受支持');
  });

  it('超时参数在允许范围内收敛', () => {
    expect(readTimeoutMs(undefined)).toBe(60_000);
    expect(readTimeoutMs(50)).toBe(100);
    expect(readTimeoutMs(10 * 60 * 60_000)).toBe(60 * 60_000);
    expect(() => readTimeoutMs('1000')).toThrow('超时参数不合法');
  });
});

/**
 * videoMetadataCore 测试 — 容器识别、帧率解析与 ffprobe 输出解析（TDD）。
 */
import { describe, expect, it } from '@jest/globals';

import {
  buildProbeArgs,
  isEmptyVideoMetadata,
  isVideoPath,
  parseFrameRate,
  parseVideoMetadata,
  videoMimeForPath,
} from '../videoMetadataCore';

/** 探测输出样例 */
const SAMPLE_PROBE = JSON.stringify({
  format: { duration: '60.5', format_name: 'mov,mp4,m4a' },
  streams: [
    {
      codec_type: 'video',
      codec_name: 'h264',
      width: 1920,
      height: 1080,
      avg_frame_rate: '30000/1001',
      r_frame_rate: '30/1',
    },
    { codec_type: 'audio', codec_name: 'aac' },
  ],
});

describe('isVideoPath / videoMimeForPath', () => {
  it('识别常见视频容器且大小写无关', () => {
    expect(isVideoPath('clip.MP4')).toBe(true);
    expect(isVideoPath('/tmp/movie.mkv')).toBe(true);
    expect(isVideoPath('image.png')).toBe(false);
    expect(isVideoPath('noext')).toBe(false);
  });

  it('返回容器 MIME', () => {
    expect(videoMimeForPath('a.webm')).toBe('video/webm');
    expect(videoMimeForPath('a.txt')).toBeUndefined();
  });
});

describe('parseFrameRate', () => {
  it('解析分数与纯数值帧率', () => {
    expect(parseFrameRate('30000/1001')).toBeCloseTo(29.97, 2);
    expect(parseFrameRate('25')).toBe(25);
    expect(parseFrameRate('0/0')).toBeUndefined();
    expect(parseFrameRate('abc')).toBeUndefined();
  });
});

describe('parseVideoMetadata', () => {
  it('解析时长、分辨率、帧率与编码', () => {
    const metadata = parseVideoMetadata(SAMPLE_PROBE);
    expect(metadata.durationSec).toBeCloseTo(60.5, 3);
    expect(metadata.videoCodec).toBe('h264');
    expect(metadata.audioCodec).toBe('aac');
    expect(metadata.width).toBe(1920);
    expect(metadata.height).toBe(1080);
    expect(metadata.fps).toBeCloseTo(29.97, 2);
    expect(metadata.formatName).toBe('mov,mp4,m4a');
    expect(isEmptyVideoMetadata(metadata)).toBe(false);
  });

  it('无效 JSON 返回空元数据且不影响后续流程', () => {
    const metadata = parseVideoMetadata('not json');
    expect(isEmptyVideoMetadata(metadata)).toBe(true);
  });

  it('无音轨时音频编码为空', () => {
    const metadata = parseVideoMetadata(
      JSON.stringify({
        format: { duration: '1.0' },
        streams: [{ codec_type: 'video', codec_name: 'vp9', width: 640, height: 360 }],
      }),
    );
    expect(metadata.audioCodec).toBeUndefined();
    expect(metadata.fps).toBeUndefined();
  });
});

describe('buildProbeArgs', () => {
  it('只请求必要字段并输出 JSON', () => {
    const args = buildProbeArgs('C:/tmp/clip.mp4');
    expect(args).toEqual(expect.arrayContaining(['-v', 'error', '-of', 'json']));
    expect(args).toContain('-show_entries');
    expect(args[args.length - 1]).toBe('C:/tmp/clip.mp4');
  });
});

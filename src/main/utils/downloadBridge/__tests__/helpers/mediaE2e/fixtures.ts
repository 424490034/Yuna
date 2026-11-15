import { createCipheriv } from 'node:crypto';

/** HLS 单个分片明文字节数 */
export const HLS_SEGMENT_BYTES = 128 * 1024;

/** HLS 分片数量 */
export const HLS_SEGMENT_COUNT = 4;

/** HLS 起始媒体序号 */
export const HLS_START_SEQUENCE = 5;

/** HLS AES-128 密钥 */
export const HLS_KEY = Buffer.from('00112233445566778899aabbccddeeff', 'hex');

/** HLS 初始化分片内容 */
export const HLS_INIT_BYTES = Buffer.from('HLS-INIT-MAP:', 'ascii');

/** DASH 初始化分片字节数 */
export const DASH_INIT_BYTES = 256;

/** DASH 单个分片字节数 */
export const DASH_SEGMENT_BYTES = 1024;

/** DASH 分片数量 */
export const DASH_SEGMENT_COUNT = 4;

/**
 * 生成确定性 HLS 明文分片
 * @param index 分片索引
 * @returns 分片明文
 */
export const hlsPlainSegment = (index: number): Buffer => {
  const buffer = Buffer.alloc(HLS_SEGMENT_BYTES, 0x40 + index);
  buffer.write(`HLS-SEG-${index}:`, 0, 'ascii');
  buffer.writeUInt32BE(index, HLS_SEGMENT_BYTES - 4);
  return buffer;
};

/**
 * 通用大端序号初始向量
 * @param sequence 媒体序号
 * @returns 16 字节初始向量
 */
const ivForSequence = (sequence: number): Buffer => {
  const buffer = Buffer.alloc(16);
  buffer.writeBigUInt64BE(BigInt(Math.max(0, Math.trunc(sequence))), 8);
  return buffer;
};

/**
 * 加密 HLS 分片
 * @param index 分片索引
 * @returns AES-128-CBC 密文
 */
export const hlsCipherSegment = (index: number): Buffer => {
  const cipher = createCipheriv(
    'aes-128-cbc',
    HLS_KEY,
    ivForSequence(HLS_START_SEQUENCE + index),
  );
  return Buffer.concat([cipher.update(hlsPlainSegment(index)), cipher.final()]);
};

/**
 * 生成 HLS 主清单
 * @returns 主清单文本
 */
export const hlsMasterPlaylist = (): string =>
  [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360',
    'media-720.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1280x720',
    'media-1080.m3u8',
    '',
  ].join('\n');

/**
 * 生成 HLS 媒体清单
 * @returns 媒体清单文本
 */
export const hlsMediaPlaylist = (): string => {
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-TARGETDURATION:2',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXT-X-MEDIA-SEQUENCE:${HLS_START_SEQUENCE}`,
    '#EXT-X-MAP:URI="init.mp4"',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
  ];
  for (let index = 0; index < HLS_SEGMENT_COUNT; index += 1) {
    lines.push('#EXTINF:2.0,');
    lines.push(`seg-${index}.mp4`);
  }
  lines.push('#EXT-X-ENDLIST', '');
  return lines.join('\n');
};

/**
 * 生成 DASH 单文件字节包
 * @returns 初始化分片、分片列表与完整字节
 */
export const dashBundle = (): {
  init: Buffer;
  segments: Buffer[];
  all: Buffer;
} => {
  const init = Buffer.alloc(DASH_INIT_BYTES, 0x49);
  init.write('DASH-INIT:', 0, 'ascii');
  const segments = Array.from({ length: DASH_SEGMENT_COUNT }, (_, index) => {
    const buffer = Buffer.alloc(DASH_SEGMENT_BYTES, 0x50 + index);
    buffer.write(`DASH-SEG-${index}:`, 0, 'ascii');
    return buffer;
  });
  return { init, segments, all: Buffer.concat([init, ...segments]) };
};

/**
 * 构造 DASH 字节范围描述
 * @param start 起始偏移
 * @param length 长度
 * @returns "start-end" 文本
 */
const rangeText = (start: number, length: number): string =>
  `${start}-${start + length - 1}`;

/**
 * 生成 DASH 清单
 * @returns MPD 文本
 */
export const dashManifest = (): string => {
  const segmentUrls: string[] = [];
  for (let index = 0; index < DASH_SEGMENT_COUNT; index += 1) {
    const start = DASH_INIT_BYTES + index * DASH_SEGMENT_BYTES;
    segmentUrls.push(
      `          <SegmentURL media="bundle.bin" mediaRange="${rangeText(
        start,
        DASH_SEGMENT_BYTES,
      )}" />`,
    );
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<MPD type="static" mediaPresentationDuration="PT8S">',
    '  <Period>',
    '    <AdaptationSet contentType="video" mimeType="video/mp4">',
    '      <Representation id="v1" bandwidth="900000" codecs="avc1.64001f" width="640" height="360">',
    `        <SegmentList timescale="1" duration="2">`,
    `          <Initialization sourceURL="bundle.bin" range="${rangeText(
      0,
      DASH_INIT_BYTES,
    )}" />`,
    ...segmentUrls,
    '        </SegmentList>',
    '      </Representation>',
    '    </AdaptationSet>',
    '  </Period>',
    '</MPD>',
    '',
  ].join('\n');
};

/**
 * 计算 HLS 期望组装结果
 * @returns 初始化分片加全部明文分片
 */
export const hlsExpectedBytes = (): Buffer =>
  Buffer.concat([
    HLS_INIT_BYTES,
    ...Array.from({ length: HLS_SEGMENT_COUNT }, (_, index) =>
      hlsPlainSegment(index),
    ),
  ]);

/**
 * 计算 DASH 期望组装结果
 * @returns 初始化分片加全部分片
 */
export const dashExpectedBytes = (): Buffer => dashBundle().all;

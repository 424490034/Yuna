import { MediaProbeError } from './probeTypes';
import { deriveHlsTitle, resolveHlsKey } from './hlsPlanShared';
import {
  parseHlsByteRange,
  readPlanAttribute,
  resolvePlanUri,
} from './segmentPlanShared';
import type {
  MediaDownloadPlan,
  MediaKeyInfo,
  MediaSegmentPlan,
  MediaSegmentRange,
  MediaTrackContainer,
  MediaTrackRole,
} from './types';

/** 主清单选择结果 */
export interface HlsVariantSelection {
  /** 视频地址 */
  videoUrl: string;
  /** 音频地址 */
  audioUrl?: string;
}

/**
 * 解析 HLS 主清单并选择最高码率变体
 * @param text 清单文本
 * @param url 清单地址
 * @returns 选择结果，非主清单时返回 null
 */
export const selectHlsVariant = (
  text: string,
  url: string,
): HlsVariantSelection | null => {
  const lines = text.split(/\r?\n/);
  const audioByGroup = new Map<string, string>();
  const variants: Array<{ url: string; bandwidth: number; audioGroup: string }> = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line.startsWith('#EXT-X-MEDIA:')) {
      const group = readPlanAttribute(line, 'GROUP-ID');
      const uri = readPlanAttribute(line, 'URI');
      if (
        readPlanAttribute(line, 'TYPE').toUpperCase() === 'AUDIO' &&
        group &&
        uri
      ) {
        audioByGroup.set(group, resolvePlanUri(url, uri));
      }
      continue;
    }
    if (!line.startsWith('#EXT-X-STREAM-INF:')) {
      continue;
    }
    const bandwidth = Number(readPlanAttribute(line, 'BANDWIDTH')) || 0;
    const audioGroup = readPlanAttribute(line, 'AUDIO');
    const next = lines
      .slice(index + 1)
      .map((item) => item.trim())
      .find((item) => item.length > 0);
    if (next && !next.startsWith('#')) {
      variants.push({
        url: resolvePlanUri(url, next),
        bandwidth,
        audioGroup,
      });
    }
  }
  if (variants.length === 0) {
    return null;
  }
  const best = [...variants].sort(
    (left, right) => right.bandwidth - left.bandwidth,
  )[0];
  const audioUrl = best.audioGroup
    ? audioByGroup.get(best.audioGroup)
    : undefined;
  return audioUrl ? { videoUrl: best.url, audioUrl } : { videoUrl: best.url };
};

/**
 * 解析 HLS 媒体清单为分段计划
 * @param text 清单文本
 * @param url 清单地址
 * @param role 轨道角色
 * @returns 下载计划
 */
export const parseHlsMediaPlan = (
  text: string,
  url: string,
  role: MediaTrackRole = 'combined',
): MediaDownloadPlan => {
  if (!text.includes('#EXTM3U')) {
    throw new MediaProbeError('media-parse', '媒体清单格式无法识别');
  }
  if (text.includes('#EXT-X-STREAM-INF:')) {
    throw new MediaProbeError('media-parse', '需要先选择 HLS 媒体子清单');
  }
  const lines = text.split(/\r?\n/);
  const hasEndList = lines.some((line) => line.startsWith('#EXT-X-ENDLIST'));
  const playlistType = lines
    .find((line) => line.startsWith('#EXT-X-PLAYLIST-TYPE:'))
    ?.slice('#EXT-X-PLAYLIST-TYPE:'.length)
    .trim()
    .toUpperCase();
  if (!hasEndList && playlistType !== 'VOD') {
    throw new MediaProbeError('media-unsupported', '暂不支持下载直播媒体清单');
  }

  const sequenceLine = lines.find((line) =>
    line.startsWith('#EXT-X-MEDIA-SEQUENCE:'),
  );
  let sequence = sequenceLine
    ? Number(sequenceLine.slice('#EXT-X-MEDIA-SEQUENCE:'.length).trim()) || 0
    : 0;

  let activeKey: MediaKeyInfo | null = null;
  let init: MediaSegmentPlan | undefined;
  const runningOffset = new Map<string, number>();
  let pendingRange: { length: number; offset?: number } | undefined;
  const segments: MediaSegmentPlan[] = [];
  let durationMs = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line.startsWith('#EXT-X-KEY:')) {
      activeKey = resolveHlsKey(line, url);
      continue;
    }
    if (line.startsWith('#EXT-X-MAP:')) {
      const initUri = readPlanAttribute(line, 'URI');
      if (!initUri) {
        continue;
      }
      const initUrl = resolvePlanUri(url, initUri);
      const rangeText = readPlanAttribute(line, 'BYTERANGE');
      let range: MediaSegmentRange | undefined;
      if (rangeText) {
        const parsed = parseHlsByteRange(rangeText);
        const start = parsed?.offset ?? runningOffset.get(initUrl) ?? 0;
        if (parsed) {
          range = { offset: start, length: parsed.length };
          runningOffset.set(initUrl, start + parsed.length);
        }
      }
      init = {
        url: initUrl,
        ...(range ? { range } : {}),
        ...(activeKey ? { key: { ...activeKey }, sequence } : {}),
      };
      continue;
    }
    if (line.startsWith('#EXT-X-BYTERANGE:')) {
      pendingRange = parseHlsByteRange(
        line.slice('#EXT-X-BYTERANGE:'.length),
      );
      continue;
    }
    if (!line.startsWith('#EXTINF:')) {
      continue;
    }

    const seconds = Number.parseFloat(
      line.slice('#EXTINF:'.length).split(',')[0],
    );
    if (Number.isFinite(seconds) && seconds > 0) {
      durationMs += Math.round(seconds * 1000);
    }
    let uriLine = '';
    let inlineRange: { length: number; offset?: number } | undefined;
    for (let next = index + 1; next < lines.length; next += 1) {
      const candidate = lines[next].trim();
      if (!candidate) {
        continue;
      }
      if (candidate.startsWith('#EXT-X-BYTERANGE:')) {
        inlineRange = parseHlsByteRange(
          candidate.slice('#EXT-X-BYTERANGE:'.length),
        );
        continue;
      }
      if (!candidate.startsWith('#')) {
        uriLine = candidate;
        index = next;
      }
      break;
    }
    if (!uriLine) {
      continue;
    }
    const segmentUrl = resolvePlanUri(url, uriLine);
    const rawRange = inlineRange ?? pendingRange;
    pendingRange = undefined;
    let range: MediaSegmentRange | undefined;
    if (rawRange) {
      const start = rawRange.offset ?? runningOffset.get(segmentUrl) ?? 0;
      range = { offset: start, length: rawRange.length };
      runningOffset.set(segmentUrl, start + rawRange.length);
    }
    segments.push({
      url: segmentUrl,
      ...(range ? { range } : {}),
      sequence,
      durationMs: Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0,
      ...(activeKey ? { key: { ...activeKey } } : {}),
    });
    sequence += 1;
  }

  if (segments.length === 0) {
    throw new MediaProbeError('media-parse', '媒体清单不包含可用分片');
  }
  const container: MediaTrackContainer = init ? 'mp4' : 'mpegts';
  const declaredBytes = segments.reduce(
    (sum, segment) => sum + (segment.range?.length ?? 0),
    0,
  );
  return {
    kind: 'hls',
    title: deriveHlsTitle(url),
    durationMs,
    ...(declaredBytes > 0 ? { estimatedBytes: declaredBytes } : {}),
    tracks: [
      {
        role,
        container,
        ...(init ? { init } : {}),
        segments,
      },
    ],
  };
};

import { MediaProbeError } from './probeTypes';
import { parseIsoDurationMs } from './manifestDuration';
import {
  extractAdaptations,
  extractRepresentations,
  findTemplate,
  matchesRole,
  readXmlAttribute,
  resolveBaseUrl,
  type DashAdaptation,
  type DashRepresentation,
} from './dashPlanShared';
import {
  buildListSegments,
  buildTemplateSegments,
} from './dashSegmentBuilders';
import type {
  MediaDownloadPlan,
  MediaSegmentPlan,
  MediaTrackPlan,
  MediaTrackRole,
} from './types';

/**
 * 构建单个表示的分段计划
 * @param rep 表示
 * @param adaptation 适配集
 * @param periodBody 周期主体
 * @param base 基准地址
 * @param durationMs 周期时长
 * @param role 轨道角色
 * @returns 轨道计划
 */
const buildTrackPlan = (
  rep: DashRepresentation,
  adaptation: DashAdaptation,
  periodBody: string,
  base: string,
  durationMs: number,
  role: MediaTrackRole,
): MediaTrackPlan => {
  const repBase = resolveBaseUrl(rep.body, base);
  const template =
    findTemplate(rep.body) ??
    findTemplate(adaptation.body) ??
    findTemplate(periodBody);
  let init: MediaSegmentPlan | undefined;
  let segments: MediaSegmentPlan[];
  if (template) {
    const built = buildTemplateSegments(template, rep, repBase, durationMs);
    init = built.init;
    segments = built.segments;
  } else {
    const listBody =
      /<SegmentList\b[^>]*>([\s\S]*?)<\/SegmentList>/i.exec(rep.body)?.[1] ??
      /<SegmentList\b[^>]*>([\s\S]*?)<\/SegmentList>/i.exec(
        adaptation.body,
      )?.[1];
    if (listBody !== undefined) {
      const built = buildListSegments(listBody, repBase);
      init = built.init;
      segments = built.segments;
    } else {
      segments = [{ url: repBase, sequence: 0 }];
    }
  }
  if (segments.length === 0) {
    throw new MediaProbeError('media-parse', 'DASH 表示不包含可用分片');
  }
  const width = readXmlAttribute(rep.attrs, 'width');
  const height = readXmlAttribute(rep.attrs, 'height');
  const codecs = readXmlAttribute(rep.attrs, 'codecs');
  return {
    role,
    container: 'mp4',
    ...(init ? { init } : {}),
    segments,
    bandwidth: rep.bandwidth,
    ...(codecs ? { codecs } : {}),
    ...(width && height ? { resolution: `${width}x${height}` } : {}),
  };
};

/**
 * 选择码率最高的表示
 * @param adaptations 适配集列表
 * @param role 轨道角色
 * @returns 适配集与表示
 */
const pickRepresentation = (
  adaptations: DashAdaptation[],
  role: MediaTrackRole,
): { adaptation: DashAdaptation; rep: DashRepresentation } | undefined => {
  let best: { adaptation: DashAdaptation; rep: DashRepresentation } | undefined;
  for (const adaptation of adaptations.filter((item) =>
    matchesRole(item.attrs, role),
  )) {
    for (const rep of extractRepresentations(adaptation.body)) {
      if (!best || rep.bandwidth > best.rep.bandwidth) {
        best = { adaptation, rep };
      }
    }
  }
  return best;
};

/**
 * 从地址推导计划标题
 * @param url 清单地址
 * @returns 标题
 */
const deriveTitle = (url: string): string => {
  try {
    return (
      new URL(url).pathname.split('/').pop()?.replace(/\.mpd$/i, '') || 'media'
    );
  } catch {
    return 'media';
  }
};

/**
 * 解析 DASH 清单为分段计划
 * @param text 清单文本
 * @param url 清单地址
 * @returns 下载计划
 */
export const parseDashSegmentPlan = (
  text: string,
  url: string,
): MediaDownloadPlan => {
  if (!/<MPD[\s>]/i.test(text)) {
    throw new MediaProbeError('media-parse', '媒体清单格式无法识别');
  }
  if (/<MPD[^>]*\btype\s*=\s*["']dynamic["']/i.test(text)) {
    throw new MediaProbeError('media-unsupported', '暂不支持下载直播媒体清单');
  }
  if (/<ContentProtection[\s>]/i.test(text)) {
    throw new MediaProbeError('media-protected', '不支持 DRM 或加密媒体流');
  }

  const periodMatch = /<Period\b([^>]*)>([\s\S]*?)<\/Period>/i.exec(text);
  const periodBody = periodMatch?.[2] ?? text;
  const periodDuration =
    parseIsoDurationMs(readXmlAttribute(periodMatch?.[1] ?? '', 'duration')) ||
    parseIsoDurationMs(
      readXmlAttribute(
        /<MPD\b[^>]*>/i.exec(text)?.[0] ?? '',
        'mediaPresentationDuration',
      ),
    );
  const mpdBase = resolveBaseUrl(
    /<MPD\b[^>]*>([\s\S]*?)<\/MPD>/i.exec(text)?.[1] ?? '',
    url,
  );
  const periodBase = resolveBaseUrl(periodBody, mpdBase);
  const adaptations = extractAdaptations(periodBody);

  const tracks: MediaTrackPlan[] = [];
  for (const role of ['video', 'audio'] as const) {
    const picked = pickRepresentation(adaptations, role);
    if (picked) {
      tracks.push(
        buildTrackPlan(
          picked.rep,
          picked.adaptation,
          periodBody,
          periodBase,
          periodDuration,
          role,
        ),
      );
    }
  }
  if (!tracks.some((track) => track.role === 'video')) {
    throw new MediaProbeError('media-parse', 'DASH 清单不包含视频表示');
  }
  const declaredBytes = tracks
    .flatMap((track) =>
      track.init ? [track.init, ...track.segments] : track.segments,
    )
    .reduce((sum, segment) => sum + (segment.range?.length ?? 0), 0);
  return {
    kind: 'dash',
    title: deriveTitle(url),
    durationMs: periodDuration,
    ...(declaredBytes > 0 ? { estimatedBytes: declaredBytes } : {}),
    tracks,
  };
};

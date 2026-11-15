import {
  containsDrmKeyword,
  createInspection,
  readAttribute,
} from './manifestShared';
import { parseIsoDurationMs } from './manifestDuration';
import type { MediaManifestInspection } from './manifestTypes';

/**
 * 计算 DASH 分片数量
 * @param text 清单文本
 * @param variantCount 表示数量
 * @param durationMs 总时长
 * @returns 分片数量
 */
const countDashSegments = (
  text: string,
  variantCount: number,
  durationMs: number,
): number => {
  let timelineSegments = 0;
  const segmentTags = text.matchAll(/<S\b[^>]*>/gi);
  for (const tag of segmentTags) {
    const repeat = /(?:^|\s)r\s*=\s*"(\d+)"/i.exec(tag[0]);
    timelineSegments += 1 + (repeat ? Number(repeat[1]) : 0);
  }
  if (timelineSegments > 0) {
    return timelineSegments;
  }
  const segmentUrls = text.match(/<SegmentURL\b/gi);
  if (segmentUrls && segmentUrls.length > 0) {
    return segmentUrls.length;
  }
  const template = /<SegmentTemplate\b([^>]*)>/i.exec(text);
  if (!template || durationMs <= 0) {
    return 0;
  }
  const duration = Number(readAttribute(template[1], 'duration'));
  const timescale = Number(readAttribute(template[1], 'timescale')) || 1;
  if (!Number.isFinite(duration) || duration <= 0) {
    return 0;
  }
  const segmentMs = (duration / timescale) * 1000;
  const perRepresentation = Math.ceil(durationMs / segmentMs);
  return perRepresentation * Math.max(1, variantCount);
};

/**
 * 解析 DASH 清单
 * @param text 清单文本
 * @returns 检查结果
 */
export const inspectDashManifest = (
  text: string,
): MediaManifestInspection => {
  const inspection = createInspection('dash');
  if (!/<MPD[\s>]/i.test(text)) {
    return inspection;
  }
  inspection.playlistType = 'master';
  inspection.drm =
    /<ContentProtection[\s>]/i.test(text) || containsDrmKeyword(text);
  inspection.encrypted = inspection.drm;
  inspection.live = /<MPD[^>]*\btype\s*=\s*["']dynamic["']/i.test(text);
  const representations = text.match(/<Representation[\s>]/gi);
  inspection.variantCount = representations ? representations.length : 0;
  const durationMatch =
    /<MPD[^>]*\bmediaPresentationDuration\s*=\s*["']([^"']+)["']/i.exec(text);
  inspection.durationMs = durationMatch
    ? parseIsoDurationMs(durationMatch[1])
    : 0;
  inspection.segmentCount = countDashSegments(
    text,
    inspection.variantCount,
    inspection.durationMs,
  );

  const baseUrls = text.matchAll(/<BaseURL>\s*([^<]+?)\s*<\/BaseURL>/gi);
  for (const base of baseUrls) {
    inspection.urls.push(base[1].trim());
  }
  const attributeUrls = text.matchAll(
    /\b(?:media|initialization|sourceURL)\s*=\s*"([^"]+)"/gi,
  );
  for (const attribute of attributeUrls) {
    inspection.urls.push(attribute[1].trim());
  }
  return inspection;
};

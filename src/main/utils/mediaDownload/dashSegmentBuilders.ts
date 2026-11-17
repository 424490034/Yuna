import { MediaProbeError } from './probeTypes';
import { readXmlAttribute, type DashRepresentation } from './dashPlanShared';
import {
  fillSegmentTemplate,
  parseSegmentRange,
  resolvePlanUri,
} from './segmentPlanShared';
import type { MediaSegmentPlan } from './types';

/**
 * 展开分段模板
 * @param template 模板信息
 * @param rep 表示
 * @param base 基准地址
 * @param durationMs 周期时长
 * @returns 初始化分片与分片列表
 */
export const buildTemplateSegments = (
  template: { tag: string; body: string },
  rep: DashRepresentation,
  base: string,
  durationMs: number,
): { init?: MediaSegmentPlan; segments: MediaSegmentPlan[] } => {
  const timescale = Number(readXmlAttribute(template.tag, 'timescale')) || 1;
  const startNumber =
    Number(readXmlAttribute(template.tag, 'startNumber')) || 1;
  const media = readXmlAttribute(template.tag, 'media');
  if (!media) {
    throw new MediaProbeError('media-parse', 'DASH 分段模板缺少 media 属性');
  }
  const context = {
    representationId: rep.id,
    number: startNumber,
    bandwidth: rep.bandwidth,
    time: 0,
  };
  const initTemplate = readXmlAttribute(template.tag, 'initialization');
  const init = initTemplate
    ? {
        url: resolvePlanUri(
          base,
          fillSegmentTemplate(initTemplate, { ...context, number: 0 }),
        ),
      }
    : undefined;

  const segments: MediaSegmentPlan[] = [];
  const timeline =
    /<SegmentTimeline\b[^>]*>([\s\S]*?)<\/SegmentTimeline>/i.exec(
      template.body,
    );
  if (timeline) {
    let time = 0;
    let number = startNumber;
    for (const entry of timeline[1].matchAll(/<S\b([^>]*)\/?\s*>/gi)) {
      const attrs = entry[1] ?? '';
      const declared = readXmlAttribute(attrs, 't');
      if (declared) {
        time = Number(declared) || time;
      }
      const step = Number(readXmlAttribute(attrs, 'd')) || 0;
      const repeatText = readXmlAttribute(attrs, 'r');
      const repeat = repeatText ? Number(repeatText) : 0;
      const count = repeat >= 0 ? repeat + 1 : 1;
      for (let index = 0; index < count; index += 1) {
        segments.push({
          url: resolvePlanUri(
            base,
            fillSegmentTemplate(media, { ...context, number, time }),
          ),
          sequence: number,
          durationMs: Math.round((step / timescale) * 1000),
        });
        time += step;
        number += 1;
      }
    }
    return { init, segments };
  }

  const step = Number(readXmlAttribute(template.tag, 'duration'));
  if (!Number.isFinite(step) || step <= 0 || durationMs <= 0) {
    return { init, segments };
  }
  const segmentMs = (step / timescale) * 1000;
  const count = Math.ceil(durationMs / segmentMs);
  for (let index = 0; index < count; index += 1) {
    const number = startNumber + index;
    segments.push({
      url: resolvePlanUri(
        base,
        fillSegmentTemplate(media, {
          ...context,
          number,
          time: index * step,
        }),
      ),
      sequence: number,
      durationMs: Math.round(segmentMs),
    });
  }
  return { init, segments };
};

/**
 * 构建分段列表计划
 * @param body 分段列表主体
 * @param base 基准地址
 * @returns 初始化分片与分片列表
 */
export const buildListSegments = (
  body: string,
  base: string,
): { init?: MediaSegmentPlan; segments: MediaSegmentPlan[] } => {
  const initTag = /<Initialization\b([^>]*)\/?\s*>/i.exec(body);
  const initSource = initTag
    ? readXmlAttribute(initTag[1] ?? '', 'sourceURL')
    : '';
  const initRange = initTag
    ? parseSegmentRange(readXmlAttribute(initTag[1] ?? '', 'range'))
    : undefined;
  const init = initSource
    ? {
        url: resolvePlanUri(base, initSource),
        ...(initRange ? { range: initRange } : {}),
      }
    : undefined;
  const segments: MediaSegmentPlan[] = [];
  let index = 0;
  for (const entry of body.matchAll(/<SegmentURL\b([^>]*)\/?\s*>/gi)) {
    const attrs = entry[1] ?? '';
    const media = readXmlAttribute(attrs, 'media');
    if (!media) {
      continue;
    }
    const range = parseSegmentRange(readXmlAttribute(attrs, 'mediaRange'));
    segments.push({
      url: resolvePlanUri(base, media),
      sequence: index,
      ...(range ? { range } : {}),
    });
    index += 1;
  }
  return { init, segments };
};

import { resolvePlanUri } from './segmentPlanShared';
import type { MediaTrackRole } from './types';

/** 表示信息 */
export interface DashRepresentation {
  /** 表示标识 */
  id: string;
  /** 码率 */
  bandwidth: number;
  /** 表示属性 */
  attrs: string;
  /** 表示主体 */
  body: string;
}

/** 适配集信息 */
export interface DashAdaptation {
  /** 适配集属性 */
  attrs: string;
  /** 适配集主体 */
  body: string;
}

/**
 * 读取 XML 标签属性
 * @param tag 标签文本
 * @param name 属性名
 * @returns 属性值
 */
export const readXmlAttribute = (tag: string, name: string): string =>
  new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)?.[1]?.trim() ?? '';

/**
 * 解析层级 BaseURL
 * @param body 主体文本
 * @param parent 上层地址
 * @returns 基准地址
 */
export const resolveBaseUrl = (body: string, parent: string): string => {
  const match = /<BaseURL[^>]*>([^<]*)<\/BaseURL>/i.exec(body);
  const href = match?.[1]?.trim();
  return href ? resolvePlanUri(parent, href) : parent;
};

/**
 * 提取适配集列表
 * @param periodBody 周期主体
 * @returns 适配集列表
 */
export const extractAdaptations = (periodBody: string): DashAdaptation[] => {
  const result: DashAdaptation[] = [];
  const pattern = /<AdaptationSet\b([^>]*)>([\s\S]*?)<\/AdaptationSet>/gi;
  for (const match of periodBody.matchAll(pattern)) {
    result.push({ attrs: match[1] ?? '', body: match[2] ?? '' });
  }
  return result;
};

/**
 * 判断适配集媒体类型
 * @param attrs 适配集属性
 * @param role 目标角色
 * @returns 是否匹配
 */
export const matchesRole = (
  attrs: string,
  role: MediaTrackRole,
): boolean =>
  (
    readXmlAttribute(attrs, 'contentType') ||
    readXmlAttribute(attrs, 'mimeType')
  )
    .toLowerCase()
    .startsWith(role);

/**
 * 提取表示列表
 * @param body 适配集主体
 * @returns 表示列表
 */
export const extractRepresentations = (
  body: string,
): DashRepresentation[] => {
  const result: DashRepresentation[] = [];
  const paired =
    /<Representation\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Representation>)/gi;
  for (const match of body.matchAll(paired)) {
    const attrs = match[1] ?? '';
    result.push({
      id: readXmlAttribute(attrs, 'id'),
      bandwidth: Number(readXmlAttribute(attrs, 'bandwidth')) || 0,
      attrs,
      body: match[2] ?? '',
    });
  }
  return result;
};

/**
 * 查找分段模板
 * @param body 主体文本
 * @returns 模板标签与主体
 */
export const findTemplate = (
  body: string,
): { tag: string; body: string } | undefined => {
  const paired =
    /<SegmentTemplate\b([^>]*)>([\s\S]*?)<\/SegmentTemplate>/i.exec(body);
  if (paired) {
    return {
      tag: `<SegmentTemplate ${paired[1] ?? ''}>`,
      body: paired[2] ?? '',
    };
  }
  const selfClosing = /<SegmentTemplate\b([^>]*)\/>/i.exec(body);
  return selfClosing
    ? { tag: `<SegmentTemplate ${selfClosing[1] ?? ''}>`, body: '' }
    : undefined;
};

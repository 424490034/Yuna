import { MediaProbeError } from './probeTypes';
import type { MediaSegmentRange } from './types';

/**
 * 解析 HLS 标签属性
 * @param line 标签行
 * @param name 属性名
 * @returns 属性值，缺省为空字符串
 */
export const readPlanAttribute = (line: string, name: string): string => {
  const quoted = new RegExp(`${name}\\s*=\\s*"([^"]*)"`, 'i').exec(line);
  if (quoted) {
    return quoted[1].trim();
  }
  const plain = new RegExp(`${name}\\s*=\\s*([^,\\s]+)`, 'i').exec(line);
  return plain ? plain[1].trim() : '';
};

/**
 * 解析相对地址
 * @param base 基准地址
 * @param reference 引用地址
 * @returns 绝对地址
 */
export const resolvePlanUri = (base: string, reference: string): string => {
  let resolved: URL;
  try {
    resolved = new URL(reference, base);
  } catch {
    throw new MediaProbeError('media-invalid-request', '媒体分片地址不合法');
  }
  if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
    throw new MediaProbeError('media-invalid-request', '媒体地址仅支持 HTTP/HTTPS');
  }
  return resolved.toString();
};

/**
 * 解析 DASH 字节范围 "start-end"
 * @param value 范围文本
 * @returns 字节范围，非法时返回 undefined
 */
export const parseSegmentRange = (
  value: string,
): MediaSegmentRange | undefined => {
  const text = value.trim();
  if (!text || !text.includes('-')) {
    return undefined;
  }
  const [startText, endText] = text.split('-');
  const start = Number(startText);
  const end = Number(endText);
  if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
    return { offset: start, length: end - start + 1 };
  }
  return undefined;
};

/**
 * 解析 HLS 字节范围 "length[@offset]"
 * @param value 范围文本
 * @returns 长度与可选偏移，非法时返回 undefined
 */
export const parseHlsByteRange = (
  value: string,
): { length: number; offset?: number } | undefined => {
  const text = value.trim();
  if (!text) {
    return undefined;
  }
  const [lengthText, offsetText] = text.split('@');
  const length = Number(lengthText);
  if (!Number.isFinite(length) || length <= 0) {
    return undefined;
  }
  if (offsetText === undefined) {
    return { length };
  }
  const offset = Number(offsetText);
  return Number.isFinite(offset) && offset >= 0 ? { length, offset } : undefined;
};

/**
 * 规范化 IV 十六进制文本
 * @param value 原始十六进制
 * @returns 32 位小写十六进制，非法时为 undefined
 */
export const normalizeIvHex = (value: string): string | undefined => {
  const clean = value.replace(/^0x/i, '').trim().toLowerCase();
  if (!/^[0-9a-f]{1,32}$/.test(clean)) {
    return undefined;
  }
  return clean.padStart(32, '0');
};

/**
 * 填充 DASH URI 模板占位符
 * @param template 模板文本
 * @param context 填充上下文
 * @returns 填充结果
 */
export const fillSegmentTemplate = (
  template: string,
  context: {
    representationId: string;
    number: number;
    bandwidth: number;
    time: number;
  },
): string =>
  template.replace(
    /\$(RepresentationID|Number|Bandwidth|Time)?(?:%0(\d+)[diouxX])?\$/g,
    (_match, token: string | undefined, width: string | undefined) => {
      if (!token) {
        return '$';
      }
      const raw =
        token === 'RepresentationID'
          ? context.representationId
          : String(
              token === 'Number'
                ? context.number
                : token === 'Bandwidth'
                  ? context.bandwidth
                  : context.time,
            );
      return width ? raw.padStart(Number(width), '0') : raw;
    },
  );

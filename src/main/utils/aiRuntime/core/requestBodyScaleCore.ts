/**
 * requestBodyScaleCore — 出站模型请求体规模观测纯核心
 *
 * 统计请求体序列化字节、消息数、图片数/图片 base64 字节与工具数，
 * 用于慢响应排查时判断请求体积是否随历史线性膨胀；只产出计数，不携带正文。
 */

/** 请求体规模摘要 */
export interface RequestBodyScaleSummary {
  /** 请求体 JSON 序列化后 UTF-8 字节数 */
  totalBytes: number;
  /** messages 数组长度 */
  messageCount: number;
  /** 图片块数量（OpenAI/Anthropic/直传形态） */
  imageCount: number;
  /** 图片 base64 载荷字节合计（未含 data URL 前缀） */
  imageBase64Bytes: number;
  /** tools 数组长度 */
  toolCount: number;
}

/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取 data URL 中 base64 载荷长度（非 data URL 返回 0） */
function dataUrlPayloadLength(url: string): number {
  const marker = ';base64,';
  const idx = url.indexOf(marker);
  return idx >= 0 ? url.length - idx - marker.length : 0;
}

/** 统计单个内容块的图片载荷字节（非图片块返回 null） */
function imageBlockBase64Bytes(part: unknown): number | null {
  if (!isRecord(part)) {
    return null;
  }
  if (part.type === 'image_url') {
    const imageUrl = isRecord(part.image_url) ? part.image_url.url : part.image_url;
    return typeof imageUrl === 'string' ? dataUrlPayloadLength(imageUrl) : 0;
  }
  if (part.type === 'image') {
    if (typeof part.image === 'string') {
      return part.image.startsWith('data:') ? dataUrlPayloadLength(part.image) : 0;
    }
    const source = part.source;
    if (isRecord(source) && typeof source.data === 'string') {
      return source.data.length;
    }
    return 0;
  }
  return null;
}

/**
 * 汇总请求体规模。
 *
 * @param body 最终出站请求体
 * @param serialized 可选的已序列化 JSON（调用方复用以避免重复序列化）
 * @returns 规模摘要
 */
export function summarizeRequestBodyScale(
  body: unknown,
  serialized?: string,
): RequestBodyScaleSummary {
  const totalBytes = Buffer.byteLength(
    serialized ?? JSON.stringify(body ?? null),
    'utf8',
  );
  const record = isRecord(body) ? body : {};
  const messages = Array.isArray(record.messages) ? record.messages : [];
  let imageCount = 0;
  let imageBase64Bytes = 0;
  for (const message of messages) {
    if (!isRecord(message) || !Array.isArray(message.content)) {
      continue;
    }
    for (const part of message.content) {
      const bytes = imageBlockBase64Bytes(part);
      if (bytes === null) {
        continue;
      }
      imageCount += 1;
      imageBase64Bytes += bytes;
    }
  }
  return {
    totalBytes,
    messageCount: messages.length,
    imageCount,
    imageBase64Bytes,
    toolCount: Array.isArray(record.tools) ? record.tools.length : 0,
  };
}

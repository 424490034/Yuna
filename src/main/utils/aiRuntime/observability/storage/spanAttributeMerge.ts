// info spanAttributeMerge — span attributes 深合并工具
// info 对象深合并，{ 开头的字符串尝试 JSON 解析，解析失败回退原值

import type { Attributes, AttributeValue, SpanEntity } from '../traceCore/types/config';

// info 合并 attributes 到已有 span
export function mergeSpanAttributes(savedEntity: SpanEntity, value: unknown): void {
  const savedAttrs = savedEntity.attributes || {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    savedEntity.attributes = value as Attributes;
    return;
  }
  Object.keys(value).forEach((attrKey) => {
    const rawValue = (value as Record<string, AttributeValue>)[attrKey];
    // info {- 开头的字符串不保证是有效 JSON — 解析失败时回退原值
    let jsonData: unknown = rawValue;
    if (typeof rawValue === 'string' && rawValue.startsWith('{')) {
      try {
        jsonData = JSON.parse(rawValue);
      } catch {
        jsonData = rawValue;
      }
    }
    if (
      savedAttrs[attrKey] !== undefined &&
      typeof jsonData === 'object' &&
      jsonData !== null &&
      typeof savedAttrs[attrKey] === 'object' &&
      savedAttrs[attrKey] !== null
    ) {
      savedAttrs[attrKey] = { ...savedAttrs[attrKey], ...jsonData } as AttributeValue;
    } else {
      savedAttrs[attrKey] = rawValue;
    }
  });
  savedEntity.attributes = savedAttrs;
}

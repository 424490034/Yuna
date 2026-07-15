// info 布局投影策略工具函数 — 将连续同类型 parts 分组

import type { YuanMessagePart, FilePart } from '../../../types/parts';
import type { PartGroup } from './MessagePartsRenderer.types';

/** 判断 part 是否为图片文件 */
function isImagePart(p: YuanMessagePart): p is FilePart {
  return p.type === 'file' && p.mediaType.startsWith('image/');
}

/** 将连续同类型 parts 分组 */
export function groupParts(parts: YuanMessagePart[]): PartGroup[] {
  const groups: PartGroup[] = [];
  let i = 0;
  while (i < parts.length) {
    const part = parts[i];
    if (isImagePart(part)) {
      // 连续图片分组
      const imageParts: YuanMessagePart[] = [part];
      while (i + 1 < parts.length && isImagePart(parts[i + 1])) {
        imageParts.push(parts[i + 1]);
        i++;
      }
      groups.push({ type: 'image', parts: imageParts });
    } else if (part.type === 'tool-call' || part.type === 'tool-result') {
      // 连续工具分组
      const toolParts: YuanMessagePart[] = [part];
      while (
        i + 1 < parts.length &&
        (parts[i + 1].type === 'tool-call' || parts[i + 1].type === 'tool-result')
      ) {
        toolParts.push(parts[i + 1]);
        i++;
      }
      groups.push({ type: 'tool', parts: toolParts });
    } else {
      groups.push({ type: 'single', parts: [part] });
    }
    i++;
  }
  return groups;
}

/** 判断是否是实质性回答 part */
export function isSubstantiveAnswerPart(part: YuanMessagePart): boolean {
  return part.type === 'text' || part.type === 'reasoning';
}

/** 判断是否是结果 part */
export function isResultPart(part: YuanMessagePart): boolean {
  return part.type === 'tool-result' || part.type === 'error';
}
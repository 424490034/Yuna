/**
 * imageDescriptionTextCore — 图片描述文本构建纯核心
 * 描述块只携带展示路径与描述正文；不可用时给出可识别的降级标记与替代路径。
 */

/** 描述不可用标记（文本管道可识别） */
export const IMAGE_DESCRIPTION_UNAVAILABLE_MARKER = 'IMAGE_DESCRIPTION_UNAVAILABLE';

/**
 * 生成描述块（路径按展示目标给出，描述本身不绑定路径）。
 * @param displayPath 面向模型的展示路径
 * @param description 描述正文
 * @returns 描述块文本
 */
export function buildImageDescriptionBlock(displayPath: string, description: string): string {
  const safePath = displayPath.replace(/"/g, '&quot;');
  return `<image path="${safePath}">\n${description}\n</image>`;
}

/**
 * 生成描述不可用时的降级文案（不阻断读图，给出替代路径）。
 * @param displayPath 面向模型的展示路径
 * @returns 降级文案
 */
export function buildImageDescriptionFallback(displayPath: string): string {
  return (
    `${IMAGE_DESCRIPTION_UNAVAILABLE_MARKER}: 图片 ${displayPath} 未能生成文本描述` +
    '（当前模型不支持图片输入）。可切换到支持视觉的模型，' +
    `或用 read \`${displayPath}?q=<问题>\` 让视觉模型回答具体问题。`
  );
}

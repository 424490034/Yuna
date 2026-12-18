/**
 * imageOcrLayoutCore — 无视觉模型读屏的 OCR 文本格式化纯核心
 * 将带像素框的 OCR 行排版成模型可读文本，坐标与输入图片像素一致，
 * 便于模型把框中心直接作为点击或拖拽坐标。
 */

/** OCR 文本行（像素框基于被识别图片） */
export interface OcrLayoutLine {
  /** 行文本 */
  text: string;
  /** 左上角 x 像素 */
  x: number;
  /** 左上角 y 像素 */
  y: number;
  /** 宽度像素 */
  width: number;
  /** 高度像素 */
  height: number;
}

/** 被识别图片尺寸 */
export interface OcrImageDimensions {
  /** 像素宽 */
  width: number;
  /** 像素高 */
  height: number;
}

/**
 * 过滤并归一 OCR 行：丢弃空文本、非有限坐标与非正尺寸。
 * @param lines 原始 OCR 行
 * @returns 可用行
 */
function normalizeLines(lines: readonly OcrLayoutLine[]): OcrLayoutLine[] {
  const result: OcrLayoutLine[] = [];
  for (const line of lines) {
    if (!line || typeof line.text !== 'string') {
      continue;
    }
    const text = line.text.trim();
    if (!text) {
      continue;
    }
    const values = [line.x, line.y, line.width, line.height];
    if (!values.every((value) => typeof value === 'number' && Number.isFinite(value))) {
      continue;
    }
    if (line.width <= 0 || line.height <= 0) {
      continue;
    }
    result.push({ text, x: line.x, y: line.y, width: line.width, height: line.height });
  }
  return result;
}

/**
 * 将带框 OCR 行格式化为模型可见文本块。
 * @param lines OCR 文本行
 * @param dimensions 可选图片像素尺寸
 * @returns 格式化文本；无有效行时返回空串
 */
export function formatOcrLayoutForModel(
  lines: readonly OcrLayoutLine[],
  dimensions?: OcrImageDimensions,
): string {
  const usable = normalizeLines(lines);
  if (usable.length === 0) {
    return '';
  }
  const sizeAttrs =
    dimensions && dimensions.width > 0 && dimensions.height > 0
      ? ` width="${Math.round(dimensions.width)}" height="${Math.round(dimensions.height)}"`
      : '';
  const header =
    `<image_ocr${sizeAttrs} coordinates="pixels of this screenshot; ` +
    'a box is [x1,y1,x2,y2], click or drag using any point inside it such as its center">';
  const rows = usable.map((line) => {
    const x1 = Math.round(line.x);
    const y1 = Math.round(line.y);
    const x2 = Math.round(line.x + line.width);
    const y2 = Math.round(line.y + line.height);
    return `[${x1},${y1},${x2},${y2}] ${line.text}`;
  });
  return `${header}\n${rows.join('\n')}\n</image_ocr>`;
}

/**
 * 将无坐标的纯 OCR 文本包装为模型可见块。
 * @param text OCR 文本
 * @returns 格式化文本；空文本返回空串
 */
export function formatPlainOcrForModel(text: string): string {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) {
    return '';
  }
  return `<image_ocr coordinates="unavailable">\n${trimmed}\n</image_ocr>`;
}

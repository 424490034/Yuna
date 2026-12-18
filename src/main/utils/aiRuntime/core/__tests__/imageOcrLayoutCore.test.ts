/**
 * 无视觉模型 OCR 布局文本格式化单测：像素框输出、无效行过滤与纯文本回退。
 */
import { describe, expect, it } from '@jest/globals';

import {
  formatOcrLayoutForModel,
  formatPlainOcrForModel,
} from '../imageOcrLayoutCore';

describe('formatOcrLayoutForModel', () => {
  it('输出图片尺寸、坐标说明与四舍五入后的像素框', () => {
    const text = formatOcrLayoutForModel(
      [
        { text: ' 空白演示 ', x: 1290.4, y: 462.2, width: 361.6, height: 87.8 },
        { text: '单击此处输入副标题', x: 1305, y: 588, width: 338, height: 39 },
      ],
      { width: 2560, height: 1032 },
    );
    expect(text).toContain('<image_ocr width="2560" height="1032"');
    expect(text).toContain('pixels of this screenshot');
    expect(text).toContain('[1290,462,1652,550] 空白演示');
    expect(text).toContain('[1305,588,1643,627] 单击此处输入副标题');
    expect(text).toContain('</image_ocr>');
  });

  it('过滤空文本、非有限坐标与非正尺寸，且无有效行返回空串', () => {
    expect(
      formatOcrLayoutForModel([
        { text: '   ', x: 1, y: 1, width: 10, height: 10 },
        { text: '坏坐标', x: Number.NaN, y: 1, width: 10, height: 10 },
        { text: '坏尺寸', x: 1, y: 1, width: 0, height: 10 },
      ]),
    ).toBe('');
    const text = formatOcrLayoutForModel(
      [{ text: '有效行', x: 1, y: 2, width: 3, height: 4 }],
      undefined,
    );
    expect(text).toContain('<image_ocr coordinates="pixels of this screenshot;');
    expect(text).not.toContain('width=');
    expect(text).toContain('[1,2,4,6] 有效行');
  });
});

describe('formatPlainOcrForModel', () => {
  it('包装无坐标文本并声明坐标不可用', () => {
    expect(formatPlainOcrForModel('  第一行\n第二行  ')).toBe(
      '<image_ocr coordinates="unavailable">\n第一行\n第二行\n</image_ocr>',
    );
  });

  it('空文本返回空串', () => {
    expect(formatPlainOcrForModel('   ')).toBe('');
  });
});

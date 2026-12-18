/**
 * 纯文本模型读图默认描述器单测：复用带像素框 OCR 布局并输出模型可见块。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('../imageOcrLayoutRuntime', () => ({
  describeImageOcrForModel: jest.fn(),
}));

import { describeImageOcrForModel } from '../imageOcrLayoutRuntime';
import { renderTextOnlyImageRead } from '../imageDescriptionSidecarRuntime';

/** 默认 sidecar 落盘根目录（与 imageDescriptionSidecarService 保持一致） */
const sidecarRoot = path.join(os.tmpdir(), 'yuna-image-descriptions-v2');

const mockedDescribe = describeImageOcrForModel as jest.MockedFunction<
  typeof describeImageOcrForModel
>;

// info 清空磁盘 sidecar，避免历史运行落盘的描述命中缓存导致 describe 不被调用
beforeEach(async () => {
  mockedDescribe.mockReset();
  await fs.rm(sidecarRoot, { recursive: true, force: true });
});

afterEach(() => {
  mockedDescribe.mockReset();
});

describe('renderTextOnlyImageRead', () => {
  it('默认描述器把图片字节交给带框 OCR 并返回坐标文本', async () => {
    mockedDescribe.mockResolvedValue(
      '<image_ocr width="10" height="8" coordinates="pixels of this screenshot">\n[1,2,5,6] 按钮\n</image_ocr>',
    );
    const text = await renderTextOnlyImageRead({
      filePath: '/tmp/read-ocr.png',
      bytes: Buffer.from('read-ocr-image-bytes-a'),
      mimeType: 'image/png',
      width: 10,
      height: 8,
      displayPath: 'read-ocr.png',
    });
    expect(mockedDescribe).toHaveBeenCalledWith({
      data: Buffer.from('read-ocr-image-bytes-a'),
      mediaType: 'image/png',
    });
    expect(text).toContain('<image path="read-ocr.png">');
    expect(text).toContain('[1,2,5,6] 按钮');
  });

  it('OCR 无结果时降级为描述不可用指引', async () => {
    mockedDescribe.mockResolvedValue('');
    const text = await renderTextOnlyImageRead({
      filePath: '/tmp/read-ocr-empty.png',
      bytes: Buffer.from('read-ocr-image-bytes-b'),
      mimeType: 'image/png',
      width: 10,
      height: 8,
      displayPath: 'read-ocr-empty.png',
    });
    expect(text).toContain('IMAGE_DESCRIPTION_UNAVAILABLE');
  });
});

// info acpToolOutput 测试：内联 base64 图片脱敏为路径 + 图片路径/文件名解析

import {
  sanitizeAcpRawOutput,
  getAcpImagePath,
  getAcpImageFileName,
  mimeTypeFromImagePath,
  isImagePath,
  sanitizeAcpToolUpdate,
} from '../../../../../../agent-chat/src/utils/acpToolOutput';

// info 构造超阈值的内联 base64 PNG 前缀结果
function bigBase64(): string {
  return `iVBORw0KGgo${'A'.repeat(70 * 1024)}`;
}

describe('sanitizeAcpRawOutput', () => {
  it('内联 base64 图片结果被脱敏为省略 + 路径引用', () => {
    const out = sanitizeAcpRawOutput({ result: bigBase64(), savedPath: '/tmp/gen.png' });
    expect(out?.result).toBeUndefined();
    expect(out?.resultOmitted).toBe(true);
    expect(out?.resultOmittedReason).toBe('image_base64');
    expect(out?.image?.path).toBe('/tmp/gen.png');
    expect(out?.image?.mimeType).toBe('image/png');
  });

  it('非图片结果原样返回', () => {
    const raw = { result: 'plain text' };
    expect(sanitizeAcpRawOutput(raw)).toBe(raw);
  });

  it('小于阈值不视为内联图片', () => {
    const raw = { result: 'iVBORw0KGgoAAAA' };
    expect(sanitizeAcpRawOutput(raw)).toBe(raw);
  });
});

describe('getAcpImagePath', () => {
  it('优先 image.path', () => {
    expect(getAcpImagePath({ image: { path: '/a/b.png' } })).toBe('/a/b.png');
  });

  it('回退 savedPath（脱敏原因或图片扩展名）', () => {
    expect(getAcpImagePath({ savedPath: '/x/y.png' })).toBe('/x/y.png');
    expect(getAcpImagePath({ savedPath: '/x/y.bin', resultOmittedReason: 'image_base64' })).toBe('/x/y.bin');
    expect(getAcpImagePath({ savedPath: '/x/y.bin' })).toBeUndefined();
  });
});

describe('图片工具函数', () => {
  it('文件名与 MIME', () => {
    expect(getAcpImageFileName('/a/b/c.webp')).toBe('c.webp');
    expect(getAcpImageFileName('C:\\a\\b.jpg')).toBe('b.jpg');
    expect(mimeTypeFromImagePath('x.webp')).toBe('image/webp');
    expect(mimeTypeFromImagePath('x.unknown')).toBe('image/png');
  });

  it('isImagePath', () => {
    expect(isImagePath('/a/b.PNG')).toBe(true);
    expect(isImagePath('/a/b.txt')).toBe(false);
  });
});

describe('sanitizeAcpToolUpdate', () => {
  it('同时脱敏 camelCase 与 snake_case rawOutput', () => {
    const update = sanitizeAcpToolUpdate({
      title: 'gen image',
      rawOutput: { result: bigBase64(), savedPath: '/tmp/a.png' },
      raw_output: { result: bigBase64(), savedPath: '/tmp/b.png' },
    });
    expect((update.rawOutput as { result?: unknown }).result).toBeUndefined();
    expect((update.rawOutput as { image?: { path: string } }).image?.path).toBe('/tmp/a.png');
    expect((update.raw_output as { result?: unknown }).result).toBeUndefined();
    expect(update.title).toBe('gen image');
  });
});

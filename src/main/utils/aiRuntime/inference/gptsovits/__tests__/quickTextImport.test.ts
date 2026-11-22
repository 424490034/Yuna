/**
 * 快捷语音文本导入纯核心测试：扩展名校验、编码探测与大小限制。
 *
 * @jest-environment node
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { decodeTextFileBuffer, validateQuickTextFile } from '../quickSynthCore';

describe('validateQuickTextFile', () => {
  it('接受 .txt 扩展名', () => {
    expect(validateQuickTextFile('D:\\docs\\article.txt')).toBe(true);
  });

  it('拒绝非文本扩展名', () => {
    expect(validateQuickTextFile('D:\\docs\\article.pdf')).toBe(false);
    expect(validateQuickTextFile('D:\\docs\\archive.zip')).toBe(false);
    expect(validateQuickTextFile('')).toBe(false);
  });
});

describe('decodeTextFileBuffer', () => {
  it('解码 UTF-8 无 BOM 文本', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'quicktext-'));
    const filePath = path.join(dir, 'a.txt');
    await fs.writeFile(filePath, Buffer.from('第一句话。第二句话！', 'utf8'));
    const text = await decodeTextFileBuffer(await fs.readFile(filePath));
    expect(text).toBe('第一句话。第二句话！');
  });

  it('解码 UTF-8 BOM 文本并剥除 BOM', async () => {
    const text = await decodeTextFileBuffer(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('你好。', 'utf8')]));
    expect(text.startsWith('\ufeff')).toBe(false);
    expect(text).toBe('你好。');
  });

  it('解码 UTF-16LE BOM 文本', async () => {
    const text = await decodeTextFileBuffer(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('你好。', 'utf16le')]));
    expect(text).toBe('你好。');
  });

  it('GBK 内容自动按 GBK 解码（Windows 记事本 ANSI 落盘）', async () => {
    const iconv = await import('iconv-lite');
    const buffer = iconv.default.encode('你好呀，这是一段中文测试。', 'gbk');
    const text = await decodeTextFileBuffer(buffer);
    expect(text).toBe('你好呀，这是一段中文测试。');
  });

  it('空文件返回空串', async () => {
    expect(await decodeTextFileBuffer(Buffer.alloc(0))).toBe('');
  });
});

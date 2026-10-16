/**
 * textEncoding — 读路径核心验证
 *
 * 覆盖：decodeReadFileBuffer 缓冲区级核心（二进制拒绝/BOM/行尾）与
 * readTextFileWithMetadata 异步读取语义（与同步版一致的解码结果、Promise 拒绝形态）。
 */

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  decodeReadFileBuffer,
  readTextFileSyncWithMetadata,
  readTextFileWithMetadata,
} from '../textEncoding';

/** 创建临时文件（按 Buffer 写入）并返回绝对路径 */
function makeTempFileBytes(buffer: Buffer): string {
  const abs = path.join(
    os.tmpdir(),
    `text-encoding-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`,
  );
  fsSync.writeFileSync(abs, buffer);
  return abs;
}

/** 创建临时文本文件并返回绝对路径 */
function makeTempFile(content: string, encoding: BufferEncoding = 'utf-8'): string {
  return makeTempFileBytes(Buffer.from(content, encoding));
}

describe('decodeReadFileBuffer — 缓冲区级解码核心', () => {
  it('UTF-8 文本：编码与行尾类型正确', () => {
    const meta = decodeReadFileBuffer(Buffer.from('hello\nworld\n', 'utf-8'));
    expect(meta.text).toBe('hello\nworld\n');
    expect(meta.encoding).toBe('utf8');
    expect(meta.lineEndings).toBe('LF');
  });

  it('UTF-8 BOM：剥离 BOM 字符并标记 hadBom', () => {
    const buffer = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('bom body', 'utf-8')]);
    const meta = decodeReadFileBuffer(buffer);
    expect(meta.text).toBe('bom body');
    expect(meta.hadBom).toBe(true);
  });

  it('二进制内容直接拒绝', () => {
    expect(() => decodeReadFileBuffer(Buffer.from([0x61, 0x00, 0x62]))).toThrow(
      'File appears to be binary.',
    );
  });
});

describe('readTextFileWithMetadata — 异步读取', () => {
  it('UTF-8 文件：与同步版解码结果一致', async () => {
    const abs = makeTempFile('async body\r\nsecond line\r\n');
    const asyncMeta = await readTextFileWithMetadata(abs);
    const syncMeta = readTextFileSyncWithMetadata(abs);
    expect(asyncMeta.text).toBe('async body\r\nsecond line\r\n');
    expect(asyncMeta.encoding).toBe(syncMeta.encoding);
    expect(asyncMeta.lineEndings).toBe('CRLF');
    expect(asyncMeta.hadBom).toBe(syncMeta.hadBom);
    fsSync.unlinkSync(abs);
  });

  it('UTF-16LE（BOM）：正确解码', async () => {
    const abs = makeTempFileBytes(
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('宽字符 text', 'utf16le')]),
    );
    const meta = await readTextFileWithMetadata(abs);
    expect(meta.text).toBe('宽字符 text');
    expect(meta.encoding).toBe('utf16le-bom');
    fsSync.unlinkSync(abs);
  });

  it('二进制文件：Promise 拒绝（不阻塞式抛错语义一致）', async () => {
    const abs = makeTempFileBytes(Buffer.from([0x61, 0x00, 0x62]));
    await expect(readTextFileWithMetadata(abs)).rejects.toThrow('File appears to be binary.');
    fsSync.unlinkSync(abs);
  });

  it('文件不存在：Promise 拒绝', async () => {
    const abs = path.join(os.tmpdir(), `text-encoding-missing-${Date.now()}.txt`);
    await expect(readTextFileWithMetadata(abs)).rejects.toThrow();
  });
});

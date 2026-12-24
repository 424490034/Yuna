import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readDocumentFileText } from '../documentText';

describe('readDocumentFileText 通用文档提取', () => {
  it('读取文本文件并在超限时截断', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'doc-text-'));
    try {
      const f = path.join(root, 'note.md');
      await fs.writeFile(f, 'abcdef'.repeat(100), 'utf8');
      const out = await readDocumentFileText(f, { maxChars: 20 });
      expect(out.truncated).toBe(true);
      expect(out.text.length).toBe(20);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('拒绝不支持的文件格式', async () => {
    await expect(readDocumentFileText('C:/tmp/binary.exe')).rejects.toThrow('不支持的文档格式');
  });
});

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

// 构造最小 stored zip 供 Office 文件读取测试
function buildMinimalZip(files: Array<{ name: string; text: string }>): Buffer {
  const enc = new TextEncoder();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(enc.encode(file.name));
    const data = Buffer.from(enc.encode(file.text));
    const local = Buffer.alloc(30 + name.length + data.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    data.copy(local, 30 + name.length);
    locals.push(local);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((acc, c) => acc + c.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

it('readDocumentFileText 能提取真实 docx zip 文档内的文字', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'docx-text-'));
  try {
    const zip = buildMinimalZip([{ name: 'word/document.xml', text: '<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:r><w:t>合同编号DOCX987</w:t></w:r></w:p></w:body></w:document>' }]);
    const file = path.join(root, 'contract.docx');
    await fs.writeFile(file, zip);
    const out = await readDocumentFileText(file);
    expect(out.text).toContain('合同编号DOCX987');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

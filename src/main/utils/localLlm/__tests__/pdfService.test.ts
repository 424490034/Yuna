/**
 * PDF 读取入口测试：桩抽取层，验证大小 / 魔数校验、读页、搜索、附件与错误路径。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 用桩替换 pdf.js 抽取（Jest CJS 环境无法加载 import.meta 模块）
jest.mock('../pdfExtract', () => {
  const actual = jest.requireActual('../pdfExtract');
  const { matchesOnPage: match } = jest.requireActual('../pdfText');
  return {
    ...actual,
    runPdfJob: async (data: Uint8Array, job: { type: string; query?: string }) => {
      // 从内容流取出写文本括号内容，模拟真实解析
      const raw = Buffer.from(data).toString('latin1');
      const found = /\(([^)]*)\)/.exec(raw);
      const text = found ? found[1] : 'Hello PDF world';
      if (job.type === 'search') {
        const hits = [match(1, text, job.query ?? '')].filter(Boolean);
        return { pageCount: 1, title: '', hits, searched: 1 };
      }
      return { pageCount: 1, title: '', pages: [{ page: 1, text }] };
    },
  };
});
import { readPdfAttachment, readPdfPages, readPdfTool } from '../pdfService';

// 构造一个含单页文本的最小 PDF
function buildPdf(text: string): Buffer {
  const content = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const startxref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

describe('pdfService', () => {
  const root = path.join(os.tmpdir(), `pdf-test-${Date.now()}`);
  const file = path.join(root, 'sample.pdf');
  const notPdf = path.join(root, 'sample.txt');

  beforeAll(async () => {
    await fs.promises.mkdir(root, { recursive: true });
    await fs.promises.writeFile(file, buildPdf('Hello PDF world'));
    await fs.promises.writeFile(notPdf, 'plain text');
  });

  afterAll(async () => {
    await fs.promises.rm(root, { recursive: true, force: true });
  });

  it('读取整页文本并支持搜索', async () => {
    const pages = await readPdfTool(file, {});
    expect(pages.isError).toBe(false);
    expect(pages.text).toContain('Hello PDF world');
    const found = await readPdfTool(file, { query: 'pdf' });
    expect(found.isError).toBe(false);
    expect(found.text).toContain('1 match');
    const missing = await readPdfTool(path.join(root, 'gone.pdf'), {});
    expect(missing.isError).toBe(true);
    const bad = await readPdfTool(notPdf, {});
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('%PDF-');
  });

  it('RAG 页读取与附件文本', async () => {
    const pages = await readPdfPages(file);
    expect(pages).toEqual([{ page: 1, text: 'Hello PDF world' }]);
    const attach = await readPdfAttachment('sample.pdf', new Uint8Array(buildPdf('Attach me')));
    expect(attach.ok).toBe(true);
    if (attach.ok) {
      expect(attach.pageCount).toBe(1);
      expect(attach.text).toContain('Attach me');
    }
    const bad = await readPdfAttachment('x.pdf', new Uint8Array(Buffer.from('nope')));
    expect(bad.ok).toBe(false);
  });
});

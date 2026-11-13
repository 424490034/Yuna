/**
 * pdfTextService 测试 — 可插拔解析器、错误分型与真实 PDF 抽取。
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PDFDocument, StandardFonts } from 'pdf-lib';

import type { PdfParserModule } from '../pdfTextCore';
import { extractPdfText } from '../pdfTextService';

jest.setTimeout(30_000);

/** 替身解析测试使用的占位 PDF 路径 */
let fakePdfPath = '';
let fakeDir = '';

beforeEach(async () => {
  fakeDir = await mkdtemp(join(tmpdir(), 'yuna-pdf-fake-'));
  fakePdfPath = join(fakeDir, 'fake.pdf');
  await writeFile(fakePdfPath, Buffer.from('%PDF-1.4 fake'));
});

afterEach(async () => {
  await rm(fakeDir, { recursive: true, force: true });
});

/** 构造按页返回文本的替身解析器 */
function createFakeParser(pages: string[]): PdfParserModule {
  return {
    GlobalWorkerOptions: { workerSrc: '' },
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: pages.length,
        getPage: async (pageNumber: number) => ({
          getTextContent: async () => ({
            items: [{ str: pages[pageNumber - 1] ?? '' }],
          }),
        }),
        destroy: async () => undefined,
      }),
    }),
  };
}

describe('extractPdfText 可插拔解析器', () => {
  it('按页抽取并拼接文本', async () => {
    const result = await extractPdfText({
      filePath: fakePdfPath,
      loader: async () => createFakeParser(['第一页', '第二页']),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.totalPages).toBe(2);
      expect(result.value.text).toContain('--- page 1 ---');
      expect(result.value.text).toContain('第一页');
      expect(result.value.text).toContain('第二页');
    }
  });

  it('页数上限触发截断标记', async () => {
    const result = await extractPdfText({
      filePath: fakePdfPath,
      limits: { maxPages: 1 },
      loader: async () => createFakeParser(['一', '二', '三']),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.pages).toHaveLength(1);
      expect(result.value.truncatedPages).toBe(true);
    }
  });

  it('解析器不可用返回明确错误', async () => {
    const result = await extractPdfText({ filePath: fakePdfPath, loader: async () => null });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('parser_unavailable');
      expect(result.message).toContain('pdfjs-dist');
    }
  });

  it('解析器加载抛错同样归为不可用', async () => {
    const result = await extractPdfText({
      filePath: fakePdfPath,
      loader: async () => {
        throw new Error('boom');
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('parser_unavailable');
    }
  });

  it('无文本页面返回 no_text', async () => {
    const result = await extractPdfText({
      filePath: fakePdfPath,
      loader: async () => createFakeParser(['   ']),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('no_text');
    }
  });
});

describe('extractPdfText 真实 pdfjs-dist 抽取', () => {
  it('从生成的 PDF 中抽取文本', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'yuna-pdf-'));
    const filePath = join(workDir, 'sample.pdf');
    try {
      const document = await PDFDocument.create();
      const font = await document.embedFont(StandardFonts.Helvetica);
      const page = document.addPage([300, 200]);
      page.drawText('Hello PDF Read', { x: 20, y: 100, size: 20, font });
      await writeFile(filePath, await document.save());
      const result = await extractPdfText({ filePath });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.totalPages).toBe(1);
        expect(result.value.text).toContain('Hello PDF Read');
      }
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });
});


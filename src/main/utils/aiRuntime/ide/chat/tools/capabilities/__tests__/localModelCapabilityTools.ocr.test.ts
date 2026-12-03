import { runOcrTool } from '../localModelCapabilityTools';

const modelPaths = {
  detection: 'd',
  recognition: 'r',
  charactersDictionary: 'c',
};

describe('runOcrTool 图片', () => {
  it('识别图片文本', async () => {
    const result = await runOcrTool(
      { path: 'a.png' },
      {
        resolvePath: (value) => `C:/ws/${value}`,
        extname: () => '.png',
        statFile: async () => ({ isFile: true }),
        modelPaths: () => modelPaths,
        recognize: async () => 'hello',
        processPdf: async () => ({ text: '' }),
        probePdf: async () => ({ ok: true, pages: 1 }),
        renderPdfPage: async () => ({ ok: true, png: Buffer.from('x') }),
        maxPdfPageBytes: 1024,
      },
    );
    expect(result).toBe('hello');
  });

  it('文件不存在返回 error', async () => {
    const result = await runOcrTool(
      { path: 'missing.png' },
      {
        resolvePath: (value) => value,
        extname: () => '.png',
        statFile: async () => null,
        modelPaths: () => modelPaths,
        recognize: async () => '',
        processPdf: async () => ({ text: '' }),
        probePdf: async () => ({ ok: true, pages: 1 }),
        renderPdfPage: async () => ({ ok: true, png: Buffer.from('x') }),
        maxPdfPageBytes: 1024,
      },
    );
    expect(result.startsWith('error: ')).toBe(true);
  });
});

describe('runOcrTool PDF', () => {
  it('文本型 PDF 直接返回文本', async () => {
    const result = await runOcrTool(
      { path: 'doc.pdf' },
      {
        resolvePath: (value) => value,
        extname: () => '.pdf',
        statFile: async () => ({ isFile: true }),
        modelPaths: () => modelPaths,
        recognize: async () => 'unused',
        processPdf: async () => ({ text: 'enough text for direct return' }),
        probePdf: async () => ({ ok: true, pages: 1 }),
        renderPdfPage: async () => ({ ok: true, png: Buffer.from('x') }),
        maxPdfPageBytes: 1024,
      },
    );
    expect(result).toBe('enough text for direct return');
  });

  it('扫描型 PDF 逐页 OCR 并标注截断', async () => {
    const rendered: number[] = [];
    const result = await runOcrTool(
      { path: 'scan.pdf' },
      {
        resolvePath: (value) => value,
        extname: () => '.pdf',
        statFile: async () => ({ isFile: true }),
        modelPaths: () => modelPaths,
        recognize: async () => 'page text',
        processPdf: async () => ({ text: '' }),
        probePdf: async () => ({ ok: true, pages: 12 }),
        renderPdfPage: async ({ page }) => {
          rendered.push(page);
          return { ok: true, png: Buffer.from('x') };
        },
        maxPdfPageBytes: 1024,
      },
    );
    expect(rendered).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(result).toContain('仅处理前 10 / 12 页');
  });

  it('渲染器缺失返回 error', async () => {
    const result = await runOcrTool(
      { path: 'scan.pdf' },
      {
        resolvePath: (value) => value,
        extname: () => '.pdf',
        statFile: async () => ({ isFile: true }),
        modelPaths: () => modelPaths,
        recognize: async () => '',
        processPdf: async () => ({ text: '' }),
        probePdf: async () => ({ ok: true, pages: 2 }),
        renderPdfPage: async () => ({
          ok: false,
          kind: 'renderer-missing',
          message: 'no renderer',
        }),
        maxPdfPageBytes: 1024,
      },
    );
    expect(result.startsWith('error: ')).toBe(true);
    expect(result).toContain('PDF');
  });
});

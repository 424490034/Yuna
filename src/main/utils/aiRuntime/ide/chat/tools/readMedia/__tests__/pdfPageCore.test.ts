/**
 * pdfPageCore 测试 — PDF 页图目标解析与渲染参数（TDD，AG4）。
 */
import { describe, expect, it } from '@jest/globals';

import {
  buildPdftocairoArgs,
  classifyPdfRendererDiagnostics,
  PDF_PAGE_MAX_EDGE,
} from '../pdfPageCore';
import { parseMediaReadTarget } from '../mediaReadTargetCore';

describe('PDF 页图目标解析', () => {
  it('识别 page-N 与 pN 两种页选择器', () => {
    expect(parseMediaReadTarget('docs/report.pdf:page-3')).toEqual({
      kind: 'pdf-page',
      filePath: 'docs/report.pdf',
      page: 3,
    });
    expect(parseMediaReadTarget('docs/report.PDF:p2')).toEqual({
      kind: 'pdf-page',
      filePath: 'docs/report.PDF',
      page: 2,
    });
  });

  it('整路径 PDF 仍走文本抽取', () => {
    expect(parseMediaReadTarget('docs/report.pdf')).toEqual({
      kind: 'pdf',
      filePath: 'docs/report.pdf',
    });
  });

  it('非法页号返回 null（交回原管道）', () => {
    expect(parseMediaReadTarget('docs/report.pdf:page-0')).toBeNull();
    expect(parseMediaReadTarget('docs/report.pdf:page-x')).toBeNull();
    expect(parseMediaReadTarget('docs/report.pdf:3')).toBeNull();
  });
});

describe('classifyPdfRendererDiagnostics', () => {
  it('识别缺页、损坏与加密诊断', () => {
    expect(classifyPdfRendererDiagnostics('Syntax Error: Invalid page number 9')).toBe(
      'page-not-found',
    );
    expect(classifyPdfRendererDiagnostics('May not be a PDF file (continuing anyway)')).toBe(
      'corrupt',
    );
    expect(classifyPdfRendererDiagnostics('Document is encrypted, password required')).toBe(
      'encrypted',
    );
    expect(classifyPdfRendererDiagnostics('boom')).toBeNull();
  });
});

describe('buildPdftocairoArgs', () => {
  it('单页 PNG、长边有界、单文件输出', () => {
    const args = buildPdftocairoArgs({
      inputPath: 'C:/tmp/a.pdf',
      outputPrefix: 'C:/tmp/page',
      page: 2,
    });
    expect(args).toEqual(
      expect.arrayContaining([
        '-png',
        '-f',
        '2',
        '-l',
        '2',
        '-scale-to',
        String(PDF_PAGE_MAX_EDGE),
        '-singlefile',
        'C:/tmp/a.pdf',
        'C:/tmp/page',
      ]),
    );
  });
});

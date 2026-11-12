/**
 * @jest-environment node
 */
// info PDF 导出映射测试：打印参数归一化、输出路径与结果字节数映射

import * as path from 'node:path';
import {
  buildPdfExportResult,
  buildPdfPrintOptions,
  normalizePdfPaperFormat,
  resolvePdfOutputPath,
} from '../browserPdfExport';

describe('browserPdfExport', () => {
  it('缺省参数为 A4 纵向并打印背景', () => {
    expect(buildPdfPrintOptions({})).toEqual({
      pageSize: 'A4',
      landscape: false,
      printBackground: true,
    });
  });

  it('归一化合法纸张并回退未知值', () => {
    expect(normalizePdfPaperFormat('Letter')).toBe('Letter');
    expect(normalizePdfPaperFormat('a3')).toBe('A4');
    expect(normalizePdfPaperFormat('B5')).toBe('A4');
  });

  it('保留横向与关闭背景选项', () => {
    expect(
      buildPdfPrintOptions({
        paperFormat: 'Legal',
        landscape: true,
        printBackground: false,
      }),
    ).toEqual({
      pageSize: 'Legal',
      landscape: true,
      printBackground: false,
    });
  });

  it('工作区缺省输出到 .yuna/exports', () => {
    const now = new Date('2026-01-02T03:04:05.000Z');
    const output = resolvePdfOutputPath({
      workspaceRoot: '/workspace',
      now,
    });
    expect(output.relPath).toBe('.yuna/exports/page-2026-01-02T03-04-05-000Z.pdf');
    expect(output.path).toBe(path.resolve('/workspace', output.relPath ?? ''));
  });

  it('显式路径在工作区内时返回相对路径', () => {
    const output = resolvePdfOutputPath({
      workspaceRoot: '/workspace',
      filePath: 'docs/report.pdf',
    });
    expect(output.path).toBe(path.resolve('/workspace', 'docs/report.pdf'));
    expect(output.relPath).toBe('docs/report.pdf');
  });

  it('显式路径越界时不返回相对路径', () => {
    const output = resolvePdfOutputPath({
      workspaceRoot: '/workspace',
      filePath: '../outside.pdf',
    });
    expect(output.path).toBe(path.resolve('/workspace', '../outside.pdf'));
    expect(output.relPath).toBeNull();
  });

  it('无工作区时输出到临时目录', () => {
    const output = resolvePdfOutputPath({ workspaceRoot: null });
    expect(output.relPath).toBeNull();
    expect(output.path).toMatch(/yuna-exports[/\\]page-.*\.pdf$/);
  });

  it('结果映射保留绝对路径与字节数', () => {
    expect(
      buildPdfExportResult({
        path: '/tmp/a.pdf',
        relPath: '.yuna/exports/a.pdf',
        sizeBytes: 2048,
        url: 'https://example.com/',
      }),
    ).toEqual({
      path: '/tmp/a.pdf',
      relPath: '.yuna/exports/a.pdf',
      sizeBytes: 2048,
      url: 'https://example.com/',
    });
  });
});

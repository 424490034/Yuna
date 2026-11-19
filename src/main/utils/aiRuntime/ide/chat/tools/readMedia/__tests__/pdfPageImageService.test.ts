/**
 * pdfPageImageService 测试 — PDF 单页渲染边界、超时与故障分类。
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  renderPdfPageImage,
  type PdfPageRenderDeps,
  type PdfProbeResult,
  type PdfRenderCommandResult,
} from '../pdfPageImageService';

/** 构造注入依赖（命令按输出体积写 PNG） */
function makeDeps(options: {
  rendererPath?: string | null;
  exitCode?: number;
  pngBytes?: number;
  stderr?: string;
  timedOut?: boolean;
  probe?: PdfProbeResult;
  fileSize?: number;
}) {
  const removed: string[] = [];
  const tempRoot = path.join(os.tmpdir(), `yuna-pdf-page-${process.pid}-${Date.now()}`);
  const probePdf = jest.fn(async (): Promise<PdfProbeResult> => options.probe ?? { ok: true, pages: 10 });
  const runCommand = jest.fn(async (_binary: string, args: string[]): Promise<PdfRenderCommandResult> => {
    if (!options.exitCode && !options.timedOut) {
      const outputPrefix = args[args.length - 1] ?? '';
      await fs.writeFile(`${outputPrefix}.png`, Buffer.alloc(options.pngBytes ?? 512, 0x89));
    }
    return {
      code: options.timedOut ? -1 : (options.exitCode ?? 0),
      stdout: '',
      stderr: options.stderr ?? (options.exitCode ? 'render failed' : ''),
      ...(options.timedOut ? { timedOut: true } : {}),
    };
  });
  return {
    tempRoot,
    removed,
    probePdf,
    runCommand,
    deps: {
      resolveRenderer: () => ({
        rendererPath:
          options.rendererPath === undefined
            ? 'C:/poppler/pdftocairo.exe'
            : options.rendererPath,
        available: options.rendererPath !== null,
      }),
      runCommand: runCommand as unknown as PdfPageRenderDeps['runCommand'],
      makeTempDir: async () => {
        await fs.mkdir(tempRoot, { recursive: true });
        return tempRoot;
      },
      removeTempDir: async (dir: string) => {
        removed.push(dir);
        await fs.rm(dir, { recursive: true, force: true });
      },
      readFile: (file: string) => fs.readFile(file),
      statFile: async () => ({ isFile: true, size: options.fileSize ?? 1024 }),
      probePdf,
    },
  };
}

describe('renderPdfPageImage', () => {
  it('渲染工具缺失时返回可操作降级提示', async () => {
    const { deps } = makeDeps({ rendererPath: null });
    const result = await renderPdfPageImage({ filePath: 'a.pdf', page: 1, maxBytes: 4096 }, deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('renderer-missing');
    expect(result.message).toContain('pdftocairo');
    expect(result.message).toContain('PNG');
  });

  it('页号超出范围时拒绝渲染', async () => {
    const fixture = makeDeps({});
    const result = await renderPdfPageImage({ filePath: 'a.pdf', page: 0, maxBytes: 4096 }, fixture.deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('out-of-range');
    expect(fixture.runCommand).not.toHaveBeenCalled();
  });

  it('PDF 缺失时返回明确错误且不调用渲染器', async () => {
    const fixture = makeDeps({});
    const deps = {
      ...fixture.deps,
      statFile: async (): Promise<{ isFile: boolean; size: number }> => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      },
    };
    const result = await renderPdfPageImage({ filePath: 'missing.pdf', page: 1, maxBytes: 4096 }, deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('file-missing');
    expect(fixture.runCommand).not.toHaveBeenCalled();
  });

  it('超大 PDF 在渲染前被体积闸拦下', async () => {
    const fixture = makeDeps({ fileSize: 600 * 1024 * 1024 });
    const result = await renderPdfPageImage({ filePath: 'big.pdf', page: 1, maxBytes: 4096 }, fixture.deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('file-too-large');
    expect(result.message).toContain('600');
    expect(fixture.runCommand).not.toHaveBeenCalled();
  });

  it('单页渲染成功并清理临时目录', async () => {
    const fixture = makeDeps({ pngBytes: 1024 });
    const result = await renderPdfPageImage(
      { filePath: 'a.pdf', page: 2, maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.png.length).toBe(1024);
    expect(fixture.runCommand).toHaveBeenCalledTimes(1);
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });

  it('渲染命令失败时返回明确错误', async () => {
    const fixture = makeDeps({ exitCode: 1, probe: { ok: false, kind: 'unavailable' } });
    const result = await renderPdfPageImage(
      { filePath: 'a.pdf', page: 1, maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('render-failed');
    expect(result.message).toContain('render failed');
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });

  it('命令超时返回超时分类', async () => {
    const fixture = makeDeps({ timedOut: true });
    const result = await renderPdfPageImage(
      { filePath: 'a.pdf', page: 1, maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('timeout');
    expect(result.message).toContain('超时');
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });

  it('渲染器诊断缺页时返回缺页分类', async () => {
    const fixture = makeDeps({ exitCode: 1, stderr: 'Syntax Error: Invalid page number' });
    const result = await renderPdfPageImage(
      { filePath: 'a.pdf', page: 9, maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('page-not-found');
    expect(result.message).toContain('9');
  });

  it('渲染器无诊断时以页数探测判定缺页', async () => {
    const fixture = makeDeps({ exitCode: 1, stderr: '', probe: { ok: true, pages: 2 } });
    const result = await renderPdfPageImage(
      { filePath: 'a.pdf', page: 3, maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('page-not-found');
    expect(fixture.probePdf).toHaveBeenCalled();
  });

  it('损坏 PDF 返回损坏分类', async () => {
    const fixture = makeDeps({
      exitCode: 1,
      stderr: "May not be a PDF file (continuing anyway)",
      probe: { ok: false, kind: 'corrupt' },
    });
    const result = await renderPdfPageImage(
      { filePath: 'bad.pdf', page: 1, maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('corrupt');
    expect(result.message).toContain('损坏');
  });

  it('加密 PDF 返回加密分类', async () => {
    const fixture = makeDeps({
      exitCode: 1,
      stderr: 'Document is encrypted, password required',
    });
    const result = await renderPdfPageImage(
      { filePath: 'secret.pdf', page: 1, maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('encrypted');
  });

  it('输出超限时返回有界错误', async () => {
    const fixture = makeDeps({ pngBytes: 8192 });
    const result = await renderPdfPageImage(
      { filePath: 'a.pdf', page: 1, maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('too-large');
    expect(result.message).toContain('4096');
  });
});

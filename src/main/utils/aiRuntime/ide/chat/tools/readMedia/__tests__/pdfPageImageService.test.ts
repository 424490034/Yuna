/**
 * pdfPageImageService 测试 — PDF 单页渲染边界与降级（TDD，AG4）。
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  renderPdfPageImage,
  type PdfPageRenderDeps,
  type PdfRenderCommandResult,
} from '../pdfPageImageService';

/** 构造注入依赖（命令按输出体积写 PNG） */
function makeDeps(options: {
  rendererPath?: string | null;
  exitCode?: number;
  pngBytes?: number;
}) {
  const removed: string[] = [];
  const tempRoot = path.join(os.tmpdir(), `yuna-pdf-page-${process.pid}-${Date.now()}`);
  const runCommand = jest.fn(async (_binary: string, args: string[]): Promise<PdfRenderCommandResult> => {
    if (!options.exitCode) {
      const outputPrefix = args[args.length - 1] ?? '';
      await fs.writeFile(`${outputPrefix}.png`, Buffer.alloc(options.pngBytes ?? 512, 0x89));
    }
    return {
      code: options.exitCode ?? 0,
      stdout: '',
      stderr: options.exitCode ? 'render failed' : '',
    };
  });
  return {
    tempRoot,
    removed,
    runCommand,
    deps: {
      resolveRenderer: () => ({
        rendererPath: options.rendererPath === undefined ? 'C:/poppler/pdftocairo.exe' : options.rendererPath,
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
    const fixture = makeDeps({ exitCode: 1 });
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

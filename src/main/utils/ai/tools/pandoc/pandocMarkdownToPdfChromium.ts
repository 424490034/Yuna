import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { app, BrowserWindow } from 'electron';
import type { PrintToPDFOptions } from 'electron';
import {
  endToolExec,
  ensureDirForFile,
  isSpawnNotFoundError,
  resolveOutputPath,
  runPandoc,
  startToolExec,
} from './utils';

/** pandocMarkdownToPdfChromium 工具参数类型 */
type PandocMarkdownToPdfChromiumParams = {
  /** Markdown 文件绝对路径 */
  markdownPath: string;
  /** 输出 PDF 绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
  /** 是否生成目录（--toc） */
  toc?: boolean;
  /** 是否启用章节编号（--number-sections） */
  numberSections?: boolean;
  /** HTML 输出时可指定 CSS 文件绝对路径（pandoc -c） */
  cssPath?: string;
  /** 是否横向页面 */
  landscape?: boolean;
  /** 是否打印背景色/背景图 */
  printBackground?: boolean;
};

/** 参数定义 */
const parameters = z.object({
  markdownPath: z.string().describe('Markdown 文件绝对路径'),
  outputPath: z.string().describe('输出 PDF 绝对路径。不传则默认系统下载目录').optional(),
  toc: z.boolean().describe('是否生成目录（--toc）').optional(),
  numberSections: z.boolean().describe('是否启用章节编号（--number-sections）').optional(),
  cssPath: z.string().describe('HTML 输出时可指定 CSS 文件绝对路径（pandoc -c）').optional(),
  landscape: z.boolean().describe('是否横向页面').optional(),
  printBackground: z.boolean().describe('是否打印背景色/背景图').optional(),
});

/** 获取临时目录路径 */
function getTempDirPath(): string {
  try {
    if (app && typeof app.getPath === 'function') {
      return app.getPath('temp');
    }
  } catch (e) {
    void e;
  }
  return process.env.TEMP || process.env.TMP || process.cwd();
}

/** 加载 HTML 并打印为 PDF */
async function loadHtmlAndPrintToPdf(params: {
  htmlPath: string;
  pdfOptions: PrintToPDFOptions;
}): Promise<Buffer> {
  const { htmlPath, pdfOptions } = params;

  const win = new BrowserWindow({
    show: false,
    width: 960,
    height: 720,
    backgroundColor: '#ffffff',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      devTools: false,
    },
  });

  try {
    await win.loadFile(htmlPath);
    const data = await win.webContents.printToPDF(pdfOptions);
    return Buffer.from(data);
  } finally {
    try {
      win.destroy();
    } catch {
      void 0;
    }
  }
}

/**
 * Markdown 转 PDF 工具（Chromium 方式）
 * 将 Markdown 转换为 PDF（不依赖 LaTeX）：先用 Pandoc 转 HTML，再用 Chromium 打印为 PDF
 */
export const pandocMarkdownToPdfChromium: AnyAgentTool<PandocMarkdownToPdfChromiumParams> = {
  name: 'pandocMarkdownToPdfChromium',
  description:
    '将 Markdown 转换为 PDF（不依赖 LaTeX）：先用 Pandoc 转 HTML，再用 Chromium 打印为 PDF。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params) => {
    const {
      markdownPath,
      outputPath,
      toc,
      numberSections,
      cssPath,
      landscape,
      printBackground,
    } = params;

    let finished = false;

    /** 安全结束工具执行 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('pandocMarkdownToPdfChromium', status, message);
    };

    let tempHtmlPath: string | null = null;

    try {
      startToolExec(
        'pandocMarkdownToPdfChromium',
        'Markdown 转 PDF（Chromium）',
      );

      await fs.stat(markdownPath);

      const inputBase = path.parse(markdownPath).name;
      const resolvedOutputPath = resolveOutputPath({
        outputPath,
        extension: 'pdf',
        fileNameBase: inputBase,
      });
      await ensureDirForFile(resolvedOutputPath);

      tempHtmlPath = path.join(getTempDirPath(), `${randomUUID()}.html`);
      await ensureDirForFile(tempHtmlPath);

      const pandocArgs: string[] = ['-s', '-f', 'markdown'];
      if (toc) pandocArgs.push('--toc');
      if (numberSections) pandocArgs.push('--number-sections');
      if (cssPath && cssPath.trim()) pandocArgs.push('-c', cssPath.trim());
      pandocArgs.push(markdownPath, '-t', 'html', '-o', tempHtmlPath);

      const pandocResult = await runPandoc(
        'pandocMarkdownToPdfChromium',
        pandocArgs,
      );
      const pandocOutput =
        `${pandocResult.stdout}\n${pandocResult.stderr}`.trim();

      if (pandocResult.exitCode !== 0) {
        safeEnd(
          'error',
          pandocOutput || `pandoc 退出码: ${String(pandocResult.exitCode)}`,
        );
        return `Pandoc 转 HTML 失败。\n输出:\n${pandocOutput || '(无输出)'}\n退出码: ${String(pandocResult.exitCode)}`;
      }

      const pdfOptions: PrintToPDFOptions = {
        landscape,
        printBackground,
        preferCSSPageSize: true,
      };

      const pdfBuffer = await loadHtmlAndPrintToPdf({
        htmlPath: tempHtmlPath,
        pdfOptions,
      });
      await fs.writeFile(resolvedOutputPath, pdfBuffer);

      safeEnd('success');
      return JSON.stringify(
        {
          inputPath: markdownPath,
          outputPath: resolvedOutputPath,
          messages: pandocOutput || null,
        },
        null,
        2,
      );
    } catch (error) {
      if (isSpawnNotFoundError(error)) {
        safeEnd('error', '未检测到 pandoc');
        return '未检测到 pandoc。请先调用 pandocEnsureInstalled；若未安装，工具会询问并打开 https://pandoc.org/installing.html。安装完成后请重启软件再继续转换。';
      }

      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `转换失败: ${error.message}`;
      }
      return `转换失败: ${String(error)}`;
    } finally {
      if (tempHtmlPath) {
        try {
          await fs.unlink(tempHtmlPath);
        } catch {
          void 0;
        }
      }
    }
  },
};

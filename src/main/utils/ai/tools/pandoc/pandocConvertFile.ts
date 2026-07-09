import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {
  endToolExec,
  ensureDirForFile,
  guessExtensionByToFormat,
  isSpawnNotFoundError,
  resolveOutputPath,
  runPandoc,
  startToolExec,
} from './utils';

/** pandocConvertFile 工具参数类型 */
type PandocConvertFileParams = {
  /** 输入文件绝对路径 */
  inputPath: string;
  /** 输出文件绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
  /** 输入格式（pandoc -f），不传则由 pandoc 自动识别 */
  from?: string;
  /** 输出格式（pandoc -t），例如 markdown/html/docx/epub */
  to: string;
  /** 是否输出完整文档（pandoc -s） */
  standalone?: boolean;
  /** 是否生成目录（--toc） */
  toc?: boolean;
  /** 是否启用章节编号（--number-sections） */
  numberSections?: boolean;
  /** HTML 输出时可指定 CSS 文件绝对路径（pandoc -c） */
  cssPath?: string;
  /** 可选模板文件绝对路径（pandoc --template） */
  templatePath?: string;
};

/** 参数定义 */
const parameters = z.object({
  inputPath: z.string().describe('输入文件绝对路径'),
  outputPath: z.string().describe('输出文件绝对路径。不传则默认系统下载目录').optional(),
  from: z.string().describe('输入格式（pandoc -f），不传则由 pandoc 自动识别').optional(),
  to: z.string().describe('输出格式（pandoc -t），例如 markdown/html/docx/epub'),
  standalone: z.boolean().describe('是否输出完整文档（pandoc -s）').optional(),
  toc: z.boolean().describe('是否生成目录（--toc）').optional(),
  numberSections: z.boolean().describe('是否启用章节编号（--number-sections）').optional(),
  cssPath: z.string().describe('HTML 输出时可指定 CSS 文件绝对路径（pandoc -c）').optional(),
  templatePath: z.string().describe('可选模板文件绝对路径（pandoc --template）').optional(),
});

/**
 * Pandoc 文件格式转换工具
 * 使用 pandoc 进行文件格式转换（例如 Markdown↔HTML、Markdown↔Docx、Markdown→Epub 等）
 */
export const pandocConvertFile: AnyAgentTool<PandocConvertFileParams> = {
  name: 'pandocConvertFile',
  description:
    '使用 pandoc 进行文件格式转换（例如 Markdown↔HTML、Markdown↔Docx、Markdown→Epub 等）。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params) => {
    const {
      inputPath,
      outputPath,
      from,
      to,
      standalone,
      toc,
      numberSections,
      cssPath,
      templatePath,
    } = params;

    let finished = false;

    /** 安全结束工具执行 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('pandocConvertFile', status, message);
    };

    try {
      startToolExec('pandocConvertFile', 'Pandoc 转换');

      await fs.stat(inputPath);

      const inputBase = path.parse(inputPath).name;
      const resolvedOutputPath = resolveOutputPath({
        outputPath,
        extension: guessExtensionByToFormat(to),
        fileNameBase: inputBase,
      });
      await ensureDirForFile(resolvedOutputPath);

      const args: string[] = [];
      if (standalone) args.push('-s');
      if (from && from.trim()) args.push('-f', from.trim());
      if (to && to.trim()) args.push('-t', to.trim());
      if (toc) args.push('--toc');
      if (numberSections) args.push('--number-sections');
      if (cssPath && cssPath.trim()) args.push('-c', cssPath.trim());
      if (templatePath && templatePath.trim())
        args.push('--template', templatePath.trim());

      args.push(inputPath, '-o', resolvedOutputPath);

      const result = await runPandoc('pandocConvertFile', args);
      const combined = `${result.stdout}\n${result.stderr}`.trim();

      if (result.exitCode !== 0) {
        safeEnd(
          'error',
          combined || `pandoc 退出码: ${String(result.exitCode)}`,
        );
        return `Pandoc 转换失败。\n输出:\n${combined || '(无输出)'}\n退出码: ${String(result.exitCode)}`;
      }

      safeEnd('success');
      return JSON.stringify(
        {
          inputPath,
          outputPath: resolvedOutputPath,
          to,
          from: from ?? null,
          messages: combined || null,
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
        return `Pandoc 转换失败: ${error.message}`;
      }
      return `Pandoc 转换失败: ${String(error)}`;
    }
  },
};

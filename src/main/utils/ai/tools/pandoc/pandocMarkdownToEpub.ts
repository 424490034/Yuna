import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {
  endToolExec,
  ensureDirForFile,
  isSpawnNotFoundError,
  resolveOutputPath,
  runPandoc,
  startToolExec,
} from './utils';

/** pandocMarkdownToEpub 工具参数类型 */
type PandocMarkdownToEpubParams = {
  /** Markdown 文件绝对路径 */
  markdownPath: string;
  /** 输出 epub 绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
};

/** 参数定义 */
const parameters = z.object({
  markdownPath: z.string().describe('Markdown 文件绝对路径'),
  outputPath: z.string().describe('输出 epub 绝对路径。不传则默认系统下载目录').optional(),
});

/**
 * Markdown 转 EPUB 电子书工具
 * 将 Markdown 转换为 EPUB 电子书（.epub）
 */
export const pandocMarkdownToEpub: AnyAgentTool<PandocMarkdownToEpubParams> = {
  name: 'pandocMarkdownToEpub',
  description:
    '将 Markdown 转换为 EPUB 电子书（.epub）。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params) => {
    const { markdownPath, outputPath } = params;

    let finished = false;

    /** 安全结束工具执行 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('pandocMarkdownToEpub', status, message);
    };

    try {
      startToolExec('pandocMarkdownToEpub', 'Markdown 转 EPUB');

      await fs.stat(markdownPath);
      const inputBase = path.parse(markdownPath).name;
      const resolvedOutputPath = resolveOutputPath({
        outputPath,
        extension: 'epub',
        fileNameBase: inputBase,
      });
      await ensureDirForFile(resolvedOutputPath);

      const args = [
        '-s',
        '-f',
        'markdown',
        markdownPath,
        '-t',
        'epub',
        '-o',
        resolvedOutputPath,
      ];
      const result = await runPandoc('pandocMarkdownToEpub', args);
      const combined = `${result.stdout}\n${result.stderr}`.trim();

      if (result.exitCode !== 0) {
        safeEnd(
          'error',
          combined || `pandoc 退出码: ${String(result.exitCode)}`,
        );
        return `转换失败。\n输出:\n${combined || '(无输出)'}\n退出码: ${String(result.exitCode)}`;
      }

      safeEnd('success');
      return JSON.stringify(
        {
          inputPath: markdownPath,
          outputPath: resolvedOutputPath,
          messages: combined || null,
        },
        null,
        2,
      );
    } catch (error) {
      if (isSpawnNotFoundError(error)) {
        safeEnd('error', '未检测到 pandoc');
        return '未检测到 pandoc。请先调用 pandocEnsureInstalled；若未安装，工具会询问并打开 https://pandoc.org/installing.html。';
      }

      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `转换失败: ${error.message}`;
      }
      return `转换失败: ${String(error)}`;
    }
  },
};

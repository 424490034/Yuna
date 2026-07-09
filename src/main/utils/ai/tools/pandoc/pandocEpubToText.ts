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

/** pandocEpubToText 工具参数类型 */
type PandocEpubToTextParams = {
  /** EPUB 文件绝对路径 */
  epubPath: string;
  /** 输出纯文本绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
};

/** 参数定义 */
const parameters = z.object({
  epubPath: z.string().describe('EPUB 文件绝对路径'),
  outputPath: z.string().describe('输出纯文本绝对路径。不传则默认系统下载目录').optional(),
});

/**
 * EPUB 电子书转纯文本工具
 * 将 EPUB 电子书转换为纯文本（.txt）
 */
export const pandocEpubToText: AnyAgentTool<PandocEpubToTextParams> = {
  name: 'pandocEpubToText',
  description:
    '将 EPUB 电子书转换为纯文本（.txt）。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params) => {
    const { epubPath, outputPath } = params;

    let finished = false;

    /** 安全结束工具执行 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('pandocEpubToText', status, message);
    };

    try {
      startToolExec('pandocEpubToText', 'EPUB 转文本');

      await fs.stat(epubPath);
      const inputBase = path.parse(epubPath).name;
      const resolvedOutputPath = resolveOutputPath({
        outputPath,
        extension: 'txt',
        fileNameBase: inputBase,
      });
      await ensureDirForFile(resolvedOutputPath);

      const args = ['-s', epubPath, '-t', 'plain', '-o', resolvedOutputPath];
      const result = await runPandoc('pandocEpubToText', args);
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
          inputPath: epubPath,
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

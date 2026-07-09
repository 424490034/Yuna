import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import {
  endToolExec,
  ensureDirForFile,
  isSpawnNotFoundError,
  resolveOutputPath,
  runPandoc,
  startToolExec,
} from './utils';

/** pandocUrlToMarkdown 工具参数类型 */
type PandocUrlToMarkdownParams = {
  /** 网页 URL（http/https） */
  url: string;
  /** 输出 Markdown 文件绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
  /** 是否输出完整文档（pandoc -s） */
  standalone?: boolean;
};

/** 参数定义 */
const parameters = z.object({
  url: z.string().describe('网页 URL（http/https）'),
  outputPath: z.string().describe('输出 Markdown 文件绝对路径。不传则默认系统下载目录').optional(),
  standalone: z.boolean().describe('是否输出完整文档（pandoc -s）').optional(),
});

/**
 * 网页 URL 转 Markdown 工具
 * 将网页 URL 转换为 Markdown 文件
 */
export const pandocUrlToMarkdown: AnyAgentTool<PandocUrlToMarkdownParams> = {
  name: 'pandocUrlToMarkdown',
  description:
    '将网页 URL 转换为 Markdown 文件。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params) => {
    const { url, outputPath, standalone } = params;

    let finished = false;

    /** 安全结束工具执行 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('pandocUrlToMarkdown', status, message);
    };

    try {
      startToolExec('pandocUrlToMarkdown', '网页转 Markdown');

      const resolvedOutputPath = resolveOutputPath({
        outputPath,
        extension: 'md',
      });
      await ensureDirForFile(resolvedOutputPath);

      const args: string[] = [];
      if (standalone) args.push('-s');
      args.push('-f', 'html', url, '-t', 'markdown', '-o', resolvedOutputPath);

      const result = await runPandoc('pandocUrlToMarkdown', args);
      const combined = `${result.stdout}\n${result.stderr}`.trim();

      if (result.exitCode !== 0) {
        safeEnd('error', combined || `pandoc 退出码: ${String(result.exitCode)}`);
        return `Pandoc 转换失败。\n输出:\n${combined || '(无输出)'}\n退出码: ${String(result.exitCode)}`;
      }

      safeEnd('success');
      return JSON.stringify(
        {
          url,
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
        return `网页转 Markdown 失败: ${error.message}`;
      }
      return `网页转 Markdown 失败: ${String(error)}`;
    }
  },
};

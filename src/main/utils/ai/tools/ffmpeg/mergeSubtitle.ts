import * as z from 'zod';
import { mergeSubtitle } from '../../../node/ffmpegMusicVideoMerge/mergeSubtitleSrc';
import {
  endToolExec,
  ensureDirForFile,
  progressToolExec,
  resolveOutputPath,
  startToolExec,
} from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** mergeSubtitleTool 工具参数类型 */
type MergeSubtitleParams = {
  /** 视频文件绝对路径 */
  videoPath: string;
  /** 字幕文件绝对路径（.srt 或 .ass） */
  subtitlePath: string;
  /** 输出视频绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
  /** 是否烧录硬字幕 */
  isHard?: boolean;
};

/** mergeSubtitleTool 工具参数定义 */
const parameters = z.object({
  videoPath: z.string().describe('视频文件绝对路径'),
  subtitlePath: z.string().describe('字幕文件绝对路径（.srt 或 .ass）'),
  outputPath: z.string().describe('输出视频绝对路径。不传则默认系统下载目录').optional(),
  isHard: z.boolean().default(false).describe('是否烧录硬字幕').optional(),
});

/**
 * 把字幕合并进视频
 * 支持软字幕或烧录硬字幕，outputPath 不传则默认系统下载目录
 */
export const mergeSubtitleTool: AnyAgentTool<MergeSubtitleParams> = {
  name: 'mergeSubtitleTool',
  description:
    '把字幕合并进视频（软字幕或烧录硬字幕）。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params: MergeSubtitleParams) => {
    const { videoPath, subtitlePath, outputPath, isHard } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('mergeSubtitleTool', status, message);
    };

    try {
      startToolExec('mergeSubtitleTool', '合并字幕');

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: '.mp4',
      });

      await ensureDirForFile(finalOutputPath);

      /** 执行字幕合并 */
      const actualOutputPath = await new Promise<string>((resolve, reject) => {
        mergeSubtitle({
          videoSrc: videoPath,
          subtitleSrc: subtitlePath,
          outputSrc: finalOutputPath,
          isHard,
          onProgress: (timemark, step) => {
            progressToolExec('mergeSubtitleTool', {
              timemark,
              stage: `step-${step}`,
            });
          },
          onOk: (out) => resolve(out),
          onError: (err) =>
            reject(err instanceof Error ? err : new Error(String(err))),
        });
      });

      safeEnd('success');
      return JSON.stringify(
        {
          outputPath: actualOutputPath,
          isHard,
        },
        null,
        2,
      );
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `合并字幕失败: ${error.message}`;
      }
      return `合并字幕失败: ${String(error)}`;
    }
  },
};

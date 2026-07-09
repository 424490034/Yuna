import * as z from 'zod';
import ffmpeg from 'fluent-ffmpeg';
import { MERGE_CONFIG_TOOL_FFPROBE_PATH } from '../../../../config/config';
import { getFfmpegPath } from '../../../node/ffmpeg';
import {
  bindFluentFfmpegEvents,
  endToolExec,
  ensureDirForFile,
  resolveOutputPath,
  startToolExec,
} from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** videoToGif 工具参数类型 */
type VideoToGifParams = {
  /** 视频文件绝对路径 */
  videoPath: string;
  /** 起始时间（HH:mm:ss 或秒字符串），例如 "00:00:10" */
  startTime?: string;
  /** 持续时间（秒） */
  durationSeconds?: number;
  /** 输出 GIF 绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
};

/** videoToGif 工具参数定义 */
const parameters = z.object({
  videoPath: z.string().describe('视频文件绝对路径'),
  startTime: z.string().default('00:00:00').describe('起始时间（HH:mm:ss 或秒字符串），例如 "00:00:10"').optional(),
  durationSeconds: z.number().default(5).describe('持续时间（秒）').optional(),
  outputPath: z.string().describe('输出 GIF 绝对路径。不传则默认系统下载目录').optional(),
});

/**
 * 从视频中截取一段片段导出为 GIF
 * outputPath 不传则输出到系统下载目录
 */
export const videoToGif: AnyAgentTool<VideoToGifParams> = {
  name: 'videoToGif',
  description:
    '从视频中截取一段片段导出为 GIF。outputPath 不传则输出到系统下载目录。',
  parameters,
  execute: async (params: VideoToGifParams) => {
    const { videoPath, startTime, durationSeconds, outputPath } = params;
    const actualStartTime = startTime ?? '00:00:00';
    const actualDurationSeconds = durationSeconds ?? 5;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('videoToGif', status, message);
    };

    try {
      startToolExec('videoToGif', '导出 GIF');
      const { ffmpegPath } = getFfmpegPath();
      ffmpeg.setFfmpegPath(ffmpegPath);
      ffmpeg.setFfprobePath(MERGE_CONFIG_TOOL_FFPROBE_PATH);

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: '.gif',
      });
      await ensureDirForFile(finalOutputPath);

      /** 执行 GIF 导出 */
      await new Promise<void>((resolve, reject) => {
        const cmd = ffmpeg(videoPath)
          .setStartTime(actualStartTime)
          .setDuration(actualDurationSeconds)
          .output(finalOutputPath)
          .withOutputFormat('gif')
          .on('end', () => {
            safeEnd('success');
            resolve();
          })
          .on('error', (err) => {
            safeEnd('error', err instanceof Error ? err.message : String(err));
            reject(err);
          });
        bindFluentFfmpegEvents('videoToGif', cmd);
        cmd.run();
      });

      return JSON.stringify(
        {
          outputPath: finalOutputPath,
        },
        null,
        2,
      );
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `导出 GIF 失败: ${error.message}`;
      }
      return `导出 GIF 失败: ${String(error)}`;
    }
  },
};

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

/** trimVideo 工具参数类型 */
type TrimVideoParams = {
  /** 视频文件绝对路径 */
  videoPath: string;
  /** 起始时间（秒） */
  startSeconds: number;
  /** 截取时长（秒）。与 endSeconds 二选一 */
  durationSeconds?: number;
  /** 结束时间（秒）。与 durationSeconds 二选一 */
  endSeconds?: number;
  /** 是否重编码。false 为快速拷贝（可能不够精确） */
  reencode?: boolean;
  /** 输出视频绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
};

/** trimVideo 工具参数定义 */
const parameters = z.object({
  videoPath: z.string().describe('视频文件绝对路径'),
  startSeconds: z.number().describe('起始时间（秒）'),
  durationSeconds: z.number().describe('截取时长（秒）。与 endSeconds 二选一').optional(),
  endSeconds: z.number().describe('结束时间（秒）。与 durationSeconds 二选一').optional(),
  reencode: z.boolean().default(false).describe('是否重编码。false 为快速拷贝（可能不够精确）').optional(),
  outputPath: z.string().describe('输出视频绝对路径。不传则默认系统下载目录').optional(),
});

/**
 * 截取视频片段并输出为新文件
 * outputPath 不传则默认系统下载目录
 */
export const trimVideo: AnyAgentTool<TrimVideoParams> = {
  name: 'trimVideo',
  description:
    '截取视频片段并输出为新文件。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params: TrimVideoParams) => {
    const {
      videoPath,
      startSeconds,
      durationSeconds,
      endSeconds,
      reencode,
      outputPath,
    } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('trimVideo', status, message);
    };

    try {
      startToolExec('trimVideo', '截取视频');

      /** 计算截取时长 */
      const duration =
        durationSeconds !== undefined
          ? durationSeconds
          : endSeconds !== undefined
            ? Math.max(0, endSeconds - startSeconds)
            : undefined;

      if (duration === undefined) {
        safeEnd('error', '缺少 durationSeconds 或 endSeconds');
        return '请提供 durationSeconds 或 endSeconds。';
      }

      const { ffmpegPath } = getFfmpegPath();
      ffmpeg.setFfmpegPath(ffmpegPath);
      ffmpeg.setFfprobePath(MERGE_CONFIG_TOOL_FFPROBE_PATH);

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: '.mp4',
      });
      await ensureDirForFile(finalOutputPath);

      /** 执行视频截取 */
      await new Promise<void>((resolve, reject) => {
        const cmd = ffmpeg(videoPath)
          .setStartTime(startSeconds)
          .setDuration(duration);

        if (reencode) {
          cmd.outputOptions([
            '-c:v libx264',
            '-c:a aac',
            '-movflags +faststart',
          ]);
        } else {
          cmd.outputOptions(['-c copy']);
        }

        bindFluentFfmpegEvents('trimVideo', cmd);
        cmd
          .output(finalOutputPath)
          .on('end', () => {
            safeEnd('success');
            resolve();
          })
          .on('error', (err) => {
            safeEnd('error', err instanceof Error ? err.message : String(err));
            reject(err);
          })
          .run();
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
        return `截取视频失败: ${error.message}`;
      }
      return `截取视频失败: ${String(error)}`;
    }
  },
};

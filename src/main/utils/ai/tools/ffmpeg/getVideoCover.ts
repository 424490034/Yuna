import * as z from 'zod';
import path from 'path';
import ffmpeg, { FfprobeData } from 'fluent-ffmpeg';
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

/** getVideoCover 工具参数类型 */
type GetVideoCoverParams = {
  /** 视频文件绝对路径 */
  videoPath: string;
  /** 输出图片绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
  /** 输出图片尺寸，例如 "1920x1080" */
  size?: string;
  /** 指定抽帧时间点（秒）。不传则默认取视频中间位置 */
  atSeconds?: number;
};

/** getVideoCover 工具参数定义 */
const parameters = z.object({
  videoPath: z.string().describe('视频文件绝对路径'),
  outputPath: z.string().describe('输出图片绝对路径。不传则默认系统下载目录').optional(),
  size: z.string().default('1920x1080').describe('输出图片尺寸，例如 "1920x1080"').optional(),
  atSeconds: z.number().describe('指定抽帧时间点（秒）。不传则默认取视频中间位置').optional(),
});

/**
 * 获取视频时长（秒）
 * @param videoPath 视频文件路径
 * @returns 视频时长（秒）
 */
function getDurationSeconds(videoPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, metadata: FfprobeData) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(metadata.format.duration || 0);
    });
  });
}

/**
 * 从视频中抽取一张封面图片
 * 默认取中间帧，outputPath 不传则输出到系统下载目录
 */
export const getVideoCover: AnyAgentTool<GetVideoCoverParams> = {
  name: 'getVideoCover',
  description:
    '从视频中抽取一张封面图片（默认取中间帧）。outputPath 不传则输出到系统下载目录。',
  parameters,
  execute: async (params: GetVideoCoverParams) => {
    const { videoPath, outputPath, size, atSeconds } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('getVideoCover', status, message);
    };

    try {
      startToolExec('getVideoCover', '抽取封面');
      const { ffmpegPath } = getFfmpegPath();
      ffmpeg.setFfmpegPath(ffmpegPath);
      ffmpeg.setFfprobePath(MERGE_CONFIG_TOOL_FFPROBE_PATH);

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: '.png',
      });
      await ensureDirForFile(finalOutputPath);

      /** 计算抽帧时间点 */
      const duration = atSeconds === undefined ? await getDurationSeconds(videoPath) : 0;
      const timestampSeconds =
        atSeconds !== undefined ? atSeconds : Math.max(0, duration / 2);

      const parsed = path.parse(finalOutputPath);

      /** 执行截图操作 */
      await new Promise<void>((resolve, reject) => {
        const cmd = ffmpeg(videoPath);
        bindFluentFfmpegEvents('getVideoCover', cmd);
        cmd
          .on('end', () => {
            safeEnd('success');
            resolve();
          })
          .on('error', (err) => {
            safeEnd('error', err instanceof Error ? err.message : String(err));
            reject(err);
          })
          .screenshots({
            timestamps: [timestampSeconds],
            filename: `${parsed.name}${parsed.ext}`,
            folder: parsed.dir,
            size,
          });
      });

      return JSON.stringify(
        {
          outputPath: finalOutputPath,
          timestampSeconds,
        },
        null,
        2,
      );
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `抽取视频封面失败: ${error.message}`;
      }
      return `抽取视频封面失败: ${String(error)}`;
    }
  },
};

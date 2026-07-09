import * as z from 'zod';
import { FFmpegImagesToVideos } from '../../../node/ffmpegMusicVideoMerge/imagesToVideo';
import {
  endToolExec,
  ensureDirForFile,
  progressToolExec,
  resolveOutputPath,
  startToolExec,
} from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** imagesToVideo 工具参数类型 */
type ImagesToVideoParams = {
  /** 图片文件夹绝对路径（工具会递归读取图片） */
  folderSrc?: string;
  /** 图片绝对路径数组（与 folderSrc 二选一即可） */
  imagesPath?: string[];
  /** 可选的音频文件绝对路径 */
  audioSrc?: string;
  /** 输出视频绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
  /** 输出宽度，默认 1920 */
  width?: number;
  /** 输出高度，默认 1080 */
  height?: number;
  /** 每张图片停留时长（秒），默认 5 */
  duration?: number;
  /** 淡入淡出时长（秒），默认 1 */
  fadeDuration?: number;
  /** 帧率，默认 30 */
  fps?: number;
  /** 是否启用 overlay 过渡，默认 true */
  useOverlay?: boolean;
};

/** imagesToVideo 工具参数定义 */
const parameters = z.object({
  folderSrc: z.string().describe('图片文件夹绝对路径（工具会递归读取图片）').optional(),
  imagesPath: z.array(z.string()).describe('图片绝对路径数组（与 folderSrc 二选一即可）').optional(),
  audioSrc: z.string().describe('可选的音频文件绝对路径').optional(),
  outputPath: z.string().describe('输出视频绝对路径。不传则默认系统下载目录').optional(),
  width: z.number().describe('输出宽度，默认 1920').optional(),
  height: z.number().describe('输出高度，默认 1080').optional(),
  duration: z.number().describe('每张图片停留时长（秒），默认 5').optional(),
  fadeDuration: z.number().describe('淡入淡出时长（秒），默认 1').optional(),
  fps: z.number().describe('帧率，默认 30').optional(),
  useOverlay: z.boolean().describe('是否启用 overlay 过渡，默认 true').optional(),
});

/**
 * 把图片文件夹或图片列表合成为视频
 * 可选合并音频，outputPath 不传则默认系统下载目录
 */
export const imagesToVideo: AnyAgentTool<ImagesToVideoParams> = {
  name: 'imagesToVideo',
  description:
    '把图片文件夹或图片列表合成为视频，可选合并音频。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params: ImagesToVideoParams) => {
    const {
      folderSrc,
      imagesPath,
      audioSrc,
      outputPath,
      width,
      height,
      duration,
      fadeDuration,
      fps,
      useOverlay,
    } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('imagesToVideo', status, message);
    };

    try {
      startToolExec('imagesToVideo', '图片合成视频');

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: '.mp4',
      });
      await ensureDirForFile(finalOutputPath);

      /** 执行图片合成视频 */
      const actualOutputPath = await new Promise<string>((resolve, reject) => {
        FFmpegImagesToVideos({
          folderSrc,
          imagesPath,
          audioSrc,
          outputSrc: finalOutputPath,
          width,
          height,
          duration,
          fadeDuration,
          fps,
          useOverlay,
          onProgress: (percent, step) => {
            const numeric =
              typeof percent === 'string'
                ? Number(percent.replace('%', '').trim())
                : Number.NaN;
            progressToolExec('imagesToVideo', {
              percent: Number.isFinite(numeric) ? numeric : undefined,
              stage: `step-${step}`,
            });
          },
          onOk: (out) => resolve(out),
          onError: () => reject(new Error('图片合成视频失败')),
        });
      });

      safeEnd('success');
      return JSON.stringify(
        {
          outputPath: actualOutputPath,
        },
        null,
        2,
      );
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `图片合成视频失败: ${error.message}`;
      }
      return `图片合成视频失败: ${String(error)}`;
    }
  },
};

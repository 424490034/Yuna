import * as z from 'zod';
import { FFmpegVideoChangeAudio } from '../../../node/ffmpegMusicVideoMerge/videoChangeAudio';
import {
  endToolExec,
  ensureDirForFile,
  progressToolExec,
  resolveOutputPath,
  startToolExec,
} from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** replaceVideoAudio 工具参数类型 */
type ReplaceVideoAudioParams = {
  /** 视频文件绝对路径 */
  videoPath: string;
  /** 音频文件绝对路径 */
  audioPath: string;
  /** 输出视频绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
};

/** replaceVideoAudio 工具参数定义 */
const parameters = z.object({
  videoPath: z.string().describe('视频文件绝对路径'),
  audioPath: z.string().describe('音频文件绝对路径'),
  outputPath: z.string().describe('输出视频绝对路径。不传则默认系统下载目录').optional(),
});

/**
 * 替换视频中的音轨
 * 输出视频时长自动匹配音频时长，outputPath 不传则默认系统下载目录
 */
export const replaceVideoAudio: AnyAgentTool<ReplaceVideoAudioParams> = {
  name: 'replaceVideoAudio',
  description:
    '替换视频中的音轨，输出视频时长自动匹配音频时长。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params: ReplaceVideoAudioParams) => {
    const { videoPath, audioPath, outputPath } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('replaceVideoAudio', status, message);
    };

    try {
      startToolExec('replaceVideoAudio', '替换视频音轨');

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: '.mp4',
      });
      await ensureDirForFile(finalOutputPath);

      /** 执行音轨替换 */
      const actualOutputPath = await new Promise<string>((resolve, reject) => {
        FFmpegVideoChangeAudio({
          videoSrc: videoPath,
          audioSrc: audioPath,
          outputSrc: finalOutputPath,
          onProgress: (timemark, step) => {
            progressToolExec('replaceVideoAudio', {
              timemark,
              stage: `step-${step}`,
            });
          },
          onOk: (out) => resolve(out),
          onError: () => reject(new Error('替换音轨失败')),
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
        return `替换视频音轨失败: ${error.message}`;
      }
      return `替换视频音轨失败: ${String(error)}`;
    }
  },
};

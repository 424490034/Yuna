import * as z from 'zod';
import { mergeAudios } from '../../../node/ffmpegMusicVideoMerge/audioMergeToAudio';
import {
  endToolExec,
  ensureDirForFile,
  progressToolExec,
  resolveOutputPath,
  startToolExec,
} from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** 前景音频项类型 */
type ForegroundAudioItem = {
  /** 前景音频绝对路径 */
  path: string;
  /** 插入时间（秒） */
  insertTime: number;
};

/** mergeAudiosWithTimeline 工具参数类型 */
type MergeAudiosWithTimelineParams = {
  /** 背景音频配置 */
  backgroundAudio: {
    /** 背景音频绝对路径 */
    path: string;
    /** 背景音量（0-1），默认 1 */
    volume?: number;
  };
  /** 前景音频列表（按时间插入） */
  foregroundAudios: ForegroundAudioItem[];
  /** 输出音频绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
};

/** mergeAudiosWithTimeline 工具参数定义 */
const parameters = z.object({
  backgroundAudio: z.object({
    path: z.string().describe('背景音频绝对路径'),
    volume: z.number().describe('背景音量（0-1），默认 1').optional(),
  }),
  foregroundAudios: z
    .array(
      z.object({
        path: z.string().describe('前景音频绝对路径'),
        insertTime: z.number().describe('插入时间（秒）'),
      }),
    )
    .describe('前景音频列表（按时间插入）'),
  outputPath: z.string().describe('输出音频绝对路径。不传则默认系统下载目录').optional(),
});

/**
 * 按时间线把多个音频混入背景音频并导出为单文件
 * outputPath 不传则默认系统下载目录
 */
export const mergeAudiosWithTimeline: AnyAgentTool<MergeAudiosWithTimelineParams> = {
  name: 'mergeAudiosWithTimeline',
  description:
    '按时间线把多个音频混入背景音频并导出为单文件。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params: MergeAudiosWithTimelineParams) => {
    const { backgroundAudio, foregroundAudios, outputPath } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('mergeAudiosWithTimeline', status, message);
    };

    try {
      startToolExec('mergeAudiosWithTimeline', '音频混音');

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: '.mp3',
      });
      await ensureDirForFile(finalOutputPath);

      /** 执行音频混音 */
      const actualOutputPath = await new Promise<string>((resolve, reject) => {
        mergeAudios({
          backgroundAudio,
          foregroundAudios,
          outputPath: finalOutputPath,
          onProgress: (percent) => {
            progressToolExec('mergeAudiosWithTimeline', {
              percent: Number.isFinite(percent) ? percent : undefined,
            });
          },
          onComplete: (out) => resolve(out),
          onError: (err) => reject(err ?? new Error('音频混音失败')),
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
        return `音频混音失败: ${error.message}`;
      }
      return `音频混音失败: ${String(error)}`;
    }
  },
};

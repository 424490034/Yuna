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

/** 视频编码器类型 */
type VideoCodec = 'libx264' | 'libx265';

/** 音频编码器类型 */
type AudioCodec = 'aac' | 'copy';

/** 编码速度预设类型 */
type Preset = 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow' | 'slower' | 'veryslow';

/** transcodeVideo 工具参数类型 */
type TranscodeVideoParams = {
  /** 输入视频绝对路径 */
  inputPath: string;
  /** 输出视频绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
  /** 视频编码器 */
  videoCodec?: VideoCodec;
  /** 音频编码器，copy 为不重编码 */
  audioCodec?: AudioCodec;
  /** 画质参数（0-51，越小越清晰） */
  crf?: number;
  /** 编码速度预设 */
  preset?: Preset;
  /** 输出分辨率，例如 "1920x1080" */
  size?: string;
  /** 输出帧率 */
  fps?: number;
};

/** transcodeVideo 工具参数定义 */
const parameters = z.object({
  inputPath: z.string().describe('输入视频绝对路径'),
  outputPath: z.string().describe('输出视频绝对路径。不传则默认系统下载目录').optional(),
  videoCodec: z.enum(['libx264', 'libx265']).default('libx264').describe('视频编码器').optional(),
  audioCodec: z.enum(['aac', 'copy']).default('aac').describe('音频编码器，copy 为不重编码').optional(),
  crf: z.number().default(20).describe('画质参数（0-51，越小越清晰）').optional(),
  preset: z
    .enum(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'])
    .default('veryfast')
    .describe('编码速度预设')
    .optional(),
  size: z.string().describe('输出分辨率，例如 "1920x1080"').optional(),
  fps: z.number().describe('输出帧率').optional(),
});

/**
 * 转码视频为指定编码/分辨率/帧率
 * outputPath 不传则默认系统下载目录
 */
export const transcodeVideo: AnyAgentTool<TranscodeVideoParams> = {
  name: 'transcodeVideo',
  description:
    '转码视频为指定编码/分辨率/帧率。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params: TranscodeVideoParams) => {
    const {
      inputPath,
      outputPath,
      videoCodec,
      audioCodec,
      crf,
      preset,
      size,
      fps,
    } = params;
    const actualVideoCodec = videoCodec ?? 'libx264';
    const actualAudioCodec = audioCodec ?? 'aac';
    const actualCrf = crf ?? 20;
    const actualPreset = preset ?? 'veryfast';
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('transcodeVideo', status, message);
    };

    try {
      startToolExec('transcodeVideo', '转码视频');
      const { ffmpegPath } = getFfmpegPath();
      ffmpeg.setFfmpegPath(ffmpegPath);
      ffmpeg.setFfprobePath(MERGE_CONFIG_TOOL_FFPROBE_PATH);

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: '.mp4',
      });
      await ensureDirForFile(finalOutputPath);

      /** 执行视频转码 */
      await new Promise<void>((resolve, reject) => {
        const cmd = ffmpeg(inputPath)
          .videoCodec(actualVideoCodec)
          .outputOptions(['-crf', String(actualCrf), '-preset', actualPreset, '-movflags', '+faststart']);

        if (actualAudioCodec === 'copy') {
          cmd.outputOptions(['-c:a', 'copy']);
        } else {
          cmd.audioCodec(actualAudioCodec);
        }

        if (size && size.trim()) {
          cmd.size(size.trim());
        }

        if (fps !== undefined) {
          cmd.fps(fps);
        }

        bindFluentFfmpegEvents('transcodeVideo', cmd);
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
        return `转码失败: ${error.message}`;
      }
      return `转码失败: ${String(error)}`;
    }
  },
};

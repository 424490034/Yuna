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

/** 音频编码类型 */
type AudioCodec = 'aac' | 'mp3' | 'flac' | 'wav' | 'copy';

/** extractAudioFromVideo 工具参数类型 */
type ExtractAudioFromVideoParams = {
  /** 视频文件绝对路径 */
  videoPath: string;
  /** 输出音频编码。copy 为不重编码（要求容器兼容） */
  codec?: AudioCodec;
  /** 输出音频绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
};

/** extractAudioFromVideo 工具参数定义 */
const parameters = z.object({
  videoPath: z.string().describe('视频文件绝对路径'),
  codec: z.enum(['aac', 'mp3', 'flac', 'wav', 'copy']).default('aac').describe('输出音频编码。copy 为不重编码（要求容器兼容）').optional(),
  outputPath: z.string().describe('输出音频绝对路径。不传则默认系统下载目录').optional(),
});

/**
 * 根据编码获取默认文件扩展名
 * @param codec 音频编码类型
 * @returns 文件扩展名
 */
function getDefaultExtension(codec: AudioCodec): string {
  if (codec === 'mp3') return '.mp3';
  if (codec === 'flac') return '.flac';
  if (codec === 'wav') return '.wav';
  if (codec === 'copy') return '.m4a';
  return '.m4a';
}

/**
 * 从视频中提取音频并导出为音频文件
 * outputPath 不传则默认系统下载目录
 */
export const extractAudioFromVideo: AnyAgentTool<ExtractAudioFromVideoParams> = {
  name: 'extractAudioFromVideo',
  description:
    '从视频中提取音频并导出为音频文件。outputPath 不传则默认系统下载目录。',
  parameters,
  execute: async (params: ExtractAudioFromVideoParams) => {
    const { videoPath, codec, outputPath } = params;
    const actualCodec = codec ?? 'aac';
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('extractAudioFromVideo', status, message);
    };

    try {
      startToolExec('extractAudioFromVideo', '抽取音频');
      const { ffmpegPath } = getFfmpegPath();
      ffmpeg.setFfmpegPath(ffmpegPath);
      ffmpeg.setFfprobePath(MERGE_CONFIG_TOOL_FFPROBE_PATH);

      /** 解析输出路径 */
      const finalOutputPath = resolveOutputPath({
        outputPath,
        extension: getDefaultExtension(actualCodec),
      });
      await ensureDirForFile(finalOutputPath);

      /** 执行音频提取 */
      await new Promise<void>((resolve, reject) => {
        const cmd = ffmpeg(videoPath).noVideo();

        if (actualCodec === 'copy') {
          cmd.outputOptions(['-vn', '-c:a copy']);
        } else {
          cmd.outputOptions(['-vn', `-c:a ${actualCodec}`]);
        }

        bindFluentFfmpegEvents('extractAudioFromVideo', cmd);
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
        return `提取音频失败: ${error.message}`;
      }
      return `提取音频失败: ${String(error)}`;
    }
  },
};

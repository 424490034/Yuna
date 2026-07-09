import * as z from 'zod';
import ffmpeg, { FfprobeData } from 'fluent-ffmpeg';
import { MERGE_CONFIG_TOOL_FFPROBE_PATH } from '../../../../config/config';
import { getFfmpegPath } from '../../../node/ffmpeg';
import { endToolExec, startToolExec } from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** ffprobeMediaInfo 工具参数类型 */
type FfprobeMediaInfoParams = {
  /** 需要分析的媒体文件绝对路径 */
  filePath: string;
};

/** ffprobeMediaInfo 工具参数定义 */
const parameters = z.object({
  filePath: z.string().describe('需要分析的媒体文件绝对路径'),
});

/**
 * 使用 ffprobe 读取媒体文件的元信息
 * 用于判断时长、分辨率、码率、音轨/字幕轨等信息
 */
export const ffprobeMediaInfo: AnyAgentTool<FfprobeMediaInfoParams> = {
  name: 'ffprobeMediaInfo',
  description:
    '使用 ffprobe 读取媒体文件的元信息（format/streams 等）。用于判断时长、分辨率、码率、音轨/字幕轨等信息。',
  parameters,
  execute: async (params: FfprobeMediaInfoParams) => {
    const { filePath } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('ffprobeMediaInfo', status, message);
    };

    try {
      startToolExec('ffprobeMediaInfo', '读取媒体信息');
      const { ffmpegPath } = getFfmpegPath();
      ffmpeg.setFfmpegPath(ffmpegPath);
      ffmpeg.setFfprobePath(MERGE_CONFIG_TOOL_FFPROBE_PATH);

      /** 获取媒体元数据 */
      const data = await new Promise<FfprobeData>((resolve, reject) => {
        ffmpeg.ffprobe(filePath, (err, metadata) => {
          if (err) {
            reject(err);
            return;
          }
          resolve(metadata);
        });
      });

      safeEnd('success');
      return JSON.stringify(data, null, 2);
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `读取媒体信息失败: ${error.message}`;
      }
      return `读取媒体信息失败: ${String(error)}`;
    }
  },
};

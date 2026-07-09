import * as z from 'zod';
import ffmpeg from 'fluent-ffmpeg';
import { MERGE_CONFIG_TOOL_FFPROBE_PATH } from '../../../../config/config';
import { getFfmpegPath } from '../../../node/ffmpeg';
import { endToolExec, startToolExec } from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** ffprobeDuration 工具参数类型 */
type FfprobeDurationParams = {
  /** 需要获取时长的媒体文件绝对路径 */
  filePath: string;
};

/** ffprobeDuration 工具参数定义 */
const parameters = z.object({
  filePath: z.string().describe('需要获取时长的媒体文件绝对路径'),
});

/**
 * 使用 ffprobe 获取媒体时长
 * 返回秒为单位的时长信息
 */
export const ffprobeDuration: AnyAgentTool<FfprobeDurationParams> = {
  name: 'ffprobeDuration',
  description: '使用 ffprobe 获取媒体时长（秒）。',
  parameters,
  execute: async (params: FfprobeDurationParams) => {
    const { filePath } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (status: 'success' | 'error' | 'cancelled', message?: string) => {
      if (finished) return;
      finished = true;
      endToolExec('ffprobeDuration', status, message);
    };

    try {
      startToolExec('ffprobeDuration', '读取时长');
      const { ffmpegPath } = getFfmpegPath();
      ffmpeg.setFfmpegPath(ffmpegPath);
      ffmpeg.setFfprobePath(MERGE_CONFIG_TOOL_FFPROBE_PATH);

      /** 获取媒体时长 */
      const durationSeconds = await new Promise<number>((resolve, reject) => {
        ffmpeg.ffprobe(filePath, (err, metadata) => {
          if (err) {
            reject(err);
            return;
          }
          resolve(metadata.format.duration || 0);
        });
      });

      safeEnd('success');
      return JSON.stringify(
        {
          durationSeconds,
        },
        null,
        2,
      );
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `获取时长失败: ${error.message}`;
      }
      return `获取时长失败: ${String(error)}`;
    }
  },
};

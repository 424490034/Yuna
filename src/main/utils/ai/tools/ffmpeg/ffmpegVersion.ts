import * as z from 'zod';
import { spawn } from 'child_process';
import { getFfmpegPath } from '../../../node/ffmpeg';
import { endToolExec, logToolExec, startToolExec } from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** ffmpegVersion 工具参数类型 */
type FfmpegVersionParams = Record<string, never>;

/** ffmpegVersion 工具参数定义 */
const parameters = z.object({});

/**
 * 获取当前可用的 FFmpeg 版本信息
 * 用于环境自检与排障
 */
export const ffmpegVersion: AnyAgentTool<FfmpegVersionParams> = {
  name: 'ffmpegVersion',
  description: '获取当前可用的 FFmpeg 版本信息（用于环境自检与排障）。',
  parameters,
  execute: async () => {
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('ffmpegVersion', status, message);
    };

    try {
      startToolExec('ffmpegVersion', 'FFmpeg 版本');
      const { ffmpegEnv, ffmpegPath } = getFfmpegPath();

      /** 执行 ffmpeg -version 命令获取版本信息 */
      const result = await new Promise<{ stdout: string; stderr: string }>(
        (resolve, reject) => {
          const child = spawn(ffmpegPath, ['-version'], {
            env: ffmpegEnv,
          });

          let stdout = '';
          let stderr = '';

          /** 处理标准输出 */
          child.stdout.on('data', (buf: Buffer) => {
            const text = buf.toString();
            stdout += text;
            logToolExec('ffmpegVersion', 'stdout', text);
          });

          /** 处理标准错误输出 */
          child.stderr.on('data', (buf: Buffer) => {
            const text = buf.toString();
            stderr += text;
            logToolExec('ffmpegVersion', 'stderr', text);
          });

          child.on('error', (err) => reject(err));
          child.on('close', () => resolve({ stdout, stderr }));
        },
      );

      const text = `${result.stdout}${result.stderr}`.trim();
      safeEnd('success');
      return text || '未获取到 FFmpeg 版本信息。';
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `获取 FFmpeg 版本失败: ${error.message}`;
      }
      return `获取 FFmpeg 版本失败: ${String(error)}`;
    }
  },
};

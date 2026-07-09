import * as z from 'zod';
import { randomUUID } from 'node:crypto';
import * as fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { getFfmpegPath } from '../../../node/ffmpeg';
import {
  endToolExec,
  ensureDirForFile,
  logToolExec,
  progressToolExec,
  resolveOutputPath,
  startToolExec,
} from './utils';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** concatVideos 工具参数类型 */
type ConcatVideosParams = {
  /** 需要拼接的视频绝对路径数组（>=2） */
  videoPaths: [string, string, ...string[]];
  /** 输出视频绝对路径。不传则默认系统下载目录 */
  outputPath?: string;
  /** 是否重编码。false 为 concat + -c copy（要求编码参数一致） */
  reencode?: boolean;
};

/** concatVideos 工具参数定义 */
const parameters = z.object({
  videoPaths: z.array(z.string()).min(2).describe('需要拼接的视频绝对路径数组（>=2）'),
  outputPath: z.string().describe('输出视频绝对路径。不传则默认系统下载目录').optional(),
  reencode: z.boolean().default(false).describe('是否重编码。false 为 concat + -c copy（要求编码参数一致）').optional(),
});

/**
 * 为 concat 列表中的文件路径添加引号转义
 * @param filePath 文件路径
 * @returns 转义后的路径
 */
function quoteForConcatList(filePath: string): string {
  return filePath.replaceAll("'", "'\\''");
}

/**
 * 拼接多个视频为一个视频文件
 * 默认使用 concat demuxer + -c copy（要求输入编码参数一致）；如不一致可开启 reencode
 */
export const concatVideos: AnyAgentTool<ConcatVideosParams> = {
  name: 'concatVideos',
  description:
    '拼接多个视频为一个视频文件。默认使用 concat demuxer + -c copy（要求输入编码参数一致）；如不一致可开启 reencode。',
  parameters,
  execute: async (params: ConcatVideosParams) => {
    const { videoPaths, outputPath, reencode } = params;
    let finished = false;

    /** 安全结束工具执行，防止重复调用 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('concatVideos', status, message);
    };

    /** 解析输出路径 */
    const finalOutputPath = resolveOutputPath({
      outputPath,
      extension: '.mp4',
    });

    /** 创建临时文件列表路径 */
    const listFilePath = path.join(os.tmpdir(), `${randomUUID()}.txt`);

    try {
      startToolExec('concatVideos', '拼接视频');
      await ensureDirForFile(finalOutputPath);

      /** 生成 concat 列表文件内容 */
      const listContent = videoPaths
        .map((p) => `file '${quoteForConcatList(p)}'`)
        .join('\n');
      await fs.writeFile(listFilePath, listContent, 'utf-8');

      const { ffmpegEnv, ffmpegPath } = getFfmpegPath();

      /** 构建 ffmpeg 命令参数 */
      const args = [
        '-y',
        '-progress',
        'pipe:2',
        '-nostats',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listFilePath,
      ];

      if (reencode) {
        args.push('-c:v', 'libx264', '-c:a', 'aac', '-movflags', '+faststart');
      } else {
        args.push('-c', 'copy');
      }

      args.push(finalOutputPath);

      /** 执行 ffmpeg 命令 */
      const result = await new Promise<{ stdout: string; stderr: string }>(
        (resolve, reject) => {
          const child = spawn(ffmpegPath, args, { env: ffmpegEnv });

          let stdout = '';
          let stderr = '';
          let stderrCarry = '';

          /** 处理标准输出 */
          child.stdout.on('data', (buf: Buffer) => {
            const text = buf.toString();
            stdout += text;
            logToolExec('concatVideos', 'stdout', text);
          });

          /** 处理标准错误输出 */
          child.stderr.on('data', (buf: Buffer) => {
            const text = buf.toString();
            stderr += text;
            stderrCarry += text;

            const lines = stderrCarry.split(/\r?\n/);
            stderrCarry = lines.pop() ?? '';

            lines.forEach((line) => {
              const trimmed = line.trim();
              if (!trimmed) return;

              const eqIndex = trimmed.indexOf('=');
              if (eqIndex > 0) {
                const key = trimmed.slice(0, eqIndex);
                const value = trimmed.slice(eqIndex + 1);
                if (key === 'out_time') {
                  progressToolExec('concatVideos', { timemark: value });
                  return;
                }
                if (key === 'progress' && value === 'end') {
                  progressToolExec('concatVideos', { percent: 100 });
                  return;
                }
              }

              logToolExec('concatVideos', 'stderr', trimmed);
            });
          });

          child.on('error', (err) => reject(err));
          child.on('close', (code) => {
            if (code === 0) resolve({ stdout, stderr });
            else reject(new Error(`FFmpeg 退出码: ${code}\n${stderr}`));
          });
        },
      );

      safeEnd('success');
      return JSON.stringify(
        {
          outputPath: finalOutputPath,
          log: `${result.stdout}${result.stderr}`.trim(),
        },
        null,
        2,
      );
    } catch (error) {
      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `拼接视频失败: ${error.message}`;
      }
      return `拼接视频失败: ${String(error)}`;
    } finally {
      /** 清理临时文件 */
      try {
        await fs.unlink(listFilePath);
      } catch (e) {
        void e;
      }
    }
  },
};

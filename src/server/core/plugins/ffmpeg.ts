import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type {
  DownloadPluginFfmpegApi,
  FfmpegMediaInfo,
  FfmpegOperationStart,
  FfmpegOperationStatus,
  FfmpegProbeOptions,
} from '../../../main/utils/downloadPlugins/ffmpeg/ffmpegTypes';
import { detectFfmpeg, resolveBinary } from './ffmpegDetect';
import { createFfmpegJobRunner } from './ffmpegJobs';
import { registerTerminableProcess } from '../../utils/processGuard';

/** 最大标准错误保留长度 */
const MAX_STDERR = 4000;

/** 判断路径是否位于根目录内 */
const isInside = (root: string, target: string): boolean => {
  const base = path.resolve(root);
  const resolved = path.resolve(target);
  return resolved === base || resolved.startsWith(`${base}${path.sep}`);
};

/**
 * 创建 Headless FFmpeg 能力
 * @param options 能力参数
 * @returns FFmpeg 能力
 */
export const createHeadlessFfmpegCapability = ({
  fsRoot,
  allowedInputPaths = [],
}: {
  /** 插件文件存储根目录 */
  fsRoot: string;
  /** 允许读取的输入路径 */
  allowedInputPaths?: string[];
}): DownloadPluginFfmpegApi => {
  const detection = detectFfmpeg();
  const ffmpegBinary = resolveBinary('YUNA_FFMPEG_PATH', 'ffmpeg');
  const ffprobeBinary = resolveBinary('YUNA_FFPROBE_PATH', 'ffprobe');
  const runner = createFfmpegJobRunner(ffmpegBinary);

  /** 解析输入路径 */
  const resolveInput = (input: string): string => {
    const resolved = path.resolve(fsRoot, input);
    const allowed = allowedInputPaths.some((item) =>
      isInside(item, resolved),
    );
    if (!allowed && !isInside(fsRoot, resolved)) {
      throw new Error(`FFmpeg 输入路径越界：${input}`);
    }
    return resolved;
  };

  /** 解析输出路径 */
  const resolveOutput = (output: string): string => {
    const resolved = path.resolve(fsRoot, output);
    if (!isInside(fsRoot, resolved)) {
      throw new Error(`FFmpeg 输出路径越界：${output}`);
    }
    mkdirSync(path.dirname(resolved), { recursive: true });
    return resolved;
  };

  /** 执行探测 */
  const probe = (options: FfmpegProbeOptions): Promise<FfmpegMediaInfo> =>
    new Promise((resolve, reject) => {
      if (!detection.available) {
        reject(new Error('FFmpeg 不可用'));
        return;
      }
      const input = resolveInput(options.path);
      const child = spawn(
        ffprobeBinary,
        [
          '-v',
          'error',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          input,
        ],
        { windowsHide: true },
      );
      const unregister = registerTerminableProcess({
        abort: () => {
          child.kill('SIGKILL');
        },
        force: () => {
          child.kill('SIGKILL');
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      child.once('error', (error) => {
        unregister();
        reject(error);
      });
      child.once('exit', (code) => {
        unregister();
        if (code !== 0) {
          reject(new Error(`FFprobe 失败：${stderr.slice(-MAX_STDERR)}`));
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as {
            format?: { duration?: string; format_name?: string };
            streams?: Array<{
              codec_type?: string;
              codec_name?: string;
              bit_rate?: string;
            }>;
          };
          resolve({
            durationMs: Math.round(
              Number(parsed.format?.duration ?? 0) * 1000,
            ),
            format: parsed.format?.format_name,
            streams: (parsed.streams ?? []).map((stream) => ({
              type: stream.codec_type ?? 'unknown',
              codec: stream.codec_name,
              bitrate: stream.bit_rate
                ? Number(stream.bit_rate)
                : undefined,
            })),
          });
        } catch (error) {
          reject(
            new Error(
              `FFprobe 输出解析失败：${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
          );
        }
      });
    });

  /** 启动操作 */
  const start = (
    args: string[],
    output: string,
    timeoutMs?: number,
  ): FfmpegOperationStart => {
    if (!detection.available) {
      throw new Error('FFmpeg 不可用');
    }
    return runner.start(args, output, timeoutMs);
  };

  return {
    available: detection.available,
    version: detection.version,
    probe,
    transcode(options) {
      const input = resolveInput(options.input);
      const output = resolveOutput(options.output);
      const args = ['-y', '-i', input];
      if (options.videoCodec) {
        args.push('-c:v', options.videoCodec);
      }
      if (options.audioCodec) {
        args.push('-c:a', options.audioCodec);
      }
      args.push(output);
      return Promise.resolve(start(args, output, options.timeoutMs));
    },
    extractAudio(options) {
      const input = resolveInput(options.input);
      const output = resolveOutput(options.output);
      const args = ['-y', '-i', input, '-vn'];
      if (options.codec) {
        args.push('-c:a', options.codec);
      }
      args.push(output);
      return Promise.resolve(start(args, output, options.timeoutMs));
    },
    mergeStreams(options) {
      const videoInput = resolveInput(options.videoInput);
      const audioInput = resolveInput(options.audioInput);
      const output = resolveOutput(options.output);
      const args = [
        '-y',
        '-i',
        videoInput,
        '-i',
        audioInput,
        '-c',
        'copy',
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        output,
      ];
      return Promise.resolve(start(args, output, options.timeoutMs));
    },
    generateThumbnail(options) {
      const input = resolveInput(options.input);
      const output = resolveOutput(options.output);
      const args = ['-y'];
      if (options.timestampSec !== undefined) {
        args.push('-ss', String(options.timestampSec));
      }
      args.push('-i', input, '-frames:v', '1');
      if (options.width && options.height) {
        args.push('-vf', `scale=${options.width}:${options.height}`);
      }
      args.push(output);
      return Promise.resolve(start(args, output, options.timeoutMs));
    },
    status(id: string): FfmpegOperationStatus {
      return runner.status(id);
    },
    abort(id: string): boolean {
      return runner.abort(id);
    },
  };
};

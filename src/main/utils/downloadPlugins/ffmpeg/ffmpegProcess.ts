import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type {
  FfmpegMediaInfo,
  FfmpegMediaStream,
  FfmpegProgress,
} from './ffmpegTypes';

/** stderr 捕获上限（1 MiB） */
export const MAX_STDERR_BYTES = 1024 * 1024;

/** 强制结束前的宽限时间（毫秒） */
export const SIGKILL_GRACE_MS = 5000;

/** 进度行正则 */
const PROGRESS_PATTERN = /time=(\d+):(\d+):([\d.]+).*?speed=\s*([\d.]+)x/;

/** 时长正则 */
const DURATION_PATTERN = /Duration:\s+(\d+):(\d+):([\d.]+)/;

/** 流信息正则 */
const STREAM_PATTERN =
  /Stream #\d+:\d+.*?:\s+(Video|Audio|Subtitle|Data):\s+(\S+)/g;

/**
 * 将时分秒转换为毫秒
 * @param hour 小时
 * @param minute 分钟
 * @param second 秒
 * @returns 毫秒
 */
const hmsToMs = (hour: string, minute: string, second: string): number =>
  Number.parseInt(hour, 10) * 3_600_000 +
  Number.parseInt(minute, 10) * 60_000 +
  Math.round(Number.parseFloat(second) * 1000);

/**
 * 解析时长行
 * @param line stderr 行
 * @returns 时长（毫秒）
 */
export const parseDurationLine = (line: string): number => {
  const match = DURATION_PATTERN.exec(line);
  return match ? hmsToMs(match[1], match[2], match[3]) : 0;
};

/**
 * 解析进度行
 * @param line stderr 行
 * @param durationMs 总时长
 * @returns 进度
 */
export const parseProgressLine = (
  line: string,
  durationMs = 0,
): FfmpegProgress | null => {
  const match = PROGRESS_PATTERN.exec(line);
  if (!match) {
    return null;
  }
  const timeMs = hmsToMs(match[1], match[2], match[3]);
  return {
    percent:
      durationMs > 0 ? Math.min(100, (timeMs / durationMs) * 100) : 0,
    timeMs,
    speed: `${match[4]}x`,
  };
};

/**
 * 解析媒体信息
 * @param stderr 探测输出
 * @returns 媒体信息
 */
export const parseMediaInfo = (stderr: string): FfmpegMediaInfo => {
  const duration = DURATION_PATTERN.exec(stderr);
  const format = /Input #0,\s+([^,]+),/.exec(stderr);
  const streams: FfmpegMediaStream[] = [];
  let stream = STREAM_PATTERN.exec(stderr);
  while (stream !== null) {
    streams.push({
      type: stream[1].toLowerCase(),
      codec: stream[2].replace(',', ''),
    });
    stream = STREAM_PATTERN.exec(stderr);
  }
  return {
    durationMs: duration ? hmsToMs(duration[1], duration[2], duration[3]) : 0,
    format: format ? format[1].trim() : undefined,
    streams,
  };
};

/**
 * 限制追加的 stderr 长度
 * @param current 当前文本
 * @param chunk 新片段
 * @returns 截断后的文本
 */
export const appendStderr = (current: string, chunk: string): string => {
  const remaining = MAX_STDERR_BYTES - Buffer.byteLength(current, 'utf8');
  if (remaining <= 0) {
    return current;
  }
  const bytes = Buffer.from(chunk, 'utf8');
  if (bytes.length <= remaining) {
    return current + chunk;
  }
  return current + bytes.subarray(0, remaining).toString('utf8');
};

/**
 * 结束 FFmpeg 进程树
 * @param proc 子进程
 * @param force 是否强制结束
 */
export const terminateProcessTree = (
  proc: ChildProcess,
  force: boolean,
): void => {
  if (process.platform === 'win32' && force && proc.pid) {
    try {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    } catch {
      /* 结束失败时继续尝试结束子进程 */
    }
  }
  try {
    proc.kill(force ? 'SIGKILL' : 'SIGTERM');
  } catch {
    /* 进程可能已经退出 */
  }
};

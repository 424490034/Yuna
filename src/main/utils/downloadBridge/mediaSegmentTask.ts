import type { ChildProcess } from 'node:child_process';
import { SegmentDecryptor } from '../mediaDownload/segmentDecryptor';
import type { MediaDownloadPlan } from '../mediaDownload/types';
import { buildLocalMuxArgs, needsAudioFallback } from './mediaDownloadModel';
import { createMediaKeyFetcher } from './mediaKeyFetcher';
import {
  SegmentDownloader,
  type SegmentDownloadProgress,
} from './mediaSegmentDownloader';
import type {
  MediaSegmentEngine,
  SegmentPollScheduler,
} from './mediaSegmentEngine';
import { runSegmentPipeline } from './mediaSegmentPipeline';
import type { MediaSpawn } from './mediaDownloadTypes';

/** 分段任务参数 */
export interface SegmentTaskOptions {
  /** 请求头 */
  headers: Record<string, string>;
  /** 下载计划 */
  plan: MediaDownloadPlan;
  /** 分片引擎 */
  engine: MediaSegmentEngine;
  /** 临时目录 */
  tempDir: string;
  /** 输出临时文件 */
  partPath: string;
  /** 媒体类型 */
  kind: 'hls' | 'dash';
  /** 并发上限 */
  concurrency: number;
  /** 重试次数 */
  retries: number;
  /** 密钥最大字节 */
  keyBytes: number;
  /** 轮询调度器 */
  pollScheduler: SegmentPollScheduler;
  /** 进程创建函数 */
  spawnProcess: MediaSpawn;
  /** FFmpeg 路径解析 */
  resolveFfmpeg: () => { ffmpegPath: string; ffmpegEnv: NodeJS.ProcessEnv };
  /** 任务是否有效 */
  isActive: () => boolean;
  /** 下载器注册 */
  onDownloaders: (downloaders: SegmentDownloader[]) => void;
  /** 下载进度 */
  onProgress: (progress: SegmentDownloadProgress) => void;
  /** 阶段变更 */
  onPhase: (phase: 'downloading' | 'assembling' | 'muxing') => void;
  /** mux 子进程变更 */
  onMuxChild: (child: ChildProcess | undefined) => void;
  /** mux 进度行 */
  onMuxProgress: (line: string) => void;
}

/** mux 结果 */
interface MuxResult {
  /** 退出码 */
  code: number | null;
  /** 标准错误尾部 */
  stderr: string;
}

/**
 * 执行 FFmpeg 本地封装
 * @param options 任务参数
 * @param videoPath 视频输入
 * @param audioPath 音频输入
 * @param audioFallback 是否转码音频
 * @returns mux 结果
 */
const runMux = (
  options: SegmentTaskOptions,
  videoPath: string,
  audioPath: string | undefined,
  audioFallback: boolean,
): Promise<MuxResult> => {
  const runtime = options.resolveFfmpeg();
  const args = buildLocalMuxArgs(
    videoPath,
    audioPath,
    options.partPath,
    audioFallback,
    options.kind,
  );
  return new Promise<MuxResult>((resolve) => {
    let child: ChildProcess;
    try {
      child = options.spawnProcess(runtime.ffmpegPath, args, {
        env: runtime.ffmpegEnv,
        windowsHide: true,
      });
    } catch (error) {
      resolve({
        code: null,
        stderr: error instanceof Error ? error.message : '媒体封装启动失败',
      });
      return;
    }
    options.onMuxChild(child);
    let stderr = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      chunk.split(/\r?\n/).forEach((line) => options.onMuxProgress(line));
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    child.on('error', (error: Error) => {
      options.onMuxChild(undefined);
      resolve({ code: null, stderr: error.message });
    });
    child.on('close', (code: number | null) => {
      options.onMuxChild(undefined);
      resolve({ code, stderr });
    });
  });
};

/**
 * 执行分段下载、解密、组装与封装
 * @param options 任务参数
 */
export const runSegmentTask = async (
  options: SegmentTaskOptions,
): Promise<void> => {
  const decryptor = new SegmentDecryptor(
    createMediaKeyFetcher(options.headers, options.keyBytes),
  );
  const result = await runSegmentPipeline({
    plan: options.plan,
    engine: options.engine,
    tempDir: options.tempDir,
    headers: options.headers,
    concurrency: options.concurrency,
    retries: options.retries,
    pollScheduler: options.pollScheduler,
    decryptor,
    onDownloaders: options.onDownloaders,
    onProgress: options.onProgress,
    isActive: options.isActive,
  });
  if (!options.isActive()) {
    throw new Error('媒体任务已停止');
  }
  options.onPhase('muxing');
  let muxed = await runMux(options, result.videoPath, result.audioPath, false);
  if (
    options.isActive() &&
    muxed.code !== 0 &&
    needsAudioFallback(muxed.stderr)
  ) {
    muxed = await runMux(options, result.videoPath, result.audioPath, true);
  }
  if (muxed.code !== 0) {
    throw new Error(
      muxed.stderr.trim() || `FFmpeg 退出码 ${String(muxed.code)}`,
    );
  }
};

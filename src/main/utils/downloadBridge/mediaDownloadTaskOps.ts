import fs from 'node:fs';
import type { ChildProcess } from 'node:child_process';
import {
  applyMediaProgress,
  buildMediaFfmpegArgs,
  isTerminal,
  needsAudioFallback,
} from './mediaDownloadModel';
import type {
  MediaDownloadRequest,
  MediaDownloadStatus,
  MediaDownloadTask,
  MediaSpawn,
} from './mediaDownloadTypes';

/** 运行时任务 */
export interface RuntimeTask extends MediaDownloadTask {
  /** 子进程 */
  child?: ChildProcess;
  /** 临时文件 */
  partPath: string;
  /** 原始请求 */
  request: MediaDownloadRequest;
  /** 是否已尝试转码回退 */
  retried: boolean;
}

/** 任务操作上下文 */
export interface TaskOpsContext {
  /** 时间源 */
  now: () => number;
  /** FFmpeg 路径解析 */
  resolveFfmpeg: () => { ffmpegPath: string; ffmpegEnv: NodeJS.ProcessEnv };
  /** 进程创建函数 */
  spawnProcess: MediaSpawn;
  /** 子进程映射 */
  children: Map<string, ChildProcess>;
  /** 释放路径预留 */
  releaseReservation: (task: RuntimeTask) => void;
  /** 任务结束回调 */
  onFinished?: (task: RuntimeTask) => void;
  /** 启动队首任务 */
  drainQueue: () => void;
}

/**
 * 构造任务快照
 * @param task 运行时任务
 * @returns 快照
 */
export const snapshotTask = (task: RuntimeTask): MediaDownloadTask => ({
  id: task.id,
  url: task.url,
  kind: task.kind,
  outputPath: task.outputPath,
  filename: task.filename,
  status: task.status,
  downloadedBytes: task.downloadedBytes,
  speed: task.speed,
  progress: task.progress,
  progressPercent: task.progressPercent,
  durationMs: task.durationMs,
  processedMs: task.processedMs,
  error: task.error,
  sourcePage: task.sourcePage,
  createdAt: task.createdAt,
  finishedAt: task.finishedAt,
});

/** 任务操作 */
export interface TaskOps {
  /** 结束任务 */
  finish: (
    task: RuntimeTask,
    status: MediaDownloadStatus,
    error?: string,
  ) => void;
  /** 启动子进程 */
  launch: (task: RuntimeTask, audioFallback: boolean) => void;
}

/**
 * 创建任务操作
 * @param context 上下文
 * @returns 任务操作
 */
export const createTaskOps = (context: TaskOpsContext): TaskOps => {
  const {
    now,
    resolveFfmpeg,
    spawnProcess,
    children,
    releaseReservation,
    onFinished,
    drainQueue,
  } = context;

  /**
   * 结束任务
   * @param task 任务
   * @param status 状态
   * @param error 错误
   */
  const finish = (
    task: RuntimeTask,
    status: MediaDownloadStatus,
    error = '',
  ): void => {
    if (isTerminal(task.status)) {
      return;
    }
    task.status = status;
    task.error = error;
    task.finishedAt = now();
    children.delete(task.id);
    if (status === 'completed') {
      task.progressPercent = 100;
      try {
        fs.renameSync(task.partPath, task.outputPath);
      } catch (renameError) {
        task.status = 'failed';
        task.error =
          renameError instanceof Error ? renameError.message : '输出文件保存失败';
        fs.rmSync(task.partPath, { force: true });
      }
    } else {
      fs.rmSync(task.partPath, { force: true });
    }
    releaseReservation(task);
    onFinished?.(task);
    drainQueue();
  };

  /**
   * 启动 FFmpeg 子进程
   * @param task 任务
   * @param audioFallback 是否仅回退音频编码
   */
  const launch = (task: RuntimeTask, audioFallback: boolean): void => {
    const runtime = resolveFfmpeg();
    const args = buildMediaFfmpegArgs(
      task.request,
      task.partPath,
      audioFallback,
      task.kind,
    );
    let child: ChildProcess;
    try {
      child = spawnProcess(runtime.ffmpegPath, args, {
        env: runtime.ffmpegEnv,
        windowsHide: true,
      });
    } catch (error) {
      finish(
        task,
        'failed',
        error instanceof Error ? error.message : '媒体下载启动失败',
      );
      return;
    }
    task.child = child;
    task.status = 'downloading';
    children.set(task.id, child);
    let stderrTail = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      chunk.split(/\r?\n/).forEach((line) => applyMediaProgress(task, line));
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderrTail = `${stderrTail}${chunk}`.slice(-4000);
    });
    child.on('error', (error: Error) => {
      finish(task, 'failed', error.message);
    });
    child.on('close', (code: number | null) => {
      if (isTerminal(task.status)) {
        return;
      }
      if (code === 0) {
        finish(task, 'completed');
        return;
      }
      if (!task.retried && needsAudioFallback(stderrTail)) {
        task.retried = true;
        children.delete(task.id);
        fs.rmSync(task.partPath, { force: true });
        launch(task, true);
        return;
      }
      finish(
        task,
        'failed',
        stderrTail.trim() || `FFmpeg 退出码 ${String(code)}`,
      );
    });
  };

  return { finish, launch };
};

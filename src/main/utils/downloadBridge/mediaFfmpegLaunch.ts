import fs from 'node:fs';
import type { ChildProcess } from 'node:child_process';
import type { RuntimeTask } from './mediaRuntimeTask';
import {
  applyMediaProgress,
  buildMediaFfmpegArgs,
  isTerminal,
  needsAudioFallback,
} from './mediaDownloadModel';
import type {
  MediaDownloadStatus,
  MediaSpawn,
} from './mediaDownloadTypes';

/** FFmpeg 启动上下文 */
export interface FfmpegLaunchContext {
  /** 任务 */
  task: RuntimeTask;
  /** 进程创建函数 */
  spawnProcess: MediaSpawn;
  /** FFmpeg 路径解析 */
  resolveFfmpeg: () => { ffmpegPath: string; ffmpegEnv: NodeJS.ProcessEnv };
  /** 子进程映射 */
  children: Map<string, ChildProcess>;
  /** 持久化 */
  persist: () => void;
  /** 结束任务 */
  finish: (
    task: RuntimeTask,
    status: MediaDownloadStatus,
    error?: string,
  ) => void;
}

/**
 * 启动 FFmpeg 直连下载
 * @param context 启动上下文
 * @param audioFallback 是否仅回退音频编码
 */
export const launchFfmpeg = (
  context: FfmpegLaunchContext,
  audioFallback: boolean,
): void => {
  const { task, spawnProcess, children, finish } = context;
  const runtime = context.resolveFfmpeg();
  const generation = task.generation;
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
  task.segmentPhase = undefined;
  children.set(task.id, child);
  context.persist();
  let stderrTail = '';
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    if (task.generation === generation) {
      chunk.split(/\r?\n/).forEach((line) => applyMediaProgress(task, line));
    }
  });
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => {
    stderrTail = `${stderrTail}${chunk}`.slice(-4000);
  });
  child.on('error', (error: Error) => {
    if (task.child !== child || task.generation !== generation) {
      return;
    }
    finish(task, 'failed', error.message);
  });
  child.on('close', (code: number | null) => {
    if (
      task.child !== child ||
      task.generation !== generation ||
      isTerminal(task.status)
    ) {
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
      launchFfmpeg(context, true);
      return;
    }
    finish(
      task,
      'failed',
      stderrTail.trim() || `FFmpeg 退出码 ${String(code)}`,
    );
  });
};

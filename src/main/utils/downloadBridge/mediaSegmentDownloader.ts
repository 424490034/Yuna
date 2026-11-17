import fs from 'node:fs';
import type { MediaTrackPlan } from '../mediaDownload/types';
import {
  SegmentDispatcher,
  type SegmentDownloadProgress,
  type SegmentDownloadResult,
} from './mediaSegmentDispatcher';
import type {
  MediaSegmentEngine,
  SegmentPollScheduler,
} from './mediaSegmentEngine';

export type {
  SegmentDownloadProgress,
  SegmentDownloadResult,
} from './mediaSegmentDispatcher';

/** 分段下载器参数 */
export interface SegmentDownloaderOptions {
  /** 下载引擎 */
  engine: MediaSegmentEngine;
  /** 分片输出目录 */
  dir: string;
  /** 并发上限 */
  concurrency: number;
  /** 分片重试次数 */
  retries: number;
  /** 附加请求头 */
  headers: Record<string, string>;
  /** 轮询调度器 */
  pollScheduler: SegmentPollScheduler;
  /** 进度回调 */
  onProgress: (progress: SegmentDownloadProgress) => void;
  /** 分片扩展名 */
  extension: string;
}

/**
 * 单轨道分段下载器
 * 组合轮询调度与分片调度，暴露运行、暂停、恢复与取消能力
 */
export class SegmentDownloader {
  /** 参数 */
  #options: SegmentDownloaderOptions;
  /** 当前调度器 */
  #dispatcher: SegmentDispatcher | null = null;
  /** 停止轮询 */
  #stopPoll: (() => void) | null = null;
  /** 运行失败回调 */
  #reject: ((error: Error) => void) | null = null;
  /** 是否已取消 */
  #cancelled = false;

  /**
   * @param options 下载器参数
   */
  constructor(options: SegmentDownloaderOptions) {
    this.#options = options;
  }

  /**
   * 读取活动分片 gid
   * @returns gid 列表
   */
  getActiveGids(): string[] {
    return this.#dispatcher?.getActiveGids() ?? [];
  }

  /**
   * 启动单轨道下载
   * @param track 轨道计划
   * @returns 下载结果
   */
  run(track: MediaTrackPlan): Promise<SegmentDownloadResult> {
    return new Promise<SegmentDownloadResult>((resolve, reject) => {
      let settled = false;
      const stop = (): void => {
        if (this.#stopPoll) {
          this.#stopPoll();
          this.#stopPoll = null;
        }
      };
      const fail = (error: Error): void => {
        if (settled) {
          return;
        }
        settled = true;
        this.#reject = null;
        stop();
        reject(error);
      };
      const dispatcher = new SegmentDispatcher({
        engine: this.#options.engine,
        dir: this.#options.dir,
        concurrency: this.#options.concurrency,
        retries: this.#options.retries,
        headers: this.#options.headers,
        extension: this.#options.extension,
        onProgress: this.#options.onProgress,
        onDone: () => {
          if (settled) {
            return;
          }
          settled = true;
          this.#reject = null;
          stop();
          resolve(dispatcher.buildResult());
        },
        onError: fail,
      });
      this.#reject = fail;
      this.#dispatcher = dispatcher;
      this.#stopPoll = this.#options.pollScheduler(() => dispatcher.poll());
      dispatcher.start(track);
    });
  }

  /**
   * 暂停全部分片
   * @returns 是否执行暂停
   */
  async pause(): Promise<boolean> {
    if (this.#cancelled || !this.#dispatcher) {
      return false;
    }
    return this.#dispatcher.pauseAll();
  }

  /**
   * 恢复全部分片并继续调度
   * @returns 是否执行恢复
   */
  async resume(): Promise<boolean> {
    if (this.#cancelled || !this.#dispatcher) {
      return false;
    }
    return this.#dispatcher.resumeAll();
  }

  /**
   * 取消全部下载
   */
  async cancel(): Promise<void> {
    if (this.#cancelled) {
      return;
    }
    this.#cancelled = true;
    this.#stopPoll?.();
    this.#stopPoll = null;
    this.#reject?.(new Error('媒体分段下载已取消'));
    this.#reject = null;
    await this.#dispatcher?.cancelAll();
    this.#dispatcher = null;
  }
}

/**
 * 确保分片目录存在
 * @param dir 目录
 */
export const ensureSegmentDir = (dir: string): void => {
  fs.mkdirSync(dir, { recursive: true });
};

import type { Aria2TransferRangeStats } from '../types/monitor';

/** 传输统计分桶宽度（15 分钟） */
export const TRANSFER_BUCKET_MS = 15 * 60 * 1000;
/** 传输统计保留时长（90 天） */
export const TRANSFER_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
/** 两采样点允许的最大间隔，超过则视为休眠/断点 */
export const MAX_TRANSFER_SAMPLE_GAP_MS = 5 * 1000;
/** 墙钟与单调钟允许的最大漂移 */
export const MAX_WALL_MONOTONIC_DRIFT_MS = 1000;

/** 分桶字节增量 */
export interface TransferBucketDelta {
  /** 下载字节增量 */
  downloadBytes: bigint;
  /** 上传字节增量 */
  uploadBytes: bigint;
}

/** 传输采样 */
export interface TransferSampleInput {
  /** 墙钟时间戳（毫秒） */
  wallMs: number;
  /** 单调时钟（毫秒） */
  monotonicMs: number;
  /** 下载速度（字节/秒） */
  downloadSpeed: number;
  /** 上传速度（字节/秒） */
  uploadSpeed: number;
}

/** 分桶切片 */
interface BucketSlice {
  /** 分桶起点 */
  bucketStartMs: number;
  /** 该切片占采样区间的比例 */
  ratio: number;
}

/**
 * 将时间戳向下取整到传输分桶起点
 * @param time 时间戳
 * @returns 分桶起点
 */
export const floorTransferBucket = (time: number): number =>
  Math.floor(time / TRANSFER_BUCKET_MS) * TRANSFER_BUCKET_MS;

/**
 * 判断速度是否有效
 * @param speed 速度
 * @returns 是否有效
 */
const isValidSpeed = (speed: number): boolean =>
  Number.isFinite(speed) && speed >= 0;

/**
 * 传输统计累加器
 * 使用单调时钟做梯形积分，避免休眠与系统时间跳变造成累计错误
 */
export class TransferStatsAccumulator {
  /** 上一个有效采样 */
  private previous: TransferSampleInput | null = null;
  /** 待落库的增量 */
  private pending = new Map<number, TransferBucketDelta>();
  /** 下载小数余量 */
  private downloadRemainder = 0;
  /** 上传小数余量 */
  private uploadRemainder = 0;
  /** 最近一次有效采样时间 */
  private latestValidWallMs: number | null = null;

  /**
   * 记录一次全局速度采样
   * @param sample 采样
   * @returns 是否形成有效增量
   */
  record(sample: TransferSampleInput): boolean {
    if (
      !Number.isSafeInteger(sample.wallMs) ||
      !Number.isFinite(sample.monotonicMs) ||
      !isValidSpeed(sample.downloadSpeed) ||
      !isValidSpeed(sample.uploadSpeed)
    ) {
      this.previous = null;
      return false;
    }

    const previous = this.previous;
    this.previous = sample;
    if (!previous) {
      this.latestValidWallMs = sample.wallMs;
      return false;
    }

    const monotonicDeltaMs = sample.monotonicMs - previous.monotonicMs;
    const wallDeltaMs = sample.wallMs - previous.wallMs;
    if (
      monotonicDeltaMs <= 0 ||
      wallDeltaMs <= 0 ||
      Math.abs(wallDeltaMs - monotonicDeltaMs) >
        MAX_WALL_MONOTONIC_DRIFT_MS
    ) {
      return false;
    }

    this.latestValidWallMs = sample.wallMs;
    if (monotonicDeltaMs > MAX_TRANSFER_SAMPLE_GAP_MS) {
      return false;
    }

    const elapsedSeconds = monotonicDeltaMs / 1000;
    const downloadDelta =
      ((previous.downloadSpeed + sample.downloadSpeed) / 2) * elapsedSeconds;
    const uploadDelta =
      ((previous.uploadSpeed + sample.uploadSpeed) / 2) * elapsedSeconds;
    if (!Number.isFinite(downloadDelta) || !Number.isFinite(uploadDelta)) {
      return false;
    }

    const slices = this.buildSlices(
      previous.wallMs,
      sample.wallMs,
      wallDeltaMs,
    );
    this.allocateWholeBytes(slices, downloadDelta, uploadDelta);
    return true;
  }

  /**
   * 重置采样基线，断点后不再跨缺口积分
   */
  reset(): void {
    this.previous = null;
    this.downloadRemainder = 0;
    this.uploadRemainder = 0;
  }

  /**
   * 获取待落库增量的副本
   * @returns 分桶增量
   */
  getPending(): Map<number, TransferBucketDelta> {
    const copy = new Map<number, TransferBucketDelta>();
    this.pending.forEach((delta, bucketStartMs) => {
      copy.set(bucketStartMs, { ...delta });
    });
    return copy;
  }

  /**
   * 清空已确认落库的增量
   */
  clearPending(): void {
    this.pending.clear();
  }

  /**
   * 是否存在待落库增量
   * @returns 是否有增量
   */
  hasPending(): boolean {
    return this.pending.size > 0;
  }

  /**
   * 最近一次有效采样时间
   * @returns 时间戳或 null
   */
  getLatestValidWallMs(): number | null {
    return this.latestValidWallMs;
  }

  /**
   * 构建分桶切片
   * @param startWallMs 起点
   * @param endWallMs 终点
   * @param wallDeltaMs 区间长度
   * @returns 切片
   */
  private buildSlices(
    startWallMs: number,
    endWallMs: number,
    wallDeltaMs: number,
  ): BucketSlice[] {
    const slices: BucketSlice[] = [];
    let cursor = startWallMs;
    while (cursor < endWallMs) {
      const bucketStartMs = floorTransferBucket(cursor);
      const boundary = bucketStartMs + TRANSFER_BUCKET_MS;
      const sliceEnd = Math.min(boundary, endWallMs);
      slices.push({
        bucketStartMs,
        ratio: (sliceEnd - cursor) / wallDeltaMs,
      });
      cursor = sliceEnd;
    }
    return slices;
  }

  /**
   * 将浮点字节增量按切片取整并保留余量
   * @param slices 切片
   * @param downloadDelta 下载增量
   * @param uploadDelta 上传增量
   */
  private allocateWholeBytes(
    slices: BucketSlice[],
    downloadDelta: number,
    uploadDelta: number,
  ): void {
    slices.forEach((slice) => {
      const downloadWithCarry =
        this.downloadRemainder + downloadDelta * slice.ratio;
      const uploadWithCarry = this.uploadRemainder + uploadDelta * slice.ratio;
      const wholeDownload = Math.floor(downloadWithCarry);
      const wholeUpload = Math.floor(uploadWithCarry);
      this.downloadRemainder = downloadWithCarry - wholeDownload;
      this.uploadRemainder = uploadWithCarry - wholeUpload;

      if (wholeDownload <= 0 && wholeUpload <= 0) {
        return;
      }
      const existing = this.pending.get(slice.bucketStartMs);
      if (existing) {
        existing.downloadBytes += BigInt(wholeDownload);
        existing.uploadBytes += BigInt(wholeUpload);
        return;
      }
      this.pending.set(slice.bucketStartMs, {
        downloadBytes: BigInt(wholeDownload),
        uploadBytes: BigInt(wholeUpload),
      });
    });
  }
}

/**
 * 序列化传输区间
 * @param downloadBytes 下载字节
 * @param uploadBytes 上传字节
 * @param startedAt 区间起点
 * @param coverageStartedAt 有效覆盖起点
 * @param endsAt 区间终点
 * @returns 可 JSON 序列化的区间统计
 */
export const serializeTransferRange = (
  downloadBytes: bigint,
  uploadBytes: bigint,
  startedAt: number,
  coverageStartedAt: number,
  endsAt?: number,
): Aria2TransferRangeStats => ({
  downloadBytes: downloadBytes.toString(),
  uploadBytes: uploadBytes.toString(),
  totalBytes: (downloadBytes + uploadBytes).toString(),
  startedAt,
  ...(endsAt === undefined ? {} : { endsAt }),
  coverageStartedAt,
});

/**
 * 计算本地当天区间
 * @param now 当前时间戳
 * @returns 当天起止
 */
export const getLocalDayRange = (
  now = Date.now(),
): { startMs: number; endMs: number } => {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { startMs: start.getTime(), endMs: end.getTime() };
};

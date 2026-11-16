import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { assembleSegments } from '../../../main/utils/mediaDownload/segmentAssembler';
import {
  parseIvHex,
  SegmentDecryptor,
  sequenceIv,
} from '../../../main/utils/mediaDownload/segmentDecryptor';
import { MediaError } from './errors';
import type {
  MediaLimits,
  MediaSegmentEngine,
  MediaSegmentPlan,
  MediaTrackPlan,
} from './types';

/** 分片下载已取消错误 */
export class SegmentAbortError extends Error {
  constructor() {
    super('媒体分片下载已取消');
    this.name = 'SegmentAbortError';
  }
}

/** 分片进度状态 */
export interface SegmentProgressState {
  /** 已下载字节 */
  downloadedBytes: number;
  /** 已完成分片数 */
  segmentsCompleted: number;
  /** 分片总数 */
  segmentsTotal: number;
}

/** 轨道下载参数 */
export interface TrackDownloadParams {
  /** 轨道计划 */
  track: MediaTrackPlan;
  /** 轨道序号 */
  trackIndex: number;
  /** 临时目录 */
  tempDir: string;
  /** 分段引擎 */
  engine: MediaSegmentEngine;
  /** 请求头 */
  headers: Record<string, string>;
  /** 下载限制 */
  limits: MediaLimits;
  /** 取消信号 */
  signal: AbortSignal;
  /** 进度状态 */
  state: SegmentProgressState;
  /** 进度回调 */
  onProgress: () => void;
}

/**
 * 判断取消信号是否已触发
 * @param signal 取消信号
 */
const throwIfAborted = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw new SegmentAbortError();
  }
};

/**
 * 计算分片临时文件路径
 * @param tempDir 临时目录
 * @param trackIndex 轨道序号
 * @param suffix 后缀
 * @returns 文件路径
 */
const partPath = (
  tempDir: string,
  trackIndex: number,
  suffix: string,
): string => path.join(tempDir, `t${trackIndex}-${suffix}.part`);

/**
 * 解密分片
 * @param buffer 原始字节
 * @param segment 分片计划
 * @param decryptor 解密器
 * @returns 解密后的字节
 */
const decryptSegment = async (
  buffer: Buffer,
  segment: MediaSegmentPlan,
  decryptor: SegmentDecryptor,
): Promise<Buffer> => {
  if (!segment.key) {
    return buffer;
  }
  const key = await decryptor.getKey(segment.key.uri);
  const iv = segment.key.iv
    ? parseIvHex(segment.key.iv)
    : sequenceIv(segment.sequence ?? 0);
  return decryptor.decrypt(buffer, key, iv);
};

/**
 * 带重试地下载并解密分片
 * @param params 下载参数
 * @param segment 分片计划
 * @param decryptor 解密器
 * @returns 分片字节
 */
const downloadWithRetry = async (
  params: TrackDownloadParams,
  segment: MediaSegmentPlan,
  decryptor: SegmentDecryptor,
): Promise<Buffer> => {
  let lastError: unknown;
  const attempts = Math.max(0, params.limits.segmentRetries) + 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    throwIfAborted(params.signal);
    try {
      const raw = await params.engine.download({
        url: segment.url,
        ...(segment.range ? { range: segment.range } : {}),
        headers: params.headers,
        signal: params.signal,
        maxBytes: segment.range?.length ?? params.limits.segmentBytes,
        timeoutMs: params.limits.requestTimeoutMs,
      });
      return await decryptSegment(raw, segment, decryptor);
    } catch (error) {
      lastError = error;
      if (params.signal.aborted) {
        throw new SegmentAbortError();
      }
    }
  }
  throw new MediaError(
    502,
    'MEDIA_NETWORK',
    lastError instanceof Error
      ? `分片下载失败：${lastError.message}`
      : '分片下载失败',
    'media-network',
  );
};

/**
 * 下载单个轨道并拼装为轨道文件
 * @param params 轨道下载参数
 * @returns 轨道文件路径
 */
export const downloadTrack = async (
  params: TrackDownloadParams,
): Promise<string> => {
  const { track, trackIndex, tempDir, engine, limits, signal, state } = params;
  const decryptor = new SegmentDecryptor((uri) =>
    engine.download({
      url: uri,
      headers: params.headers,
      signal,
      maxBytes: limits.keyBytes,
      timeoutMs: limits.requestTimeoutMs,
    }),
  );

  if (track.init) {
    const initPath = partPath(tempDir, trackIndex, 'init');
    if (!existsSync(initPath)) {
      throwIfAborted(signal);
      const raw = await engine.download({
        url: track.init.url,
        ...(track.init.range ? { range: track.init.range } : {}),
        headers: params.headers,
        signal,
        maxBytes: track.init.range?.length ?? limits.segmentBytes,
        timeoutMs: limits.requestTimeoutMs,
      });
      const decrypted = await decryptSegment(raw, track.init, decryptor);
      await fs.writeFile(initPath, decrypted);
      state.downloadedBytes += decrypted.length;
      params.onProgress();
    }
  }

  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < track.segments.length) {
      throwIfAborted(signal);
      const index = cursor;
      cursor += 1;
      const segment = track.segments[index];
      const segmentPath = partPath(tempDir, trackIndex, `s${index}`);
      if (existsSync(segmentPath)) {
        continue;
      }
      const buffer = await downloadWithRetry(params, segment, decryptor);
      throwIfAborted(signal);
      await fs.writeFile(segmentPath, buffer);
      state.downloadedBytes += buffer.length;
      state.segmentsCompleted += 1;
      params.onProgress();
    }
  };
  const concurrency = Math.max(
    1,
    Math.min(limits.concurrentSegments, track.segments.length),
  );
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  throwIfAborted(signal);

  const initPath = track.init ? partPath(tempDir, trackIndex, 'init') : undefined;
  const partPaths = track.segments.map((_segment, index) =>
    partPath(tempDir, trackIndex, `s${index}`),
  );
  const trackPath = path.join(tempDir, `track-${trackIndex}.bin`);
  await assembleSegments({
    outputPath: trackPath,
    ...(initPath ? { initPath } : {}),
    partPaths,
  });
  return trackPath;
};

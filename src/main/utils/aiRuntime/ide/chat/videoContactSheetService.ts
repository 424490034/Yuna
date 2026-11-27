/**
 * videoContactSheetService — 视频联系表预览服务层。
 *
 * 职责：按等距时间点有界抽帧、拼接为单张 PNG；
 * 外部工具缺失或抽帧失败时返回明确降级原因，临时目录用后即清理。
 */

import * as path from 'node:path';

import {
  buildThumbExtractArgs,
  buildTileArgs,
  computeContactSheetLayout,
  selectSampleTimes,
} from './videoContactSheetCore';
import {
  DEFAULT_VIDEO_MEDIA_DEPS,
  isAbortError,
  type VideoMediaDeps,
} from './videoMediaDeps';
import {
  abortedReason,
  probeVideo,
  type VideoProbeFailureKind,
} from './videoProbeService';
import type { VideoMetadata } from './videoMetadataCore';

/** 联系表生成入参 */
export interface VideoContactSheetInput {
  /** 视频绝对路径 */
  filePath: string;
  /** 帧数（有界，缺省取默认值） */
  thumbs?: number;
  /** 列数（有界，缺省取默认值） */
  cols?: number;
  /** 单帧宽度（有界，缺省取默认值） */
  thumbWidth?: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 联系表降级类别 */
export type VideoContactSheetFailureKind =
  | VideoProbeFailureKind
  | 'ffmpeg-missing'
  | 'no-frames'
  | 'tile-failed'
  | 'command-error';

/** 联系表生成结果 */
export type VideoContactSheetResult =
  | {
      ok: true;
      /** PNG 字节 */
      png: Buffer;
      /** 输出 MIME */
      mimeType: 'image/png';
      /** 实际使用的帧数 */
      thumbs: number;
      /** 实际列数 */
      cols: number;
      /** 实际行数 */
      rows: number;
      /** 视频元数据 */
      metadata: VideoMetadata;
    }
  | {
      ok: false;
      /** 降级类别 */
      kind: VideoContactSheetFailureKind;
      /** 面向用户的降级原因 */
      reason: string;
      /** 已探测到的元数据（若有） */
      metadata?: VideoMetadata;
    };

/** 构造缺少 ffmpeg 提示 */
function missingFfmpegReason(): string {
  return (
    '无法生成视频预览：未检测到 ffmpeg。' +
    '请安装 ffmpeg 并确保其在 PATH 中，或改为提取单帧封面后重试。'
  );
}

/** 构造无可用帧提示 */
function noFramesReason(detail: string): string {
  const tail = detail.trim().slice(-300);
  return tail
    ? `未能从视频抽取任何预览帧：${tail}`
    : '未能从视频抽取任何预览帧：视频可能过短、损坏或编码不受支持。';
}

/** 构造拼接失败提示 */
function tileFailedReason(detail: string): string {
  const tail = detail.trim().slice(-300);
  return tail ? `视频预览拼接失败：${tail}` : '视频预览拼接失败：未能生成联系表图片。';
}

/**
 * 生成视频联系表预览。
 * @param input 生成入参
 * @param overrides 依赖覆盖（测试注入）
 */
export async function buildVideoContactSheet(
  input: VideoContactSheetInput,
  overrides?: Partial<VideoMediaDeps>,
): Promise<VideoContactSheetResult> {
  const deps: VideoMediaDeps = { ...DEFAULT_VIDEO_MEDIA_DEPS, ...overrides };
  const runtime = deps.resolveRuntime();
  if (!runtime.available || !runtime.ffmpegPath) {
    return { ok: false, kind: 'ffmpeg-missing', reason: missingFfmpegReason() };
  }
  const ffmpegPath = runtime.ffmpegPath;
  const probe = await probeVideo({ filePath: input.filePath, signal: input.signal }, deps);
  if (!probe.ok) {
    return { ok: false, kind: probe.kind, reason: probe.reason };
  }
  const metadata = probe.metadata;
  const layout = computeContactSheetLayout(input);
  const times = selectSampleTimes({
    durationSec: metadata.durationSec,
    thumbs: layout.thumbs,
  });
  const tempDir = await deps.makeTempDir();
  try {
    if (input.signal?.aborted) {
      return { ok: false, kind: 'aborted', reason: abortedReason(), metadata };
    }
    const thumbPaths = times.map((_, index) => path.join(tempDir, `thumb-${index}.png`));
    let lastError = '';
    for (let index = 0; index < times.length; index += 1) {
      if (input.signal?.aborted) {
        return { ok: false, kind: 'aborted', reason: abortedReason(), metadata };
      }
      const result = await deps.runCommand(
        ffmpegPath,
        buildThumbExtractArgs({
          inputPath: input.filePath,
          outputPath: thumbPaths[index],
          seconds: times[index],
          thumbWidth: layout.thumbWidth,
        }),
        input.signal,
      );
      if (result.code !== 0) {
        lastError = result.stderr;
      }
    }
    if (input.signal?.aborted) {
      return { ok: false, kind: 'aborted', reason: abortedReason(), metadata };
    }
    const available: string[] = [];
    for (const thumb of thumbPaths) {
      const size = await deps.statSize(thumb);
      if (size !== null && size > 0) {
        available.push(thumb);
      }
    }
    if (available.length === 0) {
      return { ok: false, kind: 'no-frames', reason: noFramesReason(lastError), metadata };
    }
    const cols = Math.min(layout.cols, available.length);
    const rows = Math.ceil(available.length / cols);
    const sheetPath = path.join(tempDir, 'sheet.png');
    const tile = await deps.runCommand(
      ffmpegPath,
      buildTileArgs({ thumbPaths: available, outputPath: sheetPath, cols, rows }),
      input.signal,
    );
    if (tile.code !== 0) {
      return { ok: false, kind: 'tile-failed', reason: tileFailedReason(tile.stderr), metadata };
    }
    const png = await deps.readFile(sheetPath).catch(() => null);
    if (!png || png.length === 0) {
      return { ok: false, kind: 'tile-failed', reason: tileFailedReason(''), metadata };
    }
    return {
      ok: true,
      png,
      mimeType: 'image/png',
      thumbs: available.length,
      cols,
      rows,
      metadata,
    };
  } catch (error) {
    if (input.signal?.aborted || isAbortError(error)) {
      return { ok: false, kind: 'aborted', reason: abortedReason(), metadata };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, kind: 'command-error', reason: tileFailedReason(detail), metadata };
  } finally {
    await deps.removeTempDir(tempDir).catch(() => undefined);
  }
}

/**
 * 流式播放队列辅助：上限归一、宿主停止兜底与失败回退。
 */

import type { PlaybackSink } from './streamingPlaybackQueue';

/** 默认待播片段上限 */
export const DEFAULT_MAX_PENDING_SEGMENTS = 24;

/** 默认避让增益（用户说话时降低到原音量 25%） */
export const DEFAULT_DUCK_GAIN = 0.25;

/** 归一化避让增益（0-1） */
export function normalizeDuckGain(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : DEFAULT_DUCK_GAIN;
}

/**
 * 归一化待播片段上限（至少保留一段）
 *
 * @param value 配置上限
 * @param fallback 缺省上限
 * @returns 可用上限
 */
export function normalizeMaxPendingSegments(
  value: number | undefined,
  fallback = DEFAULT_MAX_PENDING_SEGMENTS,
): number {
  return value !== undefined && Number.isFinite(value)
    ? Math.max(1, Math.floor(value))
    : fallback;
}

/**
 * 停止宿主（异常不阻断队列清理）
 *
 * @param sink 播放宿主
 */
export function stopPlaybackSink(sink: PlaybackSink): void {
  try {
    sink.stop();
  } catch {
    // info 宿主停止失败时继续完成队列状态清理
  }
}

/**
 * 单段失败回退非流式路径（回退失败不再重试）
 *
 * @param fallback 回退函数
 * @param text 失败文本
 */
export async function runPlaybackFallback(
  fallback: ((text: string) => Promise<void> | void) | undefined,
  text: string,
): Promise<void> {
  if (!fallback) {
    return;
  }
  try {
    await fallback(text);
  } catch {
    // info 回退失败不再重试，避免阻塞后续片段
  }
}

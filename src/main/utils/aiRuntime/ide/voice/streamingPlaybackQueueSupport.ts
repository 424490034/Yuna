/**
 * 流式播放队列辅助：宿主停止兜底与失败回退。
 */

import type { PlaybackSink } from './streamingPlaybackQueue';

/** 默认避让增益（用户说话时降低到原音量 25%） */
export const DEFAULT_DUCK_GAIN = 0.25;

/** 归一化避让增益（0-1） */
export function normalizeDuckGain(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : DEFAULT_DUCK_GAIN;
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

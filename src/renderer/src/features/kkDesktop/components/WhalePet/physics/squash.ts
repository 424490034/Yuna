/**
 * physics/squash — 落地挤压曲线（纯函数）。
 *
 * SQUASH_MS 总时长：0~45% ease-in 压缩至深度（由落地速度线性映射），
 * 之后 easeOutBack 回弹，过冲峰值恒为 1.12；reducedMotion 恒返回 1。
 */
import {
  SQUASH_BACK_C1,
  SQUASH_COMPRESS_RATIO,
  SQUASH_DEPTH_MAX,
  SQUASH_DEPTH_MIN,
  SQUASH_EASE_MAX,
  SQUASH_MS,
  SQUASH_OVERSHOOT,
  SQUASH_SPEED_MAX,
  SQUASH_SPEED_MIN,
} from './constants';

/** easeOutBack 过冲曲线（0→1，峰值≈1.12） */
function easeOutBack(p: number): number {
  // 标准三次 easeOutBack 展开
  const c3 = SQUASH_BACK_C1 + 1;
  const u = p - 1;
  return 1 + c3 * u * u * u + SQUASH_BACK_C1 * u * u;
}

/**
 * 计算落地挤压 scaleY：
 * landSpeed 落地速度（px/s，300~1500 线性映射深度），
 * elapsedMs 落地经过毫秒数，reducedMotion 减弱动态开关。
 */
export function squashScale(landSpeed: number, elapsedMs: number, reducedMotion: boolean): number {
  // 减弱动态时恒为 1
  if (reducedMotion) {
    return 1;
  }
  // 未开始或已结束
  if (elapsedMs <= 0 || elapsedMs >= SQUASH_MS) {
    return 1;
  }

  // 落地速度夹取后线性映射压缩深度
  const clampedSpeed = Math.min(Math.max(landSpeed, SQUASH_SPEED_MIN), SQUASH_SPEED_MAX);
  const speedRatio = (clampedSpeed - SQUASH_SPEED_MIN) / (SQUASH_SPEED_MAX - SQUASH_SPEED_MIN);
  const depth = SQUASH_DEPTH_MAX - speedRatio * (SQUASH_DEPTH_MAX - SQUASH_DEPTH_MIN);

  // 压缩段时长（ms）
  const compressMs = SQUASH_MS * SQUASH_COMPRESS_RATIO;
  if (elapsedMs <= compressMs) {
    // ease-in 压缩：1 → depth
    const p = elapsedMs / compressMs;
    return 1 + (depth - 1) * p * p;
  }

  // 回弹段进度
  const p2 = (elapsedMs - compressMs) / (SQUASH_MS - compressMs);
  // 过冲归一化：使 scaleY 峰值恒为 SQUASH_OVERSHOOT（与深度无关）
  const overshootNorm = (1 + (SQUASH_OVERSHOOT - 1) / (1 - depth)) / SQUASH_EASE_MAX;
  return 1 + (depth - 1) * (1 - easeOutBack(p2) * overshootNorm);
}

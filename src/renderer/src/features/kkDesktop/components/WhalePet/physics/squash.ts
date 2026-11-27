/**
 * physics/squash — 落地挤压曲线（纯函数）。
 *
 * SQUASH_MS 总时长：0~45% ease-in 压缩至深度（由落地速度线性映射），
 * 之后 easeOutBack 回弹：scaleY = depth + (1-depth)*h(p2)，
 * h 为 easeOutBack 族曲线（h(0)=0、h(1)=1），形状参数 c1 按深度求解，
 * 使过冲峰值恒为 SQUASH_OVERSHOOT（1.12）且 220ms 处精确收敛 1；
 * reducedMotion 恒返回 1。
 */
import {
  SQUASH_COMPRESS_RATIO,
  SQUASH_DEPTH_MAX,
  SQUASH_DEPTH_MIN,
  SQUASH_MS,
  SQUASH_OVERSHOOT,
  SQUASH_SPEED_MAX,
  SQUASH_SPEED_MIN,
} from './constants';

/** easeOutBack 族曲线（0→1，峰值由 c1 决定） */
function backCurve(p: number, c1: number): number {
  // 标准三次 easeOutBack 展开（c3 = c1+1）
  const u = p - 1;
  return 1 + (c1 + 1) * u * u * u + c1 * u * u;
}

/**
 * 求解使 easeOutBack 峰值等于 targetPeak 的形状参数 c1。
 * 峰值公式 1+4c1³/(27(c1+1)²) 关于 c1 单调增，二分求解。
 */
function solveBackC1(targetPeak: number): number {
  // 二分上下界（峰值覆盖 1.01~3+ 的常用区间）
  let lo = 0.01;
  let hi = 20;
  // 二分迭代至峰宽精度足够
  for (let i = 0; i < 64; i++) {
    // 当前中点的曲线峰值
    const mid = (lo + hi) / 2;
    const u = -mid / (3 * (mid + 1));
    const peak = 1 + (4 * mid ** 3) / (27 * (mid + 1) ** 2);
    if (peak < targetPeak) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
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
  // 回弹段目标峰高（h 空间）：使 scaleY 峰值恒为 SQUASH_OVERSHOOT
  const targetPeak = (SQUASH_OVERSHOOT - depth) / (1 - depth);
  // 按深度求解曲线形状参数
  const c1 = solveBackC1(targetPeak);
  // 回弹：depth + (1-depth)*h(p2)，h(1)=1 保证 220ms 精确收敛 1
  return depth + (1 - depth) * backCurve(p2, c1);
}

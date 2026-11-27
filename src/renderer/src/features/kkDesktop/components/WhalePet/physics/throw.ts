/**
 * physics/throw — 轨迹窗口甩抛初速计算（纯函数）。
 *
 * 取最近 TRACK_MS 窗口轨迹：端点均速（TRACK_AVG_MS）×0.5 + 分段峰值×0.5，
 * 叠加末段加速增益（≤TRACK_GAIN_MAX），方向取末段位移方向，
 * 受 THROW_CAP 软上限约束；低于 THROW_MIN 或均速段零位移（往返轨迹）
 * 判温柔放下。
 *
 * 前置条件：track 按时间戳升序追加（调用方按采样顺序 append）；
 * 乱序输入不会崩溃，但结果退化（last 非最新点、窗口选择失准）。
 */
import {
  THROW_CAP,
  THROW_MIN,
  TRACK_AVG_MS,
  TRACK_GAIN_MAX,
  TRACK_MS,
  TrackPoint,
} from './constants';

/** 甩抛计算结果 */
export interface ThrowVelocity {
  /** 初速水平分量 */
  vx: number;
  /** 初速垂直分量 */
  vy: number;
  /** 是否温柔放下（速度低于 THROW_MIN） */
  gentle: boolean;
}

/** 两点间距离 */
function dist(ax: number, ay: number, bx: number, by: number): number {
  // 欧氏距离
  return Math.hypot(bx - ax, by - ay);
}

/**
 * 由轨迹采样计算甩抛初速；采样不足或速度过低时返回温柔放下。
 */
export function computeThrowVelocity(track: TrackPoint[], throwPower: number): ThrowVelocity {
  // 温柔放下缺省结果
  const gentleDrop: ThrowVelocity = { vx: 0, vy: 0, gentle: true };

  // 采样点不足两个无法计算
  if (track.length < 2) {
    return gentleDrop;
  }

  // 最近一个采样点
  const last = track[track.length - 1];
  // 只保留 TRACK_MS 窗口内的采样
  const window = track.filter((p) => p.t >= last.t - TRACK_MS);
  if (window.length < 2) {
    return gentleDrop;
  }

  // 窗口末端与端点均速起点（最近 TRACK_AVG_MS）
  const end = window[window.length - 1];
  const avgStart = window.find((p) => p.t >= end.t - TRACK_AVG_MS) ?? window[0];
  const avgDt = (end.t - avgStart.t) / 1000;
  const avgDist = dist(avgStart.x, avgStart.y, end.x, end.y);
  const avg = avgDt > 0 ? avgDist / avgDt : 0;

  // 分段峰值速度
  let peak = 0;
  for (let i = 1; i < window.length; i++) {
    // 相邻采样间隔（s）
    const segDt = (window[i].t - window[i - 1].t) / 1000;
    if (segDt > 0) {
      peak = Math.max(peak, dist(window[i - 1].x, window[i - 1].y, window[i].x, window[i].y) / segDt);
    }
  }

  // 末段加速增益（≤TRACK_GAIN_MAX）
  const prev = window[window.length - 2];
  const lastSegDt = (end.t - prev.t) / 1000;
  const lastSegSpeed = lastSegDt > 0 ? dist(prev.x, prev.y, end.x, end.y) / lastSegDt : 0;
  const gain = avg > 0 ? Math.min(TRACK_GAIN_MAX, Math.max(0, (lastSegSpeed - avg) / avg)) : 0;

  // 合成速度：端点均速与峰值各占一半，叠增加速增益与配置倍率，软上限截断
  const speed = Math.min((avg * 0.5 + peak * 0.5) * (1 + gain) * throwPower, THROW_CAP);

  // 方向取端点均速段位移方向；零位移（往返轨迹）时无有效方向，
  // 统一按温柔放下处理（避免「判为甩抛 + 零初速」矛盾输出）
  const dirDist = avgDist;
  if (dirDist <= 0) {
    return gentleDrop;
  }
  const dirX = (end.x - avgStart.x) / dirDist;
  const dirY = (end.y - avgStart.y) / dirDist;

  return {
    vx: dirX * speed,
    vy: dirY * speed,
    gentle: speed < THROW_MIN,
  };
}

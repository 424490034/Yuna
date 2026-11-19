// info 人类化指针轨迹：在起止点之间生成带轻微抖动的分段路径
// info 纯函数且随机源可注入，保证轨迹可测试、可复现，不产生越界点

/** 屏幕坐标点（虚拟屏幕物理像素） */
export interface PointerPoint {
  x: number;
  y: number;
}

/** 轨迹规划选项 */
export interface PointerPathOptions {
  /** 随机源（返回 [0,1)），默认 Math.random */
  random?: () => number;
  /** 最小步数（不含起点），默认 4 */
  minSteps?: number;
  /** 最大步数，默认 24 */
  maxSteps?: number;
  /** 每步抖动幅度（像素），默认 1.5 */
  jitter?: number;
}

/** 读取整数并限制范围 */
function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** 读取区间随机值 */
function randomBetween(random: () => number, min: number, max: number): number {
  return min + (max - min) * random();
}

/**
 * 规划指针移动路径
 * 起止点始终精确返回；中间点按线性插值并叠加有界抖动，全部落在起止包围盒内
 */
export function planPointerPath(
  from: PointerPoint,
  to: PointerPoint,
  options: PointerPathOptions = {},
): PointerPoint[] {
  const start = { x: Math.round(from.x), y: Math.round(from.y) };
  const end = { x: Math.round(to.x), y: Math.round(to.y) };
  if (start.x === end.x && start.y === end.y) {
    return [end];
  }
  const random = options.random ?? Math.random;
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  const minSteps = clampInt(options.minSteps ?? 4, 1, 64);
  const maxSteps = Math.max(minSteps, clampInt(options.maxSteps ?? 24, 1, 128));
  const steps = clampInt(distance / 45 + (options.minSteps ?? 4), minSteps, maxSteps);
  const jitter = Math.max(0, options.jitter ?? 1.5);
  const minX = Math.min(start.x, end.x);
  const maxX = Math.max(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxY = Math.max(start.y, end.y);
  const points: PointerPoint[] = [start];
  for (let index = 1; index <= steps; index += 1) {
    const ratio = index / steps;
    const fade = Math.sin(ratio * Math.PI);
    const offsetX = jitter > 0 ? randomBetween(random, -jitter, jitter) * fade : 0;
    const offsetY = jitter > 0 ? randomBetween(random, -jitter, jitter) * fade : 0;
    const x = Math.round(start.x + (end.x - start.x) * ratio + offsetX);
    const y = Math.round(start.y + (end.y - start.y) * ratio + offsetY);
    points.push({
      x: clampInt(x, minX, maxX),
      y: clampInt(y, minY, maxY),
    });
  }
  // info 抖动可能让最后一个中间点与终点重复：终点始终显式覆盖
  points[points.length - 1] = end;
  return points;
}

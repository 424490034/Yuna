/** 从池中随机取一个（避开上一次的选择） */
export const pickRandomAvoidRepeat = (
  pool: readonly string[],
  last: string | null,
): string => {
  if (pool.length === 0) {
    return '';
  }
  if (pool.length === 1) {
    return pool[0];
  }
  let next = pool[Math.floor(Math.random() * pool.length)];
  let guard = 0;
  while (next === last && guard < 6) {
    next = pool[Math.floor(Math.random() * pool.length)];
    guard += 1;
  }
  return next;
};

/** 区间随机整数（含两端） */
export const randomInt = (min: number, max: number): number => {
  return min + Math.floor(Math.random() * (max - min + 1));
};

/** 区间随机毫秒延迟 */
export const randomDelay = (minMs: number, maxMs: number): number => {
  return randomInt(minMs, maxMs);
};

/** 夹取数值到区间 */
export const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(max, value));
};

/**
 * deepEquals — 结构化深等价纯函数（碰撞 identical 合并判定依赖）。
 * 语义：NaN 与 NaN 等价；Date/RegExp 按值比较；数组逐项同序比较；
 * 普通对象按键集合与逐键值比较；其余类型回退 Object.is。
 */

/** 判定是否普通对象（非数组、非 null） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 深等价判定（纯函数）。
 * @param a 左值
 * @param b 右值
 */
export function deepEquals(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  // info NaN 与 NaN 等价（Object.is 不命中时按数值兜底）
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) {
    return true;
  }
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  if (a instanceof RegExp && b instanceof RegExp) {
    return a.source === b.source && a.flags === b.flags;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => deepEquals(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) {
      return false;
    }
    return aKeys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && deepEquals(a[key], b[key]));
  }
  return false;
}

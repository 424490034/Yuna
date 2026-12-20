/** 事件日志的 JSON 物化与结构读取工具。 */
import type { DshJsonObject, DshJsonValue } from './dshSessionEventTypes';

/** 判断值是否为普通 JSON 对象。 */
export function isDshRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 递归验证并物化不可变 JSON 值，拒绝函数、非有限数、循环与丢失精度。 */
export function cloneDshJsonValue(value: unknown, seen: Set<object> = new Set()): DshJsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0)) throw new Error('event data must be lossless JSON');
    return value;
  }
  if (typeof value !== 'object') throw new Error('event data must be lossless JSON');
  if (seen.has(value)) throw new Error('event data must not contain cycles');
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const output: DshJsonValue[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.hasOwn(value, index)) throw new Error('event data must not contain sparse arrays');
        output.push(cloneDshJsonValue(value[index], seen));
      }
      return output;
    }
    const prototype: unknown = Reflect.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new Error('event data must use plain objects');
    const output: Record<string, DshJsonValue> = {};
    for (const key of Object.keys(value)) {
      const child: unknown = (value as Record<string, unknown>)[key];
      Object.defineProperty(output, key, {
        value: cloneDshJsonValue(child, seen),
        enumerable: true,
        configurable: true,
        writable: false,
      });
    }
    return output as DshJsonObject;
  } finally {
    seen.delete(value);
  }
}

/** 按 JSON 语义判断两个日志值是否相同。 */
export function isEqualDshJsonValue(left: DshJsonValue, right: DshJsonValue): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right)
      && left.length === right.length
      && left.every((item, index) => isEqualDshJsonValue(item, right[index]));
  }
  if (!isDshRecord(left) || !isDshRecord(right)) return false;
  const leftKeys = Object.keys(left);
  return leftKeys.length === Object.keys(right).length
    && leftKeys.every(key => Object.hasOwn(right, key)
      && isEqualDshJsonValue(left[key] as DshJsonValue, right[key] as DshJsonValue));
}

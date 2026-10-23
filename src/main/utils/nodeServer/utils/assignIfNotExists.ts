export function assignIfNotExists<T, U extends Partial<T>>(
  targetObj: T,
  sourceObj: U
): U & T {
  targetObj = JSON.parse(JSON.stringify(targetObj));
  for (const key in targetObj) {
    if (
      Object.prototype.hasOwnProperty.call(targetObj, key) &&
      !Object.prototype.hasOwnProperty.call(sourceObj, key)
    ) {
      // 如果整合对象中不存在这个键，则进行赋值
      (sourceObj as unknown as T)[key] = targetObj[key];
    }
  }
  // info 已存在配置优先，缺失配置使用默认值补齐
  return { ...targetObj, ...sourceObj } as T & U;
}

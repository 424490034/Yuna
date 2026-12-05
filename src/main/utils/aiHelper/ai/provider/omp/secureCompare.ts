// info OAuth state 恒定时间比较：纯字节 XOR，遍历较长输入全部字节，不因长度短路泄漏时序
// info 不依赖 node:crypto，主/渲染进程与测试环境均可用

// info 字符串编码器（复用实例，避免每次比较重复构造）
const STATE_ENCODER = new TextEncoder();

/**
 * 恒定时间比较两段字节：长度差并入 diff，并遍历较长输入的全部字节。
 * @param a 第一段字节
 * @param b 第二段字节
 * @returns 完全相等时为 true
 */
export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return diff === 0;
}

/**
 * 恒定时间比较两个字符串（按 UTF-8 字节）。
 * @param a 第一段字符串
 * @param b 第二段字符串
 * @returns 完全相等时为 true
 */
export function timingSafeEqualString(a: string, b: string): boolean {
  return timingSafeEqualBytes(STATE_ENCODER.encode(a), STATE_ENCODER.encode(b));
}

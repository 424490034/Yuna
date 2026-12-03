/**
 * 原生能力开关：按能力独立灰度，默认关闭、环境变量开启。
 *
 * 任一开关设为 0/false 即回退 JS 实现，调用时读取，无需重启。
 */

/** 原生能力种类 */
export type NativeKind = 'diff' | 'token' | 'fs';

/** 各能力对应的环境变量名 */
const NATIVE_ENV: Record<NativeKind, string> = {
  diff: 'YUNA_NATIVE_DIFF',
  token: 'YUNA_NATIVE_TOKEN',
  fs: 'YUNA_NATIVE_FS',
};

/** 读取单个能力开关：未设置默认关闭，1/true/on 开启（灰度） */
function readFlag(kind: NativeKind): boolean {
  const raw = process.env[NATIVE_ENV[kind]];
  if (raw === undefined) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'on';
}

/** 判断指定原生能力是否启用 */
export function isNativeEnabled(kind: NativeKind): boolean {
  return readFlag(kind);
}

/** 取能力对应的环境变量名，供诊断输出 */
export function nativeFlagName(kind: NativeKind): string {
  return NATIVE_ENV[kind];
}

/**
 * pluginFsSelfWrite — 宿主程序化写回路径的短期抑制表。
 *
 * 行级开关/配置改写属于用户显式 RPC，调用方已同步触发重载；
 * 短期抑制对应路径的 fs.watch 事件，避免同一操作再被 HMR 批次重载一次。
 */
import path from 'node:path';

/** 默认抑制窗口（毫秒；覆盖 watcher 去抖与文件系统事件投递延迟） */
const DEFAULT_SUPPRESS_MS = 1500;

/** 抑制表：规范化路径键 → 过期时间戳（毫秒） */
const suppressedPaths = new Map<string, number>();

/** 路径比较键（Windows 大小写不敏感） */
function selfWriteKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 标记宿主自身写回路径，在窗口期内忽略对应 watcher 事件。
 *
 * @param filePath 写回的目标文件绝对路径
 * @param durationMs 抑制窗口（毫秒）
 */
export function markPluginFsSelfWrite(filePath: string, durationMs = DEFAULT_SUPPRESS_MS): void {
  if (!filePath) {
    return;
  }
  suppressedPaths.set(selfWriteKey(filePath), Date.now() + Math.max(0, durationMs));
}

/**
 * 判断目标路径当前是否处于宿主写回抑制窗口。
 *
 * @param filePath 待判断的文件绝对路径
 * @returns 命中未过期抑制时为 true
 */
export function isPluginFsSelfWriteSuppressed(filePath: string): boolean {
  const key = selfWriteKey(filePath);
  const expiresAt = suppressedPaths.get(key);
  if (expiresAt === undefined) {
    return false;
  }
  if (Date.now() >= expiresAt) {
    suppressedPaths.delete(key);
    return false;
  }
  return true;
}

/** 清空抑制表（测试/关闭 watcher 用） */
export function clearPluginFsSelfWriteSuppression(): void {
  suppressedPaths.clear();
}

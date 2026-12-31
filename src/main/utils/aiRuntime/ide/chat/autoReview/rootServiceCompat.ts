/**
 * cordis 根上下文服务读取兼容层：供 autoReview 各模块按服务键读取宿主挂载的
 * 官方服务（llm/fs/sandboxPolicy/workingDirectory 等）。
 * 读取异常回落同名属性访问，与宿主既有 readRootService 语义一致。
 */
import { getDshBoundRootContext } from '../../plugins/cordis/services/dshSessionCompat';

/**
 * 从根上下文按服务键读取服务（优先 ctx.get，回落同名属性）。
 * @param name 服务键
 * @returns 服务实例或 undefined
 */
export function readRootServiceCompat<T>(name: string): T | undefined {
  const root = getDshBoundRootContext();
  if (!root || typeof root !== 'object') {
    return undefined;
  }
  const record = root as Record<string, unknown>;
  try {
    if (typeof record.get === 'function') {
      const value = (record.get as (key: string) => unknown).call(root, name);
      if (value !== undefined && value !== null) {
        return value as T;
      }
    }
  } catch {
    // info 服务读取异常时回落同名属性
  }
  const direct = record[name];
  return direct === null || direct === undefined ? undefined : (direct as T);
}

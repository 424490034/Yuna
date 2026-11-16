import { HttpError } from './errors';
import { ensureDirectory } from './directoryPolicy';
import { sanitizeOptions } from './optionPolicy';
import { MAX_METALINK_BYTES, readBase64Payload } from './payload';
import type { Aria2RpcClient } from './aria2RpcClient';
import type { AddMetalinkInput, DirectoryPolicy } from './types';

/** Metalink 添加依赖 */
export interface AddMetalinkTaskDeps {
  /** aria2 RPC 客户端 */
  rpc: Aria2RpcClient;
  /** 目录策略 */
  policy: DirectoryPolicy;
}

/**
 * 添加 Metalink 任务
 * @param deps 依赖
 * @param input 添加参数
 * @returns GID 列表
 */
export const addMetalinkTask = async (
  deps: AddMetalinkTaskDeps,
  input: AddMetalinkInput,
): Promise<string[]> => {
  const base64 = readBase64Payload(input.metalink, {
    field: 'metalink',
    maxBytes: MAX_METALINK_BYTES,
  });
  const dir = await ensureDirectory(deps.policy, input.dir);
  const options: Record<string, string> = {
    ...sanitizeOptions(input.options),
    dir,
  };

  let gids: string[];
  try {
    gids = await deps.rpc.addMetalink(base64, options);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Metalink 任务添加失败';
    throw new HttpError(502, 'ARIA2_ADD_METALINK_FAILED', message);
  }
  if (!Array.isArray(gids) || gids.length === 0) {
    throw new HttpError(
      502,
      'ARIA2_ADD_METALINK_FAILED',
      'aria2 未返回有效 GID',
    );
  }
  return gids;
};

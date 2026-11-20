import { HttpError } from './errors';
import { Aria2RpcError, type Aria2RpcClient } from './aria2RpcClient';
import {
  SeedTargetError,
  applySeedTargetToTask,
  type ApplySeedTargetResult,
  type SeedTargetPatch,
} from '../../main/utils/aria2/seedTarget';
import type {
  UpdateSeedTargetBatchResult,
  UpdateSeedTargetsInput,
  UpdateSeedTargetInput,
} from './types';
import { getTaskOperationGate } from './taskOperationGate';

/** 批量做种目标上限 */
const MAX_BATCH_SIZE = 500;

/** 做种目标任务依赖 */
export interface SeedTargetTaskDeps {
  /** aria2 RPC 客户端 */
  rpc: Aria2RpcClient;
}

/**
 * 判断异常是否为任务不存在
 * @param error 原始异常
 * @returns 是否任务不存在
 */
const isTaskNotFound = (error: unknown): boolean => {
  if (!(error instanceof Aria2RpcError)) {
    return false;
  }
  return /not found|not exist|不存在/i.test(error.message);
};

/**
 * 将做种目标异常转换为 HTTP 异常
 * @param error 原始异常
 * @returns HTTP 异常
 */
const toSeedTargetError = (error: unknown): HttpError => {
  if (error instanceof HttpError) {
    return error;
  }
  if (error instanceof SeedTargetError) {
    if (error.field === 'seedTargetState') {
      return new HttpError(409, 'SEED_TARGET_CONFLICT', error.message);
    }
    return new HttpError(400, 'INVALID_SEED_TARGET', error.message);
  }
  if (isTaskNotFound(error)) {
    return new HttpError(404, 'TASK_NOT_FOUND', '任务不存在');
  }
  const message = error instanceof Error ? error.message : '更新做种目标失败';
  return new HttpError(502, 'SEED_TARGET_UPDATE_FAILED', message);
};

/**
 * 去重并校验 GID 列表
 * @param gids 原始 GID 列表
 * @returns 去重后的 GID
 */
const normalizeGids = (gids: readonly string[]): string[] => {
  if (!Array.isArray(gids) || gids.length === 0) {
    throw new HttpError(400, 'INVALID_GID_LIST', '任务 GID 列表不能为空');
  }
  const unique = [...new Set(gids)];
  if (unique.length > MAX_BATCH_SIZE) {
    throw new HttpError(
      400,
      'TOO_MANY_GIDS',
      `单次最多处理 ${MAX_BATCH_SIZE} 个任务`,
    );
  }
  return unique;
};

/**
 * 为任务构建做种目标操作端口
 * @param rpc aria2 RPC 客户端
 * @returns 做种目标任务端口
 */
const createTaskPort = (rpc: Aria2RpcClient) => ({
  getStatus: async (gid: string) => {
    const task = await rpc.tellStatus(gid, [
      'status',
      'bittorrent',
      'infoHash',
    ]);
    return {
      status: task.status ?? '',
      isBt: Boolean(task.bittorrent) || Boolean(task.infoHash),
    };
  },
  changeOptions: async (gid: string, options: Record<string, string>) => {
    await rpc.changeOption(gid, options);
  },
  pause: async (gid: string) => {
    await rpc.forcePause(gid);
  },
  resume: async (gid: string) => {
    await rpc.unpause(gid);
  },
});

/**
 * 更新单个任务的做种目标
 * @param deps 依赖
 * @param input 更新入参
 * @returns 更新结果
 */
export const updateSeedTarget = async (
  deps: SeedTargetTaskDeps,
  input: UpdateSeedTargetInput,
): Promise<ApplySeedTargetResult> => {
  try {
    return await getTaskOperationGate(deps.rpc).runTask(
      `task:${input.gid}`,
      () =>
        applySeedTargetToTask(createTaskPort(deps.rpc), {
          gid: input.gid,
          patch: input.patch,
        }),
    );
  } catch (error) {
    throw toSeedTargetError(error);
  }
};

/**
 * 批量更新任务做种目标
 * @param deps 依赖
 * @param input 批量更新入参
 * @returns 批量更新结果
 */
export const updateSeedTargets = async (
  deps: SeedTargetTaskDeps,
  input: UpdateSeedTargetsInput,
): Promise<UpdateSeedTargetBatchResult> => {
  const targets = normalizeGids(input.gids);
  const patch: SeedTargetPatch = input.patch;
  const results: ApplySeedTargetResult[] = [];
  const gate = getTaskOperationGate(deps.rpc);
  for (const gid of targets) {
    try {
      results.push(
        await gate.runTask(`task:${gid}`, () =>
          applySeedTargetToTask(createTaskPort(deps.rpc), { gid, patch }),
        ),
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : '更新做种目标失败';
      results.push({
        gid,
        success: false,
        paused: false,
        applied: {},
        error: message,
      });
    }
  }
  const successCount = results.filter((item) => item.success).length;
  return {
    results,
    totalCount: results.length,
    successCount,
    failedCount: results.length - successCount,
  };
};

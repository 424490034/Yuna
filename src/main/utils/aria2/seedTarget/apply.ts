import {
  SeedTargetError,
  buildSeedTargetPatchOptions,
  normalizeSeedTargetPatch,
} from './normalize';
import type {
  ApplySeedTargetInput,
  ApplySeedTargetResult,
  SeedTargetTaskPort,
} from './types';

/** 支持直接修改做种目标的任务状态 */
const PATCHABLE_STATUSES = new Set(['active', 'paused', 'waiting']);

/**
 * 应用做种目标到指定任务
 * 活动任务先暂停再修改，随后恢复，避免字节浪费
 * @param port 任务操作端口
 * @param input 应用入参
 * @returns 应用结果
 */
export const applySeedTargetToTask = async (
  port: SeedTargetTaskPort,
  input: ApplySeedTargetInput,
): Promise<ApplySeedTargetResult> => {
  const patch = normalizeSeedTargetPatch(input.patch);
  const task = await port.getStatus(input.gid);
  if (!task.isBt) {
    throw new SeedTargetError('seedTarget', '仅 BT 任务支持设置做种目标');
  }
  if (!PATCHABLE_STATUSES.has(task.status)) {
    throw new SeedTargetError(
      'seedTargetState',
      '任务当前状态不支持修改做种目标，请在做种或暂停后重试',
    );
  }

  const options = buildSeedTargetPatchOptions(patch);
  let paused = false;
  if (task.status === 'active') {
    await port.pause(input.gid);
    paused = true;
    try {
      await port.changeOptions(input.gid, options);
    } finally {
      await port.resume(input.gid);
    }
  } else {
    await port.changeOptions(input.gid, options);
  }

  return {
    gid: input.gid,
    success: true,
    paused,
    applied: patch,
    error: '',
  };
};

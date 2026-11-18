import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import {
  SeedTargetError,
  applySeedTargetToTask,
  buildSeedTargetPatchOptions,
  pickSeedTargetPatch,
  type SeedTargetPatch,
  type SeedTargetTaskPort,
} from '../../../../aria2/seedTarget';

/**
 * 请求任务选项变更
 */
export interface ChangeTaskOptionsRequest {
  gid: string;
  options: Record<string, string>;
}

type ChangeTaskOptionsProps = LogicFuncProps<ChangeTaskOptionsRequest, string>;

/**
 * 判断选项是否包含做种目标字段
 * @param options 任务选项
 * @returns 是否包含做种目标字段
 */
const hasSeedTargetOptions = (options: Record<string, string>): boolean =>
  Object.prototype.hasOwnProperty.call(options, 'seed-ratio') ||
  Object.prototype.hasOwnProperty.call(options, 'seed-time');

/**
 * 构建做种目标操作端口
 * @param gid 任务 GID
 * @param extraOptions 其余选项
 * @returns 做种目标任务端口
 */
const createTaskPort = (
  gid: string,
  extraOptions: Record<string, string>,
): SeedTargetTaskPort => ({
  getStatus: async () => {
    const task = (await Aria2Application.engineClient?.fetchTaskItem({
      gid,
      keys: ['status', 'bittorrent', 'infoHash'],
    })) as
      | { status?: string; bittorrent?: unknown; infoHash?: string }
      | undefined;
    return {
      status: task?.status ?? '',
      isBt: Boolean(task?.bittorrent) || Boolean(task?.infoHash),
    };
  },
  changeOptions: async (targetGid, seedOptions) => {
    await Aria2Application.engineClient?.changeOption({
      gid: targetGid,
      options: { ...extraOptions, ...seedOptions },
    });
  },
  pause: async (targetGid) => {
    await Aria2Application.engineClient?.forcePauseTask({ gid: targetGid });
  },
  resume: async (targetGid) => {
    await Aria2Application.engineClient?.resumeTask({ gid: targetGid });
  },
});

/**
 * 切换任务选项
 * 做种目标在活动任务上先暂停再应用，避免 aria2 拒绝动态修改
 * @param options 任务选项
 * @param gid 任务 GID
 * @returns 修改结果
 */
const changeOptions = async (
  gid: string,
  options: Record<string, string>,
): Promise<string> => {
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2 引擎客户端未初始化');
  }
  if (!hasSeedTargetOptions(options)) {
    return Aria2Application.engineClient.changeOption({ gid, options });
  }

  let patch: SeedTargetPatch;
  try {
    patch = pickSeedTargetPatch(options);
  } catch (error) {
    if (error instanceof SeedTargetError) {
      throw new Error(error.message);
    }
    throw error;
  }
  const extraOptions = { ...options };
  delete extraOptions['seed-ratio'];
  delete extraOptions['seed-time'];
  const seedOptions = buildSeedTargetPatchOptions(patch);
  const port = createTaskPort(gid, extraOptions);
  const result = await applySeedTargetToTask(port, { gid, patch });
  aria2Logger.info('[Aria2-Server] 应用任务做种目标:', {
    gid,
    paused: result.paused,
    seedOptions,
  });
  return 'OK';
};

/**
 * 修改任务选项
 * 支持指定 GID 的任务选项变更
 */
export default async function changeTaskOptions({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: ChangeTaskOptionsProps): Promise<string> {
  const { gid, options } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 修改任务选项:', {
    gid,
    optionKeys: Object.keys(options ?? {}),
  });

  const result = await changeOptions(gid, options ?? {});

  aria2Logger.info('[Aria2-Server] 修改任务选项成功');

  return result;
}

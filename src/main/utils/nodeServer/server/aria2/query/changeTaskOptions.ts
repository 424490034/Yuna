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
import {
  assertFileSelectionWithinRange,
  isBtFileSelectionStatusAllowed,
  isBtFileTask,
  parseFileSelectionExpression,
} from '../../../../aria2/task/btFileOptions';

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

/** 文件选择校验所需任务字段 */
interface FileSelectionTaskSnapshot {
  /** 任务状态 */
  status?: string;
  /** 种子 info hash */
  infoHash?: string;
  /** BT 信息 */
  bittorrent?: unknown;
  /** 任务文件 */
  files?: Array<{ index?: string }>;
}

/**
 * 校验 select-file 选项
 * 仅允许活动、等待或暂停中的 BT 任务选择真实存在的文件序号
 * @param gid 任务 GID
 * @param raw 选择表达式
 */
const assertSelectFileOption = async (
  gid: string,
  raw: string,
): Promise<void> => {
  const task = (await Aria2Application.engineClient?.fetchTaskItem({
    gid,
    keys: ['status', 'files', 'bittorrent', 'infoHash'],
  })) as FileSelectionTaskSnapshot | undefined;
  if (!task) {
    throw new Error('任务不存在');
  }
  // 非 BT 任务（如 Metalink）保持既有透传行为
  if (!isBtFileTask(task)) {
    return;
  }
  const status = task.status ?? '';
  if (status && !isBtFileSelectionStatusAllowed(status)) {
    throw new Error('当前任务状态不支持调整文件选择');
  }
  const indexes = parseFileSelectionExpression(raw);
  assertFileSelectionWithinRange(indexes, task.files?.length ?? 0);
};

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
  const selectFile = options['select-file'];
  if (typeof selectFile === 'string') {
    await assertSelectFileOption(gid, selectFile);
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

import { existsSync } from 'node:fs';
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { getAria2TorrentStore } from '../../../../aria2/storage/Aria2TorrentStore';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import { formatOptionsForEngine } from '../../../../aria2/utils';
import {
  buildReAddOptions,
  checkReAddMode,
  collectReAddUris,
  collectTaskTargetPaths,
  isBtTask,
} from '../../../../aria2/utils/btTask';

/**
 * 重新添加任务请求
 */
export interface ReAddTaskRequest {
  /** 原任务 GID */
  gid: string;
  /** 重加模式 */
  mode: 'retry' | 'redownload' | 'reseed';
  /** 是否允许覆盖已有文件 */
  overwrite?: boolean;
}

/**
 * 重新添加任务响应
 */
export interface ReAddTaskResponse {
  /** 新任务 GID */
  gid: string;
  /** 新任务来源 */
  source: 'torrent' | 'uri';
}

/** 重新添加任务所需的任务状态 */
interface ReAddTaskStatus {
  /** 任务状态 */
  status: string;
  /** 下载目录 */
  dir: string;
  /** 种子 info hash */
  infoHash?: string;
  /** 文件列表 */
  files?: Array<{
    path: string;
    uris?: Array<{ uri?: string }>;
  }>;
  /** BT 元数据 */
  bittorrent?: unknown;
  /** 错误码 */
  errorCode?: string;
  /** 错误信息 */
  errorMessage?: string;
}

type ReAddTaskProps = LogicFuncProps<ReAddTaskRequest, ReAddTaskResponse>;

/**
 * 重新下载覆盖保护
 * 未显式确认覆盖时，目标文件已存在则拒绝重新下载
 * @param task 原任务状态
 * @param overwrite 是否显式确认覆盖
 */
const assertRedownloadTargetAvailable = (
  task: ReAddTaskStatus,
  overwrite: boolean,
): void => {
  if (overwrite) {
    return;
  }
  const existing = collectTaskTargetPaths(task).filter((target) =>
    existsSync(target),
  );
  if (existing.length > 0) {
    throw new Error(`目标文件已存在，需确认覆盖后重新下载：${existing[0]}`);
  }
};

/**
 * 移除旧任务
 * @param client 引擎客户端
 * @param gid 任务 GID
 * @param status 任务状态
 */
const removeOldTask = async (
  client: NonNullable<typeof Aria2Application.engineClient>,
  gid: string,
  status: string,
): Promise<void> => {
  // 完成、失败和已移除任务从结果记录中清空
  if (status === 'complete' || status === 'error' || status === 'removed') {
    await client.removeTaskResult(gid);
    return;
  }
  // 进行中任务优先移除，失败时强制移除
  try {
    await client.removeTask({ gid });
  } catch {
    await client.forceRemoveTask({ gid });
  }
};

/**
 * 重新添加任务核心逻辑
 * 按重加模式读取种子或 URI，新任务成功后再移除旧任务
 * @param input 重加请求参数
 * @returns 新任务 GID 与来源
 */
export async function reAddTaskCore({
  gid,
  mode,
  overwrite,
}: ReAddTaskRequest): Promise<ReAddTaskResponse> {
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }
  if (!['retry', 'redownload', 'reseed'].includes(mode)) {
    throw new Error('不支持的任务重加模式');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 重新添加任务:', { gid, mode });

  // 读取任务状态与原始选项
  const task = (await client.fetchTaskItem({
    gid,
    keys: [
      'status',
      'dir',
      'infoHash',
      'files',
      'bittorrent',
      'errorCode',
      'errorMessage',
    ],
  })) as ReAddTaskStatus | undefined;
  if (!task) {
    throw new Error('未找到任务');
  }

  // 校验模式与当前状态是否匹配
  const isBt = isBtTask(task);
  checkReAddMode({ mode, status: task.status, isBt });

  // 重新下载默认先检查目标文件，未显式确认覆盖时禁止静默覆盖
  if (mode === 'redownload') {
    assertRedownloadTargetAvailable(task, overwrite === true);
  }

  // 读取原任务选项并生成重加选项
  const originalOptions = (await client.getOption({ gid })) as
    | Record<string, unknown>
    | undefined;
  const options = formatOptionsForEngine(
    buildReAddOptions({ mode, originalOptions, overwrite }),
  );
  if (task.dir) {
    options.dir = task.dir;
  }

  // 优先读取缓存种子或任务目录中的种子
  const infoHash = task.infoHash ?? '';
  const torrent = infoHash
    ? getAria2TorrentStore().find(infoHash, [task.dir])
    : null;

  let newGid = '';
  let source: ReAddTaskResponse['source'];

  if (torrent) {
    // 种子可用时按 BT 任务重新添加
    newGid = await client.addTorrent({
      torrent: torrent.toString('base64'),
      options,
    });
    source = 'torrent';
  } else {
    // 回退到任务 URI 与文件 URI，完成任务后引擎可能已清理 URI
    let taskUris: Array<Array<{ uri?: string }>> = [];
    try {
      taskUris =
        ((await client.getTaskUris({ gid })) as
          | Array<Array<{ uri?: string }>>
          | undefined) ?? [];
    } catch (err) {
      aria2Logger.warn('[Aria2-Server] 读取任务 URI 失败:', (err as Error).message);
    }
    const cachedUris = getAria2HistoryStore().queryTaskUris(gid);
    const uris = collectReAddUris(taskUris, task.files ?? []);
    cachedUris.forEach((uri) => {
      if (!uris.includes(uri)) {
        uris.push(uri);
      }
    });
    if (uris.length === 0) {
      if (isBt) {
        throw new Error('缺少种子元数据，无法重新添加任务');
      }
      throw new Error('未找到可用的下载链接，无法重新添加任务');
    }
    // 多镜像单文件任务一次性提交，避免被拆成多个重复任务
    if (uris.length > 1 && (task.files?.length ?? 0) <= 1) {
      const gid = (await client.call('addUri', uris, options)) as unknown;
      if (typeof gid !== 'string' || !gid) {
        throw new Error('重新添加任务未返回有效 GID');
      }
      newGid = gid;
    } else {
      const gids = await client.addUri({ uris, options });
      newGid = gids[0] ?? '';
    }
    if (!newGid) {
      throw new Error('重新添加任务未返回有效 GID');
    }
    source = 'uri';
  }

  // 新任务添加成功后再移除旧任务，移除失败不影响返回
  try {
    await removeOldTask(client, gid, task.status);
  } catch (err) {
    aria2Logger.warn('[Aria2-Server] 移除旧任务失败:', (err as Error).message);
  }

  aria2Logger.info('[Aria2-Server] 重新添加任务成功:', {
    gid: newGid,
    source,
  });

  return { gid: newGid, source };
}

/**
 * 重新添加任务路由处理器
 * @param props 路由请求上下文
 * @returns 新任务 GID 与来源
 */
export default async function reAddTask({
  requestBody,
}: ReAddTaskProps): Promise<ReAddTaskResponse> {
  return reAddTaskCore(requestBody.body);
}

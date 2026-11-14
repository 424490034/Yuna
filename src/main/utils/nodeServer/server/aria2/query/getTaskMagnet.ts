import { basename } from 'node:path';
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import {
  buildMagnetUri,
  collectTrackerUrls,
} from '../../../../aria2/utils/btTask';

/**
 * 获取任务磁力链接请求
 */
export interface GetTaskMagnetRequest {
  /** 任务 GID */
  gid: string;
}

/**
 * 获取任务磁力链接响应
 */
export interface GetTaskMagnetResponse {
  /** 任务 GID */
  gid: string;
  /** 重建或缓存的磁力链接 */
  magnet: string | null;
  /** 种子 info hash */
  infoHash: string;
  /** 去重后的 tracker 列表 */
  trackers: string[];
  /** 磁力链接来源 */
  source: 'cache' | 'rebuilt' | 'none';
  /** 无法生成时的原因 */
  reason?: string;
}

/** 任务状态中用于重建磁力链接的字段 */
interface TaskMagnetStatus {
  /** 任务状态 */
  status?: string;
  /** 下载目录 */
  dir?: string;
  /** 种子 info hash */
  infoHash?: string;
  /** 文件列表 */
  files?: Array<{ path: string }>;
  /** BT 元数据 */
  bittorrent?: {
    announceList?: string[][];
    info?: { name?: string };
  };
}

type GetTaskMagnetProps = LogicFuncProps<
  GetTaskMagnetRequest,
  GetTaskMagnetResponse
>;

/**
 * 获取任务磁力链接
 * 优先复用缓存的原始磁力链接，否则基于 info hash 与 tracker 重建
 */
export default async function getTaskMagnet({
  requestBody,
}: GetTaskMagnetProps): Promise<GetTaskMagnetResponse> {
  const { gid } = requestBody.body;
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 获取任务磁力链接:', gid);

  // 读取任务 info hash 与 tracker 元数据
  const task = (await client.fetchTaskItem({
    gid,
    keys: ['status', 'dir', 'infoHash', 'files', 'bittorrent'],
  })) as TaskMagnetStatus | undefined;
  if (!task) {
    throw new Error('未找到任务');
  }

  // 优先使用历史缓存中的原始磁力链接
  const cached = getAria2HistoryStore()
    .queryTaskUris(gid)
    .find((uri) => uri.trim().toLowerCase().startsWith('magnet:'));
  if (cached) {
    return {
      gid,
      magnet: cached.trim(),
      infoHash: task.infoHash ?? '',
      trackers: collectTrackerUrls(task.bittorrent?.announceList),
      source: 'cache',
    };
  }

  const infoHash = task.infoHash ?? '';
  const trackers = collectTrackerUrls(task.bittorrent?.announceList);
  const name =
    task.bittorrent?.info?.name ||
    basename(task.files?.[0]?.path ?? '').trim();
  const magnet = buildMagnetUri({ infoHash, name, trackers });

  if (!magnet) {
    return {
      gid,
      magnet: null,
      infoHash,
      trackers,
      source: 'none',
      reason: infoHash
        ? 'info hash 格式无效，无法生成磁力链接'
        : '任务缺少 info hash，无法生成磁力链接',
    };
  }

  return { gid, magnet, infoHash, trackers, source: 'rebuilt' };
}

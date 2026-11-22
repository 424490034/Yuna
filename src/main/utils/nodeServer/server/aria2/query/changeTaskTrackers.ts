import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { getAria2TorrentStore } from '../../../../aria2/storage/Aria2TorrentStore';
import { parseTorrentDetail } from '../../../../aria2/utils/btTorrent';
import {
  buildTaskTrackerPlan,
  flattenAnnounceList,
  normalizeTaskTrackerList,
} from '../../../../aria2/tracker/taskTrackerPlan';
import type { TaskTrackerPlan } from '../../../../aria2/tracker/taskTrackerPlan';
import { normalizeTaskTrackerError } from '../../../../aria2/tracker/taskTrackerApply';
import type { TrackerHealth } from '../../../../aria2/tracker/types';

/** 任务 Tracker 读取模式 */
export type TaskTrackerMode = 'write' | 'preview';

/** 修改任务 Tracker 请求 */
export interface ChangeTaskTrackersRequest {
  /** 任务标识 */
  gid: string;
  /** Tracker 列表 */
  trackers: string[];
  /** 操作模式，默认写入 */
  mode?: TaskTrackerMode;
}

/** 修改任务 Tracker 响应 */
export interface ChangeTaskTrackersResponse {
  /** 保存后的 Tracker */
  trackers: string[];
  /** 任务级 Tracker 计划 */
  plan?: TaskTrackerPlan;
  /** Tracker 健康记录 */
  healthMap?: Record<string, TrackerHealth>;
}

type ChangeTaskTrackersProps = LogicFuncProps<
  ChangeTaskTrackersRequest,
  ChangeTaskTrackersResponse
>;

/** Tracker 计划所需的引擎任务字段 */
interface TaskTrackerStatus {
  /** 任务状态 */
  status?: string;
  /** 下载目录 */
  dir?: string;
  /** info hash */
  infoHash?: string;
  /** BT 元数据 */
  bittorrent?: {
    /** announce 层级列表 */
    announceList?: string[][];
  };
  /** 文件列表 */
  files?: Array<{ path?: string }>;
}

/** 全局 Tracker 状态 */
interface GlobalTrackerState {
  /** 全局有效 Tracker */
  trackers: string[];
  /** 全局黑名单 Tracker */
  blacklist: string[];
  /** Tracker 健康记录 */
  health: Record<string, TrackerHealth>;
}

/** 种子隐私信息 */
interface TorrentPrivacy {
  /** 是否私有种子 */
  isPrivate: boolean;
  /** 是否成功识别隐私属性 */
  privateKnown: boolean;
}

/** 读取字符串选项 */
const readString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/** 拆分 Tracker 文本 */
const splitTrackers = (value: unknown): string[] =>
  readString(value)
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

/** 从任务选项读取 Tracker 列表 */
const readTrackerOption = (
  options: Record<string, unknown>,
  camelKey: string,
  kebabKey: string,
): string[] => splitTrackers(options[camelKey] ?? options[kebabKey]);

/** 读取全局 Tracker 状态 */
const readGlobalTrackerState = async (): Promise<GlobalTrackerState> => {
  const service = Aria2Application.trackerService;
  if (service) {
    const state = await service.getList();
    return {
      trackers: normalizeTaskTrackerList(state.effective),
      blacklist: normalizeTaskTrackerList(state.blacklist),
      health: state.healthMap,
    };
  }
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  const options = await Aria2Application.engineClient.getGlobalOption();
  return {
    trackers: splitTrackers(options.btTracker),
    blacklist: splitTrackers(options.btExcludeTracker),
    health: {},
  };
};

/**
 * 读取种子隐私属性
 * 优先通过 info hash 读取本地种子缓存，无法读取时按未知处理
 * @param infoHash 种子 info hash
 * @param dir 下载目录
 * @returns 种子隐私信息
 */
const readTorrentPrivacy = (infoHash: string, dir: string): TorrentPrivacy => {
  if (!infoHash) {
    return { isPrivate: false, privateKnown: false };
  }
  try {
    const data = getAria2TorrentStore().find(
      infoHash,
      dir ? [dir] : [],
    );
    if (!data) {
      return { isPrivate: false, privateKnown: false };
    }
    return {
      isPrivate: parseTorrentDetail(data).private,
      privateKnown: true,
    };
  } catch (error) {
    aria2Logger.warn(
      '[Aria2-Server] 读取种子隐私属性失败:',
      (error as Error).message,
    );
    return { isPrivate: false, privateKnown: false };
  }
};

/**
 * 构建任务级 Tracker 预览
 * 合并原始 announceList、任务当前 Tracker、全局有效 Tracker 与黑名单
 * @param gid 任务标识
 * @returns 任务级 Tracker 计划
 */
const previewTaskTrackers = async (
  gid: string,
): Promise<ChangeTaskTrackersResponse> => {
  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  let task: TaskTrackerStatus | undefined;
  try {
    task = (await client.fetchTaskItem({
      gid,
      keys: ['status', 'dir', 'infoHash', 'bittorrent', 'files'],
    })) as TaskTrackerStatus | undefined;
  } catch (error) {
    throw new Error(normalizeTaskTrackerError(error));
  }
  if (!task) {
    throw new Error('任务已不在下载引擎中，无法读取 Tracker 信息');
  }

  let options: Record<string, unknown> = {};
  try {
    options = ((await client.getOption({ gid })) ?? {}) as Record<
      string,
      unknown
    >;
  } catch (error) {
    throw new Error(normalizeTaskTrackerError(error));
  }

  const global = await readGlobalTrackerState();
  const privacy = readTorrentPrivacy(
    task.infoHash ?? '',
    task.dir ?? '',
  );
  const plan = buildTaskTrackerPlan({
    original: flattenAnnounceList(task.bittorrent?.announceList),
    effective: readTrackerOption(options, 'btTracker', 'bt-tracker'),
    globalEffective: global.trackers,
    blacklist: normalizeTaskTrackerList([
      ...global.blacklist,
      ...readTrackerOption(options, 'btExcludeTracker', 'bt-exclude-tracker'),
    ]),
    isPrivate: privacy.isPrivate,
    privateKnown: privacy.privateKnown,
    isActive: task.status === 'active',
  });

  aria2Logger.info('[Aria2-Server] 预览任务 Tracker:', {
    gid,
    added: plan.added.length,
    removed: plan.removed.length,
    driftCount: plan.driftCount,
  });

  return {
    trackers: plan.nextTrackers,
    plan,
    healthMap: global.health,
  };
};

/**
 * 修改任务 Tracker
 * preview 模式只读取计划，write 模式通过 aria2 changeOption 写入每任务 bt-tracker
 */
export default async function changeTaskTrackers({
  requestBody,
}: ChangeTaskTrackersProps): Promise<ChangeTaskTrackersResponse> {
  const { gid, trackers, mode = 'write' } = requestBody.body;
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }
  if (mode === 'preview') {
    return previewTaskTrackers(gid);
  }
  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  const list = normalizeTaskTrackerList(trackers ?? []);
  await client.changeOption({
    gid,
    options: { 'bt-tracker': list.join(',') },
  });
  aria2Logger.info('[Aria2-Server] 修改任务 Tracker:', {
    gid,
    count: list.length,
  });
  return { trackers: list };
}

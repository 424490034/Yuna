import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { IpcMainKey } from '../../../consts';
import { aria2Logger } from '../../logger';
import { broadcastToAllWindows } from '../../nodeServer/utils/ipcBroadcast';
import { getAria2TorrentStore } from '../storage/Aria2TorrentStore';
import type { Aria2TaskStatus } from '../types/monitor';
import type {
  BtDuplicateCandidate,
  TorrentDuplicateConflict,
} from './btDuplicatePolicy';
import { isBtInfoHashRegistered } from './btDuplicatePolicy';
import { parseSelectFileOption } from './btInfoHash';
import { MagnetMetadataManager } from './magnetMetadataManager';
import {
  getMagnetMetadataEngine,
  getMagnetMetadataSettings,
} from './magnetMetadataProvider';
import type {
  MagnetMetadataEngine,
  MagnetMetadataEventType,
  MagnetMetadataObservedTask,
  MagnetMetadataSettings,
} from './magnetMetadataTypes';

/** 候选任务查询字段 */
const CANDIDATE_KEYS = [
  'gid',
  'status',
  'dir',
  'infoHash',
  'bittorrent',
  'files',
];

/** 原始候选任务结构 */
interface RawCandidateTask {
  /** 任务 GID */
  gid?: string;
  /** 任务状态 */
  status?: string;
  /** 保存目录 */
  dir?: string;
  /** 种子 info hash */
  infoHash?: string;
  /** BT 元数据 */
  bittorrent?: { info?: { name?: string } };
  /** 文件列表 */
  files?: Array<{ path?: string }>;
}

/** 支持候选查询的引擎结构 */
interface CandidateEngine extends MagnetMetadataEngine {
  /** 查询活动与等待任务 */
  fetchDownloadingTaskList?: (params: {
    num?: number;
    keys?: string[];
  }) => Promise<unknown>;
  /** 查询已停止任务 */
  fetchStoppedTaskList?: (params: {
    num?: number;
    keys?: string[];
  }) => Promise<unknown>;
  /** 查询任务选项 */
  getOption?: (params: { gid: string }) => Promise<unknown>;
}

/** 运行时单例 */
let manager: MagnetMetadataManager | null = null;

/**
 * 读取任务选项中的文件选择
 * @param options 任务选项
 * @returns 文件序号列表
 */
const readSelectedFiles = (options: unknown): number[] => {
  if (!options || typeof options !== 'object') {
    return [];
  }
  const record = options as Record<string, unknown>;
  const value =
    record.selectFile ?? record['select-file'] ?? record.selectFileOption;
  return typeof value === 'string' ? parseSelectFileOption(value) : [];
};

/**
 * 将原始任务转换为候选
 * @param raw 原始任务
 * @param selectedFiles 已选文件
 * @returns 候选任务或空
 */
const toCandidate = (
  raw: RawCandidateTask,
  selectedFiles: number[],
): BtDuplicateCandidate | null => {
  const gid = raw.gid ?? '';
  const infoHash = raw.infoHash ?? '';
  if (!gid || !infoHash) {
    return null;
  }
  const files = raw.files ?? [];
  const firstPath = files[0]?.path ?? '';
  const segments = firstPath.replace(/\\/g, '/').split('/').filter(Boolean);
  const name =
    raw.bittorrent?.info?.name ||
    segments[segments.length - 1] ||
    gid;
  const status = (raw.status ?? 'waiting') as Aria2TaskStatus;
  return {
    gid,
    infoHash,
    name,
    status,
    dir: raw.dir ?? '',
    selectedFiles,
    multiFile: files.length > 1 ? true : files.length === 1 ? false : null,
    registered: isBtInfoHashRegistered(status),
  };
};

/**
 * 查询指定 info hash 的候选任务
 * @param infoHash 种子 info hash
 * @returns 候选任务列表
 */
const loadCandidates = async (
  infoHash: string,
): Promise<BtDuplicateCandidate[]> => {
  const engine = getMagnetMetadataEngine() as CandidateEngine | undefined;
  if (!engine || !infoHash) {
    return [];
  }
  const fetchLists = [
    engine.fetchDownloadingTaskList,
    engine.fetchStoppedTaskList,
  ].filter(
    (
      method,
    ): method is NonNullable<CandidateEngine['fetchDownloadingTaskList']> =>
      typeof method === 'function',
  );
  if (fetchLists.length === 0) {
    return [];
  }
  const results = await Promise.all(
    fetchLists.map((fetch) =>
      fetch
        .call(engine, { num: 5000, keys: CANDIDATE_KEYS })
        .catch(() => [] as unknown),
    ),
  );
  const rawTasks = results
    .flatMap((result) => (Array.isArray(result) ? result : []))
    .filter((item): item is RawCandidateTask =>
      Boolean(item && typeof item === 'object'),
    );
  const matching = rawTasks.filter(
    (raw) =>
      (raw.infoHash ?? '').toLowerCase() === infoHash.toLowerCase(),
  );
  const candidates: BtDuplicateCandidate[] = [];
  for (const raw of matching) {
    const options =
      engine.getOption && raw.gid
        ? await engine.getOption({ gid: raw.gid }).catch(() => null)
        : null;
    const candidate = toCandidate(raw, readSelectedFiles(options));
    if (candidate) {
      candidates.push(candidate);
    }
  }
  return candidates;
};

/**
 * 查询指定 info hash 的去重候选
 * @param infoHash 种子 info hash
 * @returns 候选任务列表
 */
export const loadBtDuplicateCandidates = (
  infoHash: string,
): Promise<BtDuplicateCandidate[]> => loadCandidates(infoHash);

/**
 * 广播种子冲突事件
 * @param conflict 结构化冲突描述
 */
export const emitBtDuplicateConflict = (
  conflict: TorrentDuplicateConflict,
): void => {
  broadcastToAllWindows(null, IpcMainKey.Aria2MonitorEvent, {
    type: 'bt-duplicate-conflict',
    data: conflict,
  });
};

/**
 * 读取保存的种子文件
 * @param metadataDir 元数据目录
 * @param infoHash 种子 info hash
 * @returns 种子字节或空
 */
const readTorrentFile = async (
  metadataDir: string,
  infoHash: string,
): Promise<Buffer | null> => {
  let entries: string[] = [];
  try {
    entries = await readdir(metadataDir);
  } catch {
    return null;
  }
  const torrents = entries.filter((name) => name.toLowerCase().endsWith('.torrent'));
  if (torrents.length === 0) {
    return null;
  }
  let target = '';
  if (infoHash) {
    target =
      torrents.find(
        (name) =>
          name.slice(0, -'.torrent'.length).toLowerCase() ===
          infoHash.toLowerCase(),
      ) ?? '';
  }
  if (!target) {
    let newest = 0;
    for (const name of torrents) {
      try {
        const info = await stat(path.join(metadataDir, name));
        if (info.mtimeMs >= newest) {
          newest = info.mtimeMs;
          target = name;
        }
      } catch {
        // 文件在扫描期间被删除时忽略
      }
    }
  }
  if (!target) {
    return null;
  }
  try {
    return await readFile(path.join(metadataDir, target));
  } catch {
    return null;
  }
};

/**
 * 创建元数据运行时依赖
 * @returns 元数据管理器
 */
const createManager = (): MagnetMetadataManager =>
  new MagnetMetadataManager({
    getEngine: () => getMagnetMetadataEngine(),
    getCandidates: (infoHash) => loadCandidates(infoHash),
    getSettings: (): MagnetMetadataSettings => getMagnetMetadataSettings(),
    makeMetadataDir: () => mkdtemp(path.join(tmpdir(), 'yuna-magnet-metadata-')),
    readTorrentFile,
    removeMetadataDir: (metadataDir) =>
      rm(metadataDir, { recursive: true, force: true }),
    persistTorrent: (infoHash, base64) => {
      getAria2TorrentStore().saveBase64(infoHash, base64);
    },
    emit: (type: MagnetMetadataEventType, data: unknown) => {
      broadcastToAllWindows(null, IpcMainKey.Aria2MonitorEvent, { type, data });
    },
    logWarn: (message, error) => {
      aria2Logger.warn(message, (error as Error | undefined)?.message);
    },
  });

/**
 * 获取磁力元数据管理器
 * @returns 管理器单例
 */
export const getMagnetMetadataManager = (): MagnetMetadataManager => {
  if (!manager) {
    manager = createManager();
  }
  return manager;
};

/**
 * 观测元数据任务状态
 * @param tasks 当前任务快照
 */
export const observeMagnetMetadata = (
  tasks: readonly MagnetMetadataObservedTask[],
): void => {
  getMagnetMetadataManager().observe(tasks);
};

/**
 * 判断任务是否由元数据会话持有
 * @param gid 任务 GID
 * @returns 是否持有
 */
export const isMagnetMetadataGid = (gid: string): boolean =>
  getMagnetMetadataManager().isOwnedGid(gid);

/**
 * 重置元数据运行时
 * 仅用于测试
 */
export const resetMagnetMetadataRuntime = (): void => {
  manager?.reset();
  manager = null;
};

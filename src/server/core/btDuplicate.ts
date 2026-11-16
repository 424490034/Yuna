import type { Aria2RpcClient } from './aria2RpcClient';
import type { Aria2TaskRaw } from './taskMapper';
import {
  acquireBtInfoHashAdmission,
  formatDuplicateConflict,
  inspectBtDuplicate,
  isBtInfoHashRegistered,
  type BtDuplicateCandidate,
  type TorrentDuplicateConflict,
} from '../../main/utils/aria2/task/btDuplicatePolicy';
import { parseSelectFileOption } from '../../main/utils/aria2/task/btInfoHash';

/** 去重候选查询字段 */
const CANDIDATE_KEYS = ['gid', 'status', 'dir', 'infoHash', 'bittorrent', 'files'];

/** 单次候选查询上限 */
const CANDIDATE_LIMIT = 5000;

/**
 * 读取任务选项中的文件选择
 * @param options aria2 任务选项
 * @returns 已选文件序号
 */
const readSelectedFiles = (
  options: Record<string, string> | null,
): number[] => {
  if (!options) {
    return [];
  }
  const raw = options['select-file'];
  return typeof raw === 'string' ? parseSelectFileOption(raw) : [];
};

/**
 * 将 aria2 原始任务转换为去重候选
 * @param raw 原始任务
 * @param selectedFiles 已选文件序号
 * @returns 去重候选或空
 */
const toCandidate = (
  raw: Aria2TaskRaw,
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
  const status = (raw.status ?? 'waiting') as BtDuplicateCandidate['status'];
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
 * 查询指定 info hash 的 BT 去重候选
 * @param rpc aria2 RPC 客户端
 * @param infoHash 种子 info hash
 * @returns 去重候选列表
 */
export const loadBtDuplicateCandidates = async (
  rpc: Aria2RpcClient,
  infoHash: string,
): Promise<BtDuplicateCandidate[]> => {
  if (!infoHash) {
    return [];
  }
  const results = await Promise.all([
    rpc.tellActive(CANDIDATE_KEYS).catch(() => [] as Aria2TaskRaw[]),
    rpc
      .tellWaiting(0, CANDIDATE_LIMIT, CANDIDATE_KEYS)
      .catch(() => [] as Aria2TaskRaw[]),
    rpc
      .tellStopped(0, CANDIDATE_LIMIT, CANDIDATE_KEYS)
      .catch(() => [] as Aria2TaskRaw[]),
  ]);
  const matching = results
    .flat()
    .filter(
      (raw) =>
        (raw.infoHash ?? '').toLowerCase() === infoHash.toLowerCase(),
    );

  const candidates: BtDuplicateCandidate[] = [];
  for (const raw of matching) {
    const options =
      raw.gid !== undefined
        ? await rpc.getOption(raw.gid).catch(() => null)
        : null;
    const candidate = toCandidate(raw, readSelectedFiles(options));
    if (candidate) {
      candidates.push(candidate);
    }
  }
  return candidates;
};

export {
  acquireBtInfoHashAdmission,
  formatDuplicateConflict,
  inspectBtDuplicate,
};
export type { BtDuplicateCandidate, TorrentDuplicateConflict };

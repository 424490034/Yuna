import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import {
  findLinkConflictCandidates,
  findTorrentConflictCandidates,
  normalizeInfoHash,
  toLinkConflict,
  toTorrentConflict,
} from '../duplicates';
import type { DownloadTaskView } from '../../../pages/Downloads/types';
import type { TorrentEntry } from '../types';

/** v1 infoHash */
const HASH = 'a03e3f9a05341aa336e9d9d3f06b33cddafe0bdc';

/** 构造任务视图 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.zip',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 100,
  completedBytes: 10,
  downloadSpeed: 10,
  uploadSpeed: 0,
  connections: 1,
  etaSeconds: 9,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: ['https://a/f'],
  isSeeding: false,
  ...overrides,
});

/** 构造种子条目 */
const createEntry = (infoHash: string): TorrentEntry => ({
  key: 'entry-1',
  name: 'demo.torrent',
  base64: 'YQ==',
  metadata: {
    infoHash,
    name: 'demo.torrent',
    totalLength: 1,
    multiFile: false,
    files: [{ index: 1, path: 'file.bin', length: 1 }],
  },
  selected: [1],
});

describe('duplicates', () => {
  it('归一化 infoHash', () => {
    expect(normalizeInfoHash(` ${HASH.toUpperCase()} `)).toBe(HASH);
  });

  it('按地址与磁力哈希检测活动任务冲突', () => {
    const lines = analyzeDownloadInput(
      `https://a/f\nhttps://b/f\nmagnet:?xt=urn:btih:${HASH}\ninvalid`,
    );
    const uriOwners = new Map([['https://a/f', createTask()]]);
    const hashOwners = new Map([
      [HASH, createTask({ id: 'gid-2', infoHash: HASH })],
    ]);

    const candidates = findLinkConflictCandidates(
      lines,
      uriOwners,
      hashOwners,
    );

    expect(candidates.map((item) => item.line.line)).toEqual([0, 2]);
    expect(candidates.map((item) => item.task.id)).toEqual([
      'gid-1',
      'gid-2',
    ]);
  });

  it('检测种子条目与磁力链接冲突', () => {
    const task = createTask({ id: 'gid-bt', infoHash: HASH });
    const hashOwners = new Map([[HASH, task]]);
    const candidates = findTorrentConflictCandidates(
      [createEntry(HASH.toUpperCase())],
      `magnet:?xt=urn:btih:${HASH}`,
      hashOwners,
    );

    expect(candidates.map((item) => item.task.id)).toEqual([
      'gid-bt',
      'gid-bt',
    ]);
    expect(candidates[0].entry?.key).toBe('entry-1');
    expect(candidates[1].magnet).toContain(HASH);
  });

  it('链接冲突保留可用动作标记', () => {
    const task = createTask();
    const urlConflict = toLinkConflict({
      line: analyzeDownloadInput('https://a/f')[0],
      task,
    });
    expect(urlConflict).toMatchObject({
      source: 'links',
      reason: 'duplicate-uri',
      existingTaskId: 'gid-1',
      canViewExisting: true,
      canCreateCopy: true,
      canUseExisting: false,
    });

    const magnetConflict = toLinkConflict({
      line: analyzeDownloadInput(`magnet:?xt=urn:btih:${HASH}`)[0],
      task,
    });
    expect(magnetConflict.canUseExisting).toBe(true);
  });

  it('种子冲突可使用已有文件', () => {
    const conflict = toTorrentConflict({
      name: 'demo.torrent',
      task: createTask({ id: 'gid-bt', isBitTorrent: true }),
    });
    expect(conflict).toMatchObject({
      source: 'torrent',
      reason: 'active-info-hash',
      existingTaskId: 'gid-bt',
      canCreateCopy: true,
      canUseExisting: true,
    });
  });
});

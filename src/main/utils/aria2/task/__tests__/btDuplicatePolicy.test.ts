import {
  acquireBtInfoHashAdmission,
  existingFilesConflict,
  formatDuplicateConflict,
  inspectBtDuplicate,
  TorrentDuplicateConflictError,
  type BtDuplicateCandidate,
} from '../btDuplicatePolicy';
import {
  extractMagnetInfoHash,
  normalizeBtInfoHash,
  parseSelectFileOption,
} from '../btInfoHash';

/** 测试 info hash */
const INFO_HASH = 'a'.repeat(40);
/** 目标目录 */
const SAVE_DIR = 'D:\\downloads';
/** base32 形式的零 hash */
const ZERO_BASE32 = 'A'.repeat(32);
/** 十六进制零 hash */
const ZERO_HEX = '0'.repeat(40);

/**
 * 构建候选任务
 * @param overrides 覆盖字段
 * @returns 候选任务
 */
const candidate = (
  overrides: Partial<BtDuplicateCandidate> = {},
): BtDuplicateCandidate => ({
  gid: 'gid-1',
  infoHash: INFO_HASH,
  name: 'demo',
  status: 'active',
  dir: SAVE_DIR,
  selectedFiles: [1],
  multiFile: true,
  registered: true,
  ...overrides,
});

describe('btInfoHash', () => {
  it('规范化十六进制与 base32 info hash', () => {
    expect(normalizeBtInfoHash(INFO_HASH.toUpperCase())).toBe(INFO_HASH);
    expect(normalizeBtInfoHash(ZERO_BASE32)).toBe(ZERO_HEX);
  });

  it('从磁力链接提取 v1 info hash', () => {
    expect(
      extractMagnetInfoHash(`magnet:?xt=urn:btih:${INFO_HASH}&dn=demo`),
    ).toBe(INFO_HASH);
    expect(
      extractMagnetInfoHash(`magnet:?xt=urn:btmh:1220${INFO_HASH}`),
    ).toBeNull();
  });

  it('解析 select-file 区间', () => {
    expect(parseSelectFileOption('1,3-5')).toEqual([1, 3, 4, 5]);
    expect(parseSelectFileOption('')).toEqual([]);
    expect(parseSelectFileOption('0,2')).toEqual([2]);
  });
});

describe('inspectBtDuplicate', () => {
  it('活动任务产生 active-info-hash 冲突且禁止副本', () => {
    const result = inspectBtDuplicate([candidate()], {
      infoHash: INFO_HASH,
      saveDir: SAVE_DIR,
      selectedFiles: [1],
      duplicatePolicy: 'reuse',
    });
    expect(result).toMatchObject({
      action: 'conflict',
      conflict: {
        reason: 'active-info-hash',
        canCreateCopy: false,
        existingTaskId: 'gid-1',
      },
    });
  });

  it('同目录不同选择产生 selection-mismatch 冲突', () => {
    const result = inspectBtDuplicate(
      [candidate({ status: 'complete', registered: false })],
      {
        infoHash: INFO_HASH,
        saveDir: SAVE_DIR,
        selectedFiles: [2],
        duplicatePolicy: 'reuse',
      },
    );
    expect(result).toMatchObject({
      action: 'conflict',
      conflict: { reason: 'selection-mismatch', canCreateCopy: true },
    });
  });

  it('同目录同选择按 reuse 策略复用', () => {
    const result = inspectBtDuplicate(
      [candidate({ status: 'paused', registered: false })],
      {
        infoHash: INFO_HASH,
        saveDir: SAVE_DIR,
        selectedFiles: [1],
        duplicatePolicy: 'reuse',
      },
    );
    expect(result).toEqual({ action: 'reuse', gid: 'gid-1' });
  });

  it('create-copy 策略允许创建副本', () => {
    const result = inspectBtDuplicate(
      [candidate({ status: 'complete', registered: false })],
      {
        infoHash: INFO_HASH,
        saveDir: SAVE_DIR,
        selectedFiles: [2],
        duplicatePolicy: 'create-copy',
      },
    );
    expect(result).toEqual({ action: 'create' });
  });

  it('use-existing 策略直接复用已有任务', () => {
    const result = inspectBtDuplicate([candidate()], {
      infoHash: INFO_HASH,
      saveDir: SAVE_DIR,
      selectedFiles: [9],
      duplicatePolicy: 'use-existing',
    });
    expect(result).toEqual({ action: 'reuse', gid: 'gid-1' });
  });

  it('排除自身与已移除任务', () => {
    expect(
      inspectBtDuplicate(
        [candidate({ status: 'removed' }), candidate({ gid: 'self' })],
        {
          infoHash: INFO_HASH,
          saveDir: SAVE_DIR,
          selectedFiles: [1],
          duplicatePolicy: 'reuse',
          excludeGid: 'self',
        },
      ),
    ).toEqual({ action: 'create' });
  });
});

describe('TorrentDuplicateConflictError', () => {
  it('输出结构化冲突与可读文案', () => {
    const conflict = existingFilesConflict(INFO_HASH, SAVE_DIR, 'a.bin').conflict;
    expect(conflict).toMatchObject({
      reason: 'existing-files',
      canCreateCopy: true,
      existingTaskName: 'a.bin',
    });
    expect(formatDuplicateConflict(conflict)).toContain('同名文件');
    expect(new TorrentDuplicateConflictError(conflict).code).toBe(
      'TORRENT_DUPLICATE_CONFLICT',
    );
  });
});

describe('acquireBtInfoHashAdmission', () => {
  it('串行化同 hash 准入', async () => {
    const order: string[] = [];
    const first = await acquireBtInfoHashAdmission(INFO_HASH);
    const secondPromise = acquireBtInfoHashAdmission(INFO_HASH).then(
      (release) => {
        order.push('second');
        release();
      },
    );
    order.push('first');
    first();
    await secondPromise;
    expect(order).toEqual(['first', 'second']);
  });
});

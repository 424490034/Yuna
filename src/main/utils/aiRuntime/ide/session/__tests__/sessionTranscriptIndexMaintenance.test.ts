// info 会话转录索引维护单测：多个 FTS 修复信号合并为一次重建，避免重复长时间锁库

import * as os from 'node:os';
import * as path from 'node:path';

import { runTranscriptIndexMaintenance } from '../sessionTranscriptIndexMaintenance';
import type { TranscriptIndexHandle } from '../sessionTranscriptIndexStore';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 构造可观测的索引句柄桩
function createHandle(input: {
  checks: string[];
  searchMode: 'fts' | 'like';
  coverage?: boolean;
  verifyError?: Error;
  rebuildResult?: boolean;
}): {
  handle: TranscriptIndexHandle;
  quickCheck: jest.Mock;
  rebuildFtsSafe: jest.Mock;
  verifyFts: jest.Mock;
  compact: jest.Mock;
} {
  const checks = [...input.checks];
  const quickCheck = jest.fn(() => checks.shift() ?? 'ok');
  const rebuildFtsSafe = jest.fn(() => input.rebuildResult ?? true);
  const verifyFts = jest.fn(() => {
    if (input.verifyError) {
      throw input.verifyError;
    }
  });
  const compact = jest.fn();
  const handle = {
    dbPath: path.join(os.tmpdir(), `session-index-${Date.now()}.db`),
    searchMode: input.searchMode,
    quickCheck,
    rebuildFtsSafe,
    verifyFts,
    compact,
    deleteOrphanMessages: jest.fn(() => 0),
    ftsCoverageMatches: jest.fn(() => input.coverage ?? true),
    setMeta: jest.fn(),
  } as unknown as TranscriptIndexHandle;
  return { handle, quickCheck, rebuildFtsSafe, verifyFts, compact };
}

describe('会话转录索引维护', () => {
  it('完整性异常与显式重建合并为一次 FTS 重建', () => {
    const stub = createHandle({
      checks: ['fts5 inverted index corrupt', 'ok'],
      searchMode: 'fts',
      coverage: false,
    });
    const result = runTranscriptIndexMaintenance(stub.handle, { compact: true, rebuildFts: true });

    expect(stub.rebuildFtsSafe).toHaveBeenCalledTimes(1);
    expect(stub.verifyFts).not.toHaveBeenCalled();
    expect(stub.compact).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ftsRebuilt: true, compacted: true });
  });

  it('覆盖条数不一致只重建一次且跳过完整性校验', () => {
    const stub = createHandle({ checks: ['ok'], searchMode: 'fts', coverage: false });
    const result = runTranscriptIndexMaintenance(stub.handle, { compact: false });

    expect(stub.rebuildFtsSafe).toHaveBeenCalledTimes(1);
    expect(stub.verifyFts).not.toHaveBeenCalled();
    expect(result.ftsRebuilt).toBe(true);
  });

  it('校验异常后重建一次', () => {
    const stub = createHandle({
      checks: ['ok'],
      searchMode: 'fts',
      coverage: true,
      verifyError: new Error('inverted index mismatch'),
    });
    const result = runTranscriptIndexMaintenance(stub.handle, { compact: false });

    expect(stub.verifyFts).toHaveBeenCalledTimes(1);
    expect(stub.rebuildFtsSafe).toHaveBeenCalledTimes(1);
    expect(result.ftsRebuilt).toBe(true);
  });

  it('非 FTS 的完整性失败按损坏上抛', () => {
    const stub = createHandle({ checks: ['database malformed'], searchMode: 'fts' });
    expect(() => runTranscriptIndexMaintenance(stub.handle, { compact: false })).toThrow(
      'session index is corrupt',
    );
    expect(stub.rebuildFtsSafe).not.toHaveBeenCalled();
  });
});

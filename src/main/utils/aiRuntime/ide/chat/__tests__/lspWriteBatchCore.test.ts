// info 内核 LSP 写批聚合测试：同文件去重、立即采集判定、原子取走、上限保护

import {
  clearLspWriteBatch,
  registerLspWrite,
  shouldFlushImmediately,
  takeLspWriteBatch,
  type LspWriteBatchEntry,
} from '../lspWriteBatchCore';

/** 构造条目 */
function makeEntry(absPath: string, content: string): LspWriteBatchEntry {
  return { cwd: 'D:/w', absPath, content, kind: 'edit', sessionKey: 't1' };
}

describe('lspWriteBatchCore', () => {
  afterEach(() => {
    clearLspWriteBatch('t1');
  });

  it('同文件多次登记仅保留最后一次', () => {
    registerLspWrite('t1', makeEntry('a.ts', 'v1'));
    registerLspWrite('t1', makeEntry('a.ts', 'v2'));
    const batch = takeLspWriteBatch('t1');
    expect(batch).toHaveLength(1);
    expect(batch[0].content).toBe('v2');
  });

  it('多文件登记全部保留', () => {
    registerLspWrite('t1', makeEntry('a.ts', 'va'));
    registerLspWrite('t1', makeEntry('b.ts', 'vb'));
    const batch = takeLspWriteBatch('t1');
    expect(batch).toHaveLength(2);
  });

  it('批内仅本文件时立即采集', () => {
    registerLspWrite('t1', makeEntry('a.ts', 'v1'));
    expect(shouldFlushImmediately('t1', 'a.ts')).toBe(true);
  });

  it('批内有多文件时延迟到轮末', () => {
    registerLspWrite('t1', makeEntry('a.ts', 'v1'));
    registerLspWrite('t1', makeEntry('b.ts', 'v1'));
    expect(shouldFlushImmediately('t1', 'a.ts')).toBe(false);
  });

  it('原子取走后清空', () => {
    registerLspWrite('t1', makeEntry('a.ts', 'v1'));
    expect(takeLspWriteBatch('t1')).toHaveLength(1);
    expect(takeLspWriteBatch('t1')).toHaveLength(0);
  });

  it('超过上限丢弃最旧登记', () => {
    for (let i = 0; i < 70; i++) {
      registerLspWrite('t1', makeEntry(`f${i}.ts`, `v${i}`));
    }
    const batch = takeLspWriteBatch('t1');
    expect(batch.length).toBeLessThanOrEqual(64);
    // info 最旧的 f0/f1 被丢弃
    expect(batch.some((e) => e.absPath === 'f0.ts')).toBe(false);
  });

  it('清理线程批状态', () => {
    registerLspWrite('t1', makeEntry('a.ts', 'v1'));
    clearLspWriteBatch('t1');
    expect(takeLspWriteBatch('t1')).toHaveLength(0);
  });
});

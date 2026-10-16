/**
 * ideReadFileCache — 在途去重单测（读取源以 mock 的可结算承诺提供）
 *
 * 覆盖：同指纹并发读取共享同一在途 Promise（读取源仅调用一次）；
 * 已决命中不重复回源；指纹变更触发独立回源且旧 Promise 迟到结算不污染新条目；
 * 迟到失败不误删新条目；失败即删条目使下次调用自动重试。
 */

jest.mock('../../../core/textEncoding', () => ({
  __esModule: true,
  readTextFileWithMetadata: jest.fn(),
}));

import { readTextFileWithMetadata } from '../../../core/textEncoding';
import type { TextFileMetadata } from '../../../core/textEncoding';
import { readFileTextWithFingerprintCache } from '../ideReadFileCache';

const mockedRead = readTextFileWithMetadata as jest.MockedFunction<typeof readTextFileWithMetadata>;

/** 可外部结算的读取承诺（模拟异步读取完成前的时间窗） */
function deferredMetadata(): {
  promise: Promise<TextFileMetadata>;
  resolve: (value: TextFileMetadata) => void;
  reject: (reason: Error) => void;
} {
  let resolve!: (value: TextFileMetadata) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<TextFileMetadata>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 构造读取源的结果元数据 */
function metadataOf(text: string): TextFileMetadata {
  return { text, encoding: 'utf8', hadBom: false, lineEndings: 'LF' };
}

describe('readFileTextWithFingerprintCache — 在途去重', () => {
  beforeEach(() => {
    mockedRead.mockReset();
  });

  it('同指纹并发读取共享同一在途 Promise：读取源仅调用一次', async () => {
    const pending = deferredMetadata();
    mockedRead.mockReturnValueOnce(pending.promise);
    const stat = { mtimeMs: 1000, size: 12 };
    const first = readFileTextWithFingerprintCache('C:/inflight/a.ts', stat);
    const second = readFileTextWithFingerprintCache('C:/inflight/a.ts', stat);
    expect(mockedRead).toHaveBeenCalledTimes(1);
    pending.resolve(metadataOf('shared'));
    expect((await first).text).toBe('shared');
    expect((await second).text).toBe('shared');
  });

  it('已决命中不重复回源', async () => {
    mockedRead.mockResolvedValueOnce(metadataOf('cached'));
    const stat = { mtimeMs: 2000, size: 6 };
    await readFileTextWithFingerprintCache('C:/inflight/b.ts', stat);
    const again = await readFileTextWithFingerprintCache('C:/inflight/b.ts', stat);
    expect(again.text).toBe('cached');
    expect(mockedRead).toHaveBeenCalledTimes(1);
  });

  it('指纹变更触发独立回源：旧 Promise 迟到结算不污染新条目', async () => {
    const firstPending = deferredMetadata();
    mockedRead.mockReturnValueOnce(firstPending.promise);
    const oldStat = { mtimeMs: 3000, size: 3 };
    const first = readFileTextWithFingerprintCache('C:/inflight/c.ts', oldStat);
    // info 文件被外部修改：新指纹读取独立回源（不共享旧在途读）
    const secondPending = deferredMetadata();
    mockedRead.mockReturnValueOnce(secondPending.promise);
    const newStat = { mtimeMs: 4000, size: 5 };
    const second = readFileTextWithFingerprintCache('C:/inflight/c.ts', newStat);
    expect(mockedRead).toHaveBeenCalledTimes(2);
    secondPending.resolve(metadataOf('newer'));
    expect((await second).text).toBe('newer');
    // info 旧在途读迟到结算：各自拿到各自快照，缓存条目保持新版本
    firstPending.resolve(metadataOf('older'));
    expect((await first).text).toBe('older');
    const again = await readFileTextWithFingerprintCache('C:/inflight/c.ts', newStat);
    expect(again.text).toBe('newer');
    expect(mockedRead).toHaveBeenCalledTimes(2);
  });

  it('迟到失败不误删新条目（失败删条目带自校验）', async () => {
    const firstPending = deferredMetadata();
    mockedRead.mockReturnValueOnce(firstPending.promise);
    const oldStat = { mtimeMs: 5000, size: 3 };
    const first = readFileTextWithFingerprintCache('C:/inflight/d.ts', oldStat);
    const secondPending = deferredMetadata();
    mockedRead.mockReturnValueOnce(secondPending.promise);
    const newStat = { mtimeMs: 6000, size: 5 };
    const second = readFileTextWithFingerprintCache('C:/inflight/d.ts', newStat);
    secondPending.resolve(metadataOf('fresh'));
    await second;
    firstPending.reject(new Error('late failure'));
    await expect(first).rejects.toThrow('late failure');
    // info 新条目仍在：按新指纹命中缓存，不新增回源
    const again = await readFileTextWithFingerprintCache('C:/inflight/d.ts', newStat);
    expect(again.text).toBe('fresh');
    expect(mockedRead).toHaveBeenCalledTimes(2);
  });

  it('失败即删条目：下一次同指纹读取自动重试回源', async () => {
    mockedRead.mockRejectedValueOnce(new Error('boom'));
    const stat = { mtimeMs: 7000, size: 2 };
    await expect(readFileTextWithFingerprintCache('C:/inflight/e.ts', stat)).rejects.toThrow(
      'boom',
    );
    mockedRead.mockResolvedValueOnce(metadataOf('ok'));
    const retry = await readFileTextWithFingerprintCache('C:/inflight/e.ts', stat);
    expect(retry.text).toBe('ok');
    expect(mockedRead).toHaveBeenCalledTimes(2);
  });
});

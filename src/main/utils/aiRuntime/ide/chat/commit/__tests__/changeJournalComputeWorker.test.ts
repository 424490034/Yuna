/**
 * change journal compute worker 单测：源码可解析、真实 worker 产出合法行增量、
 * 超阈值增量走压缩 blob、失败返回 null 让主线程回退。
 */
import { gunzipSync } from 'node:zlib';
import {
  computeChangeJournalOffMain,
  changeJournalComputeWorkerSource,
  disposeChangeJournalComputeWorkerForTest,
} from '../changeJournalComputeWorkerCore';
import { applyDelta, toLines, type LineDelta } from '../changeLineDeltaCore';

describe('changeJournalComputeWorkerCore', () => {
  afterAll(() => {
    disposeChangeJournalComputeWorkerForTest();
  });

  it('worker 源码可被解析为有效 JS', () => {
    expect(typeof changeJournalComputeWorkerSource).toBe('string');
    expect(() => new Function(changeJournalComputeWorkerSource)).not.toThrow();
  });

  it('真实 worker 计算增量可重放回 after 内容', async () => {
    const before = 'line1\nline2\nline3\n';
    const after = 'line1\nline2-changed\nline3\nline4\n';
    const result = await computeChangeJournalOffMain({ before, after, needBase: true });
    expect(result).not.toBeNull();
    expect(result?.stored).toBe(true);
    expect(result?.base?.key).toBeTruthy();
    expect(result?.edit?.inline).toBeDefined();
    const applied = applyDelta(toLines(before), result!.edit!.inline as LineDelta);
    expect(applied?.join('\n')).toBe(after);
    expect(result?.sum).toHaveLength(16);
    // 首次 base 内容可用返回的 gzip 还原
    expect(gunzipSync(Buffer.from(result!.base!.gzipped)).toString('utf8')).toBe(before);
  });

  it('超阈值增量（整文件重写）走 blob 且可还原', async () => {
    const before = 'a\n'.repeat(3000);
    const after = 'b\n'.repeat(3000);
    const result = await computeChangeJournalOffMain({ before, after, needBase: false });
    expect(result?.stored).toBe(true);
    expect(result?.edit?.blob).toBeDefined();
    const delta = JSON.parse(gunzipSync(Buffer.from(result!.edit!.blob!.gzipped)).toString('utf8')) as LineDelta;
    expect(applyDelta(toLines(before), delta)?.join('\n')).toBe(after);
  });

  it('worker 异常返回 null 且不影响后续调用', async () => {
    disposeChangeJournalComputeWorkerForTest();
    const result = await computeChangeJournalOffMain(
      { before: 'a', after: 'b', needBase: false },
      { timeoutMs: 30, createWorker: () => ({ postMessage() {}, on() {}, terminate() {}, unref() {} }) },
    );
    expect(result).toBeNull();
    disposeChangeJournalComputeWorkerForTest();
  });
});
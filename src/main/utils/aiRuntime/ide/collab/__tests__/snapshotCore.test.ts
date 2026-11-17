/**
 * 快照分块、摘要校验与重试测试。
 */
import type { CollabEntry, CollabSnapshotChunk } from '../types';
import { estimateJsonBytes } from '../queueCore';
import {
  SnapshotReceiver,
  assembleSnapshotChunks,
  buildSnapshotChunks,
  entriesDigest,
  snapshotDigest,
  verifySnapshotChunk,
} from '../snapshotCore';

/** 生成测试条目 */
function makeEntries(count: number): CollabEntry[] {
  return Array.from({ length: count }, (_, index) => ({ id: `e${index}`, kind: 'message', index }));
}

describe('collab snapshot', () => {
  it('splits entries into chunks and verifies digests', () => {
    const entries = makeEntries(250);
    const chunks = buildSnapshotChunks(entries, 100);
    expect(chunks).toHaveLength(3);
    expect(chunks[2]?.final).toBe(true);
    expect(chunks.every(verifySnapshotChunk)).toBe(true);
    expect(snapshotDigest(entries)).toBe(entriesDigest(entries));
  });

  it('accepts out-of-order chunks and completes', () => {
    const entries = makeEntries(25);
    const chunks = buildSnapshotChunks(entries, 10);
    const receiver = new SnapshotReceiver({ expectedDigest: snapshotDigest(entries) });
    receiver.accept(chunks[2] as CollabSnapshotChunk);
    receiver.accept(chunks[0] as CollabSnapshotChunk);
    const result = receiver.accept(chunks[1] as CollabSnapshotChunk);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.complete).toBe(true);
      expect(result.entries).toEqual(entries);
    }
  });

  it('rejects mismatched chunk and accepts the retry', () => {
    const entries = makeEntries(5);
    const [chunk] = buildSnapshotChunks(entries, 5);
    if (!chunk) {
      throw new Error('missing chunk');
    }
    const broken = { ...chunk, digest: 'b'.repeat(64) };
    const receiver = new SnapshotReceiver();
    const rejected = receiver.accept(broken);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.retryIndex).toBe(0);
    }
    const retried = receiver.accept(chunk);
    expect(retried.ok).toBe(true);
  });

  it('rejects overall digest mismatch', () => {
    const entries = makeEntries(3);
    const chunks = buildSnapshotChunks(entries, 2);
    const receiver = new SnapshotReceiver({ expectedDigest: 'c'.repeat(64) });
    receiver.accept(chunks[0] as CollabSnapshotChunk);
    const result = receiver.accept(chunks[1] as CollabSnapshotChunk);
    expect(result.ok).toBe(false);
  });

  it('assembles chunks and rejects incomplete trains', () => {
    const entries = makeEntries(6);
    const chunks = buildSnapshotChunks(entries, 4);
    const assembled = assembleSnapshotChunks(chunks, snapshotDigest(entries));
    expect(assembled.ok).toBe(true);
    const incomplete = assembleSnapshotChunks(chunks.slice(0, 1));
    expect(incomplete.ok).toBe(false);
  });

  it('按字节预算切块，单块条目数未超限也不得超过帧预算', () => {
    const entries = Array.from({ length: 6 }, (_, index) => ({
      id: `e${index}`,
      kind: 'message',
      content: 'x'.repeat(400),
    }));
    const budget = 1200;
    const chunks = buildSnapshotChunks(entries, 100, budget);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(estimateJsonBytes(chunk)).toBeLessThanOrEqual(budget);
      expect(verifySnapshotChunk(chunk)).toBe(true);
    }
    const assembled = assembleSnapshotChunks(chunks, snapshotDigest(entries));
    expect(assembled.ok).toBe(true);
    if (assembled.ok) {
      expect(assembled.value).toEqual(entries);
    }
  });

  it('单条超预算条目独立成块且不丢失', () => {
    const entries = [
      { id: 'small', content: 'ok' },
      { id: 'huge', content: 'y'.repeat(2000) },
      { id: 'tail', content: 'ok' },
    ];
    const chunks = buildSnapshotChunks(entries, 100, 1024);
    expect(chunks.length).toBe(3);
    expect(chunks.map((chunk) => chunk.entries.length)).toEqual([1, 1, 1]);
    expect(assembleSnapshotChunks(chunks, snapshotDigest(entries)).ok).toBe(true);
  });
});

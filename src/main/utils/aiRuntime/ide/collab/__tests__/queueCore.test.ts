/**
 * guest 队列预算与溢出丢弃策略测试。
 */
import { COLLAB_PROTOCOL_VERSION, type CollabFrame } from '../types';
import { CollabFrameQueue } from '../queueCore';

/** 构造测试操作帧 */
function opFrame(seq: number): CollabFrame {
  return {
    v: COLLAB_PROTOCOL_VERSION,
    sessionId: 's',
    seq,
    t: 'op',
    op: { seq, kind: 'entry-append', entryId: `e${seq}`, entry: { id: `e${seq}` } },
  };
}

/** 构造测试快照帧 */
function snapshotFrame(seq: number): CollabFrame {
  return {
    v: COLLAB_PROTOCOL_VERSION,
    sessionId: 's',
    seq,
    t: 'snapshot-chunk',
    chunkIndex: 0,
    chunkCount: 1,
    entries: [],
    digest: 'a'.repeat(64),
    final: true,
  };
}

describe('collab queue budget', () => {
  it('drops the oldest incremental frame when frames exceed budget', () => {
    const queue = new CollabFrameQueue({ maxFrames: 2, maxBytes: 1024 });
    expect(queue.push({ frame: opFrame(1), bytes: 10, kind: 'op' }).accepted).toBe(true);
    expect(queue.push({ frame: opFrame(2), bytes: 10, kind: 'op' }).accepted).toBe(true);
    const result = queue.push({ frame: opFrame(3), bytes: 10, kind: 'op' });
    expect(result.accepted).toBe(true);
    expect(result.droppedSeqs).toEqual([1]);
    expect(queue.drain().map((item) => item.frame.seq)).toEqual([2, 3]);
  });

  it('keeps snapshot frames until no incremental frame can be dropped', () => {
    const queue = new CollabFrameQueue({ maxFrames: 2, maxBytes: 1024 });
    queue.push({ frame: snapshotFrame(1), bytes: 10, kind: 'snapshot' });
    queue.push({ frame: opFrame(2), bytes: 10, kind: 'op' });
    const result = queue.push({ frame: opFrame(3), bytes: 10, kind: 'op' });
    expect(result.droppedSeqs).toEqual([2]);
    expect(queue.drain().map((item) => item.frame.t)).toEqual(['snapshot-chunk', 'op']);
  });

  it('rejects a single oversized frame', () => {
    const queue = new CollabFrameQueue({ maxFrames: 4, maxBytes: 100 });
    const result = queue.push({ frame: opFrame(1), bytes: 101, kind: 'op' });
    expect(result.accepted).toBe(false);
    expect(queue.size).toBe(0);
  });

  it('drops bytes-heavy frames too', () => {
    const queue = new CollabFrameQueue({ maxFrames: 10, maxBytes: 100 });
    queue.push({ frame: opFrame(1), bytes: 60, kind: 'op' });
    const result = queue.push({ frame: opFrame(2), bytes: 60, kind: 'op' });
    expect(result.droppedSeqs).toEqual([1]);
  });
});

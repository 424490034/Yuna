/**
 * @jest-environment node
 */
/**
 * cordisAssistantStreamFrames 单元测试：官方密集帧 revision 连续性、start/chunk/end 生命周期。
 */
import { CordisAssistantStreamFrames } from '../cordisAssistantStreamFrames';

/** 读取帧对象为宽松记录便于断言字段 */
type FrameRecord = Record<string, unknown>;

/** 把官方联合帧转为记录视图（测试断言用） */
function asRecord(frame: unknown): FrameRecord {
  return frame as unknown as FrameRecord;
}

describe('CordisAssistantStreamFrames', () => {
  it('首次文本增量自动补 start 帧并产出首块 chunk，revision 连续', () => {
    const tracker = new CordisAssistantStreamFrames();
    const frames = tracker.pushTextDelta({
      threadId: 'thread-a',
      text: '你好',
      turn: 2,
      step: 1,
      now: 1700000000000,
    });
    expect(frames.map((frame) => asRecord(frame).type)).toEqual(['start', 'chunk']);
    expect(asRecord(frames[0])).toMatchObject({
      type: 'start',
      attemptId: 'thread-a:1',
      revision: 1,
      turn: 2,
      step: 1,
    });
    expect(asRecord(frames[1])).toMatchObject({
      type: 'chunk',
      attemptId: 'thread-a:1',
      revision: 2,
      index: 0,
      time: 1700000000000,
      chunk: { type: 'text-delta', index: 0, text: '你好' },
    });
  });

  it('后续文本增量仅追加 chunk，帧与块序号自增', () => {
    const tracker = new CordisAssistantStreamFrames();
    tracker.pushTextDelta({ threadId: 'thread-b', text: 'a', turn: 1, step: 1, now: 10 });
    const frames = tracker.pushTextDelta({
      threadId: 'thread-b',
      text: 'b',
      turn: 1,
      step: 1,
      blockIndex: 3,
      now: 11,
    });
    expect(frames).toHaveLength(1);
    expect(asRecord(frames[0])).toMatchObject({
      type: 'chunk',
      attemptId: 'thread-b:1',
      revision: 3,
      index: 1,
      time: 11,
      chunk: { type: 'text-delta', index: 3, text: 'b' },
    });
  });

  it('end 帧接收默认 abandoned 结果并重置活跃尝试，重复 end 返回空', () => {
    const tracker = new CordisAssistantStreamFrames();
    tracker.pushTextDelta({ threadId: 'thread-c', text: 'x', turn: 1, step: 2, now: 1 });
    tracker.pushTextDelta({ threadId: 'thread-c', text: 'y', turn: 1, step: 2, now: 2 });
    const endFrames = tracker.endAttempt('thread-c', { kind: 'abandoned' });
    expect(endFrames).toHaveLength(1);
    expect(asRecord(endFrames[0])).toMatchObject({
      type: 'end',
      attemptId: 'thread-c:1',
      revision: 4,
      index: 2,
      outcome: { kind: 'abandoned' },
    });
    expect(tracker.endAttempt('thread-c', { kind: 'abandoned' })).toEqual([]);
  });

  it('新尝试复用线程修订号并递增 attemptId', () => {
    const tracker = new CordisAssistantStreamFrames();
    tracker.pushTextDelta({ threadId: 'thread-d', text: 'x', turn: 1, step: 1, now: 1 });
    tracker.endAttempt('thread-d', { kind: 'committed', eventType: 'assistant/message', seq: 7 });
    const frames = tracker.pushTextDelta({ threadId: 'thread-d', text: 'y', turn: 2, step: 1, now: 2 });
    expect(frames.map((frame) => asRecord(frame).type)).toEqual(['start', 'chunk']);
    expect(asRecord(frames[0])).toMatchObject({
      type: 'start',
      attemptId: 'thread-d:2',
      revision: 4,
      turn: 2,
      step: 1,
    });
    expect(asRecord(frames[1])).toMatchObject({
      type: 'chunk',
      attemptId: 'thread-d:2',
      revision: 5,
      index: 0,
    });
  });

  it('空文本不产出帧，dispose/clear 清理状态', () => {
    const tracker = new CordisAssistantStreamFrames();
    expect(tracker.pushTextDelta({ threadId: 'thread-e', text: '', turn: 1, step: 1 })).toEqual([]);
    expect(tracker.endAttempt('thread-e', { kind: 'abandoned' })).toEqual([]);
    tracker.pushTextDelta({ threadId: 'thread-e', text: 'x', turn: 1, step: 1, now: 1 });
    tracker.dispose('thread-e');
    const restarted = tracker.pushTextDelta({ threadId: 'thread-e', text: 'z', turn: 1, step: 1, now: 2 });
    expect(asRecord(restarted[0])).toMatchObject({ attemptId: 'thread-e:1', revision: 1 });
    tracker.clear();
    const cleared = tracker.pushTextDelta({ threadId: 'thread-e', text: 'z', turn: 1, step: 1, now: 3 });
    expect(asRecord(cleared[0])).toMatchObject({ attemptId: 'thread-e:1', revision: 1 });
  });
});

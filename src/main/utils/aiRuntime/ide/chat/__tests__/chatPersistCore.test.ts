import {
  computeThreadMessageSignature,
  createDebouncedPersist,
  diffThreadMessageChanges,
} from '../chatPersistCore';

describe('createDebouncedPersist', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('coalesces rapid pushes into a single persist with the latest value', () => {
    const writes: number[] = [];
    const p = createDebouncedPersist<number>((v) => writes.push(v), 100);
    p.push(1);
    p.push(2);
    p.push(3);
    jest.advanceTimersByTime(50);
    expect(writes).toEqual([]);
    jest.advanceTimersByTime(50);
    // info 仅最后一次 push 的值落盘（合并写）
    expect(writes).toEqual([3]);
  });

  it('schedules a new window for a push arriving after a persisted write', () => {
    const writes: number[] = [];
    const p = createDebouncedPersist<number>((v) => writes.push(v), 100);
    p.push(1);
    jest.advanceTimersByTime(100);
    expect(writes).toEqual([1]);
    p.push(2);
    jest.advanceTimersByTime(100);
    expect(writes).toEqual([1, 2]);
  });

  it('flush persists pending value synchronously and clears the timer', () => {
    const writes: number[] = [];
    const p = createDebouncedPersist<number>((v) => writes.push(v), 100);
    p.push(7);
    p.flush();
    expect(writes).toEqual([7]);
    expect(p.hasPending()).toBe(false);
    // info flush 后原 timer 不再触发重复写
    jest.advanceTimersByTime(300);
    expect(writes).toEqual([7]);
  });

  it('flush without pending value does not call persist', () => {
    const writes: number[] = [];
    const p = createDebouncedPersist<number>((v) => writes.push(v), 100);
    p.flush();
    expect(writes).toEqual([]);
  });

  it('cancel drops the pending value without persisting', () => {
    const writes: number[] = [];
    const p = createDebouncedPersist<number>((v) => writes.push(v), 100);
    p.push(9);
    p.cancel();
    expect(p.hasPending()).toBe(false);
    jest.advanceTimersByTime(300);
    expect(writes).toEqual([]);
  });

  it('hasPending reflects pending state across the window', () => {
    const p = createDebouncedPersist<number>(() => undefined, 100);
    expect(p.hasPending()).toBe(false);
    p.push(1);
    expect(p.hasPending()).toBe(true);
    jest.advanceTimersByTime(100);
    expect(p.hasPending()).toBe(false);
  });
});

/** 消息签名（长度 + 末条 id）：关键落盘判定基础 */
describe('computeThreadMessageSignature', () => {
  it('空消息与 undefined 同签名（首条消息追加必然变更）', () => {
    expect(computeThreadMessageSignature(undefined)).toBe('0:');
    expect(computeThreadMessageSignature([])).toBe('0:');
  });

  it('末条 id 驱动签名：追加与截断均改变签名', () => {
    expect(computeThreadMessageSignature([{ id: 'm1' }, { id: 'm2' }])).toBe('2:m2');
    expect(computeThreadMessageSignature([{ id: 'm1' }])).toBe('1:m1');
  });
});

/** 消息变更差分：关键落盘判定核心（变更才立即冲刷防抖窗口） */
describe('diffThreadMessageChanges', () => {
  it('快照与缓存签名一致（含 undefined 消息归一化）返回空差分且不动缓存', () => {
    const prev = new Map([['t1', '0:']]);
    const diff = diffThreadMessageChanges({ t1: undefined }, prev);
    expect(diff.changedThreadIds).toEqual([]);
    expect(diff.removedThreadIds).toEqual([]);
    expect(diff.nextSignatures.get('t1')).toBe('0:');
  });

  it('追加消息（长度+末条变化）判为变更', () => {
    const diff = diffThreadMessageChanges(
      { t1: [{ id: 'm1' }, { id: 'm2' }] },
      new Map([['t1', '1:m1']]),
    );
    expect(diff.changedThreadIds).toEqual(['t1']);
    expect(diff.nextSignatures.get('t1')).toBe('2:m2');
  });

  it('签名未变（流式非消息写入）判为无变更', () => {
    const diff = diffThreadMessageChanges(
      { t1: [{ id: 'm1' }, { id: 'm2' }] },
      new Map([['t1', '2:m2']]),
    );
    expect(diff.changedThreadIds).toEqual([]);
  });

  it('线程删除判为移除并从缓存清除', () => {
    const diff = diffThreadMessageChanges({}, new Map([['t1', '1:m1']]));
    expect(diff.removedThreadIds).toEqual(['t1']);
    expect(diff.nextSignatures.has('t1')).toBe(false);
  });

  it('新线程与 undefined 消息同按签名判定', () => {
    const diff = diffThreadMessageChanges({ t1: undefined, t2: [{ id: 'm1' }] }, new Map());
    expect(diff.changedThreadIds).toEqual(['t1', 't2']);
    expect(diff.nextSignatures.get('t1')).toBe('0:');
  });
});

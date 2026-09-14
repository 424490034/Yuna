import { createDebouncedPersist } from '../chatPersistCore';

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

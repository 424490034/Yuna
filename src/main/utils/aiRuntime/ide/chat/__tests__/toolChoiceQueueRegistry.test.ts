// info toolChoiceQueueRegistry 单测：按线程复用、重置与生产者入队

import {
  getToolChoiceQueue,
  pushThreadToolChoice,
  resetToolChoiceQueue,
} from '../toolChoiceQueueRegistry';

describe('toolChoiceQueueRegistry', () => {
  afterEach(() => {
    resetToolChoiceQueue('t1');
    resetToolChoiceQueue('t2');
  });

  it('同一线程返回同一队列实例', () => {
    expect(getToolChoiceQueue('t1')).toBe(getToolChoiceQueue('t1'));
    expect(getToolChoiceQueue('t1')).not.toBe(getToolChoiceQueue('t2'));
  });

  it('生产者入队后按序消费', () => {
    const queue = getToolChoiceQueue('t1');
    pushThreadToolChoice('t1', 'required', 'stop');
    pushThreadToolChoice('t1', { type: 'tool', toolName: 'yield' }, 'yield');
    expect(queue.nextToolChoice()).toBe('required');
    queue.resolve();
    expect(queue.nextToolChoice()).toEqual({ type: 'tool', toolName: 'yield' });
    queue.resolve();
    expect(queue.nextToolChoice()).toBeUndefined();
  });

  it('重置后队列清空并移除', () => {
    pushThreadToolChoice('t1', 'required', 'stop');
    resetToolChoiceQueue('t1');
    const fresh = getToolChoiceQueue('t1');
    expect(fresh.nextToolChoice()).toBeUndefined();
  });
});

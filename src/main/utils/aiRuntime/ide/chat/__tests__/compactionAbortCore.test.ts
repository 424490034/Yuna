/** 原生压缩取消错误识别与折叠取消守卫 */
import {
  CompactionAbortError,
  isCompactionAbort,
  throwIfCompactionAborted,
} from '../compactionAbortCore';

describe('原生压缩取消语义', () => {
  it('识别专用取消错误', () => {
    expect(isCompactionAbort(new CompactionAbortError())).toBe(true);
  });

  it('普通错误不视为取消', () => {
    expect(isCompactionAbort(new Error('network'))).toBe(false);
  });
});

describe('throwIfCompactionAborted', () => {
  it('未提供信号或未取消时不抛错', () => {
    expect(() => throwIfCompactionAborted()).not.toThrow();
    expect(() => throwIfCompactionAborted(new AbortController().signal)).not.toThrow();
  });

  it('信号携带压缩取消错误时原样抛出', () => {
    const controller = new AbortController();
    const error = new CompactionAbortError();
    controller.abort(error);
    expect(() => throwIfCompactionAborted(controller.signal)).toThrow(error);
  });

  it('信号携带普通取消原因时归一为压缩取消错误', () => {
    const controller = new AbortController();
    controller.abort(new Error('user canceled'));
    expect(() => throwIfCompactionAborted(controller.signal)).toThrow(CompactionAbortError);
  });
});

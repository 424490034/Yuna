/**
 * 模型目录监听器测试：事件合并、停止后不再回调、监听失败静默退化。
 */
// 文件系统句柄替身的最小形状
interface FakeWatcher {
  on: (event: string, listener: () => void) => void;
  close: () => void;
  unref: () => void;
}

import { LocalLlmModelWatcher, type LocalLlmWatchImpl } from '../LocalLlmModelWatcher';

describe('LocalLlmModelWatcher', () => {
  it('合并短时间内的多次文件事件并只触发一次回调', () => {
    jest.useFakeTimers();
    try {
      let emit: () => void = () => undefined;
      const watcher: FakeWatcher = {
        on: jest.fn(),
        close: jest.fn(),
        unref: jest.fn(),
      };
      const watchImpl: LocalLlmWatchImpl = (_dir, _options, listener) => {
        emit = listener;
        return watcher as unknown as ReturnType<LocalLlmWatchImpl>;
      };
      const onChange = jest.fn();
      const modelWatcher = new LocalLlmModelWatcher({
        dir: 'C:\\models',
        onChange,
        debounceMs: 100,
        watchImpl,
      });

      expect(modelWatcher.start()).toBe(true);
      emit();
      emit();
      emit();
      jest.advanceTimersByTime(99);
      expect(onChange).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(onChange).toHaveBeenCalledTimes(1);

      modelWatcher.stop();
      emit();
      jest.advanceTimersByTime(100);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(watcher.close).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('目录不可监听时启动失败但不抛出', () => {
    const watchImpl: LocalLlmWatchImpl = () => {
      throw new Error('ENOENT');
    };
    const modelWatcher = new LocalLlmModelWatcher({
      dir: 'C:\\missing',
      onChange: jest.fn(),
      watchImpl,
    });
    expect(modelWatcher.start()).toBe(false);
    expect(() => modelWatcher.stop()).not.toThrow();
  });
});

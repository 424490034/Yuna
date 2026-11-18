/**
 * @jest-environment node
 */
import {
  createDefaultSettings,
  mergeSettings,
  type ServerSettings,
} from '../core/settings';
import { TrackerSyncScheduler } from '../core/tracker';

/**
 * 清空微任务队列
 */
const flush = async (): Promise<void> => {
  for (let index = 0; index < 10; index += 1) {
    await Promise.resolve();
  }
};

describe('tracker sync scheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('启动后立即同步并按小时周期执行', async () => {
    let settings: ServerSettings = mergeSettings(createDefaultSettings(), {
      sourceUrl: 'https://example.com/trackers.txt',
      autoSyncHours: 12,
    });
    const sync = jest.fn(async () => undefined);
    const scheduler = new TrackerSyncScheduler({
      service: { sync },
      getSettings: async () => settings,
    });

    await scheduler.start();
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith({
      sourceUrl: 'https://example.com/trackers.txt',
    });

    jest.advanceTimersByTime(12 * 3600 * 1000);
    await flush();
    expect(sync).toHaveBeenCalledTimes(2);

    settings = mergeSettings(settings, { autoSyncHours: 0 });
    scheduler.applySettings(settings);
    jest.advanceTimersByTime(24 * 3600 * 1000);
    await flush();
    expect(sync).toHaveBeenCalledTimes(2);

    scheduler.stop();
    settings = mergeSettings(settings, { autoSyncHours: 12 });
    scheduler.applySettings(settings);
    jest.advanceTimersByTime(12 * 3600 * 1000);
    await flush();
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('未配置源地址或间隔为 0 时不调度', async () => {
    const sync = jest.fn(async () => undefined);
    const scheduler = new TrackerSyncScheduler({
      service: { sync },
      getSettings: async () => createDefaultSettings(),
    });
    await scheduler.start();
    await flush();
    jest.advanceTimersByTime(48 * 3600 * 1000);
    await flush();
    expect(sync).not.toHaveBeenCalled();
    scheduler.stop();
  });

  it('同步失败时回调且不影响后续调度', async () => {
    const settings = mergeSettings(createDefaultSettings(), {
      sourceUrl: 'https://example.com/trackers.txt',
      autoSyncHours: 1,
    });
    const error = new Error('boom');
    const sync = jest.fn(async () => {
      throw error;
    });
    const onError = jest.fn();
    const scheduler = new TrackerSyncScheduler({
      service: { sync },
      getSettings: async () => settings,
      onError,
    });
    await scheduler.start();
    await flush();
    expect(onError).toHaveBeenCalledWith(error);
    jest.advanceTimersByTime(3600 * 1000);
    await flush();
    expect(sync).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });
});

// info 主进程等待窗口读取测试：从设置存储读取根域 wait.windowMs 并归一

/** 设置存储读取替身 */
const mockGet = jest.fn();

// info 用替身替换进程级设置存储，避免测试触碰真实 electron-store
jest.mock('../../chat/ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: () => ({ get: mockGet }),
}));

import { readWaitWindowMs } from '../waitSettings';

/** 构造存储快照返回值 */
function storedWith(windowMs: unknown): Record<string, unknown> {
  return { wait: { windowMs } };
}

describe('readWaitWindowMs', () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  it('读取已持久化的等待窗口', () => {
    mockGet.mockReturnValue(storedWith(120_000));
    expect(readWaitWindowMs()).toBe(120_000);
  });

  it('未持久化或非法值回落 0', () => {
    mockGet.mockReturnValue(undefined);
    expect(readWaitWindowMs()).toBe(0);
    mockGet.mockReturnValue(storedWith(-10));
    expect(readWaitWindowMs()).toBe(0);
  });

  it('存储抛错时回落 0，不阻断等待链路', () => {
    mockGet.mockImplementation(() => {
      throw new Error('store unavailable');
    });
    expect(readWaitWindowMs()).toBe(0);
  });
});

/**
 * serviceNotification 单测 — 常驻服务完成通知的落库接线。
 *
 * 覆盖：来源线程已删除时丢弃；来源线程存在时投递；投递失败时如实回报；
 * 投递内容含服务名与退出状态。
 */

import { handleServiceCompletion } from '../serviceNotification';
import type { DaemonCompletionNotification } from '../protocolTypes';

const enqueueMock = jest.fn(async (_entry: unknown) => true);
const knownMock = jest.fn((_threadId: string) => true);

jest.mock('../../../chat/ideAsyncJobs', () => ({
  enqueueServiceCompletion: (entry: unknown) => enqueueMock(entry),
  isIdeThreadKnown: (threadId: string) => knownMock(threadId),
}));

/** 构造完成事件 */
function notification(
  owner = 'thread-1',
  patch: Partial<DaemonCompletionNotification['daemon']> = {},
): DaemonCompletionNotification {
  return {
    event: 'daemon-completed',
    completionId: 'cmp-1',
    owner,
    daemon: {
      name: 'dev-server',
      id: 'inst-1',
      state: 'exited',
      createdAt: 1,
      startedAt: 2,
      restartCount: 0,
      outputBytes: 0,
      persist: false,
      detached: false,
      ...patch,
    },
  };
}

describe('handleServiceCompletion', () => {
  beforeEach(() => {
    enqueueMock.mockClear();
    enqueueMock.mockImplementation(async () => true);
    knownMock.mockClear();
    knownMock.mockImplementation(() => true);
  });

  it('来源线程已删除时丢弃（不投递）', async () => {
    knownMock.mockImplementation(() => false);
    const outcome = await handleServiceCompletion(notification());
    expect(outcome).toEqual({ delivered: false, reason: 'thread-missing' });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('来源线程存在时投递', async () => {
    const outcome = await handleServiceCompletion(notification());
    expect(outcome).toEqual({ delivered: true });
    expect(enqueueMock).toHaveBeenCalledTimes(1);
  });

  it('投递内容含服务名与退出码', async () => {
    await handleServiceCompletion(notification('thread-1', { exitCode: 3 }));
    const entry = enqueueMock.mock.calls[0]?.[0] as { result: string; threadId: string };    expect(entry.result).toContain('dev-server');
    expect(entry.result).toContain('3');
    expect(entry.threadId).toBe('thread-1');
  });

  it('投递失败时如实回报', async () => {
    enqueueMock.mockImplementation(async () => false);
    const outcome = await handleServiceCompletion(notification());
    expect(outcome).toEqual({ delivered: false, reason: 'enqueue-failed' });
  });
});

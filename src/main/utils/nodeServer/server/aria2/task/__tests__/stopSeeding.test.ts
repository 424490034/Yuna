import { stopSeedingCore } from '../stopSeeding';
import { Aria2Application } from '../../../../../aria2/Aria2Application';

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
      forcePauseTask: jest.fn(),
    },
  },
}));

/** 引擎客户端假实现 */
const engine = Aria2Application.engineClient as unknown as {
  fetchTaskItem: jest.Mock;
  forcePauseTask: jest.Mock;
};

describe('stopSeedingCore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('活动任务执行强制暂停', async () => {
    engine.fetchTaskItem.mockResolvedValueOnce({ status: 'active' });
    const result = await stopSeedingCore({ gid: 'gid-1' });
    expect(result).toEqual({ gid: 'gid-1', stopped: true });
    expect(engine.forcePauseTask).toHaveBeenCalledWith({ gid: 'gid-1' });
  });

  it('等待中的 BT 任务执行强制暂停', async () => {
    engine.fetchTaskItem.mockResolvedValueOnce({
      status: 'waiting',
      infoHash: 'abcdef',
    });
    const result = await stopSeedingCore({ gid: 'gid-waiting' });
    expect(result).toEqual({ gid: 'gid-waiting', stopped: true });
    expect(engine.forcePauseTask).toHaveBeenCalledWith({ gid: 'gid-waiting' });
  });

  it('已完成的 BT 任务按幂等成功返回', async () => {
    engine.fetchTaskItem.mockResolvedValueOnce({
      status: 'complete',
      infoHash: 'abcdef',
    });
    const result = await stopSeedingCore({ gid: 'gid-2' });
    expect(result).toEqual({ gid: 'gid-2', stopped: false });
    expect(engine.forcePauseTask).not.toHaveBeenCalled();
  });

  it('非 BT 或异常状态拒绝停止', async () => {
    engine.fetchTaskItem.mockResolvedValueOnce({
      status: 'error',
      infoHash: '',
    });
    await expect(stopSeedingCore({ gid: 'gid-3' })).rejects.toThrow(
      '任务当前状态无法停止做种',
    );
    expect(engine.forcePauseTask).not.toHaveBeenCalled();
  });
});

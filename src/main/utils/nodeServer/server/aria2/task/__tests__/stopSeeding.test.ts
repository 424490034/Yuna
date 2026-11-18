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

  it('活动 BT 任务执行强制暂停', async () => {
    engine.fetchTaskItem.mockResolvedValueOnce({
      status: 'active',
      infoHash: 'abcdef',
    });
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

  it('活动中的 HTTP 任务拒绝停止且不暂停', async () => {
    engine.fetchTaskItem.mockResolvedValueOnce({ status: 'active' });
    await expect(stopSeedingCore({ gid: 'gid-http' })).rejects.toThrow(
      '仅 BT 任务支持停止做种',
    );
    expect(engine.forcePauseTask).not.toHaveBeenCalled();
  });

  it('等待中的 HTTP 任务拒绝停止且不暂停', async () => {
    engine.fetchTaskItem.mockResolvedValueOnce({ status: 'waiting' });
    await expect(stopSeedingCore({ gid: 'gid-http-waiting' })).rejects.toThrow(
      '仅 BT 任务支持停止做种',
    );
    expect(engine.forcePauseTask).not.toHaveBeenCalled();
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

  it('BT 任务异常状态拒绝停止', async () => {
    engine.fetchTaskItem.mockResolvedValueOnce({
      status: 'error',
      infoHash: 'abcdef',
    });
    await expect(stopSeedingCore({ gid: 'gid-3' })).rejects.toThrow(
      '任务当前状态无法停止做种',
    );
    expect(engine.forcePauseTask).not.toHaveBeenCalled();
  });
});

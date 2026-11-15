import {
  createBridgeTaskController,
  type BridgeTaskEngineClient,
} from '../bridgeTasks';

/** Build one aria2 task record */
const makeTask = (
  gid: string,
  status: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  gid,
  status,
  totalLength: '1000',
  completedLength: '250',
  downloadSpeed: '512',
  dir: 'C:/downloads',
  files: [{ path: 'C:/downloads/video.mp4' }],
  ...overrides,
});

/** Create a fake engine client */
const createClient = (): jest.Mocked<BridgeTaskEngineClient> => ({
  fetchActiveTaskList: jest.fn(),
  fetchWaitingTaskList: jest.fn(),
  fetchStoppedTaskList: jest.fn(),
  pauseTask: jest.fn(),
  resumeTask: jest.fn(),
  removeTask: jest.fn(),
  removeTaskResult: jest.fn(),
});

describe('bridge task controller', () => {
  it('merges queues and normalizes task fields', async () => {
    const client = createClient();
    client.fetchActiveTaskList.mockResolvedValue([
      makeTask('aaa1', 'active'),
    ]);
    client.fetchWaitingTaskList.mockResolvedValue([
      makeTask('bbb2', 'waiting', {
        bittorrent: { info: { name: 'archive.iso' } },
      }),
    ]);
    client.fetchStoppedTaskList.mockResolvedValue([
      makeTask('ccc3', 'paused'),
      makeTask('ddd4', 'complete', {
        completedLength: '1000',
        downloadSpeed: '0',
      }),
    ]);
    const controller = createBridgeTaskController({ getClient: () => client });

    const result = await controller.list();

    expect(result.tasks.map((task) => task.id)).toEqual([
      'aaa1',
      'bbb2',
      'ccc3',
      'ddd4',
    ]);
    expect(result.tasks[0]).toMatchObject({
      name: 'video.mp4',
      status: 'downloading',
      bytesDone: 250,
      bytesTotal: 1000,
      speedBps: 512,
      progress: 0.25,
      dir: 'C:/downloads',
    });
    expect(result.tasks[1].name).toBe('archive.iso');
    expect(result.tasks[3]).toMatchObject({
      status: 'completed',
      progress: 1,
    });
  });

  it('filters by normalized status and caps the task count', async () => {
    const client = createClient();
    client.fetchActiveTaskList.mockResolvedValue([]);
    client.fetchWaitingTaskList.mockResolvedValue([]);
    client.fetchStoppedTaskList.mockResolvedValue([
      makeTask('aaa1', 'complete'),
      makeTask('bbb2', 'error'),
    ]);
    const controller = createBridgeTaskController({ getClient: () => client });

    const paused = await controller.list('paused');
    const failed = await controller.list('failed');

    expect(paused.tasks).toEqual([]);
    expect(failed.tasks).toHaveLength(1);
    expect(failed.tasks[0].status).toBe('failed');
  });

  it('returns an empty list without an engine client', async () => {
    const controller = createBridgeTaskController({ getClient: () => undefined });

    await expect(controller.list()).resolves.toEqual({ tasks: [] });
    await expect(controller.pause('aaa1')).rejects.toThrow('下载引擎尚未就绪');
  });

  it('delegates actions and validates task identifiers', async () => {
    const client = createClient();
    client.pauseTask.mockResolvedValue('OK');
    client.resumeTask.mockResolvedValue('OK');
    client.removeTask.mockResolvedValue('OK');
    const controller = createBridgeTaskController({ getClient: () => client });

    await controller.pause('aaa1');
    await controller.resume('bbb2');
    await controller.remove('ccc3');

    expect(client.pauseTask).toHaveBeenCalledWith({ gid: 'aaa1' });
    expect(client.resumeTask).toHaveBeenCalledWith({ gid: 'bbb2' });
    expect(client.removeTask).toHaveBeenCalledWith({ gid: 'ccc3' });
    await expect(controller.pause('../evil')).rejects.toThrow('任务标识不合法');
    await expect(controller.remove('')).rejects.toThrow('任务标识不合法');
  });

  it('falls back to removing finished task records', async () => {
    const client = createClient();
    client.removeTask.mockRejectedValue(new Error('GID is not found'));
    client.removeTaskResult.mockResolvedValue('OK');
    const controller = createBridgeTaskController({ getClient: () => client });

    await controller.remove('ddd4');

    expect(client.removeTaskResult).toHaveBeenCalledWith('ddd4');
  });
});

import { existsSync } from 'node:fs';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import { reAddTaskCore } from '../reAddTask';

jest.mock('node:fs', () => ({
  existsSync: jest.fn(),
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
      getOption: jest.fn(),
      getTaskUris: jest.fn(),
      addUri: jest.fn(),
      addTorrent: jest.fn(),
      removeTask: jest.fn(),
      removeTaskResult: jest.fn(),
      forceRemoveTask: jest.fn(),
    },
  },
}));

jest.mock('../../../../../aria2/storage/Aria2TorrentStore', () => ({
  getAria2TorrentStore: () => ({ find: () => null }),
}));

jest.mock('../../../../../aria2/storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => ({ queryTaskUris: () => [] }),
}));

/** 读取引擎客户端 mock */
const getClient = () =>
  Aria2Application.engineClient as NonNullable<
    typeof Aria2Application.engineClient
  >;

describe('reAddTaskCore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      dir: '/downloads',
      files: [{ path: '/downloads/demo.bin' }],
    });
    (getClient().getOption as jest.Mock).mockResolvedValue({
      dir: '/downloads',
      split: '4',
    });
    (getClient().getTaskUris as jest.Mock).mockResolvedValue([
      [{ uri: 'https://example.com/demo.bin' }],
    ]);
    (getClient().addUri as jest.Mock).mockResolvedValue(['new-gid']);
    (getClient().removeTaskResult as jest.Mock).mockResolvedValue('OK');
    (existsSync as jest.Mock).mockReturnValue(true);
  });

  it('重新下载默认先检查目标文件，存在时拒绝静默覆盖', async () => {
    await expect(
      reAddTaskCore({ gid: 'gid-1', mode: 'redownload' }),
    ).rejects.toThrow('目标文件已存在，需确认覆盖后重新下载');
    expect(getClient().addUri).not.toHaveBeenCalled();
  });

  it('显式确认覆盖后允许重新下载', async () => {
    const result = await reAddTaskCore({
      gid: 'gid-1',
      mode: 'redownload',
      overwrite: true,
    });

    expect(result).toEqual({ gid: 'new-gid', source: 'uri' });
    expect(getClient().addUri).toHaveBeenCalledWith({
      uris: ['https://example.com/demo.bin'],
      options: expect.objectContaining({ 'allow-overwrite': 'true' }),
    });
  });

  it('目标文件不存在时直接重新下载且不启用覆盖', async () => {
    (existsSync as jest.Mock).mockReturnValue(false);

    await reAddTaskCore({ gid: 'gid-1', mode: 'redownload' });

    expect(getClient().addUri).toHaveBeenCalledWith({
      uris: ['https://example.com/demo.bin'],
      options: expect.not.objectContaining({ 'allow-overwrite': 'true' }),
    });
  });

  it('重试模式不做覆盖确认', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'error',
      dir: '/downloads',
      files: [{ path: '/downloads/demo.bin' }],
    });

    await reAddTaskCore({ gid: 'gid-1', mode: 'retry' });

    expect(existsSync).not.toHaveBeenCalled();
  });
});

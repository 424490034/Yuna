// info 重试任务批次继承测试

import { Aria2Application } from '../../../../../aria2/Aria2Application';
import {
  getTaskSourceRegistry,
  registerTaskSource,
} from '../../../../../aria2/taskSourceRegistry';
import {
  subscribeTaskSourceReplacement,
  type TaskSourceReplacementEvent,
} from '../../../../../aria2/taskSourceEvents';
import { reAddTaskCore } from '../reAddTask';

/** 旧任务批次 */
const group = {
  id: 'dlg_old',
  kind: 'filee.engine' as const,
  source: 'ide.filee.engine' as const,
  title: '转换引擎安装',
  createdAt: 1,
};

jest.mock('node:fs', () => ({
  existsSync: jest.fn(() => false),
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

jest.mock('../../../../../aria2/taskSourceRegistry', () => ({
  getTaskSourceRegistry: jest.fn(),
  registerTaskSource: jest.fn(),
}));

jest.mock('../../../../../aria2/task/btOutputConflict', () => ({
  findBtOutputConflict: jest.fn(async () => null),
}));

/** 注册表读取桩 */
const mockGetEntry = jest.fn();
/** 来源登记桩 */
const mockRegisterTaskSource = registerTaskSource as jest.Mock;

/** 读取引擎客户端 mock */
const getClient = () =>
  Aria2Application.engineClient as NonNullable<
    typeof Aria2Application.engineClient
  >;

describe('reAddTaskCore 批次', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetEntry.mockReturnValue({
      source: 'ide.filee.engine',
      group,
      createdAt: 1,
    });
    (getTaskSourceRegistry as jest.Mock).mockReturnValue({
      getEntry: mockGetEntry,
    });
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'error',
      dir: '/downloads',
      files: [{ path: '/downloads/demo.bin' }],
    });
    (getClient().getOption as jest.Mock).mockResolvedValue({
      dir: '/downloads',
    });
    (getClient().getTaskUris as jest.Mock).mockResolvedValue([
      [{ uri: 'https://example.com/demo.bin' }],
    ]);
    (getClient().addUri as jest.Mock).mockResolvedValue(['new-gid']);
    (getClient().removeTaskResult as jest.Mock).mockResolvedValue('OK');
  });

  it('子任务重试继承原批次', async () => {
    await reAddTaskCore({ gid: 'gid-1', mode: 'retry' });
    expect(mockRegisterTaskSource).toHaveBeenCalledWith(
      'new-gid',
      'ide.filee.engine',
      group,
    );
  });

  it('整批重试生成新批次', async () => {
    await reAddTaskCore({ gid: 'gid-1', mode: 'retry', groupMode: 'newGroup' });
    expect(mockRegisterTaskSource).toHaveBeenCalledWith(
      'new-gid',
      'ide.filee.engine',
      expect.objectContaining({
        id: expect.not.stringMatching('dlg_old'),
        title: expect.stringContaining('重试'),
      }),
    );
  });

  it('重试成功后通知调用方新任务 gid', async () => {
    const events: TaskSourceReplacementEvent[] = [];
    const unsubscribe = subscribeTaskSourceReplacement((event) => events.push(event));
    try {
      await reAddTaskCore({ gid: 'gid-1', mode: 'retry' });
    } finally {
      unsubscribe();
    }
    expect(events).toEqual([
      {
        previousGid: 'gid-1',
        nextGid: 'new-gid',
        source: 'ide.filee.engine',
        group,
      },
    ]);
  });
});

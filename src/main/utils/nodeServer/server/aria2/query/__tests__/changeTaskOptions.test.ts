import { Aria2Application } from '../../../../../aria2/Aria2Application';
import changeTaskOptions from '../changeTaskOptions';

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
      changeOption: jest.fn(),
      forcePauseTask: jest.fn(),
      resumeTask: jest.fn(),
    },
  },
}));

/** 获取引擎客户端 mock */
const getClient = () =>
  Aria2Application.engineClient as NonNullable<
    typeof Aria2Application.engineClient
  >;

/** 构造路由请求 */
const request = (body: Record<string, unknown>) =>
  ({
    requestBody: { body },
    source: 'request',
    responseBody: {},
  }) as never;

describe('changeTaskOptions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const client = getClient();
    (client.fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'active',
      infoHash: 'abcdef',
      bittorrent: { info: { name: 'demo' } },
    });
    (client.changeOption as jest.Mock).mockResolvedValue('OK');
    (client.forcePauseTask as jest.Mock).mockResolvedValue('gid-1');
    (client.resumeTask as jest.Mock).mockResolvedValue('gid-1');
  });

  it('活动任务先暂停、再修改做种选项、最后恢复', async () => {
    const client = getClient();
    const order: string[] = [];
    (client.forcePauseTask as jest.Mock).mockImplementation(async () => {
      order.push('pause');
      return 'gid-1';
    });
    (client.changeOption as jest.Mock).mockImplementation(async () => {
      order.push('change');
      return 'OK';
    });
    (client.resumeTask as jest.Mock).mockImplementation(async () => {
      order.push('resume');
      return 'gid-1';
    });

    const result = await changeTaskOptions(
      request({
        gid: 'gid-1',
        options: { 'max-tries': '3', 'seed-ratio': '2', 'seed-time': '30' },
      }),
    );

    expect(result).toBe('OK');
    expect(order).toEqual(['pause', 'change', 'resume']);
    expect(client.forcePauseTask).toHaveBeenCalledWith({ gid: 'gid-1' });
    expect(client.changeOption).toHaveBeenCalledWith({
      gid: 'gid-1',
      options: {
        'max-tries': '3',
        'seed-ratio': '2',
        'seed-time': '30',
      },
    });
    expect(client.resumeTask).toHaveBeenCalledWith({ gid: 'gid-1' });
  });
});

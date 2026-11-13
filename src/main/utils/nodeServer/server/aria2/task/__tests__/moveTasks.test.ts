import { Aria2Application } from '../../../../../aria2/Aria2Application';
import moveTasks, { resolveMoveDestination } from '../moveTasks';

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchWaitingTaskList: jest.fn(),
      changeTaskPosition: jest.fn(),
    },
  },
}));

/** 读取引擎客户端 mock */
const getClient = () =>
  Aria2Application.engineClient as NonNullable<
    typeof Aria2Application.engineClient
  >;

/**
 * 构建可变的等待队列引擎 mock
 * @param order 初始队列顺序
 */
const setup = (order = ['a', 'b', 'c', 'd', 'e']) => {
  const queue = [...order];
  (getClient().fetchWaitingTaskList as jest.Mock).mockImplementation(
    async () => queue.map((gid) => ({ gid })),
  );
  const changeTaskPosition = jest.fn(
    async ({
      gid,
      pos,
      how,
    }: {
      gid: string;
      pos: number;
      how: string;
    }) => {
      const index = queue.indexOf(gid);
      const destination = Math.max(
        0,
        Math.min(
          queue.length - 1,
          how === 'POS_SET' ? pos : index + pos,
        ),
      );
      queue.splice(index, 1);
      queue.splice(destination, 0, gid);
      return destination;
    },
  );
  (getClient().changeTaskPosition as jest.Mock).mockImplementation(
    changeTaskPosition,
  );
  return { queue, changeTaskPosition };
};

/** 构建测试请求 */
const createRequest = (gids: string[], direction: string) =>
  ({
    requestBody: { body: { gids, direction } },
    source: 'request',
    responseBody: {},
  }) as never;

describe('resolveMoveDestination', () => {
  it('顶移跳过未选中任务并停在最近的选中任务前', () => {
    expect(
      resolveMoveDestination({
        queue: ['a', 'b', 'c', 'd', 'e'],
        index: 3,
        direction: 'top',
        selected: new Set(['b', 'd']),
      }),
    ).toBe(2);
  });

  it('底移跳过未选中任务并停在最近的选中任务后', () => {
    expect(
      resolveMoveDestination({
        queue: ['a', 'b', 'c', 'd', 'e'],
        index: 1,
        direction: 'bottom',
        selected: new Set(['b', 'd']),
      }),
    ).toBe(2);
  });

  it('已在边界时目标下标不变', () => {
    expect(
      resolveMoveDestination({
        queue: ['a', 'b', 'c'],
        index: 0,
        direction: 'top',
        selected: new Set(['a']),
      }),
    ).toBe(0);
    expect(
      resolveMoveDestination({
        queue: ['a', 'b', 'c'],
        index: 2,
        direction: 'bottom',
        selected: new Set(['c']),
      }),
    ).toBe(2);
  });
});

describe('moveTasks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('批量顶移保持选中任务相对顺序', async () => {
    const { queue } = setup();

    const result = await moveTasks(createRequest(['d', 'b'], 'top'));

    expect(queue).toEqual(['b', 'd', 'a', 'c', 'e']);
    expect(result.moved).toEqual(['b', 'd']);
    expect(result.failed).toEqual([]);
  });

  it('批量底移保持选中任务相对顺序', async () => {
    const { queue } = setup();

    const result = await moveTasks(createRequest(['b', 'd'], 'bottom'));

    expect(queue).toEqual(['a', 'c', 'e', 'b', 'd']);
    expect(result.moved).toEqual(['d', 'b']);
    expect(result.failed).toEqual([]);
  });

  it('部分任务移动失败时返回逐项原因且不越过失败任务', async () => {
    const { queue, changeTaskPosition } = setup();
    changeTaskPosition.mockRejectedValueOnce(new Error('engine unavailable'));

    const result = await moveTasks(createRequest(['b', 'c'], 'up'));

    expect(queue).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(result.failed).toEqual([
      { gid: 'b', reason: 'engine-rejected' },
    ]);
    expect(result.unchanged).toEqual(['c']);
  });

  it('非等待任务返回 not-waiting', async () => {
    const { queue } = setup();

    const result = await moveTasks(
      createRequest(['b', 'missing'], 'up'),
    );

    expect(queue).toEqual(['b', 'a', 'c', 'd', 'e']);
    expect(result.failed).toEqual([{ gid: 'missing', reason: 'not-waiting' }]);
  });

  it('去重重复 GID 后只移动一次', async () => {
    const { changeTaskPosition } = setup();

    await moveTasks(createRequest(['c', 'c'], 'up'));

    expect(changeTaskPosition).toHaveBeenCalledTimes(1);
  });

  it('空任务列表抛出错误', async () => {
    await expect(moveTasks(createRequest([], 'up'))).rejects.toThrow(
      '任务 GID 列表不能为空',
    );
  });
});

/**
 * @jest-environment node
 */
import { Aria2DownloadCore } from '../core/downloadCore';
import {
  createQueueEngine,
  type QueueEngineStatus,
  type QueueEngineTask,
} from './helpers/queueEngine';

/** 创建使用假队列引擎的下载核心 */
const createCore = (
  engine: ReturnType<typeof createQueueEngine>,
): Aria2DownloadCore =>
  new Aria2DownloadCore({
    rpc: engine.rpc,
    policy: { defaultDir: '/downloads', allowedDirs: ['/downloads'] },
    allowedSchemes: ['http', 'https', 'magnet'],
    maxTasksPerAdd: 10,
  });

/** 构造指定状态的队列任务 */
const task = (
  gid: string,
  status: QueueEngineStatus = 'waiting',
): QueueEngineTask => ({ gid, status });

describe('等待队列移动与重启一致性', () => {
  it('顶移与底移保持多选任务相对顺序', async () => {
    const engine = createQueueEngine({
      tasks: ['a', 'b', 'c', 'd', 'e'].map((gid) => task(gid)),
    });
    const core = createCore(engine);

    const top = await core.moveTasks({
      gids: ['d', 'b'],
      direction: 'top',
    });
    expect(top.moved).toEqual(['b', 'd']);
    expect(top.failed).toEqual([]);
    expect(engine.queue()).toEqual(['b', 'd', 'a', 'c', 'e']);

    const bottom = await core.moveTasks({
      gids: ['b', 'd'],
      direction: 'bottom',
    });
    expect(bottom.moved).toEqual(['d', 'b']);
    expect(bottom.failed).toEqual([]);
    expect(engine.queue()).toEqual(['a', 'c', 'e', 'b', 'd']);
  });

  it('多选单步上移与下移保持选中任务相对顺序', async () => {
    const engine = createQueueEngine({
      tasks: ['a', 'b', 'c', 'd', 'e'].map((gid) => task(gid)),
    });
    const core = createCore(engine);

    const up = await core.moveTasks({
      gids: ['b', 'd'],
      direction: 'up',
    });
    expect(up.moved).toEqual(['b', 'd']);
    expect(engine.queue()).toEqual(['b', 'a', 'd', 'c', 'e']);

    const down = await core.moveTasks({
      gids: ['b', 'd'],
      direction: 'down',
    });
    expect(down.moved).toEqual(['d', 'b']);
    expect(engine.queue()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('单步上移与下移只移动一位并正确处理边界', async () => {
    const engine = createQueueEngine({
      tasks: ['a', 'b', 'c'].map((gid) => task(gid)),
    });
    const core = createCore(engine);

    const up = await core.moveTasks({ gids: ['b'], direction: 'up' });
    expect(up.moved).toEqual(['b']);
    expect(engine.queue()).toEqual(['b', 'a', 'c']);

    const down = await core.moveTasks({ gids: ['b'], direction: 'down' });
    expect(down.moved).toEqual(['b']);
    expect(engine.queue()).toEqual(['a', 'b', 'c']);

    const firstUp = await core.moveTasks({ gids: ['a'], direction: 'up' });
    expect(firstUp.unchanged).toEqual(['a']);
    const lastDown = await core.moveTasks({
      gids: ['c'],
      direction: 'down',
    });
    expect(lastDown.unchanged).toEqual(['c']);
    expect(engine.queue()).toEqual(['a', 'b', 'c']);
  });

  it('重复顶移幂等且非等待任务不被移动', async () => {
    const engine = createQueueEngine({
      tasks: [
        task('a'),
        task('b'),
        task('c'),
        task('active-1', 'active'),
        task('done-1', 'complete'),
        task('error-1', 'error'),
      ],
    });
    const core = createCore(engine);

    await core.moveTasks({ gids: ['c'], direction: 'top' });
    expect(engine.queue()).toEqual(['c', 'a', 'b']);
    const positionCalls = engine.fake.changePosition.mock.calls.length;

    const repeated = await core.moveTasks({
      gids: ['c'],
      direction: 'top',
    });
    expect(repeated.unchanged).toEqual(['c']);
    expect(repeated.moved).toEqual([]);
    expect(engine.fake.changePosition.mock.calls.length).toBe(positionCalls);

    const rejected = await core.moveTasks({
      gids: ['active-1', 'done-1', 'error-1'],
      direction: 'top',
    });
    expect(rejected.failed).toEqual([
      { gid: 'active-1', reason: 'not-waiting' },
      { gid: 'done-1', reason: 'not-waiting' },
      { gid: 'error-1', reason: 'not-waiting' },
    ]);
    expect(engine.queue()).toEqual(['c', 'a', 'b']);
    expect(engine.statusOf('active-1')).toBe('active');
    expect(engine.statusOf('done-1')).toBe('complete');
    expect(engine.statusOf('error-1')).toBe('error');
  });

  it('并发移动批次串行执行且最终顺序确定', async () => {
    const engine = createQueueEngine({
      tasks: ['a', 'b', 'c', 'd', 'e'].map((gid) => task(gid)),
    });
    const core = createCore(engine);

    const first = core.moveTasks({ gids: ['e'], direction: 'top' });
    const second = core.moveTasks({ gids: ['a'], direction: 'bottom' });
    const [topResult, bottomResult] = await Promise.all([first, second]);

    expect(topResult.moved).toEqual(['e']);
    expect(bottomResult.moved).toEqual(['a']);
    expect(engine.queue()).toEqual(['e', 'b', 'c', 'd', 'a']);
  });

  it('暂停任务位于等待队列时移动不改变暂停状态', async () => {
    const engine = createQueueEngine({
      tasks: [task('a'), task('p', 'paused'), task('b')],
    });
    const core = createCore(engine);

    const result = await core.moveTasks({
      gids: ['p'],
      direction: 'top',
    });

    expect(result.moved).toEqual(['p']);
    expect(engine.queue()).toEqual(['p', 'a', 'b']);
    expect(engine.statusOf('p')).toBe('paused');

    const listed = await core.listTasks({
      status: 'waiting',
      offset: 0,
      limit: 10,
    });
    expect(listed.map((item) => item.gid)).toEqual(['p', 'a', 'b']);
    expect(listed[0].status).toBe('paused');
  });

  it('服务重启后重新拉取等待队列顺序保持一致', async () => {
    const engine = createQueueEngine({
      tasks: ['a', 'b', 'c', 'd'].map((gid) => task(gid)),
    });
    const firstCore = createCore(engine);

    await firstCore.moveTasks({ gids: ['c'], direction: 'top' });
    expect(engine.queue()).toEqual(['c', 'a', 'b', 'd']);

    const restartedCore = createCore(engine);
    const afterRestart = await restartedCore.listTasks({
      status: 'waiting',
      offset: 0,
      limit: 10,
    });
    expect(afterRestart.map((item) => item.gid)).toEqual(['c', 'a', 'b', 'd']);

    await restartedCore.moveTasks({ gids: ['c'], direction: 'bottom' });
    expect(engine.queue()).toEqual(['a', 'b', 'd', 'c']);

    const secondRestart = createCore(engine);
    const afterSecondRestart = await secondRestart.listTasks({
      status: 'waiting',
      offset: 0,
      limit: 10,
    });
    expect(afterSecondRestart.map((item) => item.gid)).toEqual([
      'a',
      'b',
      'd',
      'c',
    ]);
  });
});

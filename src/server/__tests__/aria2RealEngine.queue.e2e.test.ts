/**
 * @jest-environment node
 */
import {
  resolveRealAria2Binary,
  startRealAria2,
  waitForCondition,
  waitForTaskStatus,
  type RealAria2Session,
} from './helpers/realAria2';
import {
  startDownloadFixture,
  type FixtureServer,
} from './helpers/realAria2Fixture';

/** 慢速内容，保证队列测试期间仍有活动任务 */
const slowBody = Buffer.alloc(8 * 1024 * 1024, 0x55);
/** 快速完成内容 */
const smallBody = Buffer.alloc(16 * 1024, 0x56);

/** 真实 aria2 可执行文件 */
const realBinary = resolveRealAria2Binary();
/** 是否启用真实引擎测试 */
const enabled = process.env.YUNA_ARIA2_E2E === '1' && Boolean(realBinary);
/** 启用时运行，否则跳过 */
const describeReal = enabled ? describe : describe.skip;

if (process.env.YUNA_ARIA2_E2E === '1' && !realBinary) {
  console.warn('[aria2-e2e] 未找到 aria2c，跳过真实引擎测试');
}

jest.setTimeout(120_000);

describeReal('真实 aria2：队列调度与任务操作门', () => {
  /** 下载夹具 */
  let fixture: FixtureServer;
  /** 引擎会话 */
  let session: RealAria2Session;

  beforeAll(async () => {
    fixture = await startDownloadFixture({
      '/slow.bin': {
        body: slowBody,
        chunkBytes: 16 * 1024,
        delayMs: 20,
      },
      '/small.bin': { body: smallBody },
    });
  });

  afterAll(async () => {
    await fixture.close();
  });

  beforeEach(async () => {
    fixture.requests.length = 0;
    session = await startRealAria2({ maxConcurrentDownloads: 1 });
  });

  afterEach(async () => {
    await session.stop();
  });

  /** 读取等待队列（含暂停任务） */
  const listWaiting = () =>
    session.core.listTasks({ status: 'waiting', offset: 0, limit: 50 });

  /** 读取等待队列任务名 */
  const waitingNames = async (): Promise<string[]> =>
    (await listWaiting()).map((task) => task.name);

  it('真实引擎下的暂停/恢复/移动/删除与重复操作', async () => {
    const doneGid = (
      await session.core.addTasks({
        uris: [`${fixture.baseUrl}/small.bin`],
        out: 'done.bin',
        dir: session.dir,
      })
    )[0];
    const done = await waitForTaskStatus(session.core, doneGid, [
      'complete',
      'error',
    ]);
    expect(done.status).toBe('complete');

    const slowGid = (
      await session.core.addTasks({
        uris: [`${fixture.baseUrl}/slow.bin`],
        out: 'slow.bin',
        dir: session.dir,
      })
    )[0];
    await waitForTaskStatus(session.core, slowGid, ['active']);

    const waitingGids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const gid = (
        await session.core.addTasks({
          uris: [`${fixture.baseUrl}/small.bin`],
          out: `w${index}.bin`,
          dir: session.dir,
        })
      )[0];
      waitingGids.push(gid);
    }
    await waitForCondition(async () => (await listWaiting()).length === 4);
    expect(await waitingNames()).toEqual([
      'w0.bin',
      'w1.bin',
      'w2.bin',
      'w3.bin',
    ]);

    const [w0, w1, w2] = waitingGids;
    const top = await session.core.moveTasks({
      gids: [w2],
      direction: 'top',
    });
    expect(top.moved).toEqual([w2]);
    expect(await waitingNames()).toEqual([
      'w2.bin',
      'w0.bin',
      'w1.bin',
      'w3.bin',
    ]);

    const bottom = await session.core.moveTasks({
      gids: [w0],
      direction: 'bottom',
    });
    expect(bottom.moved).toEqual([w0]);
    expect(await waitingNames()).toEqual([
      'w2.bin',
      'w1.bin',
      'w3.bin',
      'w0.bin',
    ]);

    const up = await session.core.moveTasks({ gids: [w1], direction: 'up' });
    expect(up.moved).toEqual([w1]);
    expect(await waitingNames()).toEqual([
      'w1.bin',
      'w2.bin',
      'w3.bin',
      'w0.bin',
    ]);

    const repeated = await session.core.moveTasks({
      gids: [w0],
      direction: 'bottom',
    });
    expect(repeated.unchanged).toEqual([w0]);
    expect(repeated.moved).toEqual([]);

    const [topConcurrent, bottomConcurrent] = await Promise.all([
      session.core.moveTasks({ gids: [waitingGids[3]], direction: 'top' }),
      session.core.moveTasks({ gids: [w1], direction: 'bottom' }),
    ]);
    expect(topConcurrent.moved).toEqual([waitingGids[3]]);
    expect(bottomConcurrent.moved).toEqual([w1]);
    const concurrentOrder = await waitingNames();
    expect(concurrentOrder[0]).toBe('w3.bin');
    expect(concurrentOrder[concurrentOrder.length - 1]).toBe('w1.bin');

    await session.core.pauseTask(slowGid);
    expect((await session.core.getTask(slowGid)).status).toBe('paused');
    await session.core.pauseTask(slowGid);
    expect((await session.core.getTask(slowGid)).status).toBe('paused');
    const duplicatePause = await session.core.batchPause([slowGid]);
    expect(duplicatePause.failedCount).toBe(0);

    await session.core.resumeTask(slowGid);
    const resumed = await session.core.getTask(slowGid);
    expect(['active', 'waiting']).toContain(resumed.status);
    await session.core.resumeTask(slowGid);
    const duplicateResume = await session.core.batchResume([slowGid]);
    expect(duplicateResume.failedCount).toBe(0);

    await session.core.pauseAll();
    await waitForCondition(async () => {
      const waiting = await listWaiting();
      return (
        waiting.length > 0 &&
        waiting.every((task) => task.status === 'paused')
      );
    });
    const pausedWaiting = await listWaiting();
    expect(pausedWaiting.length).toBeGreaterThan(0);
    expect(pausedWaiting.every((task) => task.status === 'paused')).toBe(true);
    expect((await session.core.getTask(doneGid)).status).toBe('complete');

    await session.core.resumeAll();
    await waitForCondition(async () => {
      const [active, waiting] = await Promise.all([
        session.core.listTasks({ status: 'active', offset: 0, limit: 50 }),
        listWaiting(),
      ]);
      return (
        active.length + waiting.length > 0 &&
        [...active, ...waiting].every((task) => task.status !== 'paused')
      );
    });
    const resumedWaiting = await listWaiting();
    expect(
      resumedWaiting.every(
        (task) => task.status === 'waiting' || task.status === 'active',
      ),
    ).toBe(true);
    expect((await session.core.getTask(doneGid)).status).toBe('complete');

    const target = (
      await session.core.addTasks({
        uris: [`${fixture.baseUrl}/small.bin`],
        out: 'removable.bin',
        dir: session.dir,
      })
    )[0];
    await waitForCondition(async () =>
      (await listWaiting()).some((task) => task.gid === target),
    );
    await session.core.removeTask(target);
    await expect(session.core.getTask(target)).rejects.toMatchObject({
      statusCode: 404,
      code: 'TASK_NOT_FOUND',
    });
    await session.core.removeTask(target);
    const remaining = await listWaiting();
    expect(remaining.some((task) => task.gid === target)).toBe(false);
  });
});

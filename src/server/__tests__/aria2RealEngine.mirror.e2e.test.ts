/**
 * @jest-environment node
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  resolveRealAria2Binary,
  startRealAria2,
  waitForTaskStatus,
  type RealAria2Session,
} from './helpers/realAria2';
import {
  startDownloadFixture,
  type FixtureServer,
} from './helpers/realAria2Fixture';

/** 镜像内容 */
const mirrorBody = Buffer.alloc(512 * 1024, 0x41);
/** 独立任务 A 内容 */
const bodyA = Buffer.alloc(64 * 1024, 0x42);
/** 独立任务 B 内容 */
const bodyB = Buffer.alloc(64 * 1024, 0x43);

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

describeReal('真实 aria2：多 URI 镜像与状态映射', () => {
  /** 下载夹具 */
  let fixture: FixtureServer;
  /** 引擎会话 */
  let session: RealAria2Session;

  beforeAll(async () => {
    fixture = await startDownloadFixture({
      '/good.bin': { body: mirrorBody },
      '/alt.bin': { body: mirrorBody },
      '/a.bin': { body: bodyA },
      '/b.bin': { body: bodyB },
      '/missing': { status: 404 },
      '/missing2': { status: 404 },
    });
  });

  afterAll(async () => {
    await fixture.close();
  });

  beforeEach(async () => {
    fixture.requests.length = 0;
    session = await startRealAria2({ maxConcurrentDownloads: 4 });
  });

  afterEach(async () => {
    await session.stop();
  });

  it('指定 out 时多个 URI 合并为一个任务并在首个镜像失败后回退', async () => {
    const gids = await session.core.addTasks({
      uris: [`${fixture.baseUrl}/missing`, `${fixture.baseUrl}/good.bin`],
      out: 'mirror.bin',
      dir: session.dir,
    });
    expect(gids).toHaveLength(1);

    const task = await waitForTaskStatus(session.core, gids[0], [
      'complete',
      'error',
    ]);
    expect(task.status).toBe('complete');
    expect(task.name).toBe('mirror.bin');
    expect(task.totalLength).toBe(mirrorBody.length);
    expect(fixture.requests).toContain('/missing');
    expect(fixture.requests).toContain('/good.bin');
    expect(fixture.requests.indexOf('/missing')).toBeLessThan(
      fixture.requests.indexOf('/good.bin'),
    );

    const stopped = await session.core.listTasks({
      status: 'stopped',
      offset: 0,
      limit: 10,
    });
    expect(stopped.find((item) => item.gid === gids[0])?.status).toBe(
      'complete',
    );

    const content = await fs.readFile(path.join(session.dir, 'mirror.bin'));
    expect(content.equals(mirrorBody)).toBe(true);
  });

  it('未指定 out 时多个 URI 保持独立任务语义', async () => {
    const gids = await session.core.addTasks({
      uris: [`${fixture.baseUrl}/a.bin`, `${fixture.baseUrl}/b.bin`],
      dir: session.dir,
    });
    expect(gids).toHaveLength(2);
    expect(new Set(gids).size).toBe(2);

    const [first, second] = await Promise.all([
      waitForTaskStatus(session.core, gids[0], ['complete', 'error']),
      waitForTaskStatus(session.core, gids[1], ['complete', 'error']),
    ]);
    expect(first.status).toBe('complete');
    expect(second.status).toBe('complete');
    expect(first.name).toBe('a.bin');
    expect(second.name).toBe('b.bin');
    expect(
      (await fs.readFile(path.join(session.dir, 'a.bin'))).equals(bodyA),
    ).toBe(true);
    expect(
      (await fs.readFile(path.join(session.dir, 'b.bin'))).equals(bodyB),
    ).toBe(true);
  });

  it('全部镜像失败时任务进入错误态并携带错误码', async () => {
    const gids = await session.core.addTasks({
      uris: [`${fixture.baseUrl}/missing`, `${fixture.baseUrl}/missing2`],
      out: 'broken.bin',
      dir: session.dir,
    });
    expect(gids).toHaveLength(1);

    const task = await waitForTaskStatus(session.core, gids[0], [
      'complete',
      'error',
    ]);
    expect(task.status).toBe('error');
    expect(task.errorCode).not.toBe('');
    expect(task.errorCode).not.toBe('0');

    const stopped = await session.core.listTasks({
      status: 'stopped',
      offset: 0,
      limit: 10,
    });
    expect(stopped.find((item) => item.gid === gids[0])?.status).toBe('error');
  });

  it('查询不存在的任务映射为 TASK_NOT_FOUND', async () => {
    const missingGid = '0123456789abcdef';
    await expect(session.core.getTask(missingGid)).rejects.toMatchObject({
      statusCode: 404,
      code: 'TASK_NOT_FOUND',
    });
    await expect(
      session.core.getTaskInspector(missingGid),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'TASK_NOT_FOUND',
    });
  });
});

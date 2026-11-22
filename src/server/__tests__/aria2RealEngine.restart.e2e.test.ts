/**
 * @jest-environment node
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

/** 慢速响应体，用于保持一个活动任务 */
const slowBody = Buffer.alloc(8 * 1024 * 1024, 0x61);
/** 快速响应体，用于等待队列 */
const smallBody = Buffer.alloc(16 * 1024, 0x62);
/** 真实 aria2 可执行文件 */
const realBinary = resolveRealAria2Binary();
/** 是否运行真实引擎用例 */
const enabled = process.env.YUNA_ARIA2_E2E === '1' && Boolean(realBinary);
/** 条件描述 */
const describeReal = enabled ? describe : describe.skip;

if (process.env.YUNA_ARIA2_E2E === '1' && !realBinary) {
  console.warn('[aria2-e2e] 未找到 aria2c，跳过真实引擎重启用例');
}

jest.setTimeout(180_000);

describeReal('真实 aria2 跨进程重启队列恢复', () => {
  /** 下载夹具 */
  let fixture: FixtureServer;
  /** 临时目录 */
  let dir = '';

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
    dir = await mkdtemp(join(tmpdir(), 'yuna-aria2-restart-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /**
   * 读取等待队列
   * @param session 引擎会话
   * @returns 等待任务
   */
  const listWaiting = (session: RealAria2Session) =>
    session.core.listTasks({ status: 'waiting', offset: 0, limit: 50 });

  /**
   * 读取等待队列文件名
   * @param session 引擎会话
   * @returns 文件名列表
   */
  const waitingNames = async (session: RealAria2Session): Promise<string[]> =>
    (await listWaiting(session)).map((task) => task.name);

  it('重启后恢复等待队列顺序并继续活动任务', async () => {
    const sessionFile = join(dir, 'aria2-session.txt');
    const first = await startRealAria2({
      dir,
      maxConcurrentDownloads: 1,
      sessionFile,
      saveSessionIntervalSeconds: 1,
    });
    let second: RealAria2Session | null = null;
    try {
      const activeGid = (
        await first.core.addTasks({
          uris: [`${fixture.baseUrl}/slow.bin`],
          out: 'active.bin',
          dir,
        })
      )[0];
      await waitForTaskStatus(first.core, activeGid, ['active']);

      const waitingGids: string[] = [];
      for (let index = 0; index < 4; index += 1) {
        const gid = (
          await first.core.addTasks({
            uris: [`${fixture.baseUrl}/small.bin`],
            out: `queue-${index}.bin`,
            dir,
          })
        )[0];
        waitingGids.push(gid);
      }
      await waitForCondition(
        async () => (await listWaiting(first)).length === 4,
      );
      expect(await waitingNames(first)).toEqual([
        'queue-0.bin',
        'queue-1.bin',
        'queue-2.bin',
        'queue-3.bin',
      ]);

      await first.core.moveTasks({
        gids: [waitingGids[3]],
        direction: 'top',
      });
      await first.core.moveTasks({
        gids: [waitingGids[0]],
        direction: 'bottom',
      });
      const orderBeforeRestart = await waitingNames(first);
      expect(orderBeforeRestart).toEqual([
        'queue-3.bin',
        'queue-1.bin',
        'queue-2.bin',
        'queue-0.bin',
      ]);

      await new Promise<void>((resolve) => setTimeout(resolve, 1500));
      await first.stop();
      const restarted = await startRealAria2({
        dir,
        maxConcurrentDownloads: 1,
        sessionFile,
        saveSessionIntervalSeconds: 1,
        port: first.port,
        secret: first.secret,
      });
      second = restarted;
      await waitForCondition(
        async () => (await listWaiting(restarted)).length === 4,
      );
      expect(await waitingNames(restarted)).toEqual(orderBeforeRestart);
      const resumedActive = await restarted.core.getTask(activeGid);
      expect(['active', 'waiting']).toContain(resumedActive.status);
    } finally {
      await second?.stop();
      await first.stop();
    }
  });
});

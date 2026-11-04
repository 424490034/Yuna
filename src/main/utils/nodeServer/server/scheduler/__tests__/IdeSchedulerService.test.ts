/**
 * IdeSchedulerService 单测：到点触发、每日上限、补跑、并发互斥、
 * 线程复用/新建、站点全失败、推送失败隔离与通知。
 */

import { IdeSchedulerService } from '../IdeSchedulerService';
import type { SchedulerServiceDeps } from '../schedulerServiceDeps';
import type { SchedulerTask } from '../schedulerTypes';

/** 固定当前时间（2026-11-03 10:00 本地） */
const NOW = new Date(2026, 10, 3, 10, 0).getTime();

/** 构造任务 */
function makeTask(patch: Partial<SchedulerTask> = {}): SchedulerTask {
  return {
    id: 'sch.demo',
    name: '刷站日报',
    enabled: true,
    times: ['10:00'],
    sites: ['zhihu-hot'],
    pushTarget: null,
    threadId: 'thread-1',
    lastRunAt: NOW - 24 * 60 * 60 * 1000,
    lastDayKey: '2026-11-02',
    lastDayCount: 0,
    lastStatus: 'completed',
    lastError: null,
    lastResultText: null,
    recentRuns: [],
    createdAt: NOW - 1000,
    updatedAt: NOW - 1000,
    ...patch,
  };
}

/** 等待异步执行收敛 */
function flush(times = 8): Promise<void> {
  return new Promise((resolve) => {
    let left = times;
    const step = (): void => {
      left -= 1;
      if (left <= 0) {
        resolve();
        return;
      }
      setTimeout(step, 0);
    };
    step();
  });
}

/** 构造测试依赖 */
function makeDeps(
  tasks: SchedulerTask[],
  overrides: Partial<SchedulerServiceDeps> = {},
): {
  deps: SchedulerServiceDeps;
  map: Map<string, SchedulerTask>;
  actions: Array<{ action: string; args: unknown[] }>;
  notify: jest.Mock;
  focusThread: jest.Mock;
} {
  const map = new Map(tasks.map((task) => [task.id, { ...task }]));
  const actions: Array<{ action: string; args: unknown[] }> = [];
  const notify = jest.fn();
  const focusThread = jest.fn();
  const deps: SchedulerServiceDeps = {
    store: {
      list: async () => [...map.values()].map((task) => ({ ...task })),
      getById: async (id) => {
        const task = map.get(id);
        return task ? { ...task } : null;
      },
      upsert: async (task) => {
        map.set(task.id, { ...task });
      },
      remove: async (id) => {
        map.delete(id);
      },
    },
    runChatRpcAction: async (action, args) => {
      actions.push({ action, args });
      if (action === 'threads:create') {
        return { ok: true, id: 'thread-new' };
      }
      return { ok: true };
    },
    runTurn: async () => ({ ok: true, text: '日报正文' }),
    fetchSites: async () => [
      {
        site: 'zhihu-hot',
        ok: true,
        items: [{ title: '问题', url: 'https://zhihu.com/q/1', excerpt: '', heat: '' }],
      },
    ],
    listTargets: async () => [],
    pushReport: async () => ({ status: 'sent' }),
    notify,
    focusThread,
    registerWindowRoot: jest.fn(),
    resolveUserDataDir: () => 'D:/tmp/yuna',
    isThreadAlive: async () => true,
    now: () => NOW,
    setInterval: () => 1,
    clearInterval: () => undefined,
    ...overrides,
  };
  return { deps, map, actions, notify, focusThread };
}

describe('IdeSchedulerService.tick', () => {
  it('到点触发并写回完成状态', async () => {
    const { deps, map } = makeDeps([makeTask()]);
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    const task = map.get('sch.demo');
    expect(task?.lastStatus).toBe('completed');
    expect(task?.lastResultText).toBe('日报正文');
    expect(task?.lastDayCount).toBe(1);
  });

  it('达到每日上限不触发', async () => {
    const runTurn = jest.fn(async () => ({ ok: true, text: 'x' }));
    const { deps } = makeDeps([
      makeTask({ times: ['10:00'], lastDayKey: '2026-11-03', lastDayCount: 1 }),
    ], { runTurn });
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    expect(runTurn).not.toHaveBeenCalled();
  });

  it('应用停机后补跑一次', async () => {
    const runTurn = jest.fn(async () => ({ ok: true, text: '补跑' }));
    const { deps } = makeDeps([makeTask()], { runTurn });
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    expect(runTurn).toHaveBeenCalledTimes(1);
  });

  it('跨天补跑计入触发日，不占用当日额度', async () => {
    const early = new Date(2026, 10, 3, 8, 0).getTime();
    let clock = early;
    const runTurn = jest.fn(async () => ({ ok: true, text: '补跑' }));
    const { deps, map } = makeDeps(
      [
        makeTask({
          lastRunAt: new Date(2026, 10, 1, 10, 0).getTime(),
          lastDayKey: '2026-11-01',
          lastDayCount: 1,
        }),
      ],
      { runTurn, now: () => clock },
    );
    const service = new IdeSchedulerService(deps);
    await service.tick(early);
    await flush();
    expect(runTurn).toHaveBeenCalledTimes(1);
    expect(map.get('sch.demo')?.lastDayKey).toBe('2026-11-02');
    // info 当日 10:00 仍应正常触发
    clock = NOW;
    await service.tick(NOW);
    await flush();
    expect(runTurn).toHaveBeenCalledTimes(2);
  });

  it('未到点不触发', async () => {
    const runTurn = jest.fn(async () => ({ ok: true, text: 'x' }));
    const { deps } = makeDeps(
      [
        makeTask({
          times: ['15:00'],
          lastRunAt: new Date(2026, 10, 2, 15, 0).getTime(),
        }),
      ],
      { runTurn },
    );
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    expect(runTurn).not.toHaveBeenCalled();
  });
});

describe('IdeSchedulerService.runNow', () => {
  it('任务不存在返回错误', async () => {
    const { deps } = makeDeps([]);
    const service = new IdeSchedulerService(deps);
    expect(await service.runNow('missing')).toEqual({
      ok: false,
      error: '任务不存在',
    });
  });

  it('停用任务拒绝手动执行', async () => {
    const { deps } = makeDeps([makeTask({ enabled: false })]);
    const service = new IdeSchedulerService(deps);
    expect(await service.runNow('sch.demo')).toEqual({
      ok: false,
      error: '任务已停用',
    });
  });

  it('运行中拒绝删除', async () => {
    let release: () => void = () => undefined;
    const pending = new Promise<{ ok: boolean; text: string }>((resolve) => {
      release = () => resolve({ ok: true, text: '完成' });
    });
    const { deps } = makeDeps([makeTask()], { runTurn: async () => pending });
    const service = new IdeSchedulerService(deps);
    await service.runNow('sch.demo');
    await expect(service.deleteTask('sch.demo')).rejects.toThrow(
      '任务正在运行',
    );
    release();
    await flush();
  });

  it('运行中拒绝重复执行', async () => {
    let release: () => void = () => undefined;
    const pending = new Promise<{ ok: boolean; text: string }>((resolve) => {
      release = () => resolve({ ok: true, text: '完成' });
    });
    const { deps } = makeDeps([makeTask()], {
      runTurn: async () => pending,
    });
    const service = new IdeSchedulerService(deps);
    expect(await service.runNow('sch.demo')).toEqual({ ok: true });
    expect(await service.runNow('sch.demo')).toEqual({
      ok: false,
      error: '任务正在运行',
    });
    release();
    await flush();
  });
});

describe('IdeSchedulerService 执行编排', () => {
  it('复用存活线程不新建', async () => {
    const { deps, actions } = makeDeps([makeTask()]);
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    expect(actions.some((item) => item.action === 'threads:create')).toBe(false);
  });

  it('线程失效时新建并命名', async () => {
    const { deps, actions, map } = makeDeps([makeTask({ threadId: null })], {
      isThreadAlive: async () => false,
    });
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    expect(actions.some((item) => item.action === 'threads:create')).toBe(true);
    expect(
      actions.some(
        (item) =>
          item.action === 'threads:rename' &&
          item.args[1] === '自主任务日报',
      ),
    ).toBe(true);
    expect(map.get('sch.demo')?.threadId).toBe('thread-new');
  });

  it('站点全部失败时不执行无头轮并记录失败', async () => {
    const runTurn = jest.fn(async () => ({ ok: true, text: 'x' }));
    const { deps, map, notify } = makeDeps([makeTask()], {
      fetchSites: async () => [
        { site: 'zhihu-hot', ok: false, items: [], error: 'HTTP 403' },
      ],
      runTurn,
    });
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    expect(runTurn).not.toHaveBeenCalled();
    expect(map.get('sch.demo')?.lastStatus).toBe('failed');
    expect(map.get('sch.demo')?.lastError).toBe('所有站点均未获取到数据');
    expect(notify).toHaveBeenCalled();
  });

  it('无头轮失败时记录失败并通知', async () => {
    const { deps, map, notify } = makeDeps([makeTask()], {
      runTurn: async () => ({ ok: false, text: '', error: '模型错误' }),
    });
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    expect(map.get('sch.demo')?.lastStatus).toBe('failed');
    expect(map.get('sch.demo')?.lastError).toBe('模型错误');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('推送失败不影响日报完成状态', async () => {
    const { deps, map } = makeDeps(
      [
        makeTask({
          pushTarget: {
            channelType: 'onebot',
            accountId: 'acc',
            externalChatId: 'group:1',
          },
        }),
      ],
      { pushReport: async () => ({ status: 'failed', error: '渠道未运行' }) },
    );
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    const task = map.get('sch.demo');
    expect(task?.lastStatus).toBe('completed');
    expect(task?.recentRuns[0].pushStatus).toBe('failed');
    expect(task?.recentRuns[0].pushError).toBe('渠道未运行');
  });

  it('完成通知点击聚焦日报线程', async () => {
    const { deps, focusThread, notify } = makeDeps([makeTask()]);
    const service = new IdeSchedulerService(deps);
    await service.tick(NOW);
    await flush();
    expect(notify).toHaveBeenCalledTimes(1);
    const payload = notify.mock.calls[0][0] as { onClick?: () => void };
    payload.onClick?.();
    expect(focusThread).toHaveBeenCalledWith('thread-1');
  });
});

describe('IdeSchedulerService CRUD', () => {
  it('保存任务校验失败抛错', async () => {
    const { deps } = makeDeps([]);
    const service = new IdeSchedulerService(deps);
    await expect(
      service.saveTask({ name: '', times: ['10:00'], sites: ['zhihu-hot'] }),
    ).rejects.toThrow('任务名称不能为空');
  });

  it('新建任务写入存储', async () => {
    const { deps, map } = makeDeps([]);
    const service = new IdeSchedulerService(deps);
    const task = await service.saveTask({
      name: '日报',
      times: ['10:00'],
      sites: ['zhihu-hot'],
    });
    expect(map.get(task.id)?.name).toBe('日报');
  });

  it('启停与删除任务', async () => {
    const { deps, map } = makeDeps([makeTask()]);
    const service = new IdeSchedulerService(deps);
    await service.setEnabled('sch.demo', false);
    expect(map.get('sch.demo')?.enabled).toBe(false);
    await service.deleteTask('sch.demo');
    expect(map.has('sch.demo')).toBe(false);
  });

  it('列表附带运行态与下次触发时间', async () => {
    const { deps } = makeDeps([makeTask({ times: ['15:00'] })]);
    const service = new IdeSchedulerService(deps);
    const views = await service.listTasks();
    expect(views[0].running).toBe(false);
    expect(views[0].nextRunAt).toBe(new Date(2026, 10, 3, 15, 0).getTime());
  });
});

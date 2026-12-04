/**
 * scheduledPromptService 单测：新增/列表/取消、投递落库、忙时退避与重载回读。
 */

import { ScheduledPromptService } from '../scheduledPromptService';
import type { ScheduledPromptServiceDeps } from '../scheduledPromptServiceDeps';
import type {
  ScheduledPromptTask,
  ScheduledPromptUsageSnapshot,
} from '../scheduledPromptTypes';

/** 固定当前时间（2026-11-03 10:00 本地） */
const NOW = new Date(2026, 10, 3, 10, 0, 0, 0).getTime();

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

/** 构造定时提示任务 */
function makeTask(patch: Partial<ScheduledPromptTask> = {}): ScheduledPromptTask {
  return {
    id: 'spr.demo',
    kind: 'prompt',
    prompt: '提醒我喝水',
    source: 'clock',
    expression: '10:00',
    dueAt: NOW,
    status: 'pending',
    threadId: 'thread-1',
    attemptCount: 0,
    lastAttemptAt: null,
    lastError: null,
    deliveredAt: null,
    createdAt: NOW - 1000,
    updatedAt: NOW - 1000,
    ...patch,
  };
}

/** 构造测试依赖 */
function makeDeps(
  tasks: ScheduledPromptTask[],
  overrides: Partial<ScheduledPromptServiceDeps> = {},
): {
  deps: ScheduledPromptServiceDeps;
  map: Map<string, ScheduledPromptTask>;
  notify: jest.Mock;
  focusThread: jest.Mock;
} {
  const map = new Map(tasks.map((task) => [task.id, { ...task }]));
  const notify = jest.fn();
  const focusThread = jest.fn();
  const deps: ScheduledPromptServiceDeps = {
    store: {
      list: async () => [...map.values()].map((task) => ({ ...task })),
      getById: async (id) => {
        const task = map.get(id);
        return task ? { ...task } : null;
      },
      upsert: async (task) => {
        map.set(task.id, { ...task });
      },
    },
    runChatRpcAction: async () => ({ ok: true, id: 'thread-new' }),
    runTurn: async () => ({ ok: true, text: 'ok' }),
    isThreadAlive: async () => true,
    registerWindowRoot: () => undefined,
    resolveUserDataDir: () => 'D:/tmp/yuna',
    notify,
    focusThread,
    readUsageSnapshot: async () => null,
    now: () => NOW,
    ...overrides,
  };
  return { deps, map, notify, focusThread };
}

describe('ScheduledPromptService CRUD', () => {
  it('新增时长提示并持久化 kind 与触发点', async () => {
    const { deps, map } = makeDeps([]);
    const service = new ScheduledPromptService(deps);
    const view = await service.addPrompt({ prompt: '休息一下', when: '2h30m' });
    expect(view.kind).toBe('prompt');
    expect(view.source).toBe('duration');
    expect(view.dueAt).toBe(NOW + 2 * 3_600_000 + 30 * 60_000);
    expect(map.get(view.id)?.status).toBe('pending');
  });

  it('列表按触发时间升序', async () => {
    const { deps } = makeDeps([
      makeTask({ id: 'b', dueAt: NOW + 2000 }),
      makeTask({ id: 'a', dueAt: NOW + 1000 }),
    ]);
    const service = new ScheduledPromptService(deps);
    const list = await service.listPrompts();
    expect(list.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('取消待执行提示', async () => {
    const { deps, map } = makeDeps([makeTask()]);
    const service = new ScheduledPromptService(deps);
    const view = await service.cancelPrompt('spr.demo');
    expect(view.status).toBe('cancelled');
    expect(map.get('spr.demo')?.status).toBe('cancelled');
    expect(await service.listPrompts()).toEqual([]);
  });

  it('取消不存在或已结束任务报错', async () => {
    const { deps } = makeDeps([makeTask({ status: 'delivered' })]);
    const service = new ScheduledPromptService(deps);
    await expect(service.cancelPrompt('missing')).rejects.toThrow(
      '定时提示不存在',
    );
    await expect(service.cancelPrompt('spr.demo')).rejects.toThrow(
      '定时提示已结束',
    );
  });

  it('reset 无额度数据时新增失败', async () => {
    const { deps } = makeDeps([]);
    const service = new ScheduledPromptService(deps);
    await expect(
      service.addPrompt({ prompt: '额度恢复后提醒', when: 'reset' }),
    ).rejects.toThrow('当前没有可用的额度重置时间');
  });

  it('reset 有额度快照时按重置点新增', async () => {
    const usage: ScheduledPromptUsageSnapshot = {
      blockedUntil: NOW + 3_600_000,
      windows: [],
    };
    const { deps } = makeDeps([], { readUsageSnapshot: async () => usage });
    const service = new ScheduledPromptService(deps);
    const view = await service.addPrompt({ prompt: '额度恢复', when: 'reset' });
    expect(view.source).toBe('reset');
    expect(view.dueAt).toBe(NOW + 3_600_000);
  });
});

describe('ScheduledPromptService.tick', () => {
  it('到点投递并写回已送达状态', async () => {
    const { deps, map, notify } = makeDeps([makeTask()]);
    const service = new ScheduledPromptService(deps);
    await service.tick(NOW);
    await flush();
    const task = map.get('spr.demo');
    expect(task?.status).toBe('delivered');
    expect(task?.deliveredAt).toBe(NOW);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('未到点不投递', async () => {
    const runTurn = jest.fn(async () => ({ ok: true, text: 'ok' }));
    const { deps } = makeDeps([makeTask({ dueAt: NOW + 10_000 })], { runTurn });
    const service = new ScheduledPromptService(deps);
    await service.tick(NOW);
    await flush();
    expect(runTurn).not.toHaveBeenCalled();
  });

  it('已有投递占用时按固定退避顺延', async () => {
    let release: () => void = () => undefined;
    const pending = new Promise<{ ok: boolean; text: string }>((resolve) => {
      release = () => resolve({ ok: true, text: 'ok' });
    });
    const { deps, map } = makeDeps(
      [makeTask({ id: 'first' }), makeTask({ id: 'second', dueAt: NOW })],
      { runTurn: async () => pending },
    );
    const service = new ScheduledPromptService(deps);
    await service.tick(NOW);
    const second = map.get('second');
    expect(second?.status).toBe('pending');
    expect(second?.dueAt).toBe(NOW + 2_000);
    expect(second?.attemptCount).toBe(1);
    release();
    await flush();
    expect(map.get('first')?.status).toBe('delivered');
  });

  it('取消的任务不会被投递结果复活', async () => {
    const { deps, map } = makeDeps([makeTask()]);
    const service = new ScheduledPromptService(deps);
    const pending = service.tick(NOW);
    await service.cancelPrompt('spr.demo');
    await pending;
    await flush();
    expect(map.get('spr.demo')?.status).toBe('cancelled');
  });
});

describe('ScheduledPromptService 持久化重载', () => {
  it('新实例从同一存储回读任务', async () => {
    const { deps, map } = makeDeps([]);
    const first = new ScheduledPromptService(deps);
    const view = await first.addPrompt({ prompt: '喝水', when: '14:05' });
    const second = new ScheduledPromptService(deps);
    const list = await second.listPrompts();
    expect(list.find((item) => item.id === view.id)?.prompt).toBe('喝水');
    expect(map.get(view.id)?.kind).toBe('prompt');
  });
});

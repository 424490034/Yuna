/**
 * usePetTodoReminders — 档位命中即气泡/念出并标记一次；同一档位不重复打扰。
 *
 * 覆盖：命中档位触发一次、同档位第二轮不再触发（落盘 fireTiers 与会话级双重去重）、
 * 睡中静默、提醒总开关关闭时静默、面板打开时只气泡不念出。
 */

// info RPC 以桩替代，按待办列表返回数据并记录 update 调用
const mockRpc = {
  todos: [] as unknown[],
  updates: [] as Array<Record<string, unknown>>,
};

jest.mock('../../../../../../apis/ai/petDesktop', () => ({
  usePetTodosRpc: () => [
    {},
    jest.fn(async (config: { data: Record<string, unknown> }) => {
      const body = config.data;
      if (body.action === 'todos:list') {
        return { data: { ok: true, todos: mockRpc.todos } };
      }
      mockRpc.updates.push(body);
      return { data: { ok: true } };
    }),
  ],
}));

import { act, renderHook } from '@testing-library/react';
import type { PetSettings } from '../../../../../../../../main/utils/petDesktop/petSettings';
import type { PetTodo } from '../../../../../../../../main/utils/petDesktop/petTodosModel';
import { usePetTodoReminders } from '../usePetTodoReminders';

/** 基准当前时刻 */
const NOW = Date.now();
/** 整点小时毫秒 */
const HOUR = 60 * 60 * 1000;

/** 构造待办（默认 3 小时后到期，命中 4h 档） */
const buildTodo = (patch: Partial<PetTodo> = {}): PetTodo => ({
  id: patch.id ?? 'todo-1',
  title: patch.title ?? '交季度报告',
  done: patch.done ?? false,
  createdAt: 1,
  updatedAt: 1,
  dueAt: patch.dueAt ?? NOW + 3 * HOUR,
  ...(patch.firedTiers !== undefined ? { firedTiers: patch.firedTiers } : {}),
});

/** 构造设置（提醒/播报开关可覆盖） */
const buildSettings = (patch: Partial<PetSettings> = {}): PetSettings =>
  ({
    enabled: true,
    bubbleNotice: true,
    notificationsEnabled: true,
    voiceAnnounceEnabled: true,
    voiceAnnounceInteraction: true,
    ...patch,
  } as PetSettings);

/** 等待微任务队列（轮询为 setInterval + async） */
const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('usePetTodoReminders 梯度提醒', () => {
  beforeEach(() => {
    mockRpc.todos = [];
    mockRpc.updates = [];
  });

  /** 挂载 hook 并推进一个轮询周期 */
  const mountAndTick = async (options: {
    settings: PetSettings;
    paused?: boolean;
    sleeping?: boolean;
    say: jest.Mock;
    announce: jest.Mock;
  }) => {
    jest.useFakeTimers();
    const hook = renderHook(() =>
      usePetTodoReminders({
        petId: 'main',
        settingsRef: { current: options.settings },
        say: options.say,
        announce: options.announce,
        paused: () => options.paused === true,
        sleeping: () => options.sleeping === true,
      }),
    );
    await act(async () => {
      jest.advanceTimersByTime(60 * 1000);
    });
    await flush();
    return hook;
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  test('命中档位：气泡 + 念出各一次，并回写已触发档位', async () => {
    mockRpc.todos = [buildTodo()];
    const say = jest.fn();
    const announce = jest.fn();
    await mountAndTick({ settings: buildSettings(), say, announce });
    expect(say).toHaveBeenCalledTimes(1);
    expect(say.mock.calls[0][1]).toContain('交季度报告');
    expect(announce).toHaveBeenCalledTimes(1);
    // info 标记已触发档位落盘（同一档位下次不再提醒）
    expect(mockRpc.updates).toContainEqual({
      action: 'todos:update',
      petId: 'main',
      id: 'todo-1',
      markFiredTier: '4h',
    });
  });

  test('同一档位第二轮不重复提醒（列表仍返回未标记时由会话级集合兜底）', async () => {
    mockRpc.todos = [buildTodo()];
    const say = jest.fn();
    const announce = jest.fn();
    jest.useFakeTimers();
    renderHook(() =>
      usePetTodoReminders({
        petId: 'main',
        settingsRef: { current: buildSettings() },
        say,
        announce,
        paused: () => false,
        sleeping: () => false,
      }),
    );
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        jest.advanceTimersByTime(60 * 1000);
      });
      await flush();
    }
    expect(say).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  test('已落盘 firedTiers 的待办不再提醒', async () => {
    mockRpc.todos = [buildTodo({ firedTiers: ['4h'] })];
    const say = jest.fn();
    const announce = jest.fn();
    await mountAndTick({ settings: buildSettings(), say, announce });
    expect(say).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  test('睡中静默（不气泡也不念出，醒来后可再提醒）', async () => {
    mockRpc.todos = [buildTodo()];
    const say = jest.fn();
    const announce = jest.fn();
    await mountAndTick({ settings: buildSettings(), sleeping: true, say, announce });
    expect(say).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  test('面板打开时只气泡不念出', async () => {
    mockRpc.todos = [buildTodo()];
    const say = jest.fn();
    const announce = jest.fn();
    await mountAndTick({ settings: buildSettings(), paused: true, say, announce });
    expect(say).toHaveBeenCalledTimes(1);
    expect(announce).not.toHaveBeenCalled();
  });

  test('提醒总开关关闭时不打扰但仍记录档位', async () => {
    mockRpc.todos = [buildTodo()];
    const say = jest.fn();
    const announce = jest.fn();
    await mountAndTick({
      settings: buildSettings({ notificationsEnabled: false }),
      say,
      announce,
    });
    expect(say).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
    expect(mockRpc.updates).toContainEqual({
      action: 'todos:update',
      petId: 'main',
      id: 'todo-1',
      markFiredTier: '4h',
    });
  });

  test('仅气泡开关关闭时仍念出', async () => {
    mockRpc.todos = [buildTodo()];
    const say = jest.fn();
    const announce = jest.fn();
    await mountAndTick({ settings: buildSettings({ bubbleNotice: false }), say, announce });
    expect(say).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledTimes(1);
  });
});

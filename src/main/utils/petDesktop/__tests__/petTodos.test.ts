/**
 * 桌宠待办：排序 / 提醒档位（含同档去重）/ 入参校验 / 落盘 CRUD。
 *
 * @jest-environment node
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** electron mock 共享夹具（userData 根目录按用例重设） */
const mockState = { userDataDir: '' };

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => mockState.userDataDir) },
}));

import {
  createTodo,
  deleteTodo,
  listTodos,
  PET_TODO_TITLE_MAX,
  pickDueReminder,
  sortTodos,
  toggleTodo,
  updateTodo,
  validateTodoInput,
  type PetTodo,
} from '../petTodos';

/** 整点小时毫秒 */
const HOUR = 60 * 60 * 1000;
/** 整点分钟毫秒 */
const MINUTE = 60 * 1000;
/** 基准当前时刻 */
const NOW = 1_800_000_000_000;

/** 构造待办条目 */
const buildTodo = (patch: Partial<PetTodo>): PetTodo => ({
  id: patch.id ?? 'todo-1',
  title: patch.title ?? '测试待办',
  done: patch.done ?? false,
  createdAt: patch.createdAt ?? 1,
  updatedAt: patch.updatedAt ?? 1,
  ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
  ...(patch.firedTiers !== undefined ? { firedTiers: patch.firedTiers } : {}),
});

beforeAll(async () => {
  mockState.userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pet-todos-'));
});

afterAll(async () => {
  await fs.rm(mockState.userDataDir, { recursive: true, force: true });
});

describe('sortTodos 排序', () => {
  test('未完成在前；同组到期近的靠前；无期限垫底', () => {
    const sorted = sortTodos([
      buildTodo({ id: 'done-due', done: true, dueAt: NOW + 1 }),
      buildTodo({ id: 'later', dueAt: NOW + 2 * HOUR }),
      buildTodo({ id: 'none', createdAt: 5 }),
      buildTodo({ id: 'soon', dueAt: NOW + MINUTE }),
      buildTodo({ id: 'done-none', done: true }),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['soon', 'later', 'none', 'done-due', 'done-none']);
  });
});

describe('validateTodoInput 入参校验', () => {
  test('空标题拒绝，超长标题截断', () => {
    expect(validateTodoInput({ title: '   ' })).toEqual({ ok: false, error: 'invalid-title' });
    /** 超长标题校验结果 */
    const result = validateTodoInput({ title: 'x'.repeat(PET_TODO_TITLE_MAX + 20) });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.title).toHaveLength(PET_TODO_TITLE_MAX);
    }
  });

  test('到期时间非法拒绝，合法数值与空值放行', () => {
    expect(validateTodoInput({ title: '买菜', dueAt: 'tomorrow' })).toEqual({
      ok: false,
      error: 'invalid-due',
    });
    expect(validateTodoInput({ title: '买菜', dueAt: 0 })).toEqual({
      ok: false,
      error: 'invalid-due',
    });
    expect(validateTodoInput({ title: '买菜', dueAt: NOW })).toEqual({
      ok: true,
      value: { title: '买菜', dueAt: NOW },
    });
    // info 无到期时间时不下发 dueAt 字段
    expect(validateTodoInput({ title: '买菜', dueAt: null })).toEqual({
      ok: true,
      value: { title: '买菜' },
    });
  });
});

describe('pickDueReminder 提醒档位', () => {
  test('无期限 / 已完成 / 超出 7 天窗口不提醒', () => {
    expect(pickDueReminder(buildTodo({}), NOW)).toBeNull();
    expect(pickDueReminder(buildTodo({ dueAt: NOW + HOUR, done: true }), NOW)).toBeNull();
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 10 * 24 * HOUR }), NOW)).toBeNull();
    expect(pickDueReminder(buildTodo({ dueAt: NOW - 8 * 24 * HOUR }), NOW)).toBeNull();
  });

  test('梯度档位：24h/12h/4h/1h/20m/5m 按剩余时间命中', () => {
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 30 * HOUR }), NOW)).toBeNull();
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 23 * HOUR }), NOW)).toBe('24h');
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 11 * HOUR }), NOW)).toBe('12h');
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 3 * HOUR }), NOW)).toBe('4h');
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 30 * MINUTE }), NOW)).toBe('1h');
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 10 * MINUTE }), NOW)).toBe('20m');
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 3 * MINUTE }), NOW)).toBe('5m');
  });

  test('同一档位只触发一次（依赖已触发档位记录）', () => {
    /** 已触发 24h 的待办 */
    const fired = buildTodo({ dueAt: NOW + 23 * HOUR, firedTiers: ['24h'] });
    expect(pickDueReminder(fired, NOW)).toBeNull();
    // info 进入更近档位后可再次触发，且只返回新档位
    expect(pickDueReminder(fired, NOW + 12 * HOUR)).toBe('12h');
  });

  test('逾期档位：30 分钟窗口内静默，之后 30m/6h 各一次', () => {
    expect(pickDueReminder(buildTodo({ dueAt: NOW - 10 * MINUTE }), NOW)).toBeNull();
    expect(pickDueReminder(buildTodo({ dueAt: NOW - 40 * MINUTE }), NOW)).toBe('overdue-30m');
    expect(
      pickDueReminder(
        buildTodo({ dueAt: NOW - 40 * MINUTE, firedTiers: ['overdue-30m'] }),
        NOW,
      ),
    ).toBeNull();
    expect(pickDueReminder(buildTodo({ dueAt: NOW - 7 * HOUR }), NOW)).toBe('overdue-6h');
    expect(
      pickDueReminder(
        buildTodo({ dueAt: NOW - 7 * HOUR, firedTiers: ['overdue-30m', 'overdue-6h'] }),
        NOW,
      ),
    ).toBeNull();
  });

  test('延迟补发：跨过多个档位时只补最近一次', () => {
    // info 剩余 3 小时（此前 24h/12h 档位已错过）只补 4h 档
    expect(pickDueReminder(buildTodo({ dueAt: NOW + 3 * HOUR }), NOW)).toBe('4h');
  });
});

describe('petTodos 落盘 CRUD', () => {
  test('新增后读回并按排序；文件落在 userData/pet-todos/<petId>.json', async () => {
    const created = await createTodo('main', { title: '写周报', dueAt: NOW + HOUR });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const listed = await listTodos('main');
    expect(listed.map((item) => item.title)).toEqual(['写周报']);
    expect(listed[0].id).toBe(created.todo.id);
    expect(listed[0].done).toBe(false);
    /** 落盘文件存在且可解析 */
    const file = path.join(mockState.userDataDir, 'pet-todos', 'main.json');
    const raw = JSON.parse(await fs.readFile(file, 'utf-8')) as { todos: PetTodo[] };
    expect(raw.todos).toHaveLength(1);
  });

  test('非法标题拒绝，非法 petId 读空且拒绝写入', async () => {
    expect(await createTodo('main', { title: '  ' })).toEqual({
      ok: false,
      error: 'invalid-title',
    });
    expect(await listTodos('../escape')).toEqual([]);
    expect(await createTodo('', { title: '越权' })).toEqual({
      ok: false,
      error: 'invalid-pet-id',
    });
  });

  test('更新标题/到期/已触发档位；未知 id 报 not-found', async () => {
    const created = await createTodo('main', { title: '旧标题', dueAt: NOW });
    if (!created.ok) {
      throw new Error('创建失败');
    }
    const updated = await updateTodo('main', created.todo.id, {
      title: '新标题',
      markFiredTier: '24h',
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) {
      return;
    }
    expect(updated.todo.title).toBe('新标题');
    expect(updated.todo.firedTiers).toEqual(['24h']);
    // info 同档位重复标记不重复写入
    const again = await updateTodo('main', created.todo.id, { markFiredTier: '24h' });
    expect(again.ok && again.todo.firedTiers).toEqual(['24h']);
    expect(await updateTodo('main', 'ghost', { done: true })).toEqual({
      ok: false,
      error: 'not-found',
    });
  });

  test('勾选完成再次切换回来，排序随完成态变化', async () => {
    const created = await createTodo('main', { title: '可切换' });
    if (!created.ok) {
      throw new Error('创建失败');
    }
    const toggled = await toggleTodo('main', created.todo.id);
    expect(toggled.ok && toggled.todo.done).toBe(true);
    const back = await toggleTodo('main', created.todo.id);
    expect(back.ok && back.todo.done).toBe(false);
  });

  test('删除幂等（重复删除仍成功）', async () => {
    const created = await createTodo('main', { title: '待删除' });
    if (!created.ok) {
      throw new Error('创建失败');
    }
    expect(await deleteTodo('main', created.todo.id)).toEqual({ ok: true });
    expect(await deleteTodo('main', created.todo.id)).toEqual({ ok: true });
    expect((await listTodos('main')).some((item) => item.id === created.todo.id)).toBe(false);
  });
});

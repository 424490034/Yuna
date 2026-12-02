/**
 * petTodosRpc — 待办 CRUD 动作分发测试（入参校验 / 错误码透传 / 未知动作）。
 *
 * @jest-environment node
 */

// info 落盘层以桩替代，断言 handler 的归一化入参、响应形状与错误码透传
jest.mock('../../../../../petDesktop/petTodos', () => ({
  listTodos: jest.fn(),
  createTodo: jest.fn(),
  updateTodo: jest.fn(),
  deleteTodo: jest.fn(),
  toggleTodo: jest.fn(),
}));

import petTodosRpc from '../petTodosRpc';
import * as todos from '../../../../../petDesktop/petTodos';

/** 构造请求（body 直传） */
const call = (body: Record<string, unknown>) =>
  petTodosRpc({ requestBody: { body }, responseBody: {} } as never);

/** 样例待办 */
const sampleTodo = {
  id: 'todo-1',
  title: '写周报',
  done: false,
  createdAt: 1,
  updatedAt: 1,
};

describe('petTodosRpc 动作分发', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('todos:list 返回排序后的待办列表', async () => {
    (todos.listTodos as jest.Mock).mockResolvedValue([sampleTodo]);
    const resp = await call({ action: 'todos:list', petId: 'main' });
    expect(todos.listTodos).toHaveBeenCalledWith('main');
    expect(resp).toEqual({ ok: true, todos: [sampleTodo] });
  });

  test('todos:create 归一化标题与到期时间', async () => {
    (todos.createTodo as jest.Mock).mockResolvedValue({ ok: true, todo: sampleTodo });
    const resp = await call({
      action: 'todos:create',
      petId: ' main ',
      title: '写周报',
      dueAt: 1_800_000_000_000,
    });
    expect(todos.createTodo).toHaveBeenCalledWith('main', {
      title: '写周报',
      dueAt: 1_800_000_000_000,
    });
    expect(resp).toEqual({ ok: true, todo: sampleTodo });
  });

  test('todos:create 透传校验失败错误码', async () => {
    (todos.createTodo as jest.Mock).mockResolvedValue({ ok: false, error: 'invalid-title' });
    expect(await call({ action: 'todos:create', petId: 'main', title: '' })).toEqual({
      ok: false,
      error: 'invalid-title',
    });
  });

  test('todos:update 仅透传已提供字段', async () => {
    (todos.updateTodo as jest.Mock).mockResolvedValue({ ok: true, todo: sampleTodo });
    await call({ action: 'todos:update', petId: 'main', id: 'todo-1', done: true });
    expect(todos.updateTodo).toHaveBeenCalledWith('main', 'todo-1', { done: true });
    // info 到期清空（null）也要透传
    await call({ action: 'todos:update', petId: 'main', id: 'todo-1', dueAt: null });
    expect(todos.updateTodo).toHaveBeenLastCalledWith('main', 'todo-1', { dueAt: null });
    // info 标记已触发档位透传
    await call({
      action: 'todos:update',
      petId: 'main',
      id: 'todo-1',
      markFiredTier: '24h',
    });
    expect(todos.updateTodo).toHaveBeenLastCalledWith('main', 'todo-1', { markFiredTier: '24h' });
  });

  test('todos:delete 幂等成功；todos:toggle 返回新条目', async () => {
    (todos.deleteTodo as jest.Mock).mockResolvedValue({ ok: true });
    expect(await call({ action: 'todos:delete', petId: 'main', id: 'todo-1' })).toEqual({
      ok: true,
    });
    expect(todos.deleteTodo).toHaveBeenCalledWith('main', 'todo-1');
    (todos.toggleTodo as jest.Mock).mockResolvedValue({
      ok: true,
      todo: { ...sampleTodo, done: true },
    });
    expect(await call({ action: 'todos:toggle', petId: 'main', id: 'todo-1' })).toEqual({
      ok: true,
      todo: { ...sampleTodo, done: true },
    });
  });

  test('缺 petId 拒绝；缺 id 拒绝', async () => {
    expect(await call({ action: 'todos:list' })).toEqual({
      ok: false,
      error: 'invalid-pet-id',
    });
    expect(await call({ action: 'todos:delete', petId: 'main' })).toEqual({
      ok: false,
      error: 'invalid-id',
    });
    expect(todos.deleteTodo).not.toHaveBeenCalled();
  });

  test('未知动作显式报错', async () => {
    expect(await call({ action: 'todos:nope', petId: 'main' })).toEqual({
      ok: false,
      error: 'invalid-action',
    });
  });
});

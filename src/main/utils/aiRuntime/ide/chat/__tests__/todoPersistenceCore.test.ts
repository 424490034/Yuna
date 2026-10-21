/**
 * todoPersistenceCore 测试 — 待办持久化读写。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTodoList, saveTodoList, todoPersistPath } from '../todoPersistenceCore';

describe('todoPersistenceCore 待办持久化', () => {
  let root = '';

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'yuna-todo-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('写入后可读回待办列表', () => {
    const items = [{ content: '修复空指针', status: 'pending' as const, activeForm: '修复空指针' }];
    expect(saveTodoList(root, 'thread-1', items)).toBe(true);
    expect(loadTodoList(root, 'thread-1')).toEqual(items);
  });

  it('文件路径落在工作区待办目录', () => {
    expect(todoPersistPath(root, 'thread-1')).toContain(join('.yuna', 'local', 'todos'));
  });

  it('文件不存在时返回 null', () => {
    expect(loadTodoList(root, 'missing')).toBeNull();
  });

  it('内容损坏时返回 null（不抛错）', () => {
    const path = todoPersistPath(root, 'broken');
    saveTodoList(root, 'broken', []);
    writeFileSync(path, '{not json', 'utf8');
    expect(loadTodoList(root, 'broken')).toBeNull();
  });

  it('空列表写入后可读回空数组', () => {
    expect(saveTodoList(root, 'thread-empty', [])).toBe(true);
    expect(loadTodoList(root, 'thread-empty')).toEqual([]);
  });

  it('落盘内容为 JSON 且含 threadId', () => {
    saveTodoList(root, 'thread-2', [
      { content: 'A', status: 'pending' as const, activeForm: 'A' },
    ]);
    const raw = readFileSync(todoPersistPath(root, 'thread-2'), 'utf8');
    expect(JSON.parse(raw).threadId).toBe('thread-2');
  });
});

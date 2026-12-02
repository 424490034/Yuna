/**
 * petTodosStore — 待办文件读写：原子写、脏值归一化、实例 id 防穿越。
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

import { getPetTodoDir, isValidPetId, readTodoFile, writeTodoFile } from '../petTodosStore';

beforeAll(async () => {
  mockState.userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pet-todos-store-'));
});

afterAll(async () => {
  await fs.rm(mockState.userDataDir, { recursive: true, force: true });
});

describe('petTodosStore 文件读写', () => {
  test('实例 id 形状校验（拒绝目录穿越）', () => {
    expect(isValidPetId('main')).toBe(true);
    expect(isValidPetId('pet-1_a')).toBe(true);
    expect(isValidPetId('../escape')).toBe(false);
    expect(isValidPetId('a/b')).toBe(false);
    expect(isValidPetId('')).toBe(false);
  });

  test('写入后读回；文件位于 userData/pet-todos/<petId>.json', async () => {
    const ok = await writeTodoFile('main', [
      { id: 'a', title: '第一条', done: false, createdAt: 1, updatedAt: 1, dueAt: 1000 },
    ]);
    expect(ok).toBe(true);
    const file = path.join(getPetTodoDir(), 'main.json');
    const raw = JSON.parse(await fs.readFile(file, 'utf-8')) as { todos: unknown[] };
    expect(raw.todos).toHaveLength(1);
    expect(await readTodoFile('main')).toEqual([
      { id: 'a', title: '第一条', done: false, createdAt: 1, updatedAt: 1, dueAt: 1000 },
    ]);
  });

  test('缺失文件与非法实例 id 读空', async () => {
    expect(await readTodoFile('ghost')).toEqual([]);
    expect(await readTodoFile('../escape')).toEqual([]);
    expect(await writeTodoFile('../escape', [])).toBe(false);
  });

  test('脏数据归一：非法条目丢弃、非法档位丢弃', async () => {
    const file = path.join(getPetTodoDir(), 'dirty.json');
    await fs.writeFile(
      file,
      JSON.stringify({
        todos: [
          { id: '', title: '缺 id' },
          { id: 'ok', title: '合法', done: true, createdAt: 5, updatedAt: 6, dueAt: -1, firedTiers: ['24h', 'bad'] },
        ],
      }),
      'utf-8',
    );
    expect(await readTodoFile('dirty')).toEqual([
      {
        id: 'ok',
        title: '合法',
        done: true,
        createdAt: 5,
        updatedAt: 6,
        firedTiers: ['24h'],
      },
    ]);
  });

  test('损坏 JSON 读空不抛错', async () => {
    await fs.writeFile(path.join(getPetTodoDir(), 'broken.json'), '{not-json', 'utf-8');
    expect(await readTodoFile('broken')).toEqual([]);
  });
});

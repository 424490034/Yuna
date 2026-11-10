/**
 * personaLorebookState 单测：状态归一、串行保存与过期清理。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeLorebookStateFile,
  readLorebookThreadState,
  saveLorebookThreadState,
} from '../personaLorebookState';
import { PersonaStore } from '../personaStore';
import type { LorebookThreadState } from '../personaLorebookTypes';

/** 构造测试存储 */
async function makeStore(): Promise<{ store: PersonaStore; cleanup: () => Promise<void> }> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-persona-lorebook-'));
  return {
    store: new PersonaStore({
      root: path.join(base, 'personas'),
      legacyRoot: path.join(base, 'personality'),
    }),
    cleanup: async () => {
      await fs.rm(base, { recursive: true, force: true });
    },
  };
}

/** 构造线程状态 */
function makeState(turn = 3): LorebookThreadState {
  return {
    turn,
    sticky: { a: { start: turn, end: turn + 2, protected: false } },
    cooldown: { a: { start: turn, end: turn + 3, protected: false } },
    updatedAt: Date.now(),
  };
}

describe('normalizeLorebookStateFile', () => {
  it('丢弃非法效果并归一负数字段', () => {
    const file = normalizeLorebookStateFile({
      threads: {
        t1: {
          turn: -5,
          sticky: { bad: { start: 'x', end: 1 }, good: { start: 1, end: 2, protected: true } },
          cooldown: null,
          updatedAt: -1,
        },
      },
    });
    expect(file.version).toBe(1);
    expect(file.threads.t1.turn).toBe(0);
    expect(file.threads.t1.sticky).toEqual({ good: { start: 1, end: 2, protected: true } });
    expect(file.threads.t1.cooldown).toEqual({});
    expect(file.threads.t1.updatedAt).toBe(0);
  });

  it('空值返回空线程表', () => {
    expect(normalizeLorebookStateFile(null)).toEqual({ version: 1, threads: {} });
  });
});

describe('read/saveLorebookThreadState', () => {
  it('空线程标识不落盘并返回空状态', async () => {
    const { store, cleanup } = await makeStore();
    try {
      const state = await readLorebookThreadState('p1', '', store);
      expect(state.turn).toBe(0);
      await saveLorebookThreadState('p1', '', makeState(), store);
      expect(await store.readLorebookState('p1')).toBeNull();
    } finally {
      await cleanup();
    }
  });

  it('保存后可读回同一状态', async () => {
    const { store, cleanup } = await makeStore();
    try {
      const state = makeState(7);
      await saveLorebookThreadState('p1', 'thread-a', state, store);
      expect(await readLorebookThreadState('p1', 'thread-a', store)).toEqual(state);
    } finally {
      await cleanup();
    }
  });

  it('保存时清理过期线程', async () => {
    const { store, cleanup } = await makeStore();
    try {
      await store.writeLorebookState('p1', {
        version: 1,
        threads: {
          stale: { turn: 1, sticky: {}, cooldown: {}, updatedAt: 0 },
        },
      });
      await saveLorebookThreadState('p1', 'fresh', makeState(), store);
      const raw = (await store.readLorebookState('p1')) as {
        threads: Record<string, unknown>;
      };
      expect(raw.threads.stale).toBeUndefined();
      expect(raw.threads.fresh).toBeDefined();
    } finally {
      await cleanup();
    }
  });
});

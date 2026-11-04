/**
 * onebotOperationsStore：运营玩法状态的 JSON 持久化。
 *
 * 按账号一文件存储，读写失败时回退空状态，避免影响消息主链路。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import { app } from 'electron';

import {
  createEmptyOperationsState,
  type OneBotOperationsState,
} from './onebotOperationsCore';

/** 默认存储目录 */
function defaultRootDir(): string {
  return path.join(app.getPath('userData'), 'channels', 'onebot-operations');
}

/** 账号目录安全化 */
function sanitizeAccountId(accountId: string): string {
  const cleaned = accountId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || '_';
}

/** 账号状态文件路径 */
export function operationsFilePath(accountId: string, rootDir?: string): string {
  return path.join(
    rootDir ?? defaultRootDir(),
    `${sanitizeAccountId(accountId)}.json`,
  );
}

/** 校验并归一化状态 */
function normalizeState(raw: unknown): OneBotOperationsState {
  const state = createEmptyOperationsState();
  if (!raw || typeof raw !== 'object') {
    return state;
  }
  const source = raw as Partial<OneBotOperationsState>;
  if (source.points && typeof source.points === 'object') {
    for (const [key, value] of Object.entries(source.points)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        state.points[key] = value;
      }
    }
  }
  if (source.checkins && typeof source.checkins === 'object') {
    for (const [key, value] of Object.entries(source.checkins)) {
      if (!value || typeof value !== 'object') {
        continue;
      }
      const record = value as { date?: unknown; streak?: unknown };
      if (typeof record.date === 'string' && typeof record.streak === 'number') {
        state.checkins[key] = { date: record.date, streak: record.streak };
      }
    }
  }
  if (source.chains && typeof source.chains === 'object') {
    for (const [key, value] of Object.entries(source.chains)) {
      if (!value || typeof value !== 'object') {
        continue;
      }
      const record = value as {
        lastWord?: unknown;
        userId?: unknown;
        updatedAt?: unknown;
      };
      if (
        typeof record.lastWord === 'string' &&
        typeof record.userId === 'string' &&
        typeof record.updatedAt === 'number'
      ) {
        state.chains[key] = {
          lastWord: record.lastWord,
          userId: record.userId,
          updatedAt: record.updatedAt,
        };
      }
    }
  }
  if (source.polls && typeof source.polls === 'object') {
    for (const [key, value] of Object.entries(source.polls)) {
      if (!value || typeof value !== 'object') {
        continue;
      }
      const record = value as {
        id?: unknown;
        title?: unknown;
        options?: unknown;
        votes?: unknown;
        createdBy?: unknown;
        createdAt?: unknown;
      };
      if (
        typeof record.id === 'string' &&
        typeof record.title === 'string' &&
        Array.isArray(record.options) &&
        record.options.every((option) => typeof option === 'string') &&
        typeof record.createdBy === 'string' &&
        typeof record.createdAt === 'number'
      ) {
        const votes: Record<string, number> = {};
        if (record.votes && typeof record.votes === 'object') {
          for (const [userId, choice] of Object.entries(record.votes)) {
            if (typeof choice === 'number' && Number.isFinite(choice)) {
              votes[userId] = choice;
            }
          }
        }
        state.polls[key] = {
          id: record.id,
          title: record.title,
          options: record.options,
          votes,
          createdBy: record.createdBy,
          createdAt: record.createdAt,
        };
      }
    }
  }
  if (source.todos && typeof source.todos === 'object') {
    for (const [key, value] of Object.entries(source.todos)) {
      if (!Array.isArray(value)) {
        continue;
      }
      const items: OneBotOperationsState['todos'][string] = [];
      for (const raw of value) {
        if (!raw || typeof raw !== 'object') {
          continue;
        }
        const record = raw as {
          id?: unknown;
          text?: unknown;
          done?: unknown;
          createdBy?: unknown;
          createdAt?: unknown;
        };
        if (
          typeof record.id === 'string' &&
          typeof record.text === 'string' &&
          typeof record.done === 'boolean' &&
          typeof record.createdBy === 'string' &&
          typeof record.createdAt === 'number'
        ) {
          items.push({
            id: record.id,
            text: record.text,
            done: record.done,
            createdBy: record.createdBy,
            createdAt: record.createdAt,
          });
        }
      }
      state.todos[key] = items;
    }
  }
  return state;
}

/** 读取账号状态，缺失或损坏时返回空状态 */
export async function loadOperationsState(
  accountId: string,
  rootDir?: string,
): Promise<OneBotOperationsState> {
  try {
    const raw = await fs.readFile(operationsFilePath(accountId, rootDir), 'utf-8');
    return normalizeState(JSON.parse(raw));
  } catch {
    return createEmptyOperationsState();
  }
}

/** 原子写入账号状态 */
export async function saveOperationsState(
  accountId: string,
  state: OneBotOperationsState,
  rootDir?: string,
): Promise<void> {
  const file = operationsFilePath(accountId, rootDir);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(state, null, 2), 'utf-8');
  await fs.rename(temp, file);
}

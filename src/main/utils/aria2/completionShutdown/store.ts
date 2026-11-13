import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { getUserDataPath } from '../utils';
import { aria2Logger } from '../../logger';
import type {
  CompletionShutdownPersistedState,
  CompletionShutdownStore,
} from './types';

/** 开关意图存储文件名 */
const STORE_FILE_NAME = 'completion-shutdown.json';

/**
 * 读取并校验持久化状态
 * @param raw 原始文本
 * @returns 启用意图，非法内容视为未启用
 */
const parsePersistedState = (raw: string): boolean => {
  try {
    const parsed = JSON.parse(raw) as Partial<CompletionShutdownPersistedState>;
    return parsed.enabled === true;
  } catch {
    return false;
  }
};

/**
 * 创建文件存储
 * 仅持久化开关意图，不持久化倒计时以免重启后误关机
 * @param filePath 存储文件路径
 * @returns 开关意图存储
 */
export const createFileCompletionShutdownStore = (
  filePath = resolve(getUserDataPath(), './aria2', STORE_FILE_NAME),
): CompletionShutdownStore => ({
  loadEnabled(): boolean {
    try {
      return parsePersistedState(readFileSync(filePath, 'utf8'));
    } catch {
      return false;
    }
  },

  saveEnabled(enabled: boolean): void {
    try {
      mkdirSync(dirname(filePath), { recursive: true });
      const state: CompletionShutdownPersistedState = {
        enabled,
        updatedAt: Date.now(),
      };
      writeFileSync(filePath, JSON.stringify(state), 'utf8');
    } catch (error) {
      aria2Logger.warn(
        '[Yuna-Aria2] persist completion shutdown state failed:',
        (error as Error).message,
      );
    }
  },
});

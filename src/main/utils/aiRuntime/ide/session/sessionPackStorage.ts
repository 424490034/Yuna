/**
 * 会话包存储适配层
 *
 * 口径：
 * - 复用既有会话 JSONL 目录约定读取真实 entries；
 * - 包文件读写统一走路径安全核心，拒绝越出导出目录的落点；
 * - 便于单测注入临时目录，不直连窗口或 UI。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import type { SessionEntry } from './sessionEntriesCore';
import { resolveSessionPackFile } from './sessionPackPathCore';
import {
  readSessionEntries,
  sessionFilePath,
} from './sessionStoreCore';
import { writeSessionFile } from './sessionJsonlCore';

/** 会话 entries 查询入参 */
export interface SessionPackEntriesQuery {
  /** 工作区键 */
  workspaceKey: string;
  /** 线程 id */
  threadId: string;
}

/** 包文件写入入参 */
export interface SessionPackWriteInput {
  /** 导出目录 */
  directory: string;
  /** 包文件名 */
  fileName: string;
  /** 包文本 */
  text: string;
}

/** 解包会话写入入参 */
export interface SessionPackSessionWriteInput {
  /** 工作区键 */
  workspaceKey: string;
  /** 线程 id */
  threadId: string;
  /** 会话标题 */
  title: string;
  /** 创建时间 */
  createdAt: number;
  /** 会话条目 */
  entries: ReadonlyArray<SessionEntry>;
}

/** 会话包存储接口 */
export interface SessionPackStorage {
  /** 读取线程真实会话 entries */
  readEntries(query: SessionPackEntriesQuery): Promise<SessionEntry[]>;
  /** 判断本地会话文件是否已存在 */
  sessionExists(query: SessionPackEntriesQuery): Promise<boolean>;
  /** 写入解包会话并返回会话文件绝对路径 */
  writeSession(input: SessionPackSessionWriteInput): Promise<string>;
  /** 写入包文件并返回绝对路径 */
  writePack(input: SessionPackWriteInput): Promise<string>;
  /** 读取包文件文本 */
  readPack(filePath: string): Promise<string>;
}

/** 文件系统存储构造入参 */
export interface CreateSessionPackStorageOptions {
  /** 会话 JSONL 存储根 */
  sessionRoot: string;
}

/** 创建文件系统存储适配器 */
export function createFsSessionPackStorage(
  options: CreateSessionPackStorageOptions,
): SessionPackStorage {
  return {
    async readEntries(query: SessionPackEntriesQuery): Promise<SessionEntry[]> {
      const file = sessionFilePath({
        root: options.sessionRoot,
        workspaceKey: query.workspaceKey,
        threadId: query.threadId,
      });
      return readSessionEntries(file);
    },

    async sessionExists(query: SessionPackEntriesQuery): Promise<boolean> {
      const file = sessionFilePath({
        root: options.sessionRoot,
        workspaceKey: query.workspaceKey,
        threadId: query.threadId,
      });
      return fs.access(file).then(
        () => true,
        () => false,
      );
    },

    async writeSession(input: SessionPackSessionWriteInput): Promise<string> {
      const file = sessionFilePath({
        root: options.sessionRoot,
        workspaceKey: input.workspaceKey,
        threadId: input.threadId,
      });
      await fs.mkdir(path.dirname(file), { recursive: true });
      await writeSessionFile(
        file,
        {
          threadId: input.threadId,
          workspaceKey: input.workspaceKey,
          title: input.title,
          createdAt: input.createdAt,
        },
        input.entries,
      );
      return file;
    },

    async writePack(input: SessionPackWriteInput): Promise<string> {
      const file = resolveSessionPackFile({
        directory: input.directory,
        fileName: input.fileName,
      });
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, input.text, 'utf8');
      return file;
    },

    async readPack(filePath: string): Promise<string> {
      return fs.readFile(filePath, 'utf8');
    },
  };
}

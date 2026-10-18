// info local 记忆后端：复用 memdir 文件记忆（.yuna/memory）
import * as path from 'node:path';

import {
  MEMORY_DIR,
  appendMemoryNotes,
  forgetMemoryFiles,
  readMemoryEntrypoint,
  rebuildUserProfile,
  scanMemoryTopicFiles,
} from './memdir';
import type {
  MemoryBackend,
  MemoryBackendOperationContext,
  MemoryBackendSaveInput,
  MemoryBackendSaveResult,
  MemoryBackendSearchOptions,
  MemoryBackendSearchResult,
  MemoryBackendStatus,
} from './memoryBackendTypes';

// info 记忆目录（workspace 下）
function memoryDirOf(cwd: string): string {
  return path.join(cwd, MEMORY_DIR);
}

// info 构造 local 后端（memdir 承载）
export function createLocalBackend(): MemoryBackend {
  return {
    id: 'local',
    start: () => undefined,
    // info 系统提示追加段：memdir 入口文件（MEMORY.md）
    buildDeveloperInstructions: async (_agentDir: string, cwd: string) => {
      const entrypoint = await readMemoryEntrypoint(cwd);
      return entrypoint ?? undefined;
    },
    // info 清空：删除全部 topic 文件
    clear: async (_agentDir: string, cwd: string) => {
      const headers = await scanMemoryTopicFiles(memoryDirOf(cwd));
      await forgetMemoryFiles(
        memoryDirOf(cwd),
        headers.map((header) => header.filename),
      );
    },
    // info 立即固化：重建用户画像入口
    enqueue: async (_agentDir: string, cwd: string) => {
      await rebuildUserProfile(cwd);
    },
    status: async (context: MemoryBackendOperationContext): Promise<MemoryBackendStatus> => {
      const headers = await scanMemoryTopicFiles(memoryDirOf(context.cwd));
      return {
        backend: 'local',
        active: true,
        writable: true,
        searchable: true,
        scope: context.cwd,
        workingCount: headers.length,
      };
    },
    // info 检索：按标题/描述子串过滤 topic 文件头
    search: async (
      context: MemoryBackendOperationContext,
      query: string,
      options?: MemoryBackendSearchOptions,
    ): Promise<MemoryBackendSearchResult> => {
      const headers = await scanMemoryTopicFiles(memoryDirOf(context.cwd));
      const lower = query.toLowerCase();
      const matched = headers.filter(
        (header) =>
          (header.title ?? '').toLowerCase().includes(lower) ||
          (header.description ?? '').toLowerCase().includes(lower),
      );
      const limit = options?.limit ?? matched.length;
      const items = matched.slice(0, limit).map((header) => ({
        id: header.filename,
        content: header.description ?? header.title ?? header.filename,
        source: header.filePath,
      }));
      return { backend: 'local', query, count: items.length, items };
    },
    // info 保存：追加 topic 记忆 note
    save: async (
      context: MemoryBackendOperationContext,
      input: MemoryBackendSaveInput,
    ): Promise<MemoryBackendSaveResult> => {
      const ids = await appendMemoryNotes(context.cwd, [
        {
          title: input.context ?? '记忆',
          description: input.content.slice(0, 200),
          content: input.content,
          ...(input.source ? { source: input.source } : {}),
        },
      ]);
      return { backend: 'local', stored: ids.length, ids };
    },
  };
}

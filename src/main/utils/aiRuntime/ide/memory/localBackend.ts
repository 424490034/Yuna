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
  MemoryBackendStartOptions,
  MemoryBackendStatus,
} from './memoryBackendTypes';
import { createMemoryPromptPreparation } from './memoryBackendTypes';

// info 记忆目录（workspace 下）
function memoryDirOf(cwd: string): string {
  return path.join(cwd, MEMORY_DIR);
}

// info 构造 local 后端（memdir 承载）
export function createLocalBackend(): MemoryBackend {
  // info 会话态：start 持有的 cwd（有状态生命周期，供钩子读取）
  let startedCwd: string | undefined;
  return {
    id: 'local',
    // info 启动：持有 cwd/设置（无状态调用方经此注入会话上下文）
    start: (options: MemoryBackendStartOptions) => {
      startedCwd = options.cwd;
    },
    // info 系统提示追加段：memdir 入口文件（MEMORY.md）
    buildDeveloperInstructions: async (_agentDir: string, cwd: string) => {
      const entrypoint = await readMemoryEntrypoint(cwd);
      return entrypoint ?? undefined;
    },
    // info 轮首提示注入钩子：记忆入口作为新会话首答上下文（代际门提交）
    beforeAgentStartPrompt: async () => {
      const cwd = startedCwd;
      if (!cwd) return undefined;
      const entrypoint = await readMemoryEntrypoint(cwd);
      if (!entrypoint || !entrypoint.trim()) return undefined;
      return createMemoryPromptPreparation({ context: entrypoint });
    },
    // info 压缩前拼接记忆上下文（摘要前附加记忆入口，截断防预算膨胀；取消后不再读取）
    preCompactionContext: async (_messages: readonly string[], signal?: AbortSignal) => {
      if (signal?.aborted) return undefined;
      const cwd = startedCwd;
      if (!cwd) return undefined;
      const entrypoint = await readMemoryEntrypoint(cwd);
      if (signal?.aborted) return undefined;
      if (!entrypoint || !entrypoint.trim()) return undefined;
      return entrypoint.slice(0, 2000);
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

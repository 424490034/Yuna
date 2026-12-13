// info local 记忆后端：复用 memdir 文件记忆（.yuna/memory）
import * as path from 'node:path';

import {
  MAX_MEMORY_FILES,
  MEMORY_DIR,
  forgetMemoryFiles,
  readMemoryEntrypoint,
  scanMemoryTopicFiles,
} from './memdir';
import { scanMemoryTopicFilesOffMain } from './memoryScanWorker';
import { appendMemoryNotesOffMain, rebuildUserProfileOffMain } from './memoryWriteWorker';
import type {
  MemoryBackend,
  MemoryBackendOperationContext,
  MemoryBackendSaveInput,
  MemoryBackendSaveResult,
  MemoryBackendSearchOptions,
  MemoryBackendSearchResult,
  MemoryBackendStartOptions,
  MemoryBackendStatus,
  MemoryDeveloperInstructionsInput,
} from './memoryBackendTypes';
import { createMemoryPromptPreparation } from './memoryBackendTypes';

// info 记忆目录（workspace 下）
function memoryDirOf(cwd: string): string {
  return path.join(cwd, MEMORY_DIR);
}

// info 子代理专用 MEMORY 指令（taskDepth>0：只读既有记忆，不写子代理自身状态）
function buildSubagentMemoryInstructions(input: {
  // info 子代理深度
  taskDepth: number;
  // info 当前工作区记忆入口
  entrypoint: string | null;
}): string {
  // info 子代理固定只读说明（通用文本，不含项目名）
  const lines = [
    '## MEMORY（子代理）',
    `当前会话为子代理调用（taskDepth=${input.taskDepth}）：请读取 taskDepth 判断自身层级，只读取与本任务相关的既有记忆。`,
    '不要写入、更新或删除记忆，也不要记录子代理自身的临时状态；记忆写入统一由主代理负责，避免子代理状态污染共享记忆。',
  ];
  // info 记忆入口去空白后非空才附加
  const entrypoint = input.entrypoint?.trim();
  if (entrypoint) {
    lines.push('', '当前工作区记忆入口（只读）：', entrypoint);
  }
  return lines.join('\n');
}

// info 构造 local 后端（memdir 承载）
export function createLocalBackend(): MemoryBackend {
  // info 会话态：start 持有的 cwd（有状态生命周期，供钩子读取）
  let startedCwd: string | undefined;
  // info 会话态：start 持有的子代理深度
  let startedTaskDepth = 0;
  return {
    id: 'local',
    // info 启动：持有 cwd/设置/子代理深度（无状态调用方经此注入会话上下文）
    start: (options: MemoryBackendStartOptions) => {
      startedCwd = options.cwd;
      startedTaskDepth = options.taskDepth ?? 0;
    },
    // info 系统提示追加段：主代理保持 MEMORY.md 入口；子代理输出只读指令
    buildDeveloperInstructions: async ({ cwd, taskDepth }: MemoryDeveloperInstructionsInput) => {
      // info 读取当前工作区记忆入口（作用域跟随 cwd）
      const entrypoint = await readMemoryEntrypoint(cwd);
      // info 子代理深度缺省按顶层处理
      const depth = taskDepth ?? 0;
      if (depth > 0) {
        return buildSubagentMemoryInstructions({ taskDepth: depth, entrypoint });
      }
      return entrypoint ?? undefined;
    },
    // info 轮首提示注入钩子：主代理记忆入口作为新会话首答上下文（代际门提交）
    beforeAgentStartPrompt: async () => {
      const cwd = startedCwd;
      if (!cwd) return undefined;
      // info 子代理改由 buildDeveloperInstructions 注入只读指令，不走首答注入
      if (startedTaskDepth > 0) return undefined;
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
    // info 立即固化：重建用户画像入口（整库读改写下沉 worker，失败回退主线程）
    enqueue: async (_agentDir: string, cwd: string) => {
      await rebuildUserProfileOffMain(cwd);
    },
    status: async (context: MemoryBackendOperationContext): Promise<MemoryBackendStatus> => {
      // info 扫描下沉 worker，避免大目录读取阻塞主线程
      const headers = await scanMemoryTopicFilesOffMain(memoryDirOf(context.cwd), MAX_MEMORY_FILES);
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
      // info 召回扫描下沉 worker，避免大目录读取阻塞主线程
      const headers = await scanMemoryTopicFilesOffMain(memoryDirOf(context.cwd), MAX_MEMORY_FILES);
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
      // info 追加写入与入口重建下沉 worker，失败回退主线程（同标题幂等合并）
      const ids = await appendMemoryNotesOffMain(context.cwd, [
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

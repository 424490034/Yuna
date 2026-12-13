// info mnemopi 记忆后端：本地按 bank 作用域持久化（JSON 存储；bank 隔离）
// info 整库读改写经 worker 线程执行，避免大库 JSON 解析阻塞主线程事件循环
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

import type { MnemopiMemoryHit } from '../chat/ideMemoryUrlCore';
import {
  extendRecallWithLegacyBanks,
} from '../../memory/memoryDeveloperInjectCore';
import { resolveMemoryInjectionLimits } from '../../memory/memoryScopeSettings';
import { runMemoryBankOp } from './memoryBankWorker';
import type { MemoryBankSearchItem } from './memoryBankWorker';
import type {
  MemoryBackend,
  MemoryBackendOperationContext,
  MemoryBackendSaveInput,
  MemoryBackendSaveResult,
  MemoryBackendSearchOptions,
  MemoryBackendSearchResult,
  MemoryBackendStatus,
  MemoryDeveloperInstructionsInput,
} from './memoryBackendTypes';

// info bank 作用域模式
export type MnemopiBankScoping = 'global' | 'per-project' | 'per-project-tagged';

// info 项目哈希（cwd 归一）
function projectHash(cwd: string): string {
  return createHash('sha256').update(cwd.replace(/\\/g, '/').toLowerCase()).digest('hex').slice(0, 12);
}

// info 解析 bank 键（按作用域模式）
export function resolveMnemopiBank(scoping: MnemopiBankScoping, cwd: string, tag?: string): string {
  if (scoping === 'global') {
    return 'global';
  }
  const proj = `proj-${projectHash(cwd)}`;
  return scoping === 'per-project-tagged' ? `${proj}-${tag ?? 'default'}` : proj;
}

// info 记忆 bank 目录
function bankDir(agentDir: string): string {
  return path.join(agentDir, 'mnemopi');
}

// info bank 存储文件路径
function bankFile(agentDir: string, bank: string): string {
  return path.join(bankDir(agentDir), `${bank}.json`);
}

// info 列举 bank 目录下的候选 bank 名（目录缺失/不可读返回空）
async function listLegacyBankNames(agentDir: string): Promise<string[]> {
  return runMemoryBankOp({ kind: 'listBanks', dir: bankDir(agentDir) });
}

// info 单 bank 救援判定：bank 可解析且全部记录 cwd 均匹配才视为可并入召回
async function bankOnlyHasCwd(agentDir: string, bank: string, cwd: string): Promise<boolean> {
  return runMemoryBankOp({ kind: 'bankOnlyCwd', file: bankFile(agentDir, bank), cwd });
}

// info 默认 bank 存储文件路径（per-project 作用域；memory:// 寻址数据源）
function defaultBankFile(agentDir: string, cwd: string): string {
  return bankFile(agentDir, resolveMnemopiBank('per-project', cwd));
}

// info 列出默认 bank 记录 id（memory:// complete 数据源）
export async function listMnemopiIds(agentDir: string, cwd: string): Promise<string[]> {
  return runMemoryBankOp({ kind: 'listIds', file: defaultBankFile(agentDir, cwd) });
}

// info 按 id 查找默认 bank 记录正文（memory://<id> 数据源）
export async function findMnemopiById(agentDir: string, cwd: string, id: string): Promise<string | undefined> {
  const record = await runMemoryBankOp({ kind: 'findById', file: defaultBankFile(agentDir, cwd), id });
  return record?.content;
}

// info 按 id 查找默认 bank 记忆行（结构化命中：bank/store/来源/时间戳；
// 存储形态未携带的字段——memory_type/importance/metadata 等——按省略处理）
export async function findMnemopiHitById(
  agentDir: string,
  cwd: string,
  id: string,
): Promise<MnemopiMemoryHit | undefined> {
  const record = await runMemoryBankOp({ kind: 'findById', file: defaultBankFile(agentDir, cwd), id });
  if (!record) return undefined;
  return {
    bank: resolveMnemopiBank('per-project', cwd),
    store: defaultBankFile(agentDir, cwd),
    row: {
      id: record.id,
      content: record.content,
      ...(record.source ? { source: record.source } : {}),
      timestamp: new Date(record.ts).toISOString(),
    },
  };
}

// info 构造 mnemopi 后端
export function createMnemopiBackend(options?: {
  // info bank 作用域
  bankScoping?: MnemopiBankScoping;
  // info tagged 作用域标签
  bankTag?: string;
}): MemoryBackend {
  const scoping: MnemopiBankScoping = options?.bankScoping ?? 'per-project';
  // info 按写入作用域解析存储文件（global 固定落共享 bank）
  const storeFile = (
    agentDir: string,
    cwd: string,
    scope?: 'project' | 'global',
  ): string =>
    bankFile(
      agentDir,
      scope === 'global'
        ? 'global'
        : resolveMnemopiBank(scoping, cwd, options?.bankTag),
    );
  // info 检索覆盖的 bank：per-project 仅本项目；其余模式并入共享 global bank；
  // info 非 global 作用域追加 legacy bank 救援（仅召回：历史派生遗留的同 cwd bank 并入检索面）
  const searchBanks = async (agentDir: string, cwd: string): Promise<string[]> => {
    const banks = [resolveMnemopiBank(scoping, cwd, options?.bankTag)];
    if (scoping !== 'per-project') {
      banks.push('global');
    }
    const resolved = [...new Set(banks)];
    if (scoping === 'global') {
      return resolved;
    }
    return [
      ...(await extendRecallWithLegacyBanks({
        resolvedBanks: resolved,
        listBanks: () => listLegacyBankNames(agentDir),
        probeBank: (bank) => bankOnlyHasCwd(agentDir, bank, cwd),
      })),
    ];
  };
  return {
    id: 'mnemopi',
    start: () => undefined,
    // info 本后端仅有 JSON bank 数据，无指令文本可生成：保持 undefined，不伪造 MEMORY 指令
    buildDeveloperInstructions: async (_input: MemoryDeveloperInstructionsInput) => undefined,
    clear: async (agentDir: string, cwd: string) => {
      await fs.rm(storeFile(agentDir, cwd), { force: true });
    },
    enqueue: async () => undefined,
    status: async (context: MemoryBackendOperationContext): Promise<MemoryBackendStatus> => {
      const workingCount = await runMemoryBankOp({ kind: 'count', file: storeFile(context.agentDir, context.cwd) });
      return {
        backend: 'mnemopi',
        active: true,
        writable: true,
        searchable: true,
        scope: resolveMnemopiBank(scoping, context.cwd, options?.bankTag),
        workingCount,
        database: storeFile(context.agentDir, context.cwd),
      };
    },
    search: async (
      context: MemoryBackendOperationContext,
      query: string,
      options2?: MemoryBackendSearchOptions,
    ): Promise<MemoryBackendSearchResult> => {
      const files = (await searchBanks(context.agentDir, context.cwd)).map((bank) =>
        bankFile(context.agentDir, bank),
      );
      // info 召回条数配置面：未显式传参时取 memoryScope.recallLimit（不再整库返回）
      const limit = options2?.limit ?? resolveMemoryInjectionLimits().recallLimit;
      const items: MemoryBankSearchItem[] = await runMemoryBankOp({ kind: 'search', files, query, limit });
      return { backend: 'mnemopi', query, count: items.length, items };
    },
    save: async (
      context: MemoryBackendOperationContext,
      input: MemoryBackendSaveInput,
    ): Promise<MemoryBackendSaveResult> => {
      const file = storeFile(context.agentDir, context.cwd, input.scope);
      const record = {
        id: randomUUID().slice(0, 8),
        content: input.content,
        ...(input.source ? { source: input.source } : {}),
        // info 写入时固化工作目录：救援 probe 按行级 cwd 判定旧 bank 可否并入召回
        ...(context.cwd ? { cwd: context.cwd } : {}),
        ts: Date.now(),
      };
      await runMemoryBankOp({ kind: 'save', file, record });
      return { backend: 'mnemopi', stored: 1, ids: [record.id] };
    },
  };
}

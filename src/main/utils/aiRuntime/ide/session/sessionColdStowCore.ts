// info 会话冷存储接线：把上下文之外消息的大字段外置到会话文件的 spill，读取透明回载
// info 上下文口径：活跃分支上最近一次压缩保留点及其之后；其余消息视为已压缩外置
import * as path from 'node:path';
import { ColdStore } from './sessionColdStoreCore';
import { buildBranch, type CompactionEntry, type SessionEntry } from './sessionEntriesCore';
import { aiLogger } from '../../../logger';

// info 每个会话文件对应一个 spill 存储（同文件多次压缩复用同一 spill，避免碎片）
const storesByFile = new Map<string, ColdStore>();

// info 消息 entry 可外置的大字段（正文/结构化块/渲染部件/思考/原始快照）
const MESSAGE_COLD_KEYS: readonly string[] = ['content', 'blocks', 'parts', 'thinking', 'raw'];

// info 自定义消息 entry 可外置的大字段
const CUSTOM_MESSAGE_COLD_KEYS: readonly string[] = ['content'];

// info 外置请求
export interface StowSessionColdInput {
  // info 会话文件路径（spill 建在同一数据目录）
  sessionFile: string;
  // info 当前会话完整 entry 序列（数组或分块视图，均可重复遍历）
  entries: Iterable<SessionEntry>;
}

/**
 * 计算当前上下文 entry id 集合：活跃分支上最近一次压缩的保留点及其之后。
 * 无压缩时取活跃分支全部（分支外的旁支仍视为非上下文）。
 * @param entries 完整 entry 序列
 * @returns 上下文内的 entry id 集合
 */
function contextEntryIds(entries: Iterable<SessionEntry>): Set<string> {
  const branch = buildBranch(entries);
  let start = 0;
  let compaction: CompactionEntry | undefined;
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const candidate = branch[index];
    if (candidate.kind === 'compaction') {
      compaction = candidate;
      break;
    }
  }
  if (compaction) {
    const compactionAt = branch.indexOf(compaction);
    const keptAt = branch.findIndex((entry) => entry.id === compaction.firstKeptEntryId);
    // info 保留点不在分支上时不外置（不猜测上下文），保守保持整支在内存
    start = keptAt === -1 ? 0 : Math.min(keptAt, compactionAt);
  }
  const ids = new Set<string>();
  for (let index = start; index < branch.length; index += 1) {
    ids.add(branch[index].id);
  }
  return ids;
}

// info 取或建会话文件的 spill 存储（创建失败返回 null，保持内存不阻断主链）
function storeForFile(file: string): ColdStore | null {
  const existing = storesByFile.get(file);
  if (existing) {
    return existing;
  }
  const opened = ColdStore.open(path.dirname(file));
  if (!opened) {
    return null;
  }
  storesByFile.set(file, opened);
  return opened;
}

/**
 * 把上下文之外消息的大字段外置到 spill；读取方透明回载，落盘序列化按瞬态读取。
 * 供装载与压缩后调用；失败仅告警，不影响会话正确性。
 * @param input 会话文件与完整 entry 序列
 */
export function stowSessionColdEntries(input: StowSessionColdInput): void {
  try {
    const context = contextEntryIds(input.entries);
    let store: ColdStore | null | undefined;
    for (const entry of input.entries) {
      if (entry.kind !== 'message' && entry.kind !== 'custom_message') {
        continue;
      }
      if (context.has(entry.id)) {
        continue;
      }
      store ??= storeForFile(input.sessionFile);
      if (!store) {
        return;
      }
      const keys = entry.kind === 'message' ? MESSAGE_COLD_KEYS : CUSTOM_MESSAGE_COLD_KEYS;
      const holder = entry as unknown as object;
      for (const key of keys) {
        store.stow(holder, key);
      }
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    aiLogger.warn(`[ide-agent] 会话冷存储外置失败，历史保留内存: ${reason}`);
  }
}

/**
 * 释放会话文件的 spill：关闭读写句柄并删除 spill 文件，同时解除复用关系。
 * 会话被驱逐/GC 删除后调用，确定性回收句柄与文件残余（Windows 无法打开即删，需此显式清理）。
 * 未登记该文件时无操作；释放异常仅告警，不影响后续外置重建。
 * @param file 会话文件路径
 * @returns 是否释放了已登记的存储
 */
export function releaseSessionColdStore(file: string): boolean {
  const store = storesByFile.get(file);
  if (!store) {
    return false;
  }
  storesByFile.delete(file);
  try {
    store.dispose();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    aiLogger.warn(`[ide-agent] 会话冷存储释放失败: ${reason}`);
  }
  return true;
}

// info 关闭并清空全部 spill（仅测试收尾使用，避免遗留句柄与文件）
export function disposeSessionColdStoresForTests(): void {
  for (const store of storesByFile.values()) {
    store.dispose();
  }
  storesByFile.clear();
}

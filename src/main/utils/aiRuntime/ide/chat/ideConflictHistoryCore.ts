// info 会话级冲突登记：按 threadId 隔离冲突块注册表，供 conflict:// 读写寻址
import type { ConflictBlock } from './ideConflictDetectCore';

// info 冲突登记项（冲突块 + 稳定 id + 所属文件绝对路径）
export interface ConflictEntry extends ConflictBlock {
  // info 会话内自增 id（conflict://<N> 寻址键）
  id: number;
  // info 冲突块所在文件绝对路径
  absolutePath: string;
}

// info 单会话冲突登记表
export class ConflictHistory {
  // info 下一个可用 id（从 1 起）
  private nextId = 1;
  // info id → 登记项
  private entriesById = new Map<number, ConflictEntry>();

  // info 登记冲突块组：同 path+startLine 复用既有 id 并刷新记录体，否则分配新 id
  register(absolutePath: string, blocks: readonly ConflictBlock[]): ConflictEntry[] {
    const registered: ConflictEntry[] = [];
    for (const block of blocks) {
      const existing = this.findByPathAndStart(absolutePath, block.startLine);
      if (existing) {
        const refreshed: ConflictEntry = { ...block, id: existing.id, absolutePath };
        this.entriesById.set(existing.id, refreshed);
        registered.push(refreshed);
        continue;
      }
      const id = this.nextId;
      this.nextId += 1;
      const entry: ConflictEntry = { ...block, id, absolutePath };
      this.entriesById.set(id, entry);
      registered.push(entry);
    }
    return registered;
  }

  // info 按 id 取登记项
  get(id: number): ConflictEntry | undefined {
    return this.entriesById.get(id);
  }

  // info 全部登记项（id 升序）
  entries(): ConflictEntry[] {
    return [...this.entriesById.values()].sort((a, b) => a.id - b.id);
  }

  // info 按 id 移除单条（解析成功后清理）
  invalidate(id: number): boolean {
    return this.entriesById.delete(id);
  }

  // info 移除某文件全部登记项
  invalidatePath(absolutePath: string): void {
    for (const [id, entry] of this.entriesById) {
      if (entry.absolutePath === absolutePath) {
        this.entriesById.delete(id);
      }
    }
  }

  // info 清空本会话全部登记
  clear(): void {
    this.entriesById.clear();
  }

  // info 同 path+startLine 查找（去重复用键）
  private findByPathAndStart(absolutePath: string, startLine: number): ConflictEntry | undefined {
    for (const entry of this.entriesById.values()) {
      if (entry.absolutePath === absolutePath && entry.startLine === startLine) {
        return entry;
      }
    }
    return undefined;
  }
}

// info 会话注册表：threadId → 冲突登记表
const historiesByThread = new Map<string, ConflictHistory>();

// info 取会话冲突登记表（不存在则创建）
export function getConflictHistory(threadId: string): ConflictHistory {
  let history = historiesByThread.get(threadId);
  if (!history) {
    history = new ConflictHistory();
    historiesByThread.set(threadId, history);
  }
  return history;
}

// info 清理单会话登记表（会话结束联动）
export function disposeConflictHistory(threadId: string): void {
  historiesByThread.delete(threadId);
}

// info 清空全部会话登记表（测试用）
export function clearConflictHistoriesForTests(): void {
  historiesByThread.clear();
}

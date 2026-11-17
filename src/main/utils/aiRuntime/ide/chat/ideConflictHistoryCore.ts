// info 会话级冲突登记：按工具会话作用域隔离冲突块注册表，供 conflict:// 读写寻址
import { conflictRegionsEqual } from './ideConflictDetectCore';
import type { ConflictBlock, ConflictFileScan } from './ideConflictDetectCore';
import {
  ambientToolConversationScopeKey,
  isToolConversationScopeUnderThread,
} from './toolConversationScopeCore';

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

  /**
   * 登记冲突块组：同 path+startLine 且记录体全等才复用既有 id；
   * 同位置但内容已变（越界编辑/块被改写）时旧 id 退役、另起新 id，
   * 防止「内容变了还继承旧 id」导致按 id 写回改错块。
   * @param absolutePath 冲突块所在文件
   * @param blocks 扫描到的完整块
   * @returns 本次登记项（id 升序按入参顺序）
   */
  register(absolutePath: string, blocks: readonly ConflictBlock[]): ConflictEntry[] {
    const registered: ConflictEntry[] = [];
    for (const block of blocks) {
      const reused = this.reuseAtPosition(absolutePath, block);
      if (reused) {
        registered.push(reused);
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

  /**
   * 以一次文件扫描结果对账该文件的登记项：
   * 1) 先匹配同起始行且同内容的块（身份完全一致）；
   * 2) 再按「最近的同内容块」跟随行漂移（上方编辑推挤导致的行号位移）；
   * 3) 已匹配的刷新为新行号；消失的块退役（截断扫描窗口之外的不退役）。
   * 只刷新已登记块，不登记未见过的新块（发现新块由 read 侧登记负责）。
   * @param absolutePath 目标文件
   * @param scan 该文件的扫描结果
   */
  reconcilePath(absolutePath: string, scan: ConflictFileScan): void {
    const entries = this.entries().filter((entry) => entry.absolutePath === absolutePath);
    if (entries.length === 0) return;
    const available = new Set(scan.blocks);
    const matched = new Map<ConflictEntry, ConflictBlock>();
    // info 第一优先：同起始行 + 同内容（同形块不互相串位）
    for (const entry of entries) {
      for (const block of available) {
        if (block.startLine === entry.startLine && conflictRegionsEqual(entry, block)) {
          matched.set(entry, block);
          available.delete(block);
          break;
        }
      }
    }
    // info 第二优先：内容全等但行号位移时取最近的块（行漂移跟随）
    for (const entry of entries) {
      if (matched.has(entry)) continue;
      let nearest: ConflictBlock | undefined;
      let distance = Number.POSITIVE_INFINITY;
      for (const block of available) {
        const delta = Math.abs(block.startLine - entry.startLine);
        if (delta < distance && conflictRegionsEqual(entry, block)) {
          nearest = block;
          distance = delta;
        }
      }
      if (nearest) {
        matched.set(entry, nearest);
        available.delete(nearest);
      }
    }
    for (const entry of entries) {
      const block = matched.get(entry);
      if (block) {
        this.entriesById.set(entry.id, { ...entry, ...block });
        continue;
      }
      // info 扫描被字节上限截断时，窗口之外的登记块无法证伪 → 保留（不误删）
      if (scan.truncatedAtLine === undefined || entry.endLine < scan.truncatedAtLine) {
        this.entriesById.delete(entry.id);
      }
    }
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

  /**
   * 同 path+startLine 复用既有 id：仅当记录体全等时复用并刷新元数据；
   * 内容已变则退役旧 id（返回 undefined 让调用方另起新 id）。
   * @param absolutePath 冲突块所在文件
   * @param block 待登记块
   * @returns 可复用的登记项；无复用候选 undefined
   */
  private reuseAtPosition(absolutePath: string, block: ConflictBlock): ConflictEntry | undefined {
    for (const existing of [...this.entriesById.values()]) {
      if (existing.absolutePath !== absolutePath || existing.startLine !== block.startLine) continue;
      if (!conflictRegionsEqual(existing, block)) {
        // info 同位置内容已变：旧 id 退役，防止按旧 id 写回改错块
        this.entriesById.delete(existing.id);
        continue;
      }
      const merged: ConflictEntry = { ...block, id: existing.id, absolutePath };
      this.entriesById.set(existing.id, merged);
      return merged;
    }
    return undefined;
  }
}

// info 会话注册表：工具会话作用域（或无线程环境的线程键）→ 冲突登记表
const historiesByThread = new Map<string, ConflictHistory>();

// info 登记表作用域上限（长进程内按作用域有界，淘汰最旧作用域）
const CONFLICT_HISTORY_SCOPE_MAX_ENTRIES = 64;

// info 当前登记键：工具执行期取环境作用域，非工具直调回退线程键
function conflictHistoryKey(threadId: string): string {
  const ambient = ambientToolConversationScopeKey();
  return ambient !== undefined ? ambient : `${threadId}\u0001`;
}

// info 取会话冲突登记表（不存在则创建）
export function getConflictHistory(threadId: string): ConflictHistory {
  const key = conflictHistoryKey(threadId);
  let history = historiesByThread.get(key);
  if (!history) {
    history = new ConflictHistory();
    historiesByThread.set(key, history);
    while (historiesByThread.size > CONFLICT_HISTORY_SCOPE_MAX_ENTRIES) {
      const oldest = historiesByThread.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      historiesByThread.delete(oldest);
    }
  }
  return history;
}

// info 清理线程下全部作用域登记表（会话结束联动）
export function disposeConflictHistory(threadId: string): void {
  for (const key of [...historiesByThread.keys()]) {
    if (key === threadId || isToolConversationScopeUnderThread(key, threadId)) {
      historiesByThread.delete(key);
    }
  }
}

// info 清理单个工具会话作用域登记表（advisor 结束/作用域销毁联动）
export function disposeConflictHistoryScope(scopeKey: string): void {
  historiesByThread.delete(scopeKey);
}

// info 清空全部会话登记表（测试用）
export function clearConflictHistoriesForTests(): void {
  historiesByThread.clear();
}

/**
 * inMemoryArtifactStore — 无工作区会话的产物内存保留。
 *
 * 无工作区时命令输出无法落盘，长输出全文改存进程内存，供 artifact://<id> 回读。
 * 存储按「会话 + 编号」隔离：编号在会话内单调分配，跨会话互不遮蔽。
 * 总字节预算与条目上限由 LRU 淘汰兜底，条目另设有效期；大文件在写入侧头尾截断，
 * 因此内存占用有界，不会因超大输出无限增长。
 */

import { LRUCache } from 'lru-cache';

/** 进程级内存产物总字节预算（64MiB） */
export const IN_MEMORY_ARTIFACT_TOTAL_BYTES = 64 * 1024 * 1024;

/** 进程级内存产物条目上限 */
export const IN_MEMORY_ARTIFACT_MAX_ENTRIES = 256;

/** 内存产物条目有效期（24 小时） */
export const IN_MEMORY_ARTIFACT_TTL_MS = 24 * 60 * 60 * 1000;

/** 内存产物条目 */
export interface InMemoryArtifactEntry {
  /** 产物文本（超限时已做头尾截断） */
  content: string;
  /** 文本字节数 */
  bytes: number;
  /** 是否发生头尾截断 */
  truncated: boolean;
  /** 被裁掉的字节数 */
  elidedBytes: number;
}

/** 存储配置（测试可注入小预算） */
export interface InMemoryArtifactStoreOptions {
  /** 总字节预算 */
  maxBytes?: number;
  /** 条目上限 */
  maxEntries?: number;
  /** 条目有效期（毫秒） */
  ttlMs?: number;
}

/** 保存入参（会话、编号、条目） */
export interface SaveInMemoryArtifactInput {
  /** 会话 id */
  sessionId: string;
  /** 产物编号 */
  id: string;
  /** 产物条目 */
  entry: InMemoryArtifactEntry;
  /** 保留编号时的会话代号；清理后不匹配则丢弃（在途写入不复活旧产物） */
  generation?: number;
}

/** 存储键（会话与编号拼接，避免跨会话编号冲突） */
function storeKey(sessionId: string, id: string): string {
  return `${sessionId}\u0000${id}`;
}

/** 内存产物存储 */
export class InMemoryArtifactStore {
  /** LRU 缓存（按条目字节计费） */
  private readonly cache: LRUCache<string, InMemoryArtifactEntry>;

  /** 各会话下一个可用编号 */
  private readonly nextIds = new Map<string, number>();

  /** 各会话清理代号（清理时递增，用于丢弃跨清理的在途写入） */
  private readonly generations = new Map<string, number>();

  constructor(options: InMemoryArtifactStoreOptions = {}) {
    this.cache = new LRUCache<string, InMemoryArtifactEntry>({
      max: options.maxEntries ?? IN_MEMORY_ARTIFACT_MAX_ENTRIES,
      maxSize: options.maxBytes ?? IN_MEMORY_ARTIFACT_TOTAL_BYTES,
      sizeCalculation: (entry) => Math.max(1, entry.bytes),
      ttl: options.ttlMs ?? IN_MEMORY_ARTIFACT_TTL_MS,
      // info 到期自动清理，避免过期条目长期占用预算
      ttlAutopurge: true,
    });
  }

  /**
   * 分配会话内单调编号（同步递增，单线程下并发安全）。
   * @param sessionId 会话 id
   * @returns 编号串
   */
  reserveId(sessionId: string): string {
    const next = (this.nextIds.get(sessionId) ?? 0) + 1;
    this.nextIds.set(sessionId, next);
    return String(next);
  }

  /**
   * 读取会话当前清理代号。
   * @param sessionId 会话 id
   * @returns 代号；从未清理为 0
   */
  generationOf(sessionId: string): number {
    return this.generations.get(sessionId) ?? 0;
  }

  /**
   * 保存产物条目（同键覆盖，调用方保证编号唯一）。
   * @param input 保存入参
   * @returns 是否写入（代号不匹配的在途写入被丢弃时 false）
   */
  save(input: SaveInMemoryArtifactInput): boolean {
    if (
      input.generation !== undefined &&
      input.generation !== this.generationOf(input.sessionId)
    ) {
      // info 会话已清理：保留编号的在途写入不再落库，避免旧产物复活
      return false;
    }
    this.cache.set(storeKey(input.sessionId, input.id), input.entry);
    return true;
  }

  /**
   * 读取产物条目（命中刷新 LRU 时序）。
   * @param sessionId 会话 id
   * @param id 产物编号
   * @returns 条目；未命中或已失效 undefined
   */
  get(sessionId: string, id: string): InMemoryArtifactEntry | undefined {
    return this.cache.get(storeKey(sessionId, id));
  }

  /**
   * 列举会话内产物编号（升序）。
   * @param sessionId 会话 id
   * @returns 编号列表
   */
  listIds(sessionId: string): string[] {
    const prefix = `${sessionId}\u0000`;
    const ids: string[] = [];
    for (const key of this.cache.keys()) {
      // info 仅收录仍有效的条目（过期键不进入补全候选）
      if (key.startsWith(prefix) && this.cache.has(key)) {
        ids.push(key.slice(prefix.length));
      }
    }
    return ids.sort((a, b) => Number(a) - Number(b));
  }

  /**
   * 失效会话全部产物并重置编号（会话结束时调用）。
   * @param sessionId 会话 id
   */
  clearSession(sessionId: string): void {
    const prefix = `${sessionId}\u0000`;
    const keys = [...this.cache.keys()].filter((key) => key.startsWith(prefix));
    for (const key of keys) {
      this.cache.delete(key);
    }
    this.nextIds.delete(sessionId);
    // info 递增清理代号：清理前保留编号的在途写入将被 save 丢弃
    this.generations.set(sessionId, this.generationOf(sessionId) + 1);
  }
}

/** 进程级共享内存产物存储 */
export const inMemoryArtifactStore = new InMemoryArtifactStore();

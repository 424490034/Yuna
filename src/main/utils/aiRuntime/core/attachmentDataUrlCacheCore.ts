/**
 * attachmentDataUrlCacheCore — 附件内联 dataUrl 的进程内 LRU 缓存（Core 层）。
 *
 * 口径：
 * - 缓存键由 relPath、文件 mtime、文件大小与 provider 身份共同决定，
 *   文件变更后旧键自然失效，不同 provider 预算的压缩产物互不覆盖；
 * - 条目保留磁盘 sha256，命中时据此重算 stale，避免重复读盘与重编码；
 * - 同时按条目数与总字节数封顶，超限按最久未用淘汰，防止大图长期驻留；
 * - 提供显式失效入口，供附件删除/覆盖等写路径按 relPath 清理。
 */

/** 附件缓存键入参 */
export interface AttachmentCacheKeyInput {
  /** 附件虚拟路径（已归一） */
  relPath: string;
  /** 文件修改时间（毫秒） */
  mtimeMs: number;
  /** 文件字节数 */
  size: number;
  /** provider 身份键（缺省为全局） */
  providerKey: string;
}

/** 附件缓存条目 */
export interface AttachmentDataUrlCacheEntry {
  /** 完整缓存键 */
  key: string;
  /** 已压缩的内联 dataUrl */
  dataUrl: string;
  /** 磁盘内容 sha256（stale 判定复用） */
  diskSha256: string;
  /** 文件修改时间（毫秒） */
  mtimeMs: number;
  /** 文件字节数 */
  size: number;
  /** dataUrl 字符数（内存估算） */
  byteLength: number;
}

/** 缓存构造参数 */
export interface AttachmentDataUrlCacheOptions {
  /** 最大条目数，缺省 48 */
  maxEntries?: number;
  /** 最大总字符数，缺省 64MB */
  maxTotalBytes?: number;
}

/** 默认最大条目数 */
const DEFAULT_MAX_ENTRIES = 48;

/** 默认最大总字符数（64MB，按 dataUrl 字符数估算） */
const DEFAULT_MAX_TOTAL_BYTES = 64 * 1024 * 1024;

/** 键字段分隔符（避免 relPath 与 provider 拼接歧义） */
const KEY_SEPARATOR = '\u0000';

/**
 * 构造 provider 身份键：各维度缺省为空，保证同 provider 配置命中同一缓存。
 * @param identity 本轮 provider 身份（可能缺省）
 * @returns 稳定身份键
 */
export function buildAttachmentProviderCacheKey(identity?: {
  vendorId?: string;
  apiProtocol?: string;
  baseUrl?: string;
  oauthProvider?: string;
  modelId?: string;
}): string {
  if (!identity) {
    return 'default';
  }
  return [
    identity.vendorId ?? '',
    identity.apiProtocol ?? '',
    identity.baseUrl ?? '',
    identity.oauthProvider ?? '',
    identity.modelId ?? '',
  ].join(KEY_SEPARATOR);
}

/**
 * 构造附件缓存键：relPath + mtime + size + provider 身份。
 * @param input 键入参
 * @returns 稳定缓存键
 */
export function buildAttachmentCacheKey(input: AttachmentCacheKeyInput): string {
  return [
    input.relPath,
    String(input.mtimeMs),
    String(input.size),
    input.providerKey,
  ].join(KEY_SEPARATOR);
}

/**
 * 创建附件 dataUrl 缓存。
 * @param options 容量配置
 * @returns LRU 缓存操作面
 */
export function createAttachmentDataUrlCache(
  options: AttachmentDataUrlCacheOptions = {},
) {
  const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? DEFAULT_MAX_ENTRIES));
  const maxTotalBytes = Math.max(
    1,
    Math.floor(options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES),
  );
  /** 键 → 条目（Map 插入序即最近使用序） */
  const entries = new Map<string, AttachmentDataUrlCacheEntry>();
  /** 当前总字符数 */
  let totalBytes = 0;

  /** 删除单条并回收字节数 */
  const removeEntry = (key: string): void => {
    const entry = entries.get(key);
    if (!entry) {
      return;
    }
    entries.delete(key);
    totalBytes -= entry.byteLength;
  };

  /** 按容量上限淘汰最久未用条目 */
  const evictOverflow = (): void => {
    while (entries.size > maxEntries || totalBytes > maxTotalBytes) {
      const oldest = entries.keys().next();
      if (oldest.done) {
        return;
      }
      removeEntry(oldest.value);
    }
  };

  return {
    /**
     * 读取条目并刷新最近使用序。
     * @param key 缓存键
     * @returns 命中条目；未命中 undefined
     */
    get(key: string): AttachmentDataUrlCacheEntry | undefined {
      const entry = entries.get(key);
      if (!entry) {
        return undefined;
      }
      entries.delete(key);
      entries.set(key, entry);
      return entry;
    },
    /**
     * 写入条目（超容量条目直接放弃缓存）。
     * @param entry 缓存条目
     */
    set(entry: AttachmentDataUrlCacheEntry): void {
      if (entry.byteLength > maxTotalBytes) {
        return;
      }
      removeEntry(entry.key);
      entries.set(entry.key, entry);
      totalBytes += entry.byteLength;
      evictOverflow();
    },
    /**
     * 按 relPath 前缀失效（附件删除/覆盖时清理其所有 provider/mtime 变体）。
     * @param relPath 附件虚拟路径
     * @returns 失效条目数
     */
    invalidateByRelPath(relPath: string): number {
      const prefix = `${relPath}${KEY_SEPARATOR}`;
      let removed = 0;
      for (const key of [...entries.keys()]) {
        if (key.startsWith(prefix)) {
          removeEntry(key);
          removed += 1;
        }
      }
      return removed;
    },
    /** 清空全部条目 */
    clear(): void {
      entries.clear();
      totalBytes = 0;
    },
    /** 当前条目数（诊断/测试） */
    size(): number {
      return entries.size;
    },
    /** 当前总字符数（诊断/测试） */
    totalBytes(): number {
      return totalBytes;
    },
  };
}

/** 附件 dataUrl 缓存操作面类型 */
export type AttachmentDataUrlCache = ReturnType<typeof createAttachmentDataUrlCache>;

/** 进程级附件 dataUrl 缓存（附件适配器共用） */
export const attachmentDataUrlCache: AttachmentDataUrlCache = createAttachmentDataUrlCache();

/** 清空进程级缓存（仅测试使用） */
export function resetAttachmentDataUrlCacheForTest(): void {
  attachmentDataUrlCache.clear();
}

/**
 * workspaceContextBundleCore — 以工作区文件清单为唯一遍历来源的上下文派生纯核心。
 *
 * 派生产物：嵌套上下文文件候选（深层 AGENTS.md/CLAUDE.md/GEMINI.md/RULES.md 指针）。
 * 清单本身来自工作区索引（单次遍历），本核心不再触达文件系统；
 * 另提供文件清单签名与「签名失效」快照缓存，避免同一清单每回合重复派生。
 */

/** 嵌套上下文文件候选上限（与目录指针清单一致） */
export const NESTED_CONTEXT_LIMIT = 200;

/** 嵌套上下文文件名集合 */
const NESTED_CONTEXT_BASENAMES = new Set(['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'RULES.md']);

/** 嵌套候选忽略的目录段（依赖/产物/版本控制等噪音） */
const NESTED_CONTEXT_IGNORED_SEGMENTS = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  '.git',
  '.yuna',
  'coverage',
]);

/**
 * 从工作区文件清单派生嵌套上下文候选：深度 ≥1（根级由规则加载器处理）、
 * 忽略噪音目录段、去重排序后截断上限。
 * @param workspaceFiles 工作区文件相对路径清单
 * @param limit 候选上限
 */
export function deriveNestedContextCandidates(
  workspaceFiles: readonly string[],
  limit = NESTED_CONTEXT_LIMIT,
): string[] {
  const hits = new Set<string>();
  for (const raw of workspaceFiles) {
    const normalized = raw.replace(/\\/g, '/');
    const segments = normalized.split('/');
    // info 根级文件不列入嵌套候选（由根级规则加载器全文加载）
    if (segments.length < 2) {
      continue;
    }
    if (segments.some((segment) => NESTED_CONTEXT_IGNORED_SEGMENTS.has(segment))) {
      continue;
    }
    if (!NESTED_CONTEXT_BASENAMES.has(segments[segments.length - 1]!)) {
      continue;
    }
    hits.add(normalized);
  }
  return [...hits].sort().slice(0, Math.max(0, limit));
}

/**
 * 计算文件清单签名（FNV-1a：数量 + 逐路径字节；清单变化即签名变化）。
 * @param workspaceFiles 工作区文件相对路径清单
 */
export function computeWorkspaceFilesSignature(workspaceFiles: readonly string[]): string {
  let hash = 0x811c9dc5;
  for (const file of workspaceFiles) {
    for (let index = 0; index < file.length; index += 1) {
      hash ^= file.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    // info 路径分隔符防相邻路径拼接歧义
    hash ^= 0x1f;
    hash = Math.imul(hash, 0x01000193);
  }
  return `${workspaceFiles.length}:${(hash >>> 0).toString(16)}`;
}

/** 签名快照缓存 */
export interface SignatureSnapshotCache<T> {
  /** 命中返回缓存值，未命中计算并写入 */
  resolve(signature: string, build: () => T): T;
  /** 全量清空（强制全部重建） */
  clear(): void;
  /** 当前条目数（观测/测试） */
  readonly size: number;
}

/**
 * 创建签名快照缓存：同签名复用、异签名重建并淘汰最旧条目。
 * 用于同一清单跨回合复用派生结果（文件监听/写后清单签名变化即自然失效）。
 * @param maxEntries 条目上限（缺省 8）
 */
export function createSignatureSnapshotCache<T>(maxEntries = 8): SignatureSnapshotCache<T> {
  const store = new Map<string, T>();
  return {
    resolve(signature: string, build: () => T): T {
      if (store.has(signature)) {
        const cached = store.get(signature)!;
        // info 触碰刷新 LRU 顺序
        store.delete(signature);
        store.set(signature, cached);
        return cached;
      }
      const value = build();
      store.set(signature, value);
      while (store.size > Math.max(1, maxEntries)) {
        const oldest = store.keys().next();
        if (oldest.done) {
          break;
        }
        store.delete(oldest.value);
      }
      return value;
    },
    clear(): void {
      store.clear();
    },
    get size(): number {
      return store.size;
    },
  };
}

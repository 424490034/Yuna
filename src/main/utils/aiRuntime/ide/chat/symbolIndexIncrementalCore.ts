/**
 * symbolIndexIncrementalCore — 符号索引增量同步核心（IO 注入，无真实文件系统依赖）。
 * 按 mtime+size 复用、内容指纹判定是否重算符号；删除/重命名清理旧条目；
 * 单文件失败自愈丢弃旧条目；索引损坏回退全量重建。
 */

import {
  extractSymbolsFromContent,
  resolveSymbolFileLimit,
  type SymbolFileEntry,
  type SymbolFileStat,
  type SymbolIndexStore,
} from './symbolIndexCore';

/** 内容指纹（FNV-1a 32 位十六进制）：mtime 抖动但内容未变时跳过符号重算 */
export function computeSymbolContentFingerprint(content: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < content.length; i += 1) {
    hash ^= content.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** 短读采样内容（头部 + 尾部，按 UTF-8 字节切片） */
export type SymbolSampleContent = {
  /** 文件头部文本 */
  head: string;
  /** 文件尾部文本 */
  tail: string;
};

/** 指纹模式：full 始终全量读盘（默认保守），sample 在 stat 未变时优先短读采样 */
export type SymbolFingerprintMode = 'full' | 'sample';

/** 默认指纹模式（保守：始终回退全量内容指纹） */
export const DEFAULT_SYMBOL_FINGERPRINT_MODE: SymbolFingerprintMode = 'full';

/** 默认采样头部字节数 */
export const DEFAULT_SYMBOL_SAMPLE_HEAD_BYTES = 2048;

/** 默认采样尾部字节数 */
export const DEFAULT_SYMBOL_SAMPLE_TAIL_BYTES = 2048;

/** 归一化指纹模式：仅显式 sample 才启用短读，其余回退保守 full */
export function resolveSymbolFingerprintMode(value?: string): SymbolFingerprintMode {
  return value === 'sample' ? 'sample' : DEFAULT_SYMBOL_FINGERPRINT_MODE;
}

/** 归一化采样字节数：非正整数回退默认值 */
function resolveSampleBytes(value: number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  return fallback;
}

/** 短读采样配置（头部/尾部字节数） */
export type SymbolSampleWindow = {
  /** 头部字节数 */
  headBytes: number;
  /** 尾部字节数 */
  tailBytes: number;
};

/** 归一化采样配置：缺省或非法值回退默认窗口 */
export function resolveSymbolSampleWindow(input?: {
  headBytes?: number;
  tailBytes?: number;
}): SymbolSampleWindow {
  return {
    headBytes: resolveSampleBytes(input?.headBytes, DEFAULT_SYMBOL_SAMPLE_HEAD_BYTES),
    tailBytes: resolveSampleBytes(input?.tailBytes, DEFAULT_SYMBOL_SAMPLE_TAIL_BYTES),
  };
}

/** 从完整内容按字节切片出采样文本（与真实短读采样口径一致） */
export function sliceSymbolSample(
  content: string,
  window: SymbolSampleWindow,
): SymbolSampleContent {
  const buffer = Buffer.from(content, 'utf8');
  const headLength = Math.min(window.headBytes, buffer.length);
  const tailLength = Math.min(window.tailBytes, buffer.length);
  return {
    head: buffer.subarray(0, headLength).toString('utf8'),
    tail: buffer.subarray(buffer.length - tailLength).toString('utf8'),
  };
}

/** 采样指纹（头部 + 尾部 + 文件大小）：stat 未变时用于低成本复用判定 */
export function computeSymbolSampleFingerprint(input: {
  head: string;
  tail: string;
  size: number;
}): string {
  return computeSymbolContentFingerprint(`${input.size}\u0000${input.head}\u0000${input.tail}`);
}

/** 索引条目形状校验（损坏条目触发全量重建回退） */
export function isValidSymbolFileEntry(entry: SymbolFileEntry): boolean {
  return (
    typeof entry.mtimeMs === 'number' &&
    Array.isArray(entry.symbols) &&
    (entry.size === undefined || typeof entry.size === 'number') &&
    (entry.fingerprint === undefined || typeof entry.fingerprint === 'string') &&
    (entry.sampleFingerprint === undefined || typeof entry.sampleFingerprint === 'string')
  );
}

/** 判定缓存条目能否直接复用（mtime + size 均未变且已带内容指纹） */
export function canReuseSymbolEntry(entry: SymbolFileEntry, stat: SymbolFileStat): boolean {
  return (
    entry.mtimeMs === stat.mtimeMs &&
    entry.size === stat.size &&
    typeof entry.fingerprint === 'string'
  );
}

/** 内容重算结果（entry + 是否重新提取了符号） */
export type SymbolEntryBuildResult = {
  /** 构建出的索引条目 */
  entry: SymbolFileEntry;
  /** 是否重新提取符号（false = 指纹一致，仅刷新 mtime/size） */
  recomputed: boolean;
};

/**
 * 由文件内容构建索引条目：内容指纹一致时复用旧符号，仅刷新 mtime/size。
 * @param input 相对路径、内容、stat 指纹与旧条目
 */
export function buildSymbolFileEntry(input: {
  relPath: string;
  content: string;
  stat: SymbolFileStat;
  previous?: SymbolFileEntry;
  /** 提供采样窗口时附带短读采样指纹（供后续 stat 未变时低成本复用） */
  sample?: SymbolSampleWindow;
}): SymbolEntryBuildResult {
  const fingerprint = computeSymbolContentFingerprint(input.content);
  // info 采样指纹仅在启用采样窗口时维护，full 模式保持旧条目形状
  const sampleFingerprint = input.sample
    ? computeSymbolSampleFingerprint({
        ...sliceSymbolSample(input.content, input.sample),
        size: input.stat.size,
      })
    : undefined;
  if (
    input.previous &&
    isValidSymbolFileEntry(input.previous) &&
    input.previous.fingerprint === fingerprint
  ) {
    return {
      entry: {
        mtimeMs: input.stat.mtimeMs,
        size: input.stat.size,
        fingerprint,
        ...(sampleFingerprint ? { sampleFingerprint } : {}),
        symbols: input.previous.symbols,
      },
      recomputed: false,
    };
  }
  return {
    entry: {
      mtimeMs: input.stat.mtimeMs,
      size: input.stat.size,
      fingerprint,
      ...(sampleFingerprint ? { sampleFingerprint } : {}),
      symbols: extractSymbolsFromContent(input.relPath, input.content),
    },
    recomputed: true,
  };
}

/** 符号索引 IO 注入（真实实现由 Rpc 层提供） */
export type SymbolIndexIo = {
  /** 读取文件 stat 指纹 */
  stat(absPath: string): Promise<SymbolFileStat>;
  /** 读取文件文本内容 */
  readFile(absPath: string): Promise<string>;
  /** 相对路径拼绝对路径 */
  join(root: string, rel: string): string;
  /** 短读采样（头部 + 尾部）；缺省时采样模式回退全量读盘 */
  readSample?(absPath: string, window: SymbolSampleWindow): Promise<SymbolSampleContent>;
};

/** 增量同步输入 */
export type SyncSymbolIndexOptions = {
  /** 符号索引存储 */
  store: SymbolIndexStore;
  /** 工作区根绝对路径 */
  root: string;
  /** 候选文件相对路径（未截断，由同步按 maxFiles 归一边界） */
  files: readonly string[];
  /** 注入的文件 IO */
  io: SymbolIndexIo;
  /** 并发上限（默认 8，防止大仓库首次建索引阻塞） */
  concurrency?: number;
  /** 覆盖单根文件上限（缺省取 store.maxFiles） */
  maxFiles?: number;
  /** 强制刷新：忽略 mtime/size/指纹快路径，重算符号（解析规则变化后的兜底） */
  forceRefresh?: boolean;
  /** 指纹模式（默认 full 保守；sample 启用 stat 未变时的短读采样） */
  fingerprintMode?: SymbolFingerprintMode;
  /** 采样头部字节数（默认 DEFAULT_SYMBOL_SAMPLE_HEAD_BYTES） */
  sampleHeadBytes?: number;
  /** 采样尾部字节数（默认 DEFAULT_SYMBOL_SAMPLE_TAIL_BYTES） */
  sampleTailBytes?: number;
};

/** 指纹指标（采样/全量/命中/重算，便于观测读盘成本） */
export type SymbolFingerprintMetrics = {
  /** 实际生效的指纹模式 */
  mode: SymbolFingerprintMode;
  /** 短读采样次数（含命中与冲突） */
  sampled: number;
  /** 全量内容读取次数 */
  full: number;
  /** 采样命中直接复用符号次数 */
  sampleHit: number;
  /** 符号重算次数 */
  recomputed: number;
};

/** 增量同步结果（供查询缓存失效与观测） */
export type SyncSymbolIndexResult = {
  /** 索引是否发生任何变更 */
  changed: boolean;
  /** 内容变化导致符号重算的文件数 */
  reindexed: number;
  /** mtime/size 变化但内容指纹一致、仅刷新条目的文件数 */
  refreshed: number;
  /** stat 未变且内容指纹一致、直接复用的文件数 */
  reused: number;
  /** 清理（删除/重命名/读取失败）的旧条目数 */
  removed: number;
  /** 是否因索引损坏触发全量重建 */
  rebuilt: boolean;
  /** 候选文件总数（未截断） */
  totalFiles: number;
  /** 本次实际扫描（已按上限截断）的文件相对路径 */
  scanned: readonly string[];
  /** 是否因文件上限触发降级（候选数 > maxFiles） */
  truncated: boolean;
  /** 指纹成本指标（采样/全量/命中/重算） */
  fingerprint: SymbolFingerprintMetrics;
};

/** 单文件同步结果（附带采样/全量读取轨迹用于指标统计） */
type FileSyncOutcome = {
  /** 同步结果类型 */
  kind: 'reused' | 'refreshed' | 'reindexed' | 'failed';
  /** 新条目（reused/failed 时缺省） */
  entry?: SymbolFileEntry;
  /** 是否走了短读采样 */
  sampled: boolean;
  /** 是否读取了全量内容 */
  fullRead: boolean;
  /** 是否由采样命中直接复用 */
  sampleHit: boolean;
};

/** 索引中是否存在损坏条目（触发全量重建回退） */
function hasInvalidEntry(fileMap: Map<string, SymbolFileEntry>): boolean {
  for (const entry of fileMap.values()) {
    if (!isValidSymbolFileEntry(entry)) {
      return true;
    }
  }
  return false;
}

/** 分批并发执行（保持结果顺序，避免一次性放大 IO 峰值） */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += concurrency) {
    const chunk = items.slice(start, start + concurrency);
    const done = await Promise.all(chunk.map(worker));
    results.push(...done);
  }
  return results;
}

/** 单次同步（reusedEntries 缺省或已重建时不复用旧条目，走全量重读） */
async function syncOnce(
  options: SyncSymbolIndexOptions,
  reusedEntries: Map<string, SymbolFileEntry> | undefined,
  inputRebuilt: boolean,
): Promise<SyncSymbolIndexResult> {
  // info 文件上限可配置：优先选项，其次存储容量，统一归一边界
  const maxFiles = resolveSymbolFileLimit(options.maxFiles ?? options.store.maxFiles);
  const totalFiles = options.files.length;
  const files = options.files.slice(0, maxFiles);
  const truncated = totalFiles > files.length;
  const validFiles = new Set(files);
  let rebuilt = inputRebuilt;
  // info 损坏索引无法安全复用：整根清空后按全量重建
  const existing = options.store.get(options.root);
  if (existing && hasInvalidEntry(existing)) {
    options.store.clear(options.root);
    rebuilt = true;
  }
  let removed = options.store.prune(options.root, validFiles);
  const previousMap = rebuilt ? undefined : reusedEntries;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 8, files.length || 1));
  const fingerprintMode = resolveSymbolFingerprintMode(options.fingerprintMode);
  const sampleWindow = resolveSymbolSampleWindow({
    headBytes: options.sampleHeadBytes,
    tailBytes: options.sampleTailBytes,
  });
  const canSample = fingerprintMode === 'sample' && typeof options.io.readSample === 'function';
  // info 全量读取并构建条目：采样缺失/冲突/不确定时的统一回退路径
  const readFullOutcome = async (
    rel: string,
    absPath: string,
    stat: SymbolFileStat,
    previous: SymbolFileEntry | undefined,
    sampled: boolean,
  ): Promise<FileSyncOutcome> => {
    const content = await options.io.readFile(absPath);
    const built = buildSymbolFileEntry({
      relPath: rel,
      content,
      stat,
      // info 强制刷新时丢弃旧条目，直接重算符号
      previous: options.forceRefresh ? undefined : previous,
      sample: fingerprintMode === 'sample' ? sampleWindow : undefined,
    });
    if (built.recomputed) {
      return { kind: 'reindexed', entry: built.entry, sampled, fullRead: true, sampleHit: false };
    }
    // info 指纹一致：stat 未变记为复用，stat 变化记为仅刷新
    if (previous && canReuseSymbolEntry(previous, stat)) {
      // info 复用但旧条目缺少采样指纹时静默回填，供后续短读命中
      const needsBackfill = built.entry.sampleFingerprint !== previous.sampleFingerprint;
      return {
        kind: 'reused',
        ...(needsBackfill ? { entry: built.entry } : {}),
        sampled,
        fullRead: true,
        sampleHit: false,
      };
    }
    return { kind: 'refreshed', entry: built.entry, sampled, fullRead: true, sampleHit: false };
  };
  const outcomes = await mapWithConcurrency(files, concurrency, async (rel) => {
    const absPath = options.io.join(options.root, rel);
    try {
      const stat = await options.io.stat(absPath);
      const previous = previousMap?.get(rel);
      // info stat 完全一致且旧条目带采样指纹时才尝试短读，其余场景直接回退全量
      const sampleReusable =
        canSample &&
        !options.forceRefresh &&
        previous !== undefined &&
        isValidSymbolFileEntry(previous) &&
        typeof previous.fingerprint === 'string' &&
        typeof previous.sampleFingerprint === 'string' &&
        previous.mtimeMs === stat.mtimeMs &&
        previous.size === stat.size;
      let sampled = false;
      if (sampleReusable) {
        try {
          const sample = await options.io.readSample!(absPath, sampleWindow);
          sampled = true;
          const sampleFingerprint = computeSymbolSampleFingerprint({ ...sample, size: stat.size });
          if (previous && sampleFingerprint === previous.sampleFingerprint) {
            // info 采样命中：无需全量读取内容，直接复用旧条目
            return {
              kind: 'reused',
              sampled: true,
              fullRead: false,
              sampleHit: true,
              entry: previous,
            } as FileSyncOutcome;
          }
          // info 采样冲突：继续回退全量内容指纹判定
        } catch {
          // info 采样读取失败视为不确定，回退全量
          sampled = false;
        }
      }
      return await readFullOutcome(rel, absPath, stat, previous, sampled);
    } catch {
      // info 单文件读取/stat 失败：丢弃旧条目，绝不让过期符号继续参与查询
      return { kind: 'failed', sampled: false, fullRead: false, sampleHit: false } as FileSyncOutcome;
    }
  });
  let reindexed = 0;
  let refreshed = 0;
  let reused = 0;
  let sampledCount = 0;
  let fullReadCount = 0;
  let sampleHitCount = 0;
  for (let i = 0; i < files.length; i += 1) {
    const outcome = outcomes[i];
    if (outcome.sampled) {
      sampledCount += 1;
    }
    if (outcome.fullRead) {
      fullReadCount += 1;
    }
    if (outcome.sampleHit) {
      sampleHitCount += 1;
    }
    if (outcome.kind === 'reused') {
      reused += 1;
      // info 复用条目若补齐了采样指纹，静默回填但不计入内容变更
      if (outcome.entry) {
        options.store.set(options.root, files[i], outcome.entry);
      }
    } else if (outcome.kind === 'failed') {
      if (options.store.delete(options.root, files[i])) {
        removed += 1;
      }
    } else if (outcome.entry) {
      options.store.set(options.root, files[i], outcome.entry);
      if (outcome.kind === 'reindexed') {
        reindexed += 1;
      } else {
        refreshed += 1;
      }
    }
  }
  return {
    changed: rebuilt || reindexed > 0 || refreshed > 0 || removed > 0,
    reindexed,
    refreshed,
    reused,
    removed,
    rebuilt,
    totalFiles,
    scanned: files,
    truncated,
    fingerprint: {
      mode: fingerprintMode,
      sampled: sampledCount,
      full: fullReadCount,
      sampleHit: sampleHitCount,
      recomputed: reindexed,
    },
  };
}

/**
 * 增量同步符号索引：单文件变化只重算该文件，删除/重命名清理旧符号。
 * 捕获到不可恢复错误时清空该根索引并全量重建一次。
 * @param options 存储、根、有效文件与注入 IO
 */
export async function syncSymbolIndex(
  options: SyncSymbolIndexOptions,
): Promise<SyncSymbolIndexResult> {
  const previousMap = options.store.get(options.root);
  try {
    return await syncOnce(options, previousMap, false);
  } catch {
    // info 增量过程异常：清空该根缓存后全量重建，避免半更新索引残留
    options.store.clear(options.root);
    return await syncOnce(options, undefined, true);
  }
}

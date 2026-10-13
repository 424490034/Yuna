/**
 * artifactOverflowCore — 会话内 artifact 编号分配与超限裁剪纯核心。
 *
 * 1. 编号分配：扫描既有 `<id>.<type>.log` 求最大编号，nextId = max + 1；
 *    并发首次分配共享同一初始化 promise，避免各自播种导致编号重复。
 * 2. 超限裁剪：文件上限 16MiB，保留头窗口 3MiB（不超过上限一半）加滚动尾部，
 *    中间以截断提示连接；裁剪字节数经 elidedBytes 上报，裁剪后文件标注为头尾采样而非全文。
 */

import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';

/** 单文件上限（字节；0 = 不限制） */
export const DEFAULT_ARTIFACT_MAX_BYTES = 16 * 1024 * 1024;

/** 头窗口（字节；实际取不超过上限一半） */
export const DEFAULT_ARTIFACT_HEAD_BYTES = 3 * 1024 * 1024;

/** 截断提示（连接头窗口与尾部采样） */
export const ARTIFACT_TRUNCATED_NOTICE = '\n\n[... ARTIFACT TRUNCATED ...]\n\n';

/** 裁剪参数 */
export interface ArtifactCapping {
  /** 单文件上限（字节；0 = 不限制） */
  maxBytes: number;
  /** 头窗口（字节） */
  headBytes: number;
}

/** 默认裁剪参数 */
export const DEFAULT_ARTIFACT_CAPPING: ArtifactCapping = {
  maxBytes: DEFAULT_ARTIFACT_MAX_BYTES,
  headBytes: DEFAULT_ARTIFACT_HEAD_BYTES,
};

/** 裁剪结果 */
export interface CappedArtifact {
  /** 头尾采样后的缓冲（未超限时为完整内容） */
  buffer: Buffer;
  /** 被裁掉的字节数 */
  elidedBytes: number;
  /** 是否发生裁剪 */
  truncated: boolean;
}

/** 工具类型净化：非 [A-Za-z0-9_-] 折叠为 _，去首尾下划线，限长 64，空则回落 tool */
export function sanitizeArtifactToolType(raw: string): string {
  const cleaned = (raw ?? '')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'tool';
}

/** 从既有文件名解析数字编号（仅 `<id>.<type>.log` 形态；其余返回 null） */
export function parseArtifactFileName(name: string): number | null {
  const matched = /^(\d+)\.[A-Za-z0-9_-]*\.log$/.exec(name);
  if (!matched) {
    return null;
  }
  const id = Number(matched[1]);
  return Number.isSafeInteger(id) ? id : null;
}

/** 扫描目录求当前最大编号（目录缺失/不可读取视为 -1） */
export function scanMaxArtifactId(dir: string): number {
  let max = -1;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return max;
  }
  for (const name of names) {
    const id = parseArtifactFileName(name);
    if (id !== null && id > max) {
      max = id;
    }
  }
  return max;
}

/** artifact 编号分配器 */
export interface ArtifactIdAllocator {
  /** 同步保留下一个编号（写文件等同步路径使用） */
  reserveSync(): string;
  /** 异步保留下一个编号；并发首次分配共享同一初始化 promise，避免重复播种 */
  reserve(): Promise<string>;
  /** 当前已分配的下一编号（观测用；触发一次同步播种） */
  peekNext(): number;
}

/**
 * 创建编号分配器：首次分配时扫描目录求 max + 1，此后单调递增。
 * 同步与异步两条路径共享同一计数状态，混用也不会重复发号。
 */
export function createArtifactIdAllocator(dir: string): ArtifactIdAllocator {
  let seeded = false;
  let nextId = 0;
  let initPromise: Promise<void> | null = null;
  const seedSync = (): void => {
    if (seeded) {
      return;
    }
    nextId = scanMaxArtifactId(dir) + 1;
    seeded = true;
  };
  return {
    reserveSync(): string {
      seedSync();
      const id = nextId;
      nextId += 1;
      return String(id);
    },
    reserve(): Promise<string> {
      if (!initPromise) {
        // info 共享初始化：并发首次分配共用同一扫描 promise，不会各自播种
        initPromise = Promise.resolve().then(() => {
          seedSync();
        });
      }
      return initPromise.then(() => {
        const id = nextId;
        nextId += 1;
        return String(id);
      });
    },
    peekNext(): number {
      seedSync();
      return nextId;
    },
  };
}

/** 计算头窗口字节（不超过上限一半） */
function resolveHeadBytes(capping: ArtifactCapping): number {
  return Math.min(capping.headBytes, Math.floor(capping.maxBytes / 2));
}

/** 对完整缓冲做头+尾裁剪（纯函数） */
export function capArtifactBuffer(full: Buffer, capping: ArtifactCapping = DEFAULT_ARTIFACT_CAPPING): CappedArtifact {
  if (capping.maxBytes <= 0 || full.length <= capping.maxBytes) {
    return { buffer: full, elidedBytes: 0, truncated: false };
  }
  const notice = Buffer.from(ARTIFACT_TRUNCATED_NOTICE, 'utf8');
  const headBytes = resolveHeadBytes(capping);
  const tailBytes = Math.max(0, capping.maxBytes - headBytes - notice.length);
  const head = full.subarray(0, headBytes);
  const tail = full.subarray(full.length - tailBytes);
  return {
    buffer: Buffer.concat([head, notice, tail]),
    elidedBytes: full.length - headBytes - tailBytes,
    truncated: true,
  };
}

/**
 * 从文件读取头尾采样（IO）：未超上限时读全量；超上限时只读头窗口与尾部窗口，
 * 避免为裁剪而把整个大文件读入内存。
 */
export function readCappedArtifactFile(
  filePath: string,
  capping: ArtifactCapping = DEFAULT_ARTIFACT_CAPPING,
): CappedArtifact {
  const fd = openSync(filePath, 'r');
  try {
    const size = statSync(filePath).size;
    if (capping.maxBytes <= 0 || size <= capping.maxBytes) {
      const all = Buffer.alloc(size);
      if (size > 0) {
        readSync(fd, all, 0, size, 0);
      }
      return { buffer: all, elidedBytes: 0, truncated: false };
    }
    const notice = Buffer.from(ARTIFACT_TRUNCATED_NOTICE, 'utf8');
    const headBytes = resolveHeadBytes(capping);
    const tailBytes = Math.max(0, capping.maxBytes - headBytes - notice.length);
    const head = Buffer.alloc(headBytes);
    if (headBytes > 0) {
      readSync(fd, head, 0, headBytes, 0);
    }
    const tail = Buffer.alloc(tailBytes);
    if (tailBytes > 0) {
      readSync(fd, tail, 0, tailBytes, size - tailBytes);
    }
    return {
      buffer: Buffer.concat([head, notice, tail]),
      elidedBytes: size - headBytes - tailBytes,
      truncated: true,
    };
  } finally {
    closeSync(fd);
  }
}

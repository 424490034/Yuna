/**
 * inMemoryArtifactSpill — 无工作区命令输出的内存溢出保留。
 *
 * 与落盘溢出同一套语义：超阈值才保留，超单条上限时保留头窗口加滚动尾部，
 * 中间以截断提示连接并上报裁剪字节。区别是不写文件，全文留在内存产物存储中，
 * 由 artifact://<编号> 回读；写入侧按块惰性累积，内存占用只随实际数据增长，
 * 且不超过头/尾窗口之和，避免短输出或大块输入造成无谓的峰值分配。
 */

import {
  ARTIFACT_TRUNCATED_NOTICE,
  DEFAULT_ARTIFACT_CAPPING,
  type ArtifactCapping,
} from './artifactOverflowCore';
import {
  inMemoryArtifactStore,
  type InMemoryArtifactStore,
} from './inMemoryArtifactStore';

/** 溢出结果（与落盘写入器同形；logRelPath 为 artifact://<编号>） */
export interface InMemoryShellSpillResult {
  /** 是否超阈值保留 */
  spilled: boolean;
  /** 回读位置（未保留时为空串） */
  logRelPath: string;
  /** 累计输出字节数 */
  totalBytes: number;
  /** 被裁掉的字节数 */
  elidedBytes: number;
  /** 产物保存在内存（区别于落盘写入器） */
  inMemory: boolean;
}

/** 内存溢出写入器 */
export interface InMemoryShellSpillWriter {
  /** 追加原始字节块 */
  append(chunk: Buffer): void;
  /** 结束写入并落库（幂等） */
  finalize(): InMemoryShellSpillResult;
}

/** 创建选项 */
export interface CreateInMemoryShellSpillWriterOptions {
  /** 会话 id */
  sessionId: string;
  /** 溢出阈值（字节） */
  thresholdBytes: number;
  /** 裁剪参数（缺省使用落盘同源默认值） */
  capping?: ArtifactCapping;
  /** 目标存储（缺省进程级共享存储） */
  store?: InMemoryArtifactStore;
}

/** 归一裁剪参数（上限必须为正，头窗口不超过上限一半） */
function resolveCapping(capping?: ArtifactCapping): ArtifactCapping {
  const source = capping ?? DEFAULT_ARTIFACT_CAPPING;
  const maxBytes =
    source.maxBytes > 0 ? source.maxBytes : DEFAULT_ARTIFACT_CAPPING.maxBytes;
  return {
    maxBytes,
    headBytes: Math.max(0, Math.min(source.headBytes, Math.floor(maxBytes / 2))),
  };
}

/**
 * 创建内存溢出写入器。
 * @param options 创建选项
 * @returns 写入器
 */
export function createInMemoryShellSpillWriter(
  options: CreateInMemoryShellSpillWriterOptions,
): InMemoryShellSpillWriter {
  const store = options.store ?? inMemoryArtifactStore;
  const capping = resolveCapping(options.capping);
  const headCap = capping.headBytes;
  const tailCap = Math.max(0, capping.maxBytes - headCap);
  // info 保留编号时的会话代号：清理后不匹配则丢弃，避免在途写入复活旧会话产物
  const generation = store.generationOf(options.sessionId);
  const artifactId = store.reserveId(options.sessionId);
  const headChunks: Buffer[] = [];
  const tailChunks: Buffer[] = [];
  let headSize = 0;
  let tailSize = 0;
  let totalBytes = 0;
  let finalized = false;
  let result: InMemoryShellSpillResult | null = null;

  /** 追加尾部队列（超容量从头部丢弃最旧字节，单块超容量只留末尾） */
  const appendTail = (chunk: Buffer): void => {
    if (tailCap <= 0 || chunk.length === 0) {
      return;
    }
    // info 大块只复制末尾容量段，避免整块复制造成瞬时大内存
    if (chunk.length >= tailCap) {
      tailChunks.length = 0;
      tailChunks.push(Buffer.from(chunk.subarray(chunk.length - tailCap)));
      tailSize = tailCap;
      return;
    }
    tailChunks.push(Buffer.from(chunk));
    tailSize += chunk.length;
    let excess = tailSize - tailCap;
    while (excess > 0) {
      const first = tailChunks[0] as Buffer;
      if (first.length <= excess) {
        tailChunks.shift();
        tailSize -= first.length;
        excess -= first.length;
        continue;
      }
      tailChunks[0] = Buffer.from(first.subarray(excess));
      tailSize -= excess;
      excess = 0;
    }
  };

  /** 读取尾部最近 count 字节（按时间顺序） */
  const readTail = (count: number): Buffer => {
    if (count <= 0 || tailSize === 0) {
      return Buffer.alloc(0);
    }
    const want = Math.min(count, tailSize);
    const parts: Buffer[] = [];
    let remaining = want;
    for (let index = tailChunks.length - 1; index >= 0 && remaining > 0; index -= 1) {
      const chunk = tailChunks[index] as Buffer;
      if (chunk.length <= remaining) {
        parts.unshift(chunk);
        remaining -= chunk.length;
      } else {
        parts.unshift(chunk.subarray(chunk.length - remaining));
        remaining = 0;
      }
    }
    return Buffer.concat(parts, want);
  };

  return {
    append(chunk: Buffer): void {
      if (finalized || chunk.length === 0) {
        return;
      }
      totalBytes += chunk.length;
      let rest = chunk;
      if (headSize < headCap) {
        const take = Math.min(headCap - headSize, rest.length);
        headChunks.push(Buffer.from(rest.subarray(0, take)));
        headSize += take;
        rest = rest.subarray(take);
      }
      appendTail(rest);
    },

    finalize(): InMemoryShellSpillResult {
      if (result) {
        return result;
      }
      finalized = true;
      if (totalBytes <= options.thresholdBytes) {
        headChunks.length = 0;
        tailChunks.length = 0;
        result = {
          spilled: false,
          logRelPath: '',
          totalBytes,
          elidedBytes: 0,
          inMemory: true,
        };
        return result;
      }
      const notice = Buffer.from(ARTIFACT_TRUNCATED_NOTICE, 'utf8');
      const truncated = totalBytes > capping.maxBytes;
      let contentBuffer: Buffer;
      let elidedBytes = 0;
      if (truncated && capping.maxBytes <= notice.length) {
        // info 上限小于提示本身时只保留提示前缀，保证产物字节数不越界
        contentBuffer = notice.subarray(0, capping.maxBytes);
        elidedBytes = totalBytes - contentBuffer.length;
      } else if (truncated) {
        const keep = Math.max(0, tailCap - notice.length);
        const keptTail = readTail(keep);
        contentBuffer = Buffer.concat([
          Buffer.concat(headChunks, headSize),
          notice,
          keptTail,
        ]);
        elidedBytes = totalBytes - headSize - keptTail.length;
      } else {
        contentBuffer = Buffer.concat(
          [...headChunks, ...tailChunks],
          headSize + tailSize,
        );
      }
      store.save({
        sessionId: options.sessionId,
        id: artifactId,
        generation,
        entry: {
          content: contentBuffer.toString('utf8'),
          bytes: contentBuffer.length,
          truncated,
          elidedBytes,
        },
      });
      headChunks.length = 0;
      tailChunks.length = 0;
      result = {
        spilled: true,
        logRelPath: `artifact://${artifactId}`,
        totalBytes,
        elidedBytes,
        inMemory: true,
      };
      return result;
    },
  };
}

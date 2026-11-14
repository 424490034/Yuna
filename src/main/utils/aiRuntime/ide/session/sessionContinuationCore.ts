/**
 * 会话续写链核心（纯函数）
 *
 * 口径：一个会话被移动到新文件后，新文件 header 用 continuationOf 指向被续写的源线程；
 * 恢复会话时沿续写链取最新副本。候选只依赖 header 预筛字段，不读取正文。
 */

/** 续写链最大跟随深度（防异常数据长链拖慢恢复） */
export const SESSION_CONTINUATION_MAX_DEPTH = 16;

/** 头部预筛候选（仅为恢复判定所需字段，不含 entry 正文） */
export interface ContinuationHeadCandidate {
  /** 会话文件绝对路径 */
  file: string;
  /** header 声明的线程 id */
  threadId: string;
  /** header 声明的续写来源线程 id */
  continuationOf?: string;
  /** header 创建时间（毫秒；用于新旧排序） */
  createdAt: number;
}

/** 头部预筛结果 */
export interface ContinuationHead {
  /** header 声明的线程 id */
  threadId: string;
  /** header 声明的续写来源线程 id */
  continuationOf?: string;
  /** header 创建时间（毫秒） */
  createdAt: number;
}

/** 续写链解析结论 */
export interface SessionContinuationResolution {
  /** 最新副本文件路径 */
  file: string;
  /** 最新副本线程 id */
  threadId: string;
  /** 从源会话到最新副本经过的文件路径（按跟随顺序） */
  chain: readonly string[];
}

/** 从文件头部文本前缀解析续写关联（仅消费首行 header；缺失/损坏返回 undefined） */
export function parseContinuationHead(prefix: string): ContinuationHead | undefined {
  const firstLine = prefix.split('\n', 1)[0];
  if (!firstLine || !firstLine.trim()) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(firstLine.trim());
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object') {
    return undefined;
  }
  const record = parsed as {
    threadId?: unknown;
    createdAt?: unknown;
    continuationOf?: unknown;
  };
  if (typeof record.threadId !== 'string' || record.threadId.length === 0) {
    return undefined;
  }
  const continuationOf =
    typeof record.continuationOf === 'string' && record.continuationOf.length > 0
      ? record.continuationOf
      : undefined;
  return {
    threadId: record.threadId,
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : 0,
    ...(continuationOf ? { continuationOf } : {}),
  };
}

/** 选出直接续写目标线程的候选（按创建时间升序，同刻按文件路径稳定排序） */
export function selectDirectContinuations(
  candidates: readonly ContinuationHeadCandidate[],
  threadId: string,
): ContinuationHeadCandidate[] {
  return candidates
    .filter((candidate) => candidate.continuationOf === threadId)
    .sort((left, right) => {
      if (left.createdAt !== right.createdAt) {
        return left.createdAt - right.createdAt;
      }
      return left.file.localeCompare(right.file);
    });
}

/**
 * 沿续写链解析最新副本
 *
 * 从源线程出发逐层跟随直接续写文件，取可达节点中创建时间最新的一份；
 * 访问按线程 id 去重，异常自引用或环不会导致死循环。
 *
 * @param input 源线程 id、头部候选与被续写文件的创建时间
 * @returns 最新副本结论；无任何续写文件时返回 undefined
 */
export function resolveContinuationChain(input: {
  /** 源线程 id */
  threadId: string;
  /** 已预筛的头部候选 */
  candidates: readonly ContinuationHeadCandidate[];
  /** 源会话创建时间（缺省 0：不按时间过滤候选） */
  since?: number;
  /** 最大跟随深度（缺省 SESSION_CONTINUATION_MAX_DEPTH） */
  maxDepth?: number;
}): SessionContinuationResolution | undefined {
  const since = Number.isFinite(input.since) ? (input.since as number) : 0;
  const maxDepth = Math.max(1, input.maxDepth ?? SESSION_CONTINUATION_MAX_DEPTH);
  // info 草稿队列：逐层展开续写关系，同时保留到达路径供回执说明
  const queue: Array<{ threadId: string; chain: string[] }> = [
    { threadId: input.threadId, chain: [] },
  ];
  const visited = new Set<string>([input.threadId]);
  let newest: { candidate: ContinuationHeadCandidate; chain: string[] } | undefined;
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || current.chain.length >= maxDepth) {
      continue;
    }
    for (const candidate of selectDirectContinuations(input.candidates, current.threadId)) {
      // info 早于源会话创建时间的同名续写不可能是它的副本，跳过
      if (candidate.createdAt < since || visited.has(candidate.threadId)) {
        continue;
      }
      visited.add(candidate.threadId);
      const chain = [...current.chain, candidate.file];
      if (!newest || isNewer(candidate, newest.candidate)) {
        newest = { candidate, chain };
      }
      queue.push({ threadId: candidate.threadId, chain });
    }
  }
  if (!newest) {
    return undefined;
  }
  return { file: newest.candidate.file, threadId: newest.candidate.threadId, chain: newest.chain };
}

/** 比较候选新旧（创建时间优先，同刻按路径稳定比较） */
function isNewer(left: ContinuationHeadCandidate, right: ContinuationHeadCandidate): boolean {
  if (left.createdAt !== right.createdAt) {
    return left.createdAt > right.createdAt;
  }
  return left.file.localeCompare(right.file) > 0;
}

/**
 * 从 IDE 线程权威事件日志构建自动审批所需的转录事实。
 * 事实投影（factsCore）按官方事件序列折迭出轻量引用；本模块负责：
 * 1. 读取线程日志并逐事件喂给事实投影折迭器；
 * 2. 提供每线程的折迭状态缓存与逐出；
 * 3. 暴露发言者/受信任判定的最小读取面。
 * 无 IO（日志读取经注入的读取器），便于单测。
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session';
import { SessionLogOffset } from '@deepseek-ai/dsh-session';
import type { SessionHeader } from '@deepseek-ai/dsh-session/types';
import type { ActiveNodeRef, AutoReviewFacts } from './factsCore';
import { factsProjection, TRUSTED_SPEAKERS } from './factsCore';

/** 线程权威事件日志读取器（注入依赖，宿主接线为 readDshHostSessionEvents） */
export type ThreadEventLogReader = (threadId: string) => readonly SessionEvent[];

/** 每线程折迭状态缓存条目 */
interface ThreadFactsEntry {
  /** 折迭状态 */
  readonly state: AutoReviewFacts;
  /** 已折迭的事件数（日志长度；日志重置时全量重建） */
  readonly foldedCount: number;
}

/** 每线程事实缓存（进程内，线程销毁时逐出） */
const threadFactsCache = new Map<string, ThreadFactsEntry>();

/** 折迭状态缓存容量上限（超出即清空，避免无界增长） */
const THREAD_FACTS_CACHE_LIMIT = 64;

/**
 * 折迭状态前进一格：把一个事件喂给事实投影折迭器。
 * @param state 折迭前状态
 * @param event 新提交的日志事件
 * @returns 折迭后状态（无关事件返回同一引用，调用方可做变更门）
 */
export function advanceFacts(state: AutoReviewFacts, event: SessionEvent): AutoReviewFacts {
  return factsProjection.apply(state, event);
}

/**
 * 读取线程的当前事实状态：缓存命中且日志未重置时增量折迭，否则全量重建。
 * @param threadId 线程 id
 * @param readLog 权威日志读取器
 * @param header 线程会话头（只读元数据；子代理线场景按 header.origin/parentSession 判定父代理归属）
 * @returns 当前事实状态
 */
export function factsOfThread(
  threadId: string,
  readLog: ThreadEventLogReader,
  header: SessionHeader,
): AutoReviewFacts {
  const events = readLog(threadId);
  const cached = threadFactsCache.get(threadId);
  // info 严格只追加判据：缓存折迭数恰好是当前日志前缀时增量；其余（含日志重置为更长日志）全量重建
  if (cached && cached.foldedCount === events.length) {
    return cached.state;
  }
  if (cached && cached.foldedCount < events.length) {
    // info 前缀一致时才可增量：以缓存折迭数处的事件 seq 连续性为准（seq 断裂即重建）
    const anchor = events[cached.foldedCount - 1];
    const next = events[cached.foldedCount];
    const contiguous = anchor === undefined || next === undefined || next.seq === anchor.seq + 1;
    if (contiguous) {
      let state = cached.state;
      for (let i = cached.foldedCount; i < events.length; i++) {
        state = advanceFacts(state, events[i]);
      }
      const entry: ThreadFactsEntry = { state, foldedCount: events.length };
      threadFactsCache.set(threadId, entry);
      return entry.state;
    }
  }
  // info 全量重建路径：缓存缺失或日志重置（fork/回滚/清空）
  let state = factsProjection.init(header, SessionLogOffset(0));
  for (const event of events) {
    state = advanceFacts(state, event);
  }
  if (threadFactsCache.size >= THREAD_FACTS_CACHE_LIMIT) {
    threadFactsCache.clear();
  }
  const entry: ThreadFactsEntry = { state, foldedCount: events.length };
  threadFactsCache.set(threadId, entry);
  return entry.state;
}

/** 逐出线程事实缓存（线程销毁时由宿主调用） */
export function evictThreadFacts(threadId: string): void {
  threadFactsCache.delete(threadId);
}

/** 清空全部线程事实缓存（插件运行时重启时调用） */
export function clearThreadFacts(): void {
  threadFactsCache.clear();
}

/**
 * 判断一次压缩区间内是否包含受信任发言者消息。
 * @param nodes 压缩区间的轻量节点引用
 * @returns 任一 user 节点为受信任发言者时为 true
 */
export function spanHasTrusted(nodes: readonly ActiveNodeRef[]): boolean {
  return nodes.some((node) => node.kind === 'user' && TRUSTED_SPEAKERS.has(node.speaker));
}

/** 从审查记录折迭出的调用结果视图 */
export interface ReviewedCallResult {
  /** 调用 id */
  readonly callId: string;
  /** 结果码：拒绝/停止各自成语，放行无码 */
  readonly code: 'AUTO_REVIEW_DENIED' | 'AUTO_REVIEW_STOPPED' | undefined;
}

/**
 * 从线程权威日志折迭此前回复的审查结果：拒绝连击计数数据源。
 * 每条 reviewed 记录的裁决即结果（拒绝落 DENIED，批内被停止的放行调用落 STOPPED），
 * 无需依赖工具结果事件码。真人消息（受信任发言者 user/parent）重置序列。
 * @param events 线程权威日志事件
 * @param reviewedMessageId 在审回复的消息 id（只统计其之前的记录）
 * @returns 按回复顺序的每回复结果（调用 id → 结果码）
 */
export function priorReviewResults(
  events: readonly SessionEvent[],
  reviewedMessageId: string,
): ReadonlyArray<ReadonlyMap<string, ReviewedCallResult['code']>> {
  /** 按日志顺序的回复结果 */
  const responses: Array<{ message: string; codes: Map<string, ReviewedCallResult['code']> }> = [];
  /** 最近一条受信任消息出现位置之后的回复才计入连击 */
  let trustedBoundary = -1;
  for (const event of events) {
    // info 日志事件类型宽化为 string 后比较：plugin 记录类型不在静态事件词表（运行时校验器已放行）
    const eventType: string = event.type;
    if (eventType === 'user/message') {
      const speaker = (event.data as { source?: { kind?: string } }).source?.kind;
      if (speaker === 'user') {
        // info 真人消息重置连击（受信任来源）
        trustedBoundary = responses.length;
      }
      continue;
    }
    if (eventType !== 'plugin:auto-review/review') continue;
    const data = (event as unknown as { data?: unknown }).data as {
      kind?: string;
      message?: string;
      calls?: ReadonlyArray<{ callId?: string; outcome?: string }>;
    };
    if (data.kind !== 'reviewed' || typeof data.message !== 'string') continue;
    const codes = new Map<string, ReviewedCallResult['code']>();
    for (const call of data.calls ?? []) {
      if (typeof call.callId !== 'string') continue;
      if (call.outcome === 'deny') codes.set(call.callId, 'AUTO_REVIEW_DENIED');
      else codes.set(call.callId, 'AUTO_REVIEW_STOPPED');
    }
    responses.push({ message: data.message, codes });
  }
  // info 截取受信任边界之后、在审回复之前的回复序列
  const start = Math.max(trustedBoundary, 0);
  return responses
    .filter((entry) => entry.message !== reviewedMessageId)
    .slice(start)
    .map((entry) => entry.codes);
}

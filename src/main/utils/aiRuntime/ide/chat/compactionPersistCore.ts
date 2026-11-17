/**
 * compactionPersistCore — 压缩落盘持久化核心
 *
 * 零运行时依赖：storage sink 由调用方注入。
 * 供 chatRpc 两条压缩路径（轮内 onCompactedHistory / 强制 runCompactionForThread）
 * 共用同一落盘序列，供单测共享。
 *
 * 契约：任何压缩级别都必须落一条 compaction entry。
 * 缺失该 entry 时，重启后 hydrateSnapshotFromJsonl 会用未折叠的 JSONL 视图反向覆盖快照，
 * 导致压缩被撤销、上下文重新膨胀。
 */
import { isCompactionNoticeMessage, type SessionStoreMessage } from '../session/sessionStoreCore';

/** 落盘 sink（由 chatRpc 注入真实实现，单测注入替身） */
export interface CompactionPersistDeps {
  /** 镜像消息到 JSONL（按 id 去重追加，幂等） */
  syncSnapshot: (messages: readonly SessionStoreMessage[]) => Promise<{ appended: number }>;
  /** 追加 compaction entry（append-only，不裁剪历史） */
  appendCompaction: (args: {
    summary: string;
    firstKeptEntryId: string;
    tokensBefore: number;
    /** 压缩后 token 估算（可缺省） */
    tokensAfter?: number;
    /** 死路告警（可缺省） */
    warning?: string;
    /** 压缩来源（可缺省） */
    method?: 'summary' | 'fallback';
    /** 压缩线路（可缺省） */
    line?: 'native' | 'local-summary';
    /** 原生压缩签名块（可缺省） */
    signature?: string;
    /** 工具集修订号（可缺省） */
    toolsRevision?: string;
    /** 压缩产物归属 provider（可缺省） */
    provider?: string;
    /** 压缩产物适配器协议（可缺省） */
    apiProtocol?: string;
    /** provider 报告用量（可缺省） */
    usage?: { inputTokens?: number; outputTokens?: number };
  }) => Promise<{ id: string; parentId: string | null; ok: boolean }>;
}

/** 压缩落盘入参（两条压缩路径共用的最小形状） */
export interface CompactionPersistInput {
  /** 压缩前完整历史（用于镜像） */
  prev: readonly SessionStoreMessage[];
  /** 首个保留下标 */
  retainedFrom: number;
  /** 压缩摘要正文 */
  summaryText: string;
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 压缩后 token 估算（可缺省，进压缩标记供磁盘重建） */
  tokensAfter?: number;
  /** 死路告警（可缺省，进压缩标记供磁盘重建） */
  warning?: string;
  /** 压缩来源（可缺省，进压缩标记） */
  method?: 'summary' | 'fallback';
  /** 压缩线路（可缺省，进持久层供回放） */
  line?: 'native' | 'local-summary';
  /** 原生压缩签名块（可缺省） */
  signature?: string;
  /** 工具集修订号（可缺省，工具变更后原生回放失效） */
  toolsRevision?: string;
  /** 压缩产物归属 provider（可缺省，跨 provider 回放判定） */
  provider?: string;
  /** 压缩产物适配器协议（可缺省，provider 绑定载荷判定） */
  apiProtocol?: string;
  /** provider 报告用量（可缺省） */
  usage?: { inputTokens?: number; outputTokens?: number };
}

/**
 * 解析首个保留 entry id：从 retainedFrom 起找第一条非压缩卡消息。
 * 压缩卡是 compaction entry 的投影，其 id 不在 JSONL 中，命中会让折叠失效。
 * 找不到可落盘的目标时返回 undefined。
 */
export function resolveFirstKeptEntryId(
  messages: readonly SessionStoreMessage[],
  retainedFrom: number,
): string | undefined {
  if (!Number.isInteger(retainedFrom) || retainedFrom < 0) {
    return undefined;
  }
  for (let i = retainedFrom; i < messages.length; i += 1) {
    const message = messages[i];
    if (!message?.id) {
      continue;
    }
    if (isCompactionNoticeMessage(message)) {
      continue;
    }
    return message.id;
  }
  return undefined;
}

/**
 * 压缩落盘：先镜像压缩前原文，再追加 compaction entry。
 * 无法解析首个保留 entry 时只镜像不追加（避免写出会让折叠失效的无效标记）。
 * @returns 成功时返回压缩 entry id，供压缩卡回填边界标识
 */
export async function persistCompactionEntryCore(
  deps: CompactionPersistDeps,
  input: CompactionPersistInput,
): Promise<{ entryId?: string }> {
  // info 先镜像压缩前原文：保证 JSONL 全量（崩溃窗口内的缺失补齐）
  await deps.syncSnapshot(input.prev);

  const firstKeptEntryId = resolveFirstKeptEntryId(input.prev, input.retainedFrom);
  if (!firstKeptEntryId) {
    return {};
  }

  const result = await deps.appendCompaction({
    summary: input.summaryText,
    firstKeptEntryId,
    tokensBefore: input.tokensBefore,
    ...(input.tokensAfter !== undefined ? { tokensAfter: input.tokensAfter } : {}),
    ...(input.warning ? { warning: input.warning } : {}),
    ...(input.method ? { method: input.method } : {}),
    ...(input.line ? { line: input.line } : {}),
    ...(input.signature ? { signature: input.signature } : {}),
    ...(input.toolsRevision ? { toolsRevision: input.toolsRevision } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.apiProtocol ? { apiProtocol: input.apiProtocol } : {}),
    ...(input.usage ? { usage: input.usage } : {}),
  });
  if (!result.ok) {
    return {};
  }
  return { entryId: result.id };
}

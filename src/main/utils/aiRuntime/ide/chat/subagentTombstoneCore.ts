/**
 * subagentTombstoneCore — 僵尸子代理可发现性 + 墓碑标记纯核心（洋葱圈 Core 层）
 * 语义：被显式停止（用户关闭 / close_agent）的子代理，其运行轨迹 transcript 旁
 * 落一枚 `.tombstone` 标记；标记使「已结束」与「被杀死」可区分，且进程重启后
 * 仍能按标记发现已终止的子代理，避免「已结束后彻底不可见」。
 * 纯逻辑无 IO：写盘/读盘执行器由 Service 层注入，便于单测。
 */

import { getAgentTranscriptPath } from './subAgentTranscriptCore';

/** 墓碑标记后缀（挂在 transcript 文件路径之后） */
export const SUBAGENT_TOMBSTONE_SUFFIX = '.tombstone';

/** 墓碑标记正文（一条记录对应一次停止事件） */
export interface SubagentTombstoneRecord {
  /** 所属线程 id */
  threadId: string;
  /** 子代理任务 id（ta-<seq>） */
  agentId: string;
  /** 停止时刻（毫秒时间戳） */
  stoppedAt: number;
  /** 停止原因（可选；用户关闭 / 主轮中止联动等） */
  reason?: string;
}

/** 子代理可见性条目（活跃清单与墓碑合并后的统一视图） */
export interface SubagentVisibilityEntry {
  /** 子代理任务 id */
  agentId: string;
  /** running=进程内活跃；stopped=已停止（墓碑可发现） */
  status: 'running' | 'stopped';
  /** 停止时刻（仅 stopped 携带） */
  stoppedAt?: number;
  /** 停止原因（仅 stopped 且记录携带时） */
  reason?: string;
}

/**
 * 墓碑标记文件绝对路径（transcript 路径 + 后缀）。
 * storeDir 未就绪（app ready 前）时返回 null，调用方跳过写盘。
 */
export function getAgentTombstonePath(
  storeDir: string | null,
  threadId: string,
  agentId: string,
): string | null {
  const transcriptPath = getAgentTranscriptPath(storeDir, threadId, agentId);
  return transcriptPath ? `${transcriptPath}${SUBAGENT_TOMBSTONE_SUFFIX}` : null;
}

/** 序列化墓碑记录（单行 JSON + 换行，便于按行追加与流式读取） */
export function serializeTombstoneRecord(record: SubagentTombstoneRecord): string {
  return `${JSON.stringify(record)}\n`;
}

/**
 * 解析墓碑记录文本：字段类型/取值非法的记录返回 null（脏数据不污染可见性合并）。
 * 空文本（标记文件只写了一半）同样返回 null。
 */
export function parseTombstoneRecord(raw: string | null | undefined): SubagentTombstoneRecord | null {
  if (!raw) {
    return null;
  }
  // info 取首个非空行：标记文件按行追加，首行即该次停止事件
  const firstLine = raw
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(firstLine);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Partial<SubagentTombstoneRecord>;
  if (typeof record.threadId !== 'string' || !record.threadId) {
    return null;
  }
  if (typeof record.agentId !== 'string' || !record.agentId) {
    return null;
  }
  if (typeof record.stoppedAt !== 'number' || !Number.isFinite(record.stoppedAt)) {
    return null;
  }
  return {
    threadId: record.threadId,
    agentId: record.agentId,
    stoppedAt: record.stoppedAt,
    ...(typeof record.reason === 'string' && record.reason ? { reason: record.reason } : {}),
  };
}

/**
 * 活跃清单与墓碑合并：活跃 id 标记为 running，墓碑中的 id 标记为 stopped，
 * 且墓碑独有（进程内已不可见）的 id 依然出现在结果中——这是可发现性的核心。
 * 同一 id 既有活跃条目又有墓碑时，以最近一次停止为准（active 优先，避免误杀活跃代理）。
 * 排序：running 在前，其次按 stoppedAt 倒序，最后按 id 字典序稳定排列。
 */
export function mergeTombstonesIntoRoster(
  liveAgentIds: readonly string[],
  tombstones: readonly SubagentTombstoneRecord[],
): SubagentVisibilityEntry[] {
  const liveSet = new Set(liveAgentIds);
  const byAgent = new Map<string, SubagentVisibilityEntry>();

  for (const agentId of liveSet) {
    byAgent.set(agentId, { agentId, status: 'running' });
  }

  for (const tombstone of tombstones) {
    // info 进程内仍活跃的代理不被墓碑覆盖（墓碑可能来自上一次运行的同名任务）
    if (liveSet.has(tombstone.agentId)) {
      continue;
    }
    const existing = byAgent.get(tombstone.agentId);
    if (existing && existing.status === 'stopped' && (existing.stoppedAt ?? 0) >= tombstone.stoppedAt) {
      continue;
    }
    byAgent.set(tombstone.agentId, {
      agentId: tombstone.agentId,
      status: 'stopped',
      stoppedAt: tombstone.stoppedAt,
      ...(tombstone.reason ? { reason: tombstone.reason } : {}),
    });
  }

  return Array.from(byAgent.values()).sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'running' ? -1 : 1;
    }
    if (a.status === 'stopped' && b.status === 'stopped') {
      const delta = (b.stoppedAt ?? 0) - (a.stoppedAt ?? 0);
      if (delta !== 0) {
        return delta;
      }
    }
    return a.agentId.localeCompare(b.agentId);
  });
}

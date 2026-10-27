// info 会话版本迁移与装载校验核心：header 版本门 + 分版本迁移阶梯 + 按 kind 最小载荷校验
// info 执行顺序锁定：先版本迁移（旧版条目形状归一）再载荷校验（非法丢弃并告警）
import { isSessionEntry, migrateLegacySessionEntry, type SessionEntry } from './sessionEntriesCore';
import { SESSION_FILE_VERSION } from './sessionJsonlCore';
import { aiLogger } from '../../../logger';

// info 装载管线结果（迁移标记 + 校验丢弃计数）
export interface SessionLoadPipelineResult {
  // info 校验通过的 entry 序列
  entries: SessionEntry[];
  // info 本次装载是否命中旧版本迁移（header 版本低于当前）
  migrated: boolean;
  // info 载荷校验丢弃条数
  dropped: number;
}

// info 丢弃条目描述（尽力提取 entryId/kind，供告警定位）
function describeRawEntry(raw: unknown): { entryId: string; kind: string } {
  const shaped = (raw && typeof raw === 'object' ? raw : {}) as { id?: unknown; kind?: unknown };
  return {
    entryId: typeof shaped.id === 'string' ? shaped.id : '<unknown>',
    kind: typeof shaped.kind === 'string' ? shaped.kind : '<unknown>',
  };
}

// info 单条原始条目 → 迁移 + 校验后的 entry（非法返回 null 并经既有日志通道告警）
function resolveEntry(headerVersion: number, raw: unknown): SessionEntry | null {
  // info 版本迁移阶梯：v<1 执行旧版别名迁移（type→kind + ISO 时间戳）；当前/前向版本透传；后续版本阶梯在此追加
  let entry: SessionEntry | null;
  if (headerVersion < 1) {
    entry = migrateLegacySessionEntry(raw);
  } else {
    entry = isSessionEntry(raw) ? raw : null;
  }
  if (entry) {
    return entry;
  }
  const described = describeRawEntry(raw);
  aiLogger.warn(
    `[ide-agent] 会话条目载荷校验失败，已丢弃: entryId=${described.entryId}, kind=${described.kind}`,
  );
  return null;
}

// info 会话装载管线：先版本迁移再载荷校验（批量口径，readEntries 解析结果入口）
export function loadValidatedSessionEntries(input: {
  // info header 解析出的会话文件版本（0/缺省=旧版）
  headerVersion: number;
  // info JSONL 原始解析条目
  rawEntries: readonly unknown[];
}): SessionLoadPipelineResult {
  const entries: SessionEntry[] = [];
  let dropped = 0;
  for (const raw of input.rawEntries) {
    const entry = resolveEntry(input.headerVersion, raw);
    if (entry) {
      entries.push(entry);
    } else {
      dropped += 1;
    }
  }
  return { entries, migrated: input.headerVersion < SESSION_FILE_VERSION, dropped };
}

// info 流式装载管线工厂：按 header 版本构造单条处理函数（口径与批量一致）
export function createSessionEntryLoader(input: {
  // info header 解析出的会话文件版本（0/缺省=旧版）
  headerVersion: number;
}): (raw: unknown) => SessionEntry | null {
  return (raw: unknown) => resolveEntry(input.headerVersion, raw);
}

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** journal 文件版本 */
const JOURNAL_VERSION = 1;

/** finalize 阶段 */
export type FinalizeJournalPhase = 'prepared' | 'renamed';

/** finalize journal 记录 */
export interface FinalizeJournalEntry {
  /** 任务标识 */
  gid: string;
  /** 当前阶段 */
  phase: FinalizeJournalPhase;
  /** 原始文件路径 */
  sourcePath: string;
  /** 目标文件路径 */
  targetPath: string;
  /** 更新时间 */
  updatedAt: number;
}

/** finalize journal 存储 */
export interface FinalizeJournalStore {
  /** 读取全部记录 */
  load(): FinalizeJournalEntry[];
  /** 写入或更新记录 */
  upsert(entry: FinalizeJournalEntry): void;
  /** 删除记录 */
  remove(gid: string): void;
}

/** 持久化文件结构 */
interface PersistedJournalFile {
  /** 版本 */
  version?: unknown;
  /** 记录列表 */
  entries?: unknown;
}

/** 判断普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取字符串 */
const readString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** 解析单条记录 */
const parseEntry = (value: unknown): FinalizeJournalEntry | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const gid = readString(value.gid);
  const phase = value.phase === 'prepared' || value.phase === 'renamed' ? value.phase : undefined;
  const sourcePath = readString(value.sourcePath);
  const targetPath = readString(value.targetPath);
  const updatedAt = typeof value.updatedAt === 'number' ? value.updatedAt : undefined;
  if (!gid || !phase || !sourcePath || !targetPath || updatedAt === undefined) {
    return undefined;
  }
  return { gid, phase, sourcePath, targetPath, updatedAt };
};

/** 解析 journal 文件文本 */
export const parseFinalizeJournal = (raw: string): FinalizeJournalEntry[] => {
  try {
    const parsed: unknown = JSON.parse(raw);
    const payload: PersistedJournalFile = isRecord(parsed) ? parsed : {};
    const list = Array.isArray(payload.entries) ? payload.entries : [];
    return list
      .map(parseEntry)
      .filter((entry): entry is FinalizeJournalEntry => entry !== undefined);
  } catch {
    return [];
  }
};

/**
 * 创建原子 JSON journal 存储
 * @param filePath journal 文件路径
 * @returns journal 存储
 */
export const createFinalizeJournal = (filePath: string): FinalizeJournalStore => {
  /** 读取记录 */
  const load = (): FinalizeJournalEntry[] => {
    try {
      return parseFinalizeJournal(readFileSync(filePath, 'utf8'));
    } catch {
      return [];
    }
  };

  /** 原子写入记录 */
  const save = (entries: FinalizeJournalEntry[]): void => {
    mkdirSync(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.tmp`;
    writeFileSync(
      tempPath,
      `${JSON.stringify({ version: JOURNAL_VERSION, entries })}\n`,
      'utf8',
    );
    renameSync(tempPath, filePath);
  };

  /** 写入或更新记录 */
  const upsert = (entry: FinalizeJournalEntry): void => {
    const entries = load().filter((item) => item.gid !== entry.gid);
    entries.push(entry);
    save(entries);
  };

  /** 删除记录 */
  const remove = (gid: string): void => {
    const entries = load();
    const next = entries.filter((entry) => entry.gid !== gid);
    if (next.length !== entries.length) {
      save(next);
    }
  };

  return { load, upsert, remove };
};

/** finalize 改名结果 */
export interface FinalizeRenameResult {
  /** 是否执行了改名 */
  applied: boolean;
  /** 最终文件路径 */
  filePath: string;
  /** 未执行原因 */
  reason?: string;
}

/**
 * 执行插件 beforeFinalize 的文件改名
 * 仅允许同目录改名，避免跨盘移动与路径逃逸
 * @param store journal 存储
 * @param request 改名请求
 * @returns 改名结果
 */
export const applyFinalizeRename = (
  store: FinalizeJournalStore,
  request: { gid: string; sourcePath: string; targetPath: string },
): FinalizeRenameResult => {
  const sourcePath = path.resolve(request.sourcePath);
  const targetPath = path.resolve(request.targetPath);
  if (sourcePath === targetPath) {
    return { applied: false, filePath: sourcePath };
  }
  if (path.dirname(sourcePath) !== path.dirname(targetPath)) {
    return { applied: false, filePath: sourcePath, reason: '目标路径必须与源文件同目录' };
  }
  if (!existsSync(sourcePath) || !statSync(sourcePath).isFile()) {
    return { applied: false, filePath: sourcePath, reason: '源文件不存在' };
  }
  if (existsSync(targetPath)) {
    return { applied: false, filePath: sourcePath, reason: '目标文件已存在' };
  }

  const at = Date.now();
  store.upsert({
    gid: request.gid,
    phase: 'prepared',
    sourcePath,
    targetPath,
    updatedAt: at,
  });
  try {
    renameSync(sourcePath, targetPath);
  } catch (error) {
    store.remove(request.gid);
    return {
      applied: false,
      filePath: sourcePath,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  store.upsert({
    gid: request.gid,
    phase: 'renamed',
    sourcePath,
    targetPath,
    updatedAt: Date.now(),
  });
  return { applied: true, filePath: targetPath };
};

/**
 * 完成 journal 记录
 * @param store journal 存储
 * @param gid 任务标识
 */
export const completeFinalizeJournal = (
  store: FinalizeJournalStore,
  gid: string,
): void => {
  store.remove(gid);
};

/**
 * 启动恢复：回滚已改名但未完成投递的文件
 * @param store journal 存储
 */
export const recoverFinalizeJournal = (store: FinalizeJournalStore): void => {
  for (const entry of store.load()) {
    if (entry.phase === 'prepared') {
      store.remove(entry.gid);
      continue;
    }
    const sourceExists = existsSync(entry.sourcePath);
    const targetExists = existsSync(entry.targetPath);
    if (!sourceExists && targetExists) {
      try {
        renameSync(entry.targetPath, entry.sourcePath);
        store.remove(entry.gid);
      } catch (error) {
        console.warn(
          `[FinalizeJournal] 回滚改名失败: ${entry.gid}`,
          error instanceof Error ? error.message : String(error),
        );
      }
      continue;
    }
    store.remove(entry.gid);
  }
};

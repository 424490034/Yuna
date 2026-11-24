// info ACP 子进程注册表：文件型 JSON 持久化，崩溃重启后孤儿 CLI 进程收割依据
// info 写路径改为内存缓存 + 异步批量合并，spawn 热路径不等待同步 IO

import {
  existsSync,
  mkdirSync,
  promises as fsPromises,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { ProcessRegistryEntry } from '../../../shared/types/codeCliAcp';

// info 注册表缓存上限（超出按注册时间淘汰最旧条目，避免无界增长）
export const PROCESS_REGISTRY_MAX_ENTRIES = 512;

// info 写盘合并窗口（毫秒）：窗口内多次登记只落盘一次
const FLUSH_DEBOUNCE_MS = 50;

// info 注册表文件结构（版本号预留演进）
interface RegistryFile {
  version: 1;
  entries: ProcessRegistryEntry[];
}

// info 从磁盘读注册表（文件缺失/损坏/结构非法一律兜底空表，不阻塞启动）
function readEntries(filePath: string): ProcessRegistryEntry[] {
  if (!existsSync(filePath)) {
    return [];
  }
  try {
    const raw: unknown = JSON.parse(readFileSync(filePath, 'utf-8'));
    if (typeof raw !== 'object' || raw === null) {
      return [];
    }
    const candidate = raw as { version?: unknown; entries?: unknown };
    if (candidate.version !== 1 || !Array.isArray(candidate.entries)) {
      return [];
    }
    // info 条目形状校验（pid/threadId/cliId/registeredAt 齐全才有效）
    return candidate.entries.filter(
      (entry): entry is ProcessRegistryEntry =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as ProcessRegistryEntry).pid === 'number' &&
        typeof (entry as ProcessRegistryEntry).threadId === 'string' &&
        typeof (entry as ProcessRegistryEntry).cliId === 'string' &&
        typeof (entry as ProcessRegistryEntry).registeredAt === 'number',
    );
  } catch {
    return [];
  }
}

// info 序列化注册表（只 stringify 一次，避免重复同步格式化）
function serializeEntries(entries: ProcessRegistryEntry[]): string {
  const file: RegistryFile = { version: 1, entries };
  return JSON.stringify(file, null, 2);
}

// info 异步原子写：临时文件写入后替换目标文件
async function writeEntriesAsync(
  filePath: string,
  entries: ProcessRegistryEntry[],
): Promise<void> {
  const dir = dirname(filePath);
  await fsPromises.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  try {
    await fsPromises.writeFile(tmpPath, serializeEntries(entries), 'utf-8');
    await fsPromises.rm(filePath, { force: true });
    await fsPromises.rename(tmpPath, filePath);
  } catch (error) {
    await fsPromises.rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

// info 同步原子写（仅退出兜底使用）
function writeEntriesSync(
  filePath: string,
  entries: ProcessRegistryEntry[],
): void {
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp`;
  try {
    writeFileSync(tmpPath, serializeEntries(entries), 'utf-8');
    rmSync(filePath, { force: true });
    renameSync(tmpPath, filePath);
  } catch (error) {
    rmSync(tmpPath, { force: true });
    throw error;
  }
}

// info 缓存有界：超出上限按注册时间保留最近条目
function boundEntries(entries: ProcessRegistryEntry[]): ProcessRegistryEntry[] {
  if (entries.length <= PROCESS_REGISTRY_MAX_ENTRIES) {
    return entries;
  }
  return entries
    .slice()
    .sort((left, right) => left.registeredAt - right.registeredAt)
    .slice(-PROCESS_REGISTRY_MAX_ENTRIES);
}

// info 创建注册表实例（filePath 指向 registry.json）
export function createProcessRegistry(filePath: string): {
  register: (entry: ProcessRegistryEntry) => void;
  unregister: (pid: number) => void;
  list: () => ProcessRegistryEntry[];
  flush: () => Promise<void>;
  flushSync: () => void;
  reapOrphansOnBoot: (
    tryKill: (entry: ProcessRegistryEntry) => Promise<boolean>,
  ) => Promise<void>;
} {
  // info 内存缓存：启动时载入一次，后续登记/注销只更新缓存
  let cache = readEntries(filePath);
  let dirty = false;
  let scheduled: NodeJS.Timeout | null = null;
  let chain: Promise<void> = Promise.resolve();

  // info 单个写盘任务：失败时保留脏标记，等待下一次 flush 重试
  const persist = async (): Promise<void> => {
    if (!dirty) {
      return;
    }
    dirty = false;
    try {
      await writeEntriesAsync(filePath, cache.slice());
    } catch {
      dirty = true;
    }
  };

  // info 串行化写盘，避免并发任务互相覆盖
  const enqueuePersist = (): Promise<void> => {
    chain = chain.then(persist);
    return chain;
  };

  // info 登记脏标记并安排合并写盘（unref 防止测试/退出被定时器拖住）
  const schedule = (): void => {
    dirty = true;
    if (scheduled) {
      return;
    }
    scheduled = setTimeout(() => {
      scheduled = null;
      void enqueuePersist();
    }, FLUSH_DEBOUNCE_MS);
    scheduled.unref?.();
  };

  // info 立即刷盘（应用退出/进程注销时调用）
  const flush = async (): Promise<void> => {
    if (scheduled) {
      clearTimeout(scheduled);
      scheduled = null;
    }
    await enqueuePersist();
  };

  // info 同步刷盘兜底（退出阶段无法等待异步 IO 时使用）
  const flushSync = (): void => {
    if (scheduled) {
      clearTimeout(scheduled);
      scheduled = null;
    }
    if (!dirty) {
      return;
    }
    dirty = false;
    try {
      writeEntriesSync(filePath, cache.slice());
    } catch {
      dirty = true;
    }
  };

  // info 收割孤儿：逐条由调用方校验存活（返回 true 表示确认为孤儿并已执行 kill），
  // info 单条异常不阻塞其余条目，最终清空注册表（旧条目一律不再信任）
  const reapOrphansOnBoot = async (
    tryKill: (entry: ProcessRegistryEntry) => Promise<boolean>,
  ): Promise<void> => {
    const entries = cache.slice();
    for (const entry of entries) {
      try {
        await tryKill(entry);
      } catch {
        // info kill 失败（如 taskkill 报进程已退出）：忽略，继续下一条
      }
    }
    cache = [];
    dirty = true;
    await flush();
  };

  return {
    // info 注册子进程（只更新缓存，异步合并落盘）
    register: (entry: ProcessRegistryEntry): void => {
      cache = boundEntries([
        ...cache.filter((existing) => existing.pid !== entry.pid),
        entry,
      ]);
      schedule();
    },
    // info 注销子进程（kill 确认退出后调用，立即异步刷盘）
    unregister: (pid: number): void => {
      const next = cache.filter((entry) => entry.pid !== pid);
      if (next.length === cache.length) {
        return;
      }
      cache = next;
      dirty = true;
      void flush();
    },
    // info 列出当前缓存条目（返回副本，避免外部篡改内部状态）
    list: (): ProcessRegistryEntry[] => cache.map((entry) => ({ ...entry })),
    flush,
    flushSync,
    reapOrphansOnBoot,
  };
}

// info ACP 子进程注册表：文件型 JSON 持久化，崩溃重启后孤儿 CLI 进程收割依据
// info 单实例写路径（register/unregister 同步原子替换），读路径容忍损坏（兜底空表）

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { ProcessRegistryEntry } from '../../../shared/types/codeCliAcp';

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

// info 写注册表（临时文件原子替换 + 自动建目录，进程被强杀也不留半截 JSON）
function writeEntries(filePath: string, entries: ProcessRegistryEntry[]): void {
  const file: RegistryFile = { version: 1, entries };
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(file, null, 2), 'utf-8');
  // info 原子替换：rename 覆盖目标文件
  rmSync(filePath, { force: true });
  writeFileSync(filePath, JSON.stringify(file, null, 2), 'utf-8');
  if (existsSync(tmpPath)) {
    rmSync(tmpPath, { force: true });
  }
}

// info 创建注册表实例（filePath 指向 registry.json）
export function createProcessRegistry(filePath: string): {
  register: (entry: ProcessRegistryEntry) => void;
  unregister: (pid: number) => void;
  list: () => ProcessRegistryEntry[];
  reapOrphansOnBoot: (
    tryKill: (entry: ProcessRegistryEntry) => Promise<boolean>,
  ) => Promise<void>;
} {
  // info 收割孤儿：逐条由调用方校验存活（返回 true 表示确认为孤儿并已执行 kill），
  // info 单条异常不阻塞其余条目，最终清空注册表（旧条目一律不再信任）
  const reapOrphansOnBoot = async (
    tryKill: (entry: ProcessRegistryEntry) => Promise<boolean>,
  ): Promise<void> => {
    const entries = readEntries(filePath);
    for (const entry of entries) {
      try {
        await tryKill(entry);
      } catch {
        // info kill 失败（如 taskkill 报进程已退出）：忽略，继续下一条
      }
    }
    writeEntries(filePath, []);
  };

  return {
    // info 注册子进程
    register: (entry: ProcessRegistryEntry): void => {
      const entries = readEntries(filePath).filter((e) => e.pid !== entry.pid);
      writeEntries(filePath, [...entries, entry]);
    },
    // info 注销子进程（kill 确认退出后调用）
    unregister: (pid: number): void => {
      writeEntries(
        filePath,
        readEntries(filePath).filter((e) => e.pid !== pid),
      );
    },
    // info 列出当前注册条目
    list: (): ProcessRegistryEntry[] => readEntries(filePath),
    reapOrphansOnBoot,
  };
}

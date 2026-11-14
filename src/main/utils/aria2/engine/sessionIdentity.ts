import { createHash, randomUUID } from 'node:crypto';
import { access, copyFile, readFile, rename, writeFile } from 'node:fs/promises';
import { parseSessionEntries, serializeSessionEntries } from './sessionParsing';

export { extractMagnetInfoHash, parseSessionEntries } from './sessionParsing';

/**
 * 生成确定性的会话 GID
 * @param infoHash info hash
 * @param used 已占用 GID
 * @returns 未占用的十六进制 GID
 */
const deriveSessionGid = (
  infoHash: string,
  used: ReadonlySet<string>,
): string => {
  for (let index = 0; index < 1000; index += 1) {
    const candidate = createHash('sha1')
      .update(`yuan-session:${infoHash}:${index}`)
      .digest('hex')
      .slice(0, 16);
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('无法生成唯一的会话 GID');
};

/**
 * 文本会话身份恢复结果
 */
export interface TextSessionIdentityRecovery {
  /** 是否发生修改 */
  changed: boolean;
  /** 备份路径 */
  backupPath: string | null;
  /** 修复的 GID */
  repairedGids: Array<{ from: string | null; to: string; infoHash: string }>;
  /** 重复 GID */
  duplicateGids: string[];
}

/**
 * 恢复文本会话中的 GID 身份
 * 缺失或重复的磁力 GID 会被稳定重建，避免重启后丢失或重复任务
 * @param sessionPath 会话文件路径
 * @param token 备份标识
 * @returns 恢复结果，文件不存在时返回 null
 */
export const recoverTextSessionIdentity = async (
  sessionPath: string,
  token = `${Date.now()}-${randomUUID()}`,
): Promise<TextSessionIdentityRecovery | null> => {
  let text: string;
  try {
    text = await readFile(sessionPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }

  const entries = parseSessionEntries(text);
  const used = new Set(
    entries
      .map((entry) => entry.gid)
      .filter((gid): gid is string => Boolean(gid)),
  );
  const infoHashCount = new Map<string, number>();
  const gidByInfoHash = new Map<string, string>();
  entries.forEach((entry) => {
    if (!entry.infoHash) {
      return;
    }
    infoHashCount.set(
      entry.infoHash,
      (infoHashCount.get(entry.infoHash) ?? 0) + 1,
    );
    if (entry.gid && !gidByInfoHash.has(entry.infoHash)) {
      gidByInfoHash.set(entry.infoHash, entry.gid);
    }
  });

  const seenGids = new Set<string>();
  const duplicateGids = new Set<string>();
  const repairedGids: TextSessionIdentityRecovery['repairedGids'] = [];
  let changed = false;

  entries.forEach((entry) => {
    let nextGid = entry.gid;
    if (nextGid && !seenGids.has(nextGid)) {
      seenGids.add(nextGid);
    } else {
      if (nextGid) {
        duplicateGids.add(nextGid);
      }
      if (entry.infoHash) {
        const uniqueInfoHash = infoHashCount.get(entry.infoHash) === 1;
        const candidate = uniqueInfoHash
          ? gidByInfoHash.get(entry.infoHash)
          : undefined;
        // 已被其他条目占用的 GID 不能复用，否则会制造新的重复
        const mapped = candidate && !seenGids.has(candidate)
          ? candidate
          : undefined;
        nextGid = mapped ?? deriveSessionGid(entry.infoHash, used);
      }
    }

    if (nextGid && nextGid !== entry.gid) {
      used.add(nextGid);
      seenGids.add(nextGid);
      repairedGids.push({
        from: entry.gid,
        to: nextGid,
        infoHash: entry.infoHash ?? '',
      });
      entry.gid = nextGid;
      entry.options = entry.options.filter(
        (line) => !/^\s*gid=/.test(line),
      );
      entry.options.unshift(` gid=${nextGid}`);
      changed = true;
    }
  });

  if (!changed) {
    return {
      changed: false,
      backupPath: null,
      repairedGids,
      duplicateGids: [...duplicateGids],
    };
  }

  const backupPath = `${sessionPath}.identity-${token}.bak`;
  await copyFile(sessionPath, backupPath);
  const tempPath = `${sessionPath}.tmp-${randomUUID()}`;
  await writeFile(tempPath, serializeSessionEntries(entries), 'utf8');
  await rename(tempPath, sessionPath);

  return {
    changed: true,
    backupPath,
    repairedGids,
    duplicateGids: [...duplicateGids],
  };
};

/**
 * 恢复 sqlite3 会话中的任务身份
 * 仅当数据库存在标准 task 表时执行，以行主键修正序列化 GID
 * @param databasePath 数据库路径
 * @param token 备份标识
 * @returns 恢复结果，结构不匹配时返回 null
 */
export const recoverSqliteSessionIdentity = async (
  databasePath: string,
  token = `${Date.now()}-${randomUUID()}`,
): Promise<{
  changed: boolean;
  backupPath: string | null;
  repairedGids: string[];
} | null> => {
  try {
    await access(databasePath);
  } catch {
    return null;
  }
  // 延迟加载 sqlite 绑定，避免文本模式无谓加载原生模块
  const { default: Database } = await import('better-sqlite3');
  let db: InstanceType<typeof Database>;
  try {
    db = new Database(databasePath, { fileMustExist: true, timeout: 0 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }

  try {
    const table = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='task'")
      .get();
    if (!table) {
      return null;
    }
    const columns = db
      .prepare('PRAGMA table_info(task)')
      .all() as Array<{ name: string }>;
    const names = new Set(columns.map((column) => column.name));
    if (!names.has('gid') || !names.has('serialized')) {
      return null;
    }

    const rows = db
      .prepare('SELECT gid, serialized FROM task')
      .all() as Array<{ gid: string; serialized: string }>;
    const updates: Array<{ gid: string; serialized: string }> = [];
    rows.forEach((row) => {
      if (!/^[0-9a-f]{16}$/i.test(row.gid)) {
        return;
      }
      const [entry] = parseSessionEntries(row.serialized);
      if (!entry || entry.gid === row.gid.toLowerCase()) {
        return;
      }
      const options = entry.options.filter((line) => !/^\s*gid=/.test(line));
      options.unshift(` gid=${row.gid.toLowerCase()}`);
      updates.push({
        gid: row.gid,
        serialized: `${entry.source}\n${options.join('\n')}\n`,
      });
    });
    if (updates.length === 0) {
      return { changed: false, backupPath: null, repairedGids: [] };
    }

    const backupPath = `${databasePath}.identity-${token}.bak`;
    await db.backup(backupPath);
    const update = db.prepare(
      'UPDATE task SET serialized = ? WHERE gid = ?',
    );
    db.transaction(() => {
      updates.forEach((item) => update.run(item.serialized, item.gid));
    })();
    return {
      changed: true,
      backupPath,
      repairedGids: updates.map((item) => item.gid),
    };
  } finally {
    db.close();
  }
};

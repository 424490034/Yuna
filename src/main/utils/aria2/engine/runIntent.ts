import { access, readFile } from 'node:fs/promises';
import Database from 'better-sqlite3';
import { GID_PATTERN, parseSessionEntries } from './sessionParsing';

/**
 * 从启动参数读取指定名称的最后一个值
 * @param args 启动参数
 * @param name 参数名
 * @returns 参数值
 */
export const argument = (
  args: readonly string[],
  name: string,
): string | undefined => {
  const prefix = `--${name}=`;
  for (let index = args.length - 1; index >= 0; index -= 1) {
    const value = args[index];
    if (value.startsWith(prefix)) {
      return value.slice(prefix.length);
    }
  }
  return undefined;
};

/**
 * 解析会话运行意图
 * 只读取 GID 与暂停状态，不导出链接或选项
 * @param text 会话文本
 * @returns GID 到是否运行中的映射
 */
export const parseSessionRunIntent = (
  text: string,
): Map<string, boolean> => {
  const result = new Map<string, boolean>();
  parseSessionEntries(text).forEach((entry) => {
    if (!entry.gid) {
      return;
    }
    if (result.has(entry.gid)) {
      throw new Error('启动恢复发现重复的会话任务身份');
    }
    result.set(entry.gid, !entry.paused);
  });
  return result;
};

/**
 * 读取会话运行意图
 * @param source 会话或数据库路径
 * @param sqlite 是否 sqlite3 会话
 * @returns 运行意图
 */
export const readRunIntent = async (
  source: string,
  sqlite: boolean,
): Promise<Map<string, boolean>> => {
  if (!sqlite) {
    try {
      return parseSessionRunIntent(await readFile(source, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return new Map();
      }
      throw error;
    }
  }

  try {
    await access(source);
  } catch {
    return new Map();
  }
  let db: Database.Database;
  try {
    db = new Database(source, { readonly: true, fileMustExist: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return new Map();
    }
    throw error;
  }
  try {
    const table = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='task'")
      .get();
    if (!table) {
      return new Map();
    }
    const rows = db
      .prepare('SELECT gid, state, serialized FROM task')
      .all() as Array<{ gid: string; state: string; serialized: string }>;
    const result = new Map<string, boolean>();
    rows.forEach((row) => {
      if (!GID_PATTERN.test(row.gid)) {
        return;
      }
      const intent = parseSessionRunIntent(row.serialized);
      const run = intent.get(row.gid.toLowerCase());
      if (intent.size !== 1 || run === undefined) {
        throw new Error('不支持的持久化会话运行意图');
      }
      result.set(row.gid.toLowerCase(), row.state !== 'paused' && run);
    });
    return result;
  } finally {
    db.close();
  }
};

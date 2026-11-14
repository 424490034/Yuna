import { randomUUID } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import type { EngineCapabilities, EnginePersistenceSettings } from './types';

/** 默认 sqlite3 数据库文件名 */
export const DEFAULT_SQLITE_DB_FILE = 'aria2.db';
/** 默认文本会话保存间隔（秒） */
export const DEFAULT_SESSION_SAVE_INTERVAL = 15;
/** sqlite3 历史记录下限 */
const MIN_HISTORY_LIMIT = -1;
/** sqlite3 历史记录上限 */
const MAX_HISTORY_LIMIT = 1_000_000;
/** 会话保存间隔下限（秒） */
const MIN_SESSION_SAVE_INTERVAL = 10;
/** 会话保存间隔上限（秒） */
const MAX_SESSION_SAVE_INTERVAL = 3600;

/** sqlite3 损坏诊断特征 */
const SQLITE_CORRUPTION_PATTERNS = [
  /SQLITE_CORRUPT/i,
  /SQLITE_NOTADB/i,
  /database disk image is malformed/i,
  /file is not a database/i,
  /malformed database schema/i,
  /database corruption/i,
] as const;

/** 默认持久化设置 */
export const DEFAULT_ENGINE_PERSISTENCE_SETTINGS: EnginePersistenceSettings = {
  sqlite3Persistence: true,
  sqlite3DbPath: '',
  sqlite3HistoryLimit: -1,
  sessionSaveInterval: DEFAULT_SESSION_SAVE_INTERVAL,
};

/** 用户配置读取函数 */
export type PersistenceConfigReader = (
  key: string,
  defaultValue: unknown,
) => unknown;

/**
 * 判断诊断信息是否属于 sqlite3 文件损坏
 * 权限、锁与磁盘满等问题不视为损坏，避免误隔离数据库
 * @param diagnostic 诊断文本
 * @returns 是否为损坏
 */
export const isSqliteCorruptionDiagnostic = (diagnostic: string): boolean =>
  SQLITE_CORRUPTION_PATTERNS.some((pattern) => pattern.test(diagnostic));

/**
 * 归一化持久化设置
 * @param input 原始设置
 * @returns 合法设置
 */
export const normalizePersistenceSettings = (
  input: Partial<EnginePersistenceSettings>,
): EnginePersistenceSettings => {
  const historyLimit = Number(input.sqlite3HistoryLimit);
  const sessionSaveInterval = Number(input.sessionSaveInterval);
  const dbPath = typeof input.sqlite3DbPath === 'string'
    ? input.sqlite3DbPath
    : '';

  return {
    sqlite3Persistence:
      typeof input.sqlite3Persistence === 'boolean'
        ? input.sqlite3Persistence
        : DEFAULT_ENGINE_PERSISTENCE_SETTINGS.sqlite3Persistence,
    sqlite3DbPath:
      dbPath.length > 1024 || dbPath.includes('\0') ? '' : dbPath.trim(),
    sqlite3HistoryLimit: Number.isFinite(historyLimit)
      ? Math.min(
          MAX_HISTORY_LIMIT,
          Math.max(MIN_HISTORY_LIMIT, Math.trunc(historyLimit)),
        )
      : DEFAULT_ENGINE_PERSISTENCE_SETTINGS.sqlite3HistoryLimit,
    sessionSaveInterval: Number.isFinite(sessionSaveInterval)
      ? Math.min(
          MAX_SESSION_SAVE_INTERVAL,
          Math.max(
            MIN_SESSION_SAVE_INTERVAL,
            Math.trunc(sessionSaveInterval),
          ),
        )
      : DEFAULT_ENGINE_PERSISTENCE_SETTINGS.sessionSaveInterval,
  };
};

/**
 * 从用户配置读取持久化设置
 * @param getConfig 配置读取函数
 * @returns 归一化后的设置
 */
export const readEnginePersistenceSettings = (
  getConfig: PersistenceConfigReader,
): EnginePersistenceSettings =>
  normalizePersistenceSettings({
    sqlite3Persistence: getConfig(
      'engine-sqlite3-persistence',
      DEFAULT_ENGINE_PERSISTENCE_SETTINGS.sqlite3Persistence,
    ) as boolean,
    sqlite3DbPath: getConfig(
      'engine-sqlite3-db-path',
      DEFAULT_ENGINE_PERSISTENCE_SETTINGS.sqlite3DbPath,
    ) as string,
    sqlite3HistoryLimit: getConfig(
      'engine-sqlite3-history-limit',
      DEFAULT_ENGINE_PERSISTENCE_SETTINGS.sqlite3HistoryLimit,
    ) as number,
    sessionSaveInterval: getConfig(
      'engine-session-save-interval',
      DEFAULT_ENGINE_PERSISTENCE_SETTINGS.sessionSaveInterval,
    ) as number,
  });

/**
 * 解析 sqlite3 数据库路径
 * @param settings 持久化设置
 * @param defaultDir 默认目录
 * @returns 绝对路径
 */
export const resolveSqliteDbPath = (
  settings: Pick<EnginePersistenceSettings, 'sqlite3DbPath'>,
  defaultDir: string,
): string => {
  const configured = settings.sqlite3DbPath.trim();
  if (!configured) {
    return resolve(defaultDir, DEFAULT_SQLITE_DB_FILE);
  }
  return isAbsolute(configured)
    ? configured
    : resolve(defaultDir, configured);
};

/**
 * 判断 sqlite3 持久化是否生效
 * @param capabilities 引擎能力
 * @param settings 持久化设置
 * @returns 是否生效
 */
export const shouldUseSqlitePersistence = (
  capabilities: EngineCapabilities,
  settings: EnginePersistenceSettings,
): boolean =>
  capabilities.hasSqlitePersistence && settings.sqlite3Persistence;

/**
 * 构建持久化相关启动参数
 * 引擎不支持 fork 参数时不输出 sqlite3 选项，保证文本会话可启动
 * @param options 构建参数
 * @returns 启动参数列表
 */
export const buildEnginePersistenceArgs = (options: {
  capabilities: EngineCapabilities;
  settings: EnginePersistenceSettings;
  defaultDir: string;
  sessionPath: string;
  sessionExists: boolean;
}): string[] => {
  const { capabilities, settings, defaultDir, sessionPath, sessionExists } =
    options;
  const args: string[] = [
    `--save-session-interval=${settings.sessionSaveInterval}`,
  ];
  const sqliteActive = shouldUseSqlitePersistence(capabilities, settings);

  if (!capabilities.hasSqlitePersistence) {
    if (sessionExists) {
      args.push(`--input-file=${sessionPath}`);
    }
    return args;
  }

  args.push(
    `--enable-sqlite3-persistence=${sqliteActive}`,
    `--sqlite3-db-path=${resolveSqliteDbPath(settings, defaultDir)}`,
    `--sqlite3-history-limit=${settings.sqlite3HistoryLimit}`,
  );

  if (sqliteActive) {
    args.push('--input-file=');
  } else if (sessionExists) {
    args.push(`--input-file=${sessionPath}`);
  }

  return args;
};

/**
 * 隔离损坏的 sqlite3 数据库及其伴随文件
 * 文件只移动不覆盖，便于后续诊断与人工恢复
 * @param databasePath 数据库路径
 * @param token 隔离标识
 * @returns 隔离结果
 */
export const quarantineSqliteDatabase = async (
  databasePath: string,
  token = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}`,
): Promise<{
  databasePath: string;
  quarantineBasePath: string;
  moved: string[];
}> => {
  const quarantineBasePath = `${databasePath}.corrupt-${token}`;
  const moved: string[] = [];

  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const source = `${databasePath}${suffix}`;
    const destination = `${quarantineBasePath}${suffix}`;
    try {
      // 顺序移动，确保 WAL/SHM 与主库保持同一批次
      // eslint-disable-next-line no-await-in-loop
      await rename(source, destination);
      moved.push(destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw error;
    }
  }

  return { databasePath, quarantineBasePath, moved };
};

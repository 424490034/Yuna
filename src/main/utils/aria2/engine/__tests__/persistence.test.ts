import { mkdtemp, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  buildEnginePersistenceArgs,
  isSqliteCorruptionDiagnostic,
  normalizePersistenceSettings,
  quarantineSqliteDatabase,
  resolveSqliteDbPath,
  shouldUseSqlitePersistence,
} from '../persistence';
import {
  DEFAULT_ENGINE_PERSISTENCE_SETTINGS,
  UNSUPPORTED_ENGINE_CAPABILITIES,
} from '../index';
import type { EngineCapabilities, EnginePersistenceSettings } from '../types';

/** 支持的引擎能力 */
const SUPPORTED: EngineCapabilities = {
  ...UNSUPPORTED_ENGINE_CAPABILITIES,
  version: '1.37.0-motrix.3',
  hasSqlitePersistence: true,
  hasForkPersistence: true,
};

/** 默认设置 */
const settings: EnginePersistenceSettings = {
  ...DEFAULT_ENGINE_PERSISTENCE_SETTINGS,
};

describe('normalizePersistenceSettings', () => {
  it('修正越界与会话间隔', () => {
    const result = normalizePersistenceSettings({
      sqlite3Persistence: false,
      sqlite3DbPath: '  /tmp/aria2.db  ',
      sqlite3HistoryLimit: -99,
      sessionSaveInterval: 2,
    });
    expect(result.sqlite3Persistence).toBe(false);
    expect(result.sqlite3DbPath).toBe('/tmp/aria2.db');
    expect(result.sqlite3HistoryLimit).toBe(-1);
    expect(result.sessionSaveInterval).toBe(10);
  });

  it('拒绝包含空字符的数据库路径', () => {
    const path = `/bad${String.fromCharCode(0)}path`;
    expect(normalizePersistenceSettings({ sqlite3DbPath: path }).sqlite3DbPath).toBe(
      '',
    );
  });
});

describe('resolveSqliteDbPath', () => {
  it('空路径使用默认目录', () => {
    expect(resolveSqliteDbPath({ sqlite3DbPath: '' }, '/data/aria2')).toBe(
      resolve('/data/aria2', 'aria2.db'),
    );
  });

  it('相对路径基于默认目录解析', () => {
    expect(
      resolveSqliteDbPath({ sqlite3DbPath: 'custom/aria2.db' }, '/data'),
    ).toBe(resolve('/data', 'custom/aria2.db'));
  });
});

describe('buildEnginePersistenceArgs', () => {
  it('引擎不支持 sqlite3 时只使用文本会话', () => {
    const args = buildEnginePersistenceArgs({
      capabilities: UNSUPPORTED_ENGINE_CAPABILITIES,
      settings,
      defaultDir: '/data/aria2',
      sessionPath: '/data/download.session',
      sessionExists: true,
    });
    expect(args).toContain('--input-file=/data/download.session');
    expect(args.some((arg) => arg.includes('sqlite3'))).toBe(false);
    expect(args).toContain('--save-session-interval=15');
  });

  it('引擎支持且开启时输出 sqlite3 参数并禁用输入文件', () => {
    const args = buildEnginePersistenceArgs({
      capabilities: SUPPORTED,
      settings,
      defaultDir: '/data/aria2',
      sessionPath: '/data/download.session',
      sessionExists: true,
    });
    expect(args).toContain('--enable-sqlite3-persistence=true');
    expect(args).toContain(`--sqlite3-db-path=${resolve('/data/aria2', 'aria2.db')}`);
    expect(args).toContain('--sqlite3-history-limit=-1');
    expect(args).toContain('--input-file=');
  });

  it('引擎支持但关闭时回退文本会话', () => {
    const args = buildEnginePersistenceArgs({
      capabilities: SUPPORTED,
      settings: { ...settings, sqlite3Persistence: false },
      defaultDir: '/data/aria2',
      sessionPath: '/data/download.session',
      sessionExists: true,
    });
    expect(args).toContain('--enable-sqlite3-persistence=false');
    expect(args).toContain('--input-file=/data/download.session');
  });
});

describe('shouldUseSqlitePersistence', () => {
  it('能力与开关同时满足时生效', () => {
    expect(shouldUseSqlitePersistence(SUPPORTED, settings)).toBe(true);
    expect(
      shouldUseSqlitePersistence(SUPPORTED, {
        ...settings,
        sqlite3Persistence: false,
      }),
    ).toBe(false);
    expect(
      shouldUseSqlitePersistence(UNSUPPORTED_ENGINE_CAPABILITIES, settings),
    ).toBe(false);
  });
});

describe('isSqliteCorruptionDiagnostic', () => {
  it('仅识别数据库损坏', () => {
    expect(isSqliteCorruptionDiagnostic('SQLITE_CORRUPT')).toBe(true);
    expect(isSqliteCorruptionDiagnostic('file is not a database')).toBe(true);
    expect(isSqliteCorruptionDiagnostic('permission denied')).toBe(false);
    expect(isSqliteCorruptionDiagnostic('disk full')).toBe(false);
  });
});

describe('quarantineSqliteDatabase', () => {
  it('移动数据库与伴随文件', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-db-'));
    const dbPath = join(dir, 'aria2.db');
    await writeFile(dbPath, 'db');
    await writeFile(`${dbPath}-wal`, 'wal');
    await writeFile(`${dbPath}-shm`, 'shm');

    const result = await quarantineSqliteDatabase(dbPath, 'test');
    expect(result.moved).toHaveLength(3);
    expect(result.moved.every((path) => existsSync(path))).toBe(true);
    expect(existsSync(dbPath)).toBe(false);
    expect(existsSync(`${dbPath}-wal`)).toBe(false);
  });

  it('文件不存在时忽略', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-db-'));
    const result = await quarantineSqliteDatabase(join(dir, 'missing.db'));
    expect(result.moved).toEqual([]);
  });
});

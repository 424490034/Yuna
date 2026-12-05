/**
 * OpenClaw 2026.6+ 将 agent 认证持久化到 openclaw-agent.sqlite
 * 本项目复用已有 better-sqlite3（非 node:sqlite），gateway 运行时读取 SQLite
 */
import { chmodSync, existsSync, mkdirSync } from 'fs';
import { access, readFile } from 'fs/promises';
import { constants } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import Database from 'better-sqlite3';
import { initializeSqliteSchema } from '../../sqlite3/sqliteSchemaCore';

/** SQLite 数据库实例类型 */
type AuthSqliteDatabase = Database.Database;

/** 认证档案 JSON 文件名 */
const AUTH_PROFILE_FILENAME = 'auth-profiles.json';
/** 认证 SQLite 文件名 */
const AUTH_SQLITE_FILENAME = 'openclaw-agent.sqlite';
/** 主行 key */
const PRIMARY_ROW_KEY = 'primary';
/** schema 版本 */
const SCHEMA_VERSION = 1;

/** agent 认证数据库 schema */
const OPENCLAW_AGENT_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS schema_meta (
  meta_key TEXT NOT NULL PRIMARY KEY,
  role TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  agent_id TEXT,
  app_version TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cache_entries (
  scope TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT,
  blob BLOB,
  expires_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (scope, key)
);

CREATE INDEX IF NOT EXISTS idx_agent_cache_expiry
  ON cache_entries(scope, expires_at, key)
  WHERE expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agent_cache_updated
  ON cache_entries(scope, updated_at DESC, key);

CREATE TABLE IF NOT EXISTS auth_profile_store (
  store_key TEXT NOT NULL PRIMARY KEY,
  store_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_profile_state (
  state_key TEXT NOT NULL PRIMARY KEY,
  state_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`;

/** 持久化的认证档案凭证 */
interface PersistedAuthProfileCredential {
  type: string;
  provider: string;
  key?: string;
  access?: string;
  refresh?: string;
  expires?: number;
  email?: string;
  projectId?: string;
  [extra: string]: unknown;
}

/** 持久化的认证档案存储 */
export interface PersistedAuthProfilesStore {
  version: number;
  profiles: Record<string, PersistedAuthProfileCredential>;
  order?: Record<string, string[]>;
  lastGood?: Record<string, string>;
  usageStats?: Record<string, unknown>;
}

/** 获取 agent 认证目录 */
function getAgentAuthDir(agentId: string): string {
  return join(homedir(), '.openclaw', 'agents', agentId, 'agent');
}

/** 获取认证档案 JSON 路径 */
function getAuthProfilesJsonPath(agentId: string): string {
  return join(getAgentAuthDir(agentId), AUTH_PROFILE_FILENAME);
}

/** 获取认证 SQLite 路径 */
function getAuthProfilesSqlitePath(agentId: string): string {
  return join(getAgentAuthDir(agentId), AUTH_SQLITE_FILENAME);
}

/** 确保 agent 认证目录存在（权限 0700） */
function ensureAgentAuthDir(agentId: string): void {
  const dir = getAgentAuthDir(agentId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
}

/** 读取库头 schema 版本（缺失/非法按 0） */
function readUserVersion(db: AuthSqliteDatabase): number {
  const raw = db.pragma('user_version') as unknown;
  const first = Array.isArray(raw) ? raw[0] : undefined;
  if (first && typeof first === 'object') {
    const value = (first as Record<string, unknown>).user_version;
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.trunc(value);
    }
  }
  return 0;
}

/** 确保数据库 schema 存在并记录 meta（版本已最新时零写入快路径） */
function ensureDatabaseSchema(db: AuthSqliteDatabase, agentId: string): void {
  initializeSqliteSchema(db, () => {
    // info 版本门：已是最新则只读事务内直接返回，不抢写锁
    if (readUserVersion(db) >= SCHEMA_VERSION) {
      return;
    }
    db.exec(OPENCLAW_AGENT_SCHEMA_SQL);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
    const now = Date.now();
    db.prepare(`
      INSERT INTO schema_meta (
        meta_key, role, schema_version, agent_id, app_version, created_at, updated_at
      ) VALUES (?, 'agent', ?, ?, NULL, ?, ?)
      ON CONFLICT(meta_key) DO UPDATE SET
        role = excluded.role,
        schema_version = excluded.schema_version,
        agent_id = excluded.agent_id,
        updated_at = excluded.updated_at
    `).run(PRIMARY_ROW_KEY, SCHEMA_VERSION, agentId, now, now);
  });
}

/** 收紧数据库文件权限（POSIX 0600，Windows 尽力而为） */
function tightenDatabasePermissions(sqlitePath: string): void {
  try {
    if (process.platform !== 'win32') {
      chmodSync(sqlitePath, 0o600);
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${sqlitePath}${suffix}`;
        if (existsSync(sidecar)) {
          chmodSync(sidecar, 0o600);
        }
      }
    }
  } catch {
    // Windows ACL 与 POSIX 模式不同，尽力而为
  }
}

/** 解析 JSON 单元格 */
function parseJsonCell(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** 将原始对象强制转换为认证档案存储 */
function coerceAuthProfilesStore(raw: Record<string, unknown> | null): PersistedAuthProfilesStore | null {
  if (!raw || typeof raw !== 'object') return null;
  const profiles = raw.profiles;
  if (!profiles || typeof profiles !== 'object') return null;
  const version = typeof raw.version === 'number' ? raw.version : 1;
  const store: PersistedAuthProfilesStore = {
    version,
    profiles: profiles as Record<string, PersistedAuthProfileCredential>,
  };
  if (raw.order && typeof raw.order === 'object') {
    store.order = raw.order as Record<string, string[]>;
  }
  if (raw.lastGood && typeof raw.lastGood === 'object') {
    store.lastGood = raw.lastGood as Record<string, string>;
  }
  if (raw.usageStats && typeof raw.usageStats === 'object') {
    store.usageStats = raw.usageStats as Record<string, unknown>;
  }
  return store;
}

/** 构建密钥负载（version + profiles） */
function buildSecretsPayload(store: PersistedAuthProfilesStore): Record<string, unknown> {
  return {
    version: store.version ?? 1,
    profiles: store.profiles,
  };
}

/** 构建状态负载（order/lastGood/usageStats） */
function buildStatePayload(store: PersistedAuthProfilesStore): Record<string, unknown> | null {
  if (!store.order && !store.lastGood && !store.usageStats) {
    return null;
  }
  return {
    version: 1,
    ...(store.order ? { order: store.order } : {}),
    ...(store.lastGood ? { lastGood: store.lastGood } : {}),
    ...(store.usageStats ? { usageStats: store.usageStats } : {}),
  };
}

/** 合并密钥与状态为完整存储 */
function mergeStoreAndState(
  secrets: Record<string, unknown> | null,
  state: Record<string, unknown> | null,
): PersistedAuthProfilesStore | null {
  const base = coerceAuthProfilesStore(secrets);
  if (!base) return null;
  if (!state) return base;
  if (state.order && typeof state.order === 'object') {
    base.order = state.order as Record<string, string[]>;
  }
  if (state.lastGood && typeof state.lastGood === 'object') {
    base.lastGood = state.lastGood as Record<string, string>;
  }
  if (state.usageStats && typeof state.usageStats === 'object') {
    base.usageStats = state.usageStats as Record<string, unknown>;
  }
  return base;
}

/** 判断存储是否含已持久化的 profiles */
function hasPersistedProfiles(store: PersistedAuthProfilesStore | null | undefined): boolean {
  return !!store && Object.keys(store.profiles).length > 0;
}

/** 打开 agent 认证数据库（含 schema 初始化） */
function openAgentDatabase(agentId: string, sqlitePath: string): AuthSqliteDatabase {
  ensureAgentAuthDir(agentId);
  const db = new Database(sqlitePath);
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  ensureDatabaseSchema(db, agentId);
  return db;
}

/** 从 SQLite 读取认证档案 */
export function readAuthProfilesFromSqlite(agentId: string): PersistedAuthProfilesStore | null {
  const sqlitePath = getAuthProfilesSqlitePath(agentId);
  if (!existsSync(sqlitePath)) {
    return null;
  }

  const db = new Database(sqlitePath, { readonly: true });
  try {
    const storeRow = db.prepare(
      'SELECT store_json FROM auth_profile_store WHERE store_key = ?',
    ).get(PRIMARY_ROW_KEY) as { store_json?: string } | undefined;
    const stateRow = db.prepare(
      'SELECT state_json FROM auth_profile_state WHERE state_key = ?',
    ).get(PRIMARY_ROW_KEY) as { state_json?: string } | undefined;
    return mergeStoreAndState(
      parseJsonCell(storeRow?.store_json),
      parseJsonCell(stateRow?.state_json),
    );
  } catch (error) {
    console.warn(`Failed to read auth profiles from SQLite (${sqlitePath}):`, error);
    return null;
  } finally {
    db.close();
  }
}

/** 写入认证档案到 SQLite */
export function writeAuthProfilesToSqlite(
  store: PersistedAuthProfilesStore,
  agentId: string,
): void {
  const sqlitePath = getAuthProfilesSqlitePath(agentId);
  const db = openAgentDatabase(agentId, sqlitePath);
  try {
    const now = Date.now();
    const secretsPayload = JSON.stringify(buildSecretsPayload(store));
    db.prepare(`
      INSERT INTO auth_profile_store (store_key, store_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(store_key) DO UPDATE SET
        store_json = excluded.store_json,
        updated_at = excluded.updated_at
    `).run(PRIMARY_ROW_KEY, secretsPayload, now);

    const statePayload = buildStatePayload(store);
    if (statePayload) {
      db.prepare(`
        INSERT INTO auth_profile_state (state_key, state_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(state_key) DO UPDATE SET
          state_json = excluded.state_json,
          updated_at = excluded.updated_at
      `).run(PRIMARY_ROW_KEY, JSON.stringify(statePayload), now);
    } else {
      db.prepare('DELETE FROM auth_profile_state WHERE state_key = ?').run(PRIMARY_ROW_KEY);
    }
  } finally {
    db.close();
    tightenDatabasePermissions(sqlitePath);
  }
}

/** 从 JSON 读取认证档案 */
async function readAuthProfilesJson(agentId: string): Promise<PersistedAuthProfilesStore | null> {
  const jsonPath = getAuthProfilesJsonPath(agentId);
  try {
    await access(jsonPath, constants.F_OK);
    const raw = JSON.parse(await readFile(jsonPath, 'utf-8')) as Record<string, unknown>;
    return coerceAuthProfilesStore(raw);
  } catch {
    return null;
  }
}

/** 若 SQLite 无数据而 JSON 有，则迁移 JSON 到 SQLite */
export async function migrateAuthProfilesJsonToSqliteIfNeeded(agentId: string): Promise<boolean> {
  const sqliteStore = readAuthProfilesFromSqlite(agentId);
  if (hasPersistedProfiles(sqliteStore)) {
    return false;
  }

  const jsonStore = await readAuthProfilesJson(agentId);
  if (!hasPersistedProfiles(jsonStore)) {
    return false;
  }

  writeAuthProfilesToSqlite(jsonStore!, agentId);
  console.log(
    `[auth-sync] Migrated auth-profiles.json to SQLite for agent "${agentId}"`,
  );
  return true;
}

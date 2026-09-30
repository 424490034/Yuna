/**
 * wechatBotStore — 微信机器人账号态存储（IDE 侧独立目录）
 *
 * 隔离说明：本模块的存储根目录位于 Electron userData 下，与其他运行时的
 * 账号态目录完全分离，两侧可各自登录不同微信号，配置 key 互不共用。
 *
 * 持久化三类数据：
 * 1. 账号态（token / 服务地址 / 用户标识）
 * 2. 长轮询增量游标（重启后续拉，否则消息会重复或漏收）
 * 3. 会话令牌（逐条下发且发送时必须回传，重启后仍需可用）
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';

import type { WechatBotCredentials } from './wechatBotCore';

/** 落盘的账号态 */
export type WechatAccountState = {
  /** 机器人 id（ilink_bot_id） */
  botId: string;
  /** 访问令牌 */
  token: string;
  /** 服务端点 */
  baseUrl: string;
  /** 登录用户标识 */
  userId: string;
  /** 落盘时间（ISO 字符串） */
  savedAt: string;
};

/** 存储根目录（userData/channels/wechat-bot） */
function stateRoot(): string {
  return join(app.getPath('userData'), 'channels', 'wechat-bot');
}

/** 把账号 id 规整为安全文件名 */
function safeName(botId: string): string {
  return botId.replace(/[^A-Za-z0-9_-]/g, '_');
}

/** 单账号文件路径 */
function accountFile(botId: string): string {
  return join(stateRoot(), 'accounts', `${safeName(botId)}.json`);
}

/** 长轮询游标文件路径 */
function syncBufFile(botId: string): string {
  return join(stateRoot(), 'accounts', `${safeName(botId)}.sync.json`);
}

/** 会话令牌文件路径 */
function contextTokenFile(botId: string): string {
  return join(stateRoot(), 'accounts', `${safeName(botId)}.context-tokens.json`);
}

/** 账号索引文件路径 */
function indexFile(): string {
  return join(stateRoot(), 'accounts.json');
}

/** 确保账号目录存在 */
async function ensureAccountsDir(): Promise<void> {
  await mkdir(join(stateRoot(), 'accounts'), { recursive: true });
}

/** 读取 JSON 文件；失败返回 null */
async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf-8')) as T;
  } catch {
    return null;
  }
}

/** 写入 JSON 文件 */
async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(join(stateRoot(), 'accounts'), { recursive: true });
  await writeFile(path, JSON.stringify(value), 'utf-8');
}

/** 写入账号态并更新索引 */
export async function saveWechatAccount(
  credentials: WechatBotCredentials,
): Promise<WechatAccountState> {
  const state: WechatAccountState = {
    botId: credentials.botId,
    token: credentials.botToken,
    baseUrl: credentials.baseUrl,
    userId: credentials.userId,
    savedAt: new Date().toISOString(),
  };
  await ensureAccountsDir();
  await writeFile(accountFile(credentials.botId), JSON.stringify(state, null, 2), 'utf-8');

  const index = await listWechatAccountIds();
  if (!index.includes(credentials.botId)) {
    await writeFile(indexFile(), JSON.stringify([...index, credentials.botId], null, 2), 'utf-8');
  }
  return state;
}

/** 读取账号索引 */
export async function listWechatAccountIds(): Promise<string[]> {
  const parsed = await readJson<unknown>(indexFile());
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === 'string' && item !== '')
    : [];
}

/** 读取指定账号态；不存在返回 null */
export async function readWechatAccount(botId: string): Promise<WechatAccountState | null> {
  const parsed = await readJson<Partial<WechatAccountState>>(accountFile(botId));
  if (!parsed?.token || !parsed.botId) {
    return null;
  }
  return {
    botId: parsed.botId,
    token: parsed.token,
    baseUrl: parsed.baseUrl ?? '',
    userId: parsed.userId ?? '',
    savedAt: parsed.savedAt ?? '',
  };
}

/** 列出全部账号态 */
export async function listWechatAccounts(): Promise<WechatAccountState[]> {
  const ids = await listWechatAccountIds();
  const result: WechatAccountState[] = [];
  for (const id of ids) {
    const state = await readWechatAccount(id);
    if (state) {
      result.push(state);
    }
  }
  return result;
}

/** 删除指定账号态及其附属数据（游标 + 会话令牌） */
export async function deleteWechatAccount(botId: string): Promise<void> {
  await rm(accountFile(botId), { force: true });
  await rm(syncBufFile(botId), { force: true });
  await rm(contextTokenFile(botId), { force: true });
  const index = await listWechatAccountIds();
  await writeFile(
    indexFile(),
    JSON.stringify(index.filter((id) => id !== botId), null, 2),
    'utf-8',
  );
}

// ---------------------------------------------------------------------------
// 长轮询增量游标
// ---------------------------------------------------------------------------

/** 读取上次的长轮询游标；无记录返回空串 */
export async function loadWechatSyncBuf(botId: string): Promise<string> {
  const parsed = await readJson<{ get_updates_buf?: unknown }>(syncBufFile(botId));
  const value = parsed?.get_updates_buf;
  return typeof value === 'string' ? value : '';
}

/** 持久化长轮询游标 */
export async function saveWechatSyncBuf(botId: string, getUpdatesBuf: string): Promise<void> {
  if (getUpdatesBuf === '') {
    return;
  }
  await writeJson(syncBufFile(botId), { get_updates_buf: getUpdatesBuf });
}

/** 清空长轮询游标（令牌失效需重新开始拉取时使用） */
export async function clearWechatSyncBuf(botId: string): Promise<void> {
  await rm(syncBufFile(botId), { force: true });
}

// ---------------------------------------------------------------------------
// 会话令牌
// ---------------------------------------------------------------------------

/** 读取全部会话令牌（键为用户 id） */
export async function loadWechatContextTokens(botId: string): Promise<Record<string, string>> {
  const parsed = await readJson<Record<string, unknown>>(contextTokenFile(botId));
  if (!parsed) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [userId, token] of Object.entries(parsed)) {
    if (typeof token === 'string' && token !== '') {
      result[userId] = token;
    }
  }
  return result;
}

/** 写入全部会话令牌 */
export async function saveWechatContextTokens(
  botId: string,
  tokens: Record<string, string>,
): Promise<void> {
  if (Object.keys(tokens).length === 0) {
    return;
  }
  await writeJson(contextTokenFile(botId), tokens);
}

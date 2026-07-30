/**
 * 会话状态持久化处理器
 * 将会话关注度状态（attention）、固定状态等持久化到本地 JSON 文件
 * 支持 get（读取）和 set（保存）两种操作
 */
import { join, dirname } from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolveOpenClawStateDir } from '../../../../openclaw/utils/paths';
import type { LogicFuncProps } from '../../../router';

/* 会话关注度状态 */
interface SessionAttentionState {
  observedBusy: boolean;
  unread: boolean;
}

/* 持久化的会话状态数据结构 */
interface SessionStateData {
  bySessionKey: Record<string, SessionAttentionState>;
  pinnedKeys: string[];
}

/* 请求参数 */
interface UpdateSettingsRequest {
  /* 操作类型：get 读取 / set 保存 */
  action?: 'get' | 'set';
  /* 会话关注度状态 */
  sessionState?: Record<string, SessionAttentionState>;
  /* 固定会话列表 */
  pinnedKeys?: string[];
}

/* 获取会话状态文件路径 */
function getSessionStateFilePath(): string {
  return join(resolveOpenClawStateDir(), 'session-state.json');
}

/* 确保文件所在目录存在 */
async function ensureStateDir(filePath: string): Promise<void> {
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
  }
}

/* 默认空状态 */
function getDefaultState(): SessionStateData {
  return { bySessionKey: {}, pinnedKeys: [] };
}

/* 读取持久化的会话状态 */
async function readSessionState(): Promise<SessionStateData> {
  const filePath = getSessionStateFilePath();
  try {
    const raw = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as SessionStateData;
    return {
      bySessionKey: parsed.bySessionKey || {},
      pinnedKeys: Array.isArray(parsed.pinnedKeys) ? parsed.pinnedKeys : [],
    };
  } catch {
    return getDefaultState();
  }
}

/* 写入会话状态到文件 */
async function writeSessionState(data: SessionStateData): Promise<void> {
  const filePath = getSessionStateFilePath();
  await ensureStateDir(filePath);
  await writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}

/* 会话状态持久化 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || requestBody) as UpdateSettingsRequest;

    if (body.action === 'get') {
      const state = await readSessionState();
      return { success: true, data: state };
    }

    if (body.action === 'set' || body.sessionState || body.pinnedKeys) {
      const current = await readSessionState();
      const updated: SessionStateData = {
        bySessionKey: body.sessionState ?? current.bySessionKey,
        pinnedKeys: body.pinnedKeys ?? current.pinnedKeys,
      };
      await writeSessionState(updated);
      return { success: true };
    }

    return { success: false, error: '缺少 action 参数' };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
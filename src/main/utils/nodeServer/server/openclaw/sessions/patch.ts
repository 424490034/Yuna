/**
 * 会话属性修改处理器
 * 通过 Gateway RPC 代理 sessions.patch 请求
 * 支持修改模型覆盖、思考等级、会话标签等会话属性
 */
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { resolveOpenClawStateDir } from '../../../../openclaw/utils/paths';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/* 会话属性修改请求参数 */
interface SessionPatchRequest {
  /* 会话标识 */
  sessionKey: string;
  /* 模型覆盖 */
  model?: string | null;
  /* 思考等级 */
  thinkingLevel?: string;
  /* 会话标签 */
  label?: string;
}

/* Gateway 会话属性修改请求参数 */
interface GatewaySessionPatchRequest {
  /* 会话标识 */
  key: string;
  /* 模型覆盖 */
  model?: string | null;
  /* 思考等级 */
  thinkingLevel?: string;
}

/* 会话属性修改响应 */
interface SessionPatchResponse {
  /* 是否成功 */
  success: boolean;
  /* 错误信息 */
  error?: string;
}

/* 会话索引文件结构 */
type SessionsJson = Record<string, unknown> & {
  /* 会话列表 */
  sessions?: unknown[];
};

/* 解析会话索引文件路径 */
function getSessionsJsonPath(sessionKey: string): string | null {
  /* 会话标识必须包含 agent 前缀 */
  if (!sessionKey.startsWith('agent:')) return null;
  /* 会话标识第二段为 agentId */
  const parts = sessionKey.split(':');
  if (parts.length < 3) return null;
  return join(resolveOpenClawStateDir(), 'agents', parts[1], 'sessions', 'sessions.json');
}

/* 为对象会话项写入标签 */
function patchSessionRecordLabel(value: unknown, label: string): boolean {
  /* 仅对象会话项支持原地写入 */
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  record.label = label;
  record.displayName = label;
  return true;
}

/* 写入本地会话标签 */
async function patchLocalSessionLabel(sessionKey: string, label: string): Promise<boolean> {
  /* 会话索引文件路径 */
  const sessionsJsonPath = getSessionsJsonPath(sessionKey);
  if (!sessionsJsonPath) throw new Error(`无效的 sessionKey: ${sessionKey}`);

  /* 会话索引文件内容 */
  const raw = await readFile(sessionsJsonPath, 'utf8');
  const json = JSON.parse(raw) as SessionsJson;
  let patched = false;

  if (Array.isArray(json.sessions)) {
    for (const item of json.sessions) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      if (record.key !== sessionKey && record.sessionKey !== sessionKey) continue;
      record.label = label;
      record.displayName = label;
      patched = true;
      break;
    }
  } else if (json[sessionKey] !== undefined) {
    patched = patchSessionRecordLabel(json[sessionKey], label);
  }

  if (patched) {
    await writeFile(sessionsJsonPath, JSON.stringify(json, null, 2), 'utf8');
  }

  return patched;
}

/* 修改会话属性 */
export default async function ({ requestBody }: LogicFuncProps<SessionPatchResponse, SessionPatchRequest>) {
  /* 请求参数 */
  const body = requestBody.body;
  const manager = getGatewayManager();

  if (typeof body.label === 'string') {
    const label = body.label.trim();
    if (!label) return { success: false, error: '会话名称不能为空' };
    const patched = await patchLocalSessionLabel(body.sessionKey, label);
    if (!patched) return { success: false, error: '未找到会话记录，无法重命名' };
  }

  if (body.model !== undefined || body.thinkingLevel !== undefined) {
    const rpcBody: GatewaySessionPatchRequest = { key: body.sessionKey };
    if (body.model !== undefined) rpcBody.model = body.model;
    if (body.thinkingLevel !== undefined) rpcBody.thinkingLevel = body.thinkingLevel;
    return manager.rpc('sessions.patch', rpcBody);
  }

  return { success: true };
}

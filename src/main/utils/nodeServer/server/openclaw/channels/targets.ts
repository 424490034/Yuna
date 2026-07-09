import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import type { LogicFuncProps } from '../../../router';

/** 从会话文件中提取已知联系人（通用 fallback） */
async function extractTargetsFromSessions(channelType: string): Promise<Array<{ id: string; name: string }>> {
  const sessionsDir = join(homedir(), '.openclaw', 'sessions');
  if (!existsSync(sessionsDir)) return [];
  try {
    const targets: Array<{ id: string; name: string }> = [];
    const seen = new Set<string>();
    const sessionFile = join(sessionsDir, 'sessions.json');
    if (existsSync(sessionFile)) {
      const raw = await readFile(sessionFile, 'utf-8');
      const sessions = JSON.parse(raw) as Array<Record<string, unknown>>;
      for (const session of sessions) {
        const chType = String(session.channel || session.channelType || '');
        if (chType !== channelType) continue;
        const peerId = String(session.peerId || session.contactId || session.peer || '');
        const peerName = String(session.peerName || session.contactName || session.name || peerId);
        if (peerId && !seen.has(peerId)) {
          seen.add(peerId);
          targets.push({ id: peerId, name: peerName });
        }
      }
    }
    return targets;
  } catch {
    return [];
  }
}

/** 从 known-users.json 中提取目标（Discord/Telegram 等） */
async function extractTargetsFromKnownUsers(channelType: string): Promise<Array<{ id: string; name: string }>> {
  const configDir = join(homedir(), '.openclaw');
  const usersFile = join(configDir, `${channelType}-known-users.json`);
  if (!existsSync(usersFile)) return [];
  try {
    const raw = await readFile(usersFile, 'utf-8');
    const users = JSON.parse(raw) as Array<Record<string, unknown>>;
    return users.map((u) => ({
      id: String(u.id || u.userId || ''),
      name: String(u.name || u.username || u.displayName || u.id || ''),
    })).filter((u) => u.id);
  } catch {
    return [];
  }
}

/** 获取渠道目标列表（从本地会话文件和已知用户中提取） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { channelType, query } = (requestBody.body || requestBody.query || {}) as Record<string, unknown>;
  if (typeof channelType !== 'string' || !channelType.trim()) {
    return { success: false, error: '缺少 channelType 参数' };
  }
  try {
    let targets = await extractTargetsFromKnownUsers(channelType);
    if (targets.length === 0) {
      targets = await extractTargetsFromSessions(channelType);
    }
    if (typeof query === 'string' && query.trim()) {
      const q = query.toLowerCase();
      targets = targets.filter(
        (t) => t.name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q),
      );
    }
    return { success: true, channelType, targets };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

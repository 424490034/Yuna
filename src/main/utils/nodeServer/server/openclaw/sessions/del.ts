import { join } from 'node:path';
import { readFile, writeFile, access, rename, rm } from 'node:fs/promises';
import { resolveOpenClawStateDir } from '../../../../openclaw/utils/paths';
import type { LogicFuncProps } from '../../../router';

/** 删除会话（本地文件系统操作，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const { sessionKey } = (requestBody.body || {}) as { sessionKey?: string };
    if (!sessionKey || !sessionKey.startsWith('agent:')) {
      return { success: false, error: `无效的 sessionKey: ${sessionKey}` };
    }
    const parts = sessionKey.split(':');
    if (parts.length < 3) {
      return { success: false, error: `sessionKey 部分不足: ${sessionKey}` };
    }
    const agentId = parts[1];
    const sessionsDir = join(resolveOpenClawStateDir(), 'agents', agentId, 'sessions');
    const sessionsJsonPath = join(sessionsDir, 'sessions.json');
    const raw = await readFile(sessionsJsonPath, 'utf8');
    const sessionsJson = JSON.parse(raw) as Record<string, unknown>;

    let uuidFileName: string | undefined;
    let resolvedSrcPath: string | undefined;
    if (Array.isArray(sessionsJson.sessions)) {
      const entry = (sessionsJson.sessions as Array<Record<string, unknown>>)
        .find((s) => s.key === sessionKey || s.sessionKey === sessionKey);
      if (entry) {
        uuidFileName = (entry.file ?? entry.fileName ?? entry.path) as string | undefined;
        if (!uuidFileName && typeof entry.id === 'string') {
          uuidFileName = `${entry.id}.jsonl`;
        }
      }
    }
    if (!uuidFileName && sessionsJson[sessionKey] != null) {
      const val = sessionsJson[sessionKey];
      if (typeof val === 'string') {
        uuidFileName = val;
      } else if (typeof val === 'object' && val !== null) {
        const entry = val as Record<string, unknown>;
        const absFile = (entry.sessionFile ?? entry.file ?? entry.fileName ?? entry.path) as string | undefined;
        if (absFile) {
          if (absFile.startsWith('/') || absFile.match(/^[A-Za-z]:\\/)) {
            resolvedSrcPath = absFile;
          } else {
            uuidFileName = absFile;
          }
        } else {
          const uuidVal = (entry.id ?? entry.sessionId) as string | undefined;
          if (uuidVal) uuidFileName = uuidVal.endsWith('.jsonl') ? uuidVal : `${uuidVal}.jsonl`;
        }
      }
    }
    if (!uuidFileName && !resolvedSrcPath) {
      return { success: false, error: `无法解析会话文件: ${sessionKey}` };
    }
    if (!resolvedSrcPath) {
      if (!uuidFileName!.endsWith('.jsonl')) uuidFileName = `${uuidFileName}.jsonl`;
      resolvedSrcPath = join(sessionsDir, uuidFileName!);
    }
    const resolvedDeletedPath = resolvedSrcPath.endsWith('.deleted.jsonl')
      ? resolvedSrcPath
      : resolvedSrcPath.replace(/\.jsonl$/, '.deleted.jsonl');
    try {
      await access(resolvedSrcPath);
      if (resolvedSrcPath !== resolvedDeletedPath) {
        await rm(resolvedDeletedPath, { force: true });
        await rename(resolvedSrcPath, resolvedDeletedPath);
      }
    } catch (error) {
      try {
        await access(resolvedDeletedPath);
      } catch {
        return { success: false, error: `删除会话文件失败: ${String(error)}` };
      }
    }
    const raw2 = await readFile(sessionsJsonPath, 'utf8');
    const json2 = JSON.parse(raw2) as Record<string, unknown>;
    let removed = false;
    if (Array.isArray(json2.sessions)) {
      const sessions = json2.sessions as Array<Record<string, unknown>>;
      const filteredSessions = sessions.filter((s) => s.key !== sessionKey && s.sessionKey !== sessionKey);
      json2.sessions = filteredSessions;
      removed = filteredSessions.length !== sessions.length;
    } else if (json2[sessionKey]) {
      delete json2[sessionKey];
      removed = true;
    }
    if (!removed) {
      return { success: false, error: `未找到会话记录: ${sessionKey}` };
    }
    await writeFile(sessionsJsonPath, JSON.stringify(json2, null, 2), 'utf8');
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

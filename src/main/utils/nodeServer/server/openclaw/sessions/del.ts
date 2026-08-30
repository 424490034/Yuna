import { join } from 'node:path';
import { readdir, readFile, unlink, writeFile, access, rename, rm } from 'node:fs/promises';
import { resolveOpenClawStateDir } from '../../../../openclaw/utils/paths';
import type { LogicFuncProps } from '../../../router';

/** 合法 agentId 段：字母数字开头，仅含字母数字下划线连字符（防路径穿越） */
const SAFE_SESSION_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** 清理 trajectory 文件（飞行记录器） */
async function sweepSessionArtefacts(sessionsDir: string, baseId: string): Promise<void> {
  try {
    const dirEntries = await readdir(sessionsDir);
    const pointerName = `${baseId}.trajectory-path.json`;
    const targets = dirEntries.filter((name) =>
      name === `${baseId}.jsonl`
      || name === `${baseId}.deleted.jsonl`
      || name === `${baseId}.trajectory.jsonl`
      || name === pointerName
      || name.startsWith(`${baseId}.jsonl.reset.`),
    );

    // 先处理指针文件（指向外部目录的 trajectory）
    if (targets.includes(pointerName)) {
      const pointerPath = join(sessionsDir, pointerName);
      try {
        const raw = await readFile(pointerPath, 'utf8');
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed.traceSchema === 'openclaw-trajectory-pointer' && typeof parsed.runtimeFile === 'string') {
          const runtimeFile = parsed.runtimeFile;
          if (runtimeFile.endsWith('.jsonl') && (runtimeFile.startsWith('/') || runtimeFile.match(/^[A-Za-z]:\\/))) {
            try {
              await unlink(runtimeFile);
            } catch { /* ENOENT 忽略 */ }
          }
        }
      } catch { /* 解析失败忽略 */ }
    }

    // 清理本地文件
    await Promise.all(targets.map(async (name) => {
      try {
        await unlink(join(sessionsDir, name));
      } catch { /* ENOENT 忽略 */ }
    }));
  } catch { /* readdir 失败忽略 */ }
}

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
    const agentId = parts[1]!;
    // info 校验 agentId 段合法性，防止 .. 等路径穿越字符拼进 sessions 目录
    if (!SAFE_SESSION_SEGMENT.test(agentId)) {
      return { success: false, error: `非法的 agentId: ${agentId}` };
    }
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
    const baseId = resolvedSrcPath.replace(/\.jsonl$/, '').split(/[\\/]/).pop()!;
    const resolvedDeletedPath = resolvedSrcPath.endsWith('.deleted.jsonl')
      ? resolvedSrcPath
      : resolvedSrcPath.replace(/\.jsonl$/, '.deleted.jsonl');

    await sweepSessionArtefacts(sessionsDir, baseId);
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

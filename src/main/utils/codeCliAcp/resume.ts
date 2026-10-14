// info 会话恢复策略：三分支（meta/load/legacy）+ SessionNotFound 结构化上抛
// info meta：newSession + claudeCode resume meta（CLI 可能分配新 sid，调用方需持久化）
// info load：session/load 保持原 sid；legacy：不发恢复 RPC 直接沿用旧 sid
// info SessionNotFound 禁止静默吞错（吞错会导致后续每回合报错），一律结构化上抛由 service 层重建

import type { CodeCliAcpBinding } from '../../../shared/types/codeCliAcp';
import type { CodeCliAcpPreset } from '../../../shared/types/codeCli';

// info 会话恢复结构化错误（code 供 service 层精确触发重建）
export class SessionResumeError extends Error {
  // info 错误码：SESSION_NOT_FOUND 表示持久化 sid 已失效需重建
  code: 'SESSION_NOT_FOUND';

  constructor(code: 'SESSION_NOT_FOUND', message: string) {
    super(message);
    this.code = code;
  }
}

// info 恢复依赖的最小连接接口（避免依赖完整连接类型）
interface ResumeConnection {
  newSession: (cwd: string, resumeMeta?: unknown) => Promise<{ acpSessionId: string }>;
  loadSession: (sessionId: string, cwd: string, mode: 'meta' | 'load') => Promise<unknown>;
}

// info 恢复结果：生效的会话 id（meta 分支可能为新 id）
export interface ResumeResult {
  // info 恢复后的会话 id
  acpSessionId: string;
}

// info 判断错误是否为会话不存在（错误消息匹配 + 部分错误带 code -32002）
function isSessionNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const e = error as { code?: unknown; message?: string };
  if (e.code === -32002) {
    return true;
  }
  const msg = (e.message ?? '').toLowerCase();
  return msg.includes('session not found') || msg.includes('no session');
}

// info 按预设分支恢复会话
export async function resumeSession(
  conn: ResumeConnection,
  binding: CodeCliAcpBinding,
  preset: CodeCliAcpPreset,
): Promise<ResumeResult> {
  // info 统一包装：SessionNotFound 归一化为结构化错误，其他错误原样上抛
  try {
    if (preset.resumeKind === 'meta') {
      // info claude 系：session/new + _meta.claudeCode.options.resume（CLI 可能返回全新 sid）
      const init = await conn.newSession(binding.cwd, {
        claudeCode: { options: { resume: true, sessionId: binding.acpSessionId } },
      });
      return { acpSessionId: init.acpSessionId };
    }
    if (preset.resumeKind === 'load') {
      // info load 能力型：session/load 保持原 sid
      await conn.loadSession(binding.acpSessionId ?? '', binding.cwd, 'load');
      return { acpSessionId: binding.acpSessionId ?? '' };
    }
    // info legacy：不发恢复 RPC，直接沿用旧 sid（碰 CLI 自身恢复）
    return { acpSessionId: binding.acpSessionId ?? '' };
  } catch (error) {
    if (isSessionNotFound(error)) {
      throw new SessionResumeError(
        'SESSION_NOT_FOUND',
        `ACP session ${binding.acpSessionId ?? ''} no longer exists`,
      );
    }
    throw error;
  }
}

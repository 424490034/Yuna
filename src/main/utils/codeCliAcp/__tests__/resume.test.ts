// info ResumeStrategy 测试：meta/load/legacy 三分支 + SessionNotFound 结构化上抛

import { resumeSession, SessionResumeError } from '../resume';
import type { CodeCliAcpBinding } from '../../../../shared/types/codeCliAcp';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';

// info 构造挂起的绑定
function makeBinding(sid: string | null): CodeCliAcpBinding {
  return {
    threadId: 't1',
    cliId: 'claude-code' as never,
    acpSessionId: sid,
    model: null,
    mode: null,
    gen: 1,
    cwd: 'D:\\ws',
  };
}

// info 构造 preset
function makePreset(resumeKind: 'meta' | 'load' | 'legacy'): CodeCliAcpPreset {
  return {
    kind: 'adapter',
    acpVersionPin: '',
    acpArgs: [],
    handshakeTimeoutMs: 1_000,
    resumeKind,
  };
}

// info 构造 mock 连接（记录调用 + 可编程错误）
function makeConn(opts?: { errorOnNew?: Error; errorOnLoad?: Error }) {
  const calls: { method: string; params: unknown }[] = [];
  return {
    calls,
    newSession: jest.fn(async (cwd: string, resumeMeta?: unknown) => {
      calls.push({ method: 'session/new', params: { cwd, resumeMeta } });
      if (opts?.errorOnNew) throw opts.errorOnNew;
      return {
        acpSessionId: 'sid-new',
        models: [],
        modes: [],
        configOptions: [],
        authMethods: [],
      };
    }),
    loadSession: jest.fn(async (sid: string, cwd: string, mode: string) => {
      calls.push({ method: 'session/load', params: { sid, cwd, mode } });
      if (opts?.errorOnLoad) throw opts.errorOnLoad;
      return null;
    }),
  };
}

describe('resumeSession', () => {
  // info meta 分支：newSession + claudeCode resume meta，返回新 sid
  it('meta 分支走 newSession + resume meta 并返回新 sid', async () => {
    const conn = makeConn();
    const result = await resumeSession(conn as never, makeBinding('sid-old'), makePreset('meta'));
    expect(conn.newSession).toHaveBeenCalledTimes(1);
    expect(result.acpSessionId).toBe('sid-new');
  });

  // info load 分支：loadSession 保持原 sid
  it('load 分支走 loadSession 并保持原 sid', async () => {
    const conn = makeConn();
    const result = await resumeSession(conn as never, makeBinding('sid-keep'), makePreset('load'));
    expect(conn.loadSession).toHaveBeenCalledWith('sid-keep', 'D:\\ws', 'load');
    expect(result.acpSessionId).toBe('sid-keep');
  });

  // info legacy 分支：不发任何恢复 RPC，直接沿用旧 sid
  it('legacy 分支不发恢复 RPC 沿用旧 sid', async () => {
    const conn = makeConn();
    const result = await resumeSession(conn as never, makeBinding('sid-old'), makePreset('legacy'));
    expect(conn.newSession).not.toHaveBeenCalled();
    expect(conn.loadSession).not.toHaveBeenCalled();
    expect(result.acpSessionId).toBe('sid-old');
  });

  // info SessionNotFound：结构化上抛（code=SESSION_NOT_FOUND）
  it('load 分支 SessionNotFound 抛结构化错误', async () => {
    const conn = makeConn({ errorOnLoad: new Error('Session not found: sid-x') });
    await expect(
      resumeSession(conn as never, makeBinding('sid-x'), makePreset('load')),
    ).rejects.toMatchObject({ code: 'SESSION_NOT_FOUND' });
    await expect(
      resumeSession(conn as never, makeBinding('sid-x'), makePreset('load')),
    ).rejects.toBeInstanceOf(SessionResumeError);
  });

  // info meta 分支 SessionNotFound 同样结构化上抛
  it('meta 分支 SessionNotFound 抛结构化错误', async () => {
    const conn = makeConn({ errorOnNew: new Error('session not found') });
    await expect(
      resumeSession(conn as never, makeBinding('sid-gone'), makePreset('meta')),
    ).rejects.toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  // info 非 SessionNotFound 错误原样上抛
  it('其他错误原样上抛', async () => {
    const conn = makeConn({ errorOnLoad: new Error('network refused') });
    await expect(
      resumeSession(conn as never, makeBinding('sid-1'), makePreset('load')),
    ).rejects.toThrow('network refused');
  });

  // info claude 适配器实际文案：Resource not found: <sid> 需识别为会话失效并重建
  it('load 分支 Resource not found（含本次 sid）抛结构化错误', async () => {
    const conn = makeConn({
      errorOnLoad: new Error('Resource not found: 3f318bc9-3d00-4ab8-9e3d-b62db7105e1c'),
    });
    await expect(
      resumeSession(
        conn as never,
        makeBinding('3f318bc9-3d00-4ab8-9e3d-b62db7105e1c'),
        makePreset('load'),
      ),
    ).rejects.toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  // info 通用资源缺失文案但与本会话无关：不得误判为会话失效（避免丢弃历史会话）
  it('Resource not found 与本会话无关时原样上抛', async () => {
    const conn = makeConn({
      errorOnLoad: new Error('Resource not found: other-resource-id'),
    });
    await expect(
      resumeSession(conn as never, makeBinding('sid-mine'), makePreset('load')),
    ).rejects.toThrow('Resource not found: other-resource-id');
  });

  // info 结构化错误码 -32002 优先于文案
  it('错误码 -32002 直接判定为会话失效', async () => {
    const err = Object.assign(new Error('whatever'), { code: -32002 });
    const conn = makeConn({ errorOnLoad: err });
    await expect(
      resumeSession(conn as never, makeBinding('sid-1'), makePreset('load')),
    ).rejects.toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });
});

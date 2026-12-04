/**
 * @jest-environment node
 */
// info 扩展历史会话逻辑测试：面板转发、resume 选择、旧版降级与原生主机字段校验

import { createRequire } from 'node:module';
import path from 'node:path';

import { createExtensionSandbox } from './helpers/extensionSandbox';

const requireFromHere = createRequire(__filename);

/** 历史会话条目 */
interface PastSession {
  path: string;
  id: string;
  cwd: string;
  title: string | null;
  prompt: string;
  modified: number;
}

/** 扩展协议模块 */
interface ProtocolModule {
  PROTOCOL: { pastSessions: number };
  SESSION_PROTOCOL: { pastSessions: number; resume: number };
  normalizePastSessions(value: unknown): PastSession[];
  listPastSessions(value: unknown, cwds: string[]): PastSession[];
  parsePastSessionsLine(line: string): PastSession[] | null;
  selectResumeSession(
    sessions: unknown,
    resumeId: string,
    options?: { now?: number; maxAgeMs?: number },
  ): { ok: boolean; session?: PastSession; fallback?: string };
  buildOpenMessage(input: Record<string, unknown>): {
    message: Record<string, unknown>;
    fallback?: string;
  };
  negotiateSessionCapabilities(hello: unknown): { pastSessions: boolean; resume: boolean };
}

/** 面板请求处理器模块 */
interface PanelHandlersModule {
  createPanelRequestHandler(context: {
    callRelay?: (call: Record<string, unknown>) => Promise<unknown>;
  }): (request: Record<string, unknown>) => Promise<unknown>;
}

/** 原生主机核心脚本 */
interface HostCore {
  isToHostMessage(value: unknown): boolean;
}

/** 历史会话样例 */
const SESSIONS: PastSession[] = [
  { path: '/sessions/s1.json', id: 's1', cwd: '/work/a', title: null, prompt: 'a', modified: 1000 },
  { path: '/sessions/s2.json', id: 's2', cwd: '/work/b', title: 'B', prompt: 'b', modified: 2000 },
];

/** 加载扩展协议模块 */
function loadProtocol(): ProtocolModule {
  const sandbox = createExtensionSandbox();
  sandbox.run('worker/protocol.js');
  return sandbox.relay().protocol as ProtocolModule;
}

/** 加载扩展面板处理器模块 */
function loadPanelHandlers(): PanelHandlersModule {
  const sandbox = createExtensionSandbox();
  sandbox.run('worker/protocol.js');
  sandbox.run('worker/panel-handlers.js');
  const relay = sandbox.relay();
  return relay.panelHandlers as PanelHandlersModule;
}

/** 加载原生主机核心脚本 */
function loadHostCore(): HostCore {
  return requireFromHere(
    path.join(process.cwd(), 'resources', 'browser-relay', 'native-host', 'host-core.js'),
  ) as HostCore;
}

describe('扩展历史会话协议', () => {
  const protocol = loadProtocol();

  it('序列化往返后去重，畸形帧返回 null', () => {
    const parsed = protocol.parsePastSessionsLine(
      JSON.stringify([
        ...SESSIONS,
        { path: '/sessions/s1.json', id: 's1-old', cwd: '/work/a', title: null, prompt: '', modified: 10 },
      ]),
    );
    expect(parsed?.map((item) => item.id)).toEqual(['s2', 's1']);
    expect(protocol.parsePastSessionsLine('[]')).toEqual([]);
    expect(protocol.parsePastSessionsLine('not-json')).toBeNull();
    expect(protocol.normalizePastSessions(undefined)).toEqual([]);
  });

  it('resume 命中、未知与过期回退', () => {
    expect(protocol.selectResumeSession(SESSIONS, 's1', { now: 1500 })).toMatchObject({
      ok: true,
      session: { id: 's1' },
    });
    expect(protocol.selectResumeSession(SESSIONS, 'missing', { now: 1500 })).toEqual({
      ok: false,
      fallback: 'unknown-session',
    });
    expect(protocol.selectResumeSession(SESSIONS, 's1', { now: 5000, maxAgeMs: 1000 })).toEqual({
      ok: false,
      fallback: 'expired-session',
    });
  });

  it('open 携带有效 resume，失效时丢弃并回退', () => {
    const opened = protocol.buildOpenMessage({
      cwd: '/work/a',
      extensionId: 'ext',
      resume: 's1',
      sessions: SESSIONS,
      now: 1500,
    });
    expect(opened.message).toMatchObject({
      t: 'open',
      cwd: '/work/a',
      extensionId: 'ext',
      resume: '/sessions/s1.json',
    });
    const expired = protocol.buildOpenMessage({
      cwd: '/work/a',
      extensionId: 'ext',
      resume: 's1',
      sessions: SESSIONS,
      now: 5000,
      maxAgeMs: 1000,
    });
    expect(expired.message.resume).toBeUndefined();
    expect(expired.fallback).toBe('expired-session');
  });

  it('旧版 relay 缺少能力字段时降级', () => {
    expect(protocol.negotiateSessionCapabilities(undefined)).toEqual({
      pastSessions: false,
      resume: false,
    });
    expect(protocol.negotiateSessionCapabilities({ pastSessionsProtocol: 1 })).toEqual({
      pastSessions: true,
      resume: false,
    });
  });
});

describe('侧边栏 pastSessions 转发', () => {
  it('缺少 cwds 时报可读错误', async () => {
    const handler = loadPanelHandlers().createPanelRequestHandler({});
    await expect(handler({ op: 'pastSessions' })).rejects.toThrow(
      'pastSessions requires the cwds to list',
    );
  });

  it('转发 cwds 并返回规范化列表', async () => {
    const calls: Record<string, unknown>[] = [];
    const handler = loadPanelHandlers().createPanelRequestHandler({
      callRelay: async (call) => {
        calls.push(call);
        return [...SESSIONS, { path: '', id: 'bad' }];
      },
    });
    const result = await handler({ op: 'pastSessions', cwds: ['/work/a'] });
    expect(calls).toEqual([{ op: 'pastSessions', cwds: ['/work/a'] }]);
    expect((result as PastSession[]).map((item) => item.id)).toEqual(['s1']);
  });

  it('旧 relay 不支持时返回空列表', async () => {
    const handler = loadPanelHandlers().createPanelRequestHandler({
      callRelay: async () => {
        throw new Error('unknown call: pastSessions');
      },
    });
    await expect(handler({ op: 'pastSessions', cwds: ['/work/a'] })).resolves.toEqual([]);
  });
});

describe('原生主机 open resume 校验', () => {
  const core = loadHostCore();

  it('接受可选 resume 并拒绝畸形值', () => {
    expect(
      core.isToHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext', resume: 'r1' }),
    ).toBe(true);
    expect(core.isToHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext' })).toBe(true);
    expect(
      core.isToHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext', resume: 1 }),
    ).toBe(false);
  });
});

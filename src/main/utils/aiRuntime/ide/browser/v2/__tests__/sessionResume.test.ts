/**
 * @jest-environment node
 */
// info 浏览器中继历史会话测试：列表编解码、按目录过滤、resume 命中与旧版降级

import {
  NativeMessageDecoder,
  isExtensionHello,
  isPanelCall,
  isPanelPastSession,
  isToNativeHostMessage,
  type PanelPastSession,
} from '../protocol';
import {
  buildOpenSessionMessage,
  listPanelPastSessions,
  negotiatePanelSessionCapabilities,
  normalizePanelPastSessions,
  parsePanelPastSessionsLine,
  parsePanelPastSessionsResult,
  selectPanelSessionResume,
  serializePanelPastSessions,
} from '../sessionResume';

/** 构造历史会话 */
function makeSession(
  id: string,
  cwd: string,
  modified: number,
  path = `/sessions/${id}.json`,
): PanelPastSession {
  return { path, id, cwd, title: null, prompt: 'hello', modified };
}

describe('历史会话列表', () => {
  it('序列化往返后按路径去重并保留最新条目', () => {
    const sessions = [
      makeSession('old', '/work/a', 10, '/sessions/shared.json'),
      makeSession('new', '/work/a', 30, '/sessions/shared.json'),
      makeSession('other', '/work/b', 20),
    ];
    const parsed = parsePanelPastSessionsLine(serializePanelPastSessions(sessions));
    expect(parsed).not.toBeNull();
    expect(parsed?.map((item) => item.id)).toEqual(['new', 'other']);
  });

  it('按目录过滤且忽略畸形条目', () => {
    const sessions = [
      makeSession('a1', '/work/a', 10),
      makeSession('b1', '/work/b', 20),
      { path: '', id: 'bad', cwd: '/work/a', title: null, prompt: '', modified: 1 },
    ];
    expect(listPanelPastSessions(sessions, ['/work/a']).map((item) => item.id)).toEqual(['a1']);
    expect(listPanelPastSessions(sessions, [])).toEqual([]);
    expect(normalizePanelPastSessions(undefined)).toEqual([]);
  });

  it('畸形帧被拒绝，缺失结果降级为空列表', () => {
    expect(parsePanelPastSessionsLine('not-json')).toBeNull();
    expect(parsePanelPastSessionsLine('{"sessions":[]}')).toBeNull();
    expect(parsePanelPastSessionsResult(undefined)).toEqual([]);
    expect(
      isPanelPastSession({ path: 'p', id: 'i', cwd: 'c', title: 3, prompt: '', modified: 1 }),
    ).toBe(false);
    expect(() => new NativeMessageDecoder().push(new Uint8Array(4))).toThrow('原生消息帧长度为 0');
    expect(() => new NativeMessageDecoder().push(new Uint8Array([2, 0, 0, 0, 123, 123]))).toThrow();
  });
});

describe('历史会话恢复', () => {
  const sessions = [makeSession('s1', '/work/a', 1000), makeSession('s2', '/work/b', 2000)];

  it('有效 resume 命中会话并保留会话文件路径', () => {
    const selection = selectPanelSessionResume({ sessions, resumeId: 's1', now: 1500 });
    expect(selection.ok).toBe(true);
    expect(selection.session?.id).toBe('s1');
    const opened = buildOpenSessionMessage({
      cwd: '/work/a',
      extensionId: 'ext',
      resume: 's1',
      sessions,
      now: 1500,
    });
    expect(opened.message).toMatchObject({
      t: 'open',
      cwd: '/work/a',
      extensionId: 'ext',
      resume: '/sessions/s1.json',
    });
    expect(opened.fallback).toBeUndefined();
  });

  it('未知与过期会话回退为新建', () => {
    expect(selectPanelSessionResume({ sessions, resumeId: 'missing', now: 1500 })).toEqual({
      ok: false,
      fallback: 'unknown-session',
    });
    expect(
      selectPanelSessionResume({ sessions, resumeId: 's1', now: 5000, maxAgeMs: 1000 }),
    ).toEqual({ ok: false, fallback: 'expired-session' });
    const expired = buildOpenSessionMessage({
      cwd: '/work/a',
      extensionId: 'ext',
      resume: 's1',
      sessions,
      now: 5000,
      maxAgeMs: 1000,
    });
    expect(expired.message.resume).toBeUndefined();
    expect(expired.fallback).toBe('expired-session');
  });

  it('未提供历史列表时保持旧链路 resume 透传', () => {
    const opened = buildOpenSessionMessage({
      cwd: '/work/a',
      extensionId: 'ext',
      resume: '/sessions/s1.json',
    });
    expect(opened.message.resume).toBe('/sessions/s1.json');
  });
});

describe('历史会话协议字段', () => {
  it('pastSessions 请求要求合法 cwds 列表', () => {
    expect(isPanelCall({ op: 'pastSessions', cwds: ['/work/a', '/work/b'] })).toBe(true);
    expect(isPanelCall({ op: 'pastSessions' })).toBe(false);
    expect(isPanelCall({ op: 'pastSessions', cwds: [''] })).toBe(false);
    expect(isPanelCall({ op: 'pastSessions', cwds: [1] })).toBe(false);
  });

  it('open 接受可选 resume 并拒绝畸形字段', () => {
    expect(
      isToNativeHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext', resume: 'r1' }),
    ).toBe(true);
    expect(isToNativeHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext' })).toBe(true);
    expect(
      isToNativeHostMessage({ t: 'open', cwd: '/work/a', extensionId: 'ext', resume: 1 }),
    ).toBe(false);
  });

  it('旧版握手缺少能力字段时降级，非法版本拒绝', () => {
    expect(negotiatePanelSessionCapabilities(undefined)).toEqual({
      pastSessions: false,
      resume: false,
    });
    expect(negotiatePanelSessionCapabilities({ pastSessionsProtocol: 1 })).toEqual({
      pastSessions: true,
      resume: false,
    });
    expect(
      negotiatePanelSessionCapabilities({ pastSessionsProtocol: 1, sessionResumeProtocol: 1 }),
    ).toEqual({ pastSessions: true, resume: true });
    expect(
      isExtensionHello({
        t: 'hello',
        userAgent: 'chrome',
        browserVersion: '120',
        tabs: [],
        attachedTabIds: [],
      }),
    ).toBe(true);
    expect(
      isExtensionHello({
        t: 'hello',
        userAgent: 'chrome',
        browserVersion: '120',
        tabs: [],
        attachedTabIds: [],
        pastSessionsProtocol: 1,
        sessionResumeProtocol: 1,
      }),
    ).toBe(true);
    expect(
      isExtensionHello({
        t: 'hello',
        userAgent: 'chrome',
        browserVersion: '120',
        tabs: [],
        attachedTabIds: [],
        pastSessionsProtocol: '1',
      }),
    ).toBe(false);
  });
});

/**
 * 终端会话重启测试：cwd 三级兜底（主进程权威值 → 引擎快照 → 省略由窗口根解析）。
 */
jest.mock('../../../../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings', () => ({
  loadTerminalSettings: () => ({ shellIntegration: { enabled: false } }),
}));

import { createRestartedSession } from '../ptyTerminalSessionRestart';

/** 构造终端会话重启依赖（shell 按 channel 分发） */
function makeDeps(overrides: {
  sessionInfo?: unknown;
  sessionCreate?: unknown;
  fallbackCwd?: string;
}) {
  const invoke = jest.fn(async (channel: string) => {
    if (channel === 'term:sessionInfo') {
      return overrides.sessionInfo ?? { ok: false, error: 'session-not-found' };
    }
    if (channel === 'term:sessionCreate') {
      return overrides.sessionCreate ?? { ok: true, session: { id: 'new-1', title: '新会话' } };
    }
    return { ok: false };
  });
  const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
  return {
    deps: {
      shell,
      oldSessionId: 'old-1',
      fallbackCwd: () => overrides.fallbackCwd ?? '',
      getCols: () => 120,
      getRows: () => 30,
    },
    invoke,
  };
}

describe('createRestartedSession', () => {
  it('会话失效且无 cwd 快照时省略 cwd 创建（主进程按窗口根解析）', async () => {
    const { deps, invoke } = makeDeps({});
    const result = await createRestartedSession(deps);
    expect(result).toEqual({ ok: true, sessionId: 'new-1', oldSessionId: 'old-1' });
    const createCall = (invoke.mock.calls as unknown as [string, Record<string, unknown>?][]).find(
      (call) => call[0] === 'term:sessionCreate',
    );
    expect(createCall).toBeDefined();
    expect(createCall![1]).toEqual({ cols: 120, rows: 30 });
  });

  it('旧会话存活时以权威 cwd 创建并保留标题', async () => {
    const { deps, invoke } = makeDeps({
      sessionInfo: { ok: true, session: { cwd: 'D:/proj', title: '旧标题' } },
    });
    const result = await createRestartedSession(deps);
    expect(result).toEqual({ ok: true, sessionId: 'new-1', oldSessionId: 'old-1' });
    const createCall = (invoke.mock.calls as unknown as [string, Record<string, unknown>?][]).find(
      (call) => call[0] === 'term:sessionCreate',
    );
    expect((createCall![1] as Record<string, unknown>).cwd).toBe('D:/proj');
    const renameCall = invoke.mock.calls.find((call) => call[0] === 'term:sessionRename');
    expect(renameCall).toEqual(['term:sessionRename', 'new-1', '旧标题']);
  });

  it('sessionInfo 失败时回落引擎快照 cwd（第 2 级兜底）', async () => {
    const { deps, invoke } = makeDeps({ fallbackCwd: 'D:/snapshot' });
    const result = await createRestartedSession(deps);
    expect(result).toEqual({ ok: true, sessionId: 'new-1', oldSessionId: 'old-1' });
    const createCall = (invoke.mock.calls as unknown as [string, Record<string, unknown>?][]).find(
      (call) => call[0] === 'term:sessionCreate',
    );
    expect((createCall![1] as Record<string, unknown>).cwd).toBe('D:/snapshot');
  });

  it('创建失败时返回服务端错误码', async () => {
    const { deps } = makeDeps({ sessionCreate: { ok: false, error: 'boom' } });
    const result = await createRestartedSession(deps);
    expect(result).toEqual({ ok: false, error: 'boom' });
  });
});

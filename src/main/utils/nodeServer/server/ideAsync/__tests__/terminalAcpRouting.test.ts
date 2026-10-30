/**
 * 终端三模式分流测试：claude/opencode 走 yuna ACP，resident / 非终端保持 ide 轮次。
 * 覆盖路由决策、回合生命周期（超时/收敛兜底）、停止与关闭联动、chat:send 集成。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

// info ACP 层替身：路由生产依赖懒加载该模块，替换后不建立 spawn/electron 依赖链
jest.mock('../../ai/codeCliAcp', () => ({
  addAcpEventTap: jest.fn(() => () => undefined),
  acpEnsureTerminalSession: jest.fn(async () => undefined),
  // info 回合悬挂：模拟真实长回合，避免终态兜底提前释放占用
  acpPromptTerminal: jest.fn(() => new Promise<void>(() => undefined)),
  acpStopTerminal: jest.fn(),
  acpCloseTerminal: jest.fn(async () => undefined),
  acpAnswerTerminalPermission: jest.fn(() => true),
  markTerminalRoutedThread: jest.fn(),
}));

import { CodeCli } from '../../../../../../shared/types/codeCli';
import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import { runIdeChatTurn } from '../../../../aiRuntime/ide/chat/ideChatService';
import { acpCloseTerminal, acpEnsureTerminalSession, acpPromptTerminal, acpStopTerminal } from '../../ai/codeCliAcp';
import {
  TERMINAL_ACP_TURN_TIMEOUT_MS,
  clearTerminalAcpTurn,
  closeTerminalAcpSession,
  describeTerminalAcpFailure,
  isTerminalAcpTurnActive,
  resolveTerminalChatRoute,
  startTerminalAcpChat,
  stopTerminalAcpChat,
  type TerminalAcpTurnDeps,
} from '../terminalAcpRouting';

/** chatRpc 入参构造（与 nodeServer 请求信封同构） */
type ChatProps = Parameters<typeof chatRpc>[0];
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args } } } as unknown as ChatProps;
}

/** 构造路由依赖替身（默认回合悬挂；记录派发与错误） */
function turnDeps(overrides: Partial<TerminalAcpTurnDeps> = {}): {
  deps: TerminalAcpTurnDeps;
  run: { threadId: string; text: string; cliId: CodeCli; cwd?: string }[];
  errors: { code: string; message: string }[];
  persisted: string[];
} {
  const run: { threadId: string; text: string; cliId: CodeCli; cwd?: string }[] = [];
  const errors: { code: string; message: string }[] = [];
  const persisted: string[] = [];
  const deps: TerminalAcpTurnDeps = {
    persistUserMessage: (params) => {
      persisted.push(params.text);
      return true;
    },
    runTurn: (params) => {
      run.push(params);
      return new Promise<void>(() => undefined);
    },
    trackTurn: () => undefined,
    forgetTurn: () => true,
    emitError: (params) => errors.push(params),
    ...overrides,
  };
  return { deps, run, errors, persisted };
}

describe('resolveTerminalChatRoute 三模式路由', () => {
  it('claude / opencode 走 ACP，resident 走 ide 轮次', () => {
    expect(resolveTerminalChatRoute('terminal', { mode: 'claude' })).toEqual({
      engine: 'acp', mode: 'claude', cliId: CodeCli.CLAUDE_CODE,
    });
    expect(resolveTerminalChatRoute('terminal', { mode: 'opencode' })).toEqual({
      engine: 'acp', mode: 'opencode', cliId: CodeCli.OPEN_CODE,
    });
    expect(resolveTerminalChatRoute('terminal', { mode: 'resident' })).toEqual({ engine: 'ide' });
  });

  it('缺失 mode / 非终端域保持原 ide 轮次', () => {
    expect(resolveTerminalChatRoute('terminal')).toEqual({ engine: 'ide' });
    expect(resolveTerminalChatRoute('app', { mode: 'claude' })).toEqual({ engine: 'ide' });
    expect(resolveTerminalChatRoute(undefined)).toEqual({ engine: 'ide' });
  });
});

describe('startTerminalAcpChat 回合启动', () => {
  it('落库用户消息并派发 ACP 回合（复用 thread，cwd 透传）', async () => {
    const { deps, run, persisted } = turnDeps();
    const started = startTerminalAcpChat(
      { threadId: 't-acp', yunaWinId: 'w1', mode: 'claude', text: '你好', cwd: 'd:/repo' },
      deps,
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(started).toEqual({ ok: true });
    expect(persisted).toEqual(['你好']);
    expect(run).toEqual([{ threadId: 't-acp', cliId: CodeCli.CLAUDE_CODE, text: '你好', cwd: 'd:/repo' }]);
    expect(isTerminalAcpTurnActive('t-acp')).toBe(true);
    clearTerminalAcpTurn('t-acp');
  });

  it('同线程回合中拒绝并发（chat-in-flight）', () => {
    const { deps, run } = turnDeps();
    startTerminalAcpChat({ threadId: 't-busy', yunaWinId: 'w1', mode: 'opencode', text: 'a' }, deps);
    const second = startTerminalAcpChat(
      { threadId: 't-busy', yunaWinId: 'w1', mode: 'opencode', text: 'b' },
      deps,
    );
    expect(second).toEqual({ ok: false, error: 'chat-in-flight' });
    expect(run).toHaveLength(1);
    clearTerminalAcpTurn('t-busy');
  });

  it('ACP 不可用时明确报错（不静默回退 ide 轮次）', async () => {
    const failure = Object.assign(new Error('spawn claude-agent-acp ENOENT'), { errorKind: 'not_installed' });
    const { deps, errors } = turnDeps({ runTurn: async () => Promise.reject(failure) });
    startTerminalAcpChat({ threadId: 't-miss', yunaWinId: 'w1', mode: 'claude', text: 'x' }, deps);
    await new Promise((resolve) => setImmediate(resolve));

    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('terminal-acp-unavailable');
    expect(errors[0].message).toContain('ENOENT');
    expect(isTerminalAcpTurnActive('t-miss')).toBe(false);
    expect(describeTerminalAcpFailure(new Error('auth required')).code).toBe('terminal-acp-auth-required');
  });

  it('回合 promise 收敛但缺终态事件时兜底释放占用', async () => {
    const { deps, errors } = turnDeps({ runTurn: async () => undefined });
    startTerminalAcpChat({ threadId: 't-fallback', yunaWinId: 'w1', mode: 'claude', text: 'x' }, deps);
    await new Promise((resolve) => setImmediate(resolve));

    expect(isTerminalAcpTurnActive('t-fallback')).toBe(false);
    expect(errors[0]?.code).toBe('terminal-acp-turn-ended');
  });

  it('回合超时兜底释放占用（防永久 chat-in-flight）', () => {
    jest.useFakeTimers();
    try {
      const { deps, errors } = turnDeps();
      startTerminalAcpChat({ threadId: 't-timeout', yunaWinId: 'w1', mode: 'claude', text: 'x' }, deps);
      jest.advanceTimersByTime(TERMINAL_ACP_TURN_TIMEOUT_MS);
      expect(isTerminalAcpTurnActive('t-timeout')).toBe(false);
      expect(errors[0]?.code).toBe('terminal-acp-turn-timeout');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('stopTerminalAcpChat / closeTerminalAcpSession', () => {
  it('停止活跃回合真实调用 ACP 停止；空闲线程不动作', async () => {
    startTerminalAcpChat(
      { threadId: 't-stop', yunaWinId: 'w1', mode: 'claude', text: 'x' },
      turnDeps().deps,
    );
    expect(stopTerminalAcpChat('t-stop')).toBe(true);
    expect(acpStopTerminal).toHaveBeenCalledWith('t-stop');
    expect(stopTerminalAcpChat('t-none')).toBe(false);
    clearTerminalAcpTurn('t-stop');
  });

  it('关闭会话释放占用、桥接状态与 ACP 会话', async () => {
    startTerminalAcpChat(
      { threadId: 't-close', yunaWinId: 'w1', mode: 'claude', text: 'x' },
      turnDeps().deps,
    );
    closeTerminalAcpSession('t-close');
    await new Promise((resolve) => setImmediate(resolve));

    expect(isTerminalAcpTurnActive('t-close')).toBe(false);
    expect(acpCloseTerminal).toHaveBeenCalledWith('t-close');
  });
});

describe('chat:send 集成（非终端不受影响）', () => {
  let threadId = '';

  beforeEach(async () => {
    clearIdeChatStore();
    jest.clearAllMocks();
    const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
    threadId = created.id;
  });

  it('terminal + claude 走 ACP 且不派发 ide 轮次', async () => {
    const result = await chatRpc(
      makeChatProps('chat:send', [{ threadId, text: '你好', featureType: 'terminal', featureContext: { mode: 'claude' } }]),
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(result).toMatchObject({ ok: true });
    expect(runIdeChatTurn).not.toHaveBeenCalled();
    expect(acpEnsureTerminalSession).toHaveBeenCalledWith(threadId, CodeCli.CLAUDE_CODE, undefined);
    expect(acpPromptTerminal).toHaveBeenCalledWith(threadId, '你好');
    expect(readSnapshot().messages[threadId]?.[0]?.content).toBe('你好');
    clearTerminalAcpTurn(threadId);
  });

  it('terminal + resident / 非终端保持 ide 轮次', async () => {
    await chatRpc(
      makeChatProps('chat:send', [{ threadId, text: '常规', featureType: 'terminal', featureContext: { mode: 'resident' } }]),
    );
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '应用', featureType: 'app' }]));

    expect(runIdeChatTurn).toHaveBeenCalledTimes(2);
    expect(acpEnsureTerminalSession).not.toHaveBeenCalled();
  });
});

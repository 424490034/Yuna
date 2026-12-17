/**
 * 中止对账强制收敛回归测试：悬挂轮次超时未收敛时，对账必须推送 done 并落盘部分产出，
 * 且不得在轮次已自行收尾或已被新轮取代时重复推送/误杀。
 */

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...jest.requireActual('../subAgentCore'),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  resolveYunaWindowHostId: jest.fn(() => null),
}));
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(async () => ({ text: '' })),
}));

import { getYunaWindowById } from '../../../../routerWin/ide/yunaAppWindow';
import {
  IDE_CHAT_EVENT_CHANNEL,
  abortIdeChat,
  registerIdeRunningTurnForTest,
  resetIdeAbortReconcileForTest,
  setAbortReconcileSink,
  setIdeThreadWindowResolver,
  isIdeChatRunning,
} from '../ideChatService';
import { observeLiveTurnEvent, readLiveTurnSnapshot } from '../liveTurnSnapshotStore';
import type { AbortReconcileSummary } from '../ideChatService';

/** 构造可见窗口桩（webContents.send 记录调用） */
function makeWindowStub(send: jest.Mock): {
  isDestroyed: () => boolean;
  webContents: { send: jest.Mock };
} {
  return {
    isDestroyed: () => false,
    webContents: { send },
  };
}

describe('中止对账强制收敛推送终态', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetIdeAbortReconcileForTest();
  });

  afterEach(() => {
    resetIdeAbortReconcileForTest();
    jest.useRealTimers();
  });

  it('悬挂轮次强制收敛：推送带 nonce 的 done、上报部分产出并清理运行态', () => {
    const send = jest.fn();
    (getYunaWindowById as jest.Mock).mockImplementation((id: string) =>
      id === 'win-resolved' ? makeWindowStub(send) : null,
    );
    setIdeThreadWindowResolver((tid) => (tid === 'thread-reconcile' ? 'win-resolved' : ''));
    const sink = jest.fn();
    setAbortReconcileSink(sink);

    registerIdeRunningTurnForTest('thread-reconcile', {
      streamNonce: 7,
      serializePartial: () => ({
        structuredContent: '{"_asyncAssistant":1,"v":1,"parts":[{"type":"text","text":"部分产出","step":0}]}',
        flattenedText: '部分产出',
      }),
    });
    observeLiveTurnEvent({ threadId: 'thread-reconcile', type: 'delta', text: '部分产出' }, 1000);

    abortIdeChat('thread-reconcile');
    // info 对账窗口内尚未强制收敛：运行轮仍登记
    expect(isIdeChatRunning('thread-reconcile')).toBe(true);

    jest.advanceTimersByTime(3000);

    expect(isIdeChatRunning('thread-reconcile')).toBe(false);
    expect(readLiveTurnSnapshot('thread-reconcile')).toBeNull();
    expect(send).toHaveBeenCalledWith(
      IDE_CHAT_EVENT_CHANNEL,
      expect.objectContaining({
        type: 'done',
        threadId: 'thread-reconcile',
        terminalStatus: 'aborted',
        streamNonce: 7,
        text: expect.stringContaining('部分产出'),
      }),
    );
    expect(sink).toHaveBeenCalledTimes(1);
    const summary = sink.mock.calls[0]?.[0] as AbortReconcileSummary;
    expect(summary).toMatchObject({
      threadId: 'thread-reconcile',
      yunaWinId: '',
      streamNonce: 7,
      flattenedText: '部分产出',
      terminalStatus: 'aborted',
      terminalPushed: true,
    });
    expect(summary.structuredContent).toContain('部分产出');
  });

  it('无部分产出时推送中止提示文案（非空 done）', () => {
    const send = jest.fn();
    (getYunaWindowById as jest.Mock).mockReturnValue(makeWindowStub(send));
    const sink = jest.fn();
    setAbortReconcileSink(sink);
    registerIdeRunningTurnForTest('thread-empty', { yunaWinId: 'win-direct' });

    abortIdeChat('thread-empty');
    jest.advanceTimersByTime(3000);

    const donePayload = send.mock.calls
      .map((call) => call[1] as { type?: string; text?: string; terminalStatus?: string })
      .find((payload) => payload.type === 'done');
    expect(donePayload?.terminalStatus).toBe('aborted');
    expect(donePayload?.text?.length ?? 0).toBeGreaterThan(0);
    expect((sink.mock.calls[0]?.[0] as AbortReconcileSummary).terminalPushed).toBe(true);
  });

  it('轮次已自行推送终态时对账不重复推 done，仅收敛会话条目', () => {
    const send = jest.fn();
    (getYunaWindowById as jest.Mock).mockReturnValue(makeWindowStub(send));
    const sink = jest.fn();
    setAbortReconcileSink(sink);
    const entry = registerIdeRunningTurnForTest('thread-late', { yunaWinId: 'win-direct' });
    entry.terminalPushed = true;

    abortIdeChat('thread-late');
    jest.advanceTimersByTime(3000);

    expect(send).not.toHaveBeenCalled();
    expect(sink).toHaveBeenCalledTimes(1);
    expect((sink.mock.calls[0]?.[0] as AbortReconcileSummary).terminalPushed).toBe(false);
  });

  it('中止后已登记新轮时旧对账不得误杀新轮', () => {
    const send = jest.fn();
    (getYunaWindowById as jest.Mock).mockReturnValue(makeWindowStub(send));
    const sink = jest.fn();
    setAbortReconcileSink(sink);
    registerIdeRunningTurnForTest('thread-new-turn', { yunaWinId: 'win-direct' });

    abortIdeChat('thread-new-turn');
    // info 模拟终止并发送：旧轮收尾后立刻登记新轮
    registerIdeRunningTurnForTest('thread-new-turn', { yunaWinId: 'win-direct' });
    jest.advanceTimersByTime(3000);

    expect(isIdeChatRunning('thread-new-turn')).toBe(true);
    expect(send).not.toHaveBeenCalled();
    expect(sink).not.toHaveBeenCalled();
  });

  it('中止时无运行轮：对账窗口后不推送任何终态', () => {
    const send = jest.fn();
    (getYunaWindowById as jest.Mock).mockReturnValue(makeWindowStub(send));
    const sink = jest.fn();
    setAbortReconcileSink(sink);

    abortIdeChat('thread-idle');
    jest.advanceTimersByTime(3000);

    expect(send).not.toHaveBeenCalled();
    expect(sink).not.toHaveBeenCalled();
  });
});

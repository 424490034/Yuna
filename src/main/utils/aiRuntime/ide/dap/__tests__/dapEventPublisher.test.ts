/**
 * DAP 状态事件发布器单测（订阅分发 / 节流合并 / 终态立即发出 / 停止清理）
 *
 * @jest-environment node
 */

// info mock 会话管理器（订阅钩子与列表查询均注入）
const mockOnChange = jest.fn();
const mockUnsubscribe = jest.fn();
const mockListSessions = jest.fn();
jest.mock('../dapSessionManager', () => ({
  dapSessionManager: {
    onChange: (...args: unknown[]) => mockOnChange(...args),
    listSessions: (...args: unknown[]) => mockListSessions(...args),
  },
}));

// info mock 窗口广播出口（避免拉起 electron 窗口注册表）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
}));

// info mock 聊天事件通道常量（避免拉起聊天服务全量依赖）
jest.mock('../../chat/ideChatService', () => ({
  IDE_CHAT_EVENT_CHANNEL: 'ide-chat:event',
}));

import {
  startDapEventPublisher,
  stopDapEventPublisher,
  type IdeDapStateEventPayload,
} from '../dapEventPublisher';
import type { DapSessionChange, DapSessionSummary } from '../dapSessionManager';

/** 构造会话摘要（仅发布器读取的字段） */
function buildSummary(overrides: Partial<DapSessionSummary> = {}): DapSessionSummary {
  return {
    id: 'sess-1',
    threadId: 'thread-1',
    adapter: 'debugpy',
    program: '/w/main.py',
    state: 'stopped',
    status: 'stopped',
    cwd: '/w',
    launchedAt: '2026-01-01T00:00:00.000Z',
    lastUsedAt: '2026-01-01T00:00:00.000Z',
    capabilities: {},
    breakpointFiles: 1,
    breakpointCount: 2,
    functionBreakpointCount: 0,
    outputBytes: 0,
    outputTruncated: false,
    exitCode: null,
    needsConfigurationDone: false,
    stopReason: 'breakpoint',
    dapThreadId: 1,
    frameId: 7,
    source: '/w/main.py',
    line: 12,
    column: 3,
    ...overrides,
  };
}

/** 构造变更通知 */
function buildChange(
  kind: DapSessionChange['kind'],
  summary: DapSessionSummary,
): DapSessionChange {
  return { kind, summary };
}

describe('dapEventPublisher', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockOnChange.mockReturnValue(mockUnsubscribe);
    mockListSessions.mockReturnValue([buildSummary()]);
    stopDapEventPublisher();
  });

  afterEach(() => {
    stopDapEventPublisher();
    jest.useRealTimers();
  });

  it('订阅后按尾随窗口分发 stopped 事件', () => {
    const sink = jest.fn();
    startDapEventPublisher(sink);
    expect(mockOnChange).toHaveBeenCalledTimes(1);

    // info 触发订阅回调（经 mockOnChange 捕获的监听器）
    const listener = mockOnChange.mock.calls[0][0] as (change: DapSessionChange) => void;
    listener(buildChange('stopped', buildSummary()));

    // info 静默窗口内不发出（尾随合并）
    expect(sink).not.toHaveBeenCalled();
    jest.advanceTimersByTime(100);

    expect(sink).toHaveBeenCalledTimes(1);
    const payload = sink.mock.calls[0][0] as IdeDapStateEventPayload;
    expect(payload).toMatchObject({
      type: 'ide_dap_state',
      threadId: 'thread-1',
      sessionId: 'sess-1',
      kind: 'stopped',
      stopReason: 'breakpoint',
      dapThreadId: 1,
      frameId: 7,
      source: '/w/main.py',
      line: 12,
      column: 3,
    });
    expect(payload.sessions).toHaveLength(1);
  });

  it('同会话状态风暴合并为一次尾随发送（取最新变更）', () => {
    const sink = jest.fn();
    startDapEventPublisher(sink);
    const listener = mockOnChange.mock.calls[0][0] as (change: DapSessionChange) => void;

    listener(buildChange('stopped', buildSummary({ stopReason: 'entry' })));
    jest.advanceTimersByTime(60);
    listener(buildChange('stopped', buildSummary({ stopReason: 'breakpoint' })));
    jest.advanceTimersByTime(60);
    // info 60ms 处的新变更重置了定时器：此时仍不应发出
    expect(sink).not.toHaveBeenCalled();
    jest.advanceTimersByTime(40);

    expect(sink).toHaveBeenCalledTimes(1);
    const payload = sink.mock.calls[0][0] as IdeDapStateEventPayload;
    expect(payload.stopReason).toBe('breakpoint');
  });

  it('终态事件立即发出并清空待发送条目', () => {
    const sink = jest.fn();
    startDapEventPublisher(sink);
    const listener = mockOnChange.mock.calls[0][0] as (change: DapSessionChange) => void;

    // info 先积累一条待发送的非终态变更
    listener(buildChange('stopped', buildSummary()));
    listener(buildChange('terminated', buildSummary({ state: 'terminated', status: 'terminated' })));

    // info 终态同步发出，且不残留定时器补发旧变更
    expect(sink).toHaveBeenCalledTimes(1);
    expect((sink.mock.calls[0][0] as IdeDapStateEventPayload).kind).toBe('terminated');
    jest.advanceTimersByTime(200);
    expect(sink).toHaveBeenCalledTimes(1);
  });

  it('停止后解绑订阅并清理待发送条目', () => {
    const sink = jest.fn();
    const stop = startDapEventPublisher(sink);
    const listener = mockOnChange.mock.calls[0][0] as (change: DapSessionChange) => void;
    // info 先积累一条待发送变更，再停止
    listener(buildChange('stopped', buildSummary()));
    stop();
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);

    // info 停止后推进定时器：待发送条目已清，不应补发
    jest.advanceTimersByTime(200);
    expect(sink).not.toHaveBeenCalled();
  });
});

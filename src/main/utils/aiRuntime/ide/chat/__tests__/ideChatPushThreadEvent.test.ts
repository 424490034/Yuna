/**
 * pushIdeChatEvent 线程订阅集成单测：先通知订阅者再发窗口、取消后不再通知、异常不影响窗口。
 */

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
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
  TOOL_RESULT_DISPLAY_MAX_CHARS,
  boundToolResultForDisplay,
  pushIdeChatEvent,
  subscribeIdeChatThreadEvents,
} from '../ideChatService';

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

describe('pushIdeChatEvent 线程订阅', () => {
  it('先通知订阅者再发窗口，取消订阅后不再通知', () => {
    const send = jest.fn();
    (getYunaWindowById as jest.Mock).mockReturnValue(makeWindowStub(send));
    const sink = jest.fn();
    const unsubscribe = subscribeIdeChatThreadEvents('thread-push', sink);
    const payload = { type: 'delta', threadId: 'thread-push', text: 'a' };

    pushIdeChatEvent('win-push', payload);

    expect(sink).toHaveBeenCalledWith(payload);
    expect(send).toHaveBeenCalledWith(IDE_CHAT_EVENT_CHANNEL, payload);
    expect(sink.mock.invocationCallOrder[0]).toBeLessThan(
      send.mock.invocationCallOrder[0],
    );

    unsubscribe();
    pushIdeChatEvent('win-push', { type: 'done', threadId: 'thread-push' });
    expect(sink).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('订阅者异常不影响窗口推送', () => {
    const send = jest.fn();
    (getYunaWindowById as jest.Mock).mockReturnValue(makeWindowStub(send));
    const unsubscribe = subscribeIdeChatThreadEvents('thread-throw', () => {
      throw new Error('sink boom');
    });
    const payload = { type: 'delta', threadId: 'thread-throw' };

    expect(() => pushIdeChatEvent('win-push', payload)).not.toThrow();
    expect(send).toHaveBeenCalledWith(IDE_CHAT_EVENT_CHANNEL, payload);
    unsubscribe();
  });
});


describe('boundToolResultForDisplay 显示预算截断', () => {
  it('非 tool_result 事件原样返回（不改变引用）', () => {
    const payload = { type: 'delta', threadId: 't1', text: 'x' };
    expect(boundToolResultForDisplay(payload)).toBe(payload);
    const done = { type: 'done', threadId: 't1', text: 'x' };
    expect(boundToolResultForDisplay(done)).toBe(done);
  });

  it('tool_result 未超 3 万字符原样返回', () => {
    const payload = { type: 'tool_result', threadId: 't1', name: 'read', result: 'a'.repeat(TOOL_RESULT_DISPLAY_MAX_CHARS), success: true };
    expect(boundToolResultForDisplay(payload)).toBe(payload);
  });

  it('超 3 万字符保留头尾并附省略说明，且不改原始载荷', () => {
    const full = 'HEAD' + 'm'.repeat(TOOL_RESULT_DISPLAY_MAX_CHARS + 200) + 'TAILTAIL';
    expect(full.length).toBeGreaterThan(TOOL_RESULT_DISPLAY_MAX_CHARS);
    const payload = { type: 'tool_result', threadId: 't1', name: 'read', result: full, success: true };
    const out = boundToolResultForDisplay(payload) as Record<string, unknown>;
    expect(out).not.toBe(payload);
    const text = out.result as string;
    expect(out.displayTruncated).toBe(true);
    // 头尾窗口 30000 + 省略说明行（~80）：截断后应与原文字符数相当但不超 30k+说明
    expect(text.length).toBeLessThanOrEqual(TOOL_RESULT_DISPLAY_MAX_CHARS + 100);
    expect(text.length).toBeGreaterThan(TOOL_RESULT_DISPLAY_MAX_CHARS);
    expect(text.startsWith('HEAD')).toBe(true);
    expect(text.endsWith('TAILTAIL')).toBe(true);
    expect(text).toContain('display truncated');
    // 完整结果未变（会话记录/模型上下文仍持有原文）
    expect(payload.result).toBe(full);
  });

  it('pushIdeChatEvent 仅窗口推送走截断副本，线程订阅者仍拿原始载荷', () => {
    const send = jest.fn();
    (getYunaWindowById as jest.Mock).mockReturnValue(makeWindowStub(send));
    const seen: unknown[] = [];
    const unsubscribe = subscribeIdeChatThreadEvents('thread-bound', (ev) => seen.push(ev));
    const raw = { type: 'tool_result', threadId: 'thread-bound', name: 'read', result: 'X'.repeat(TOOL_RESULT_DISPLAY_MAX_CHARS + 200), success: true };
    pushIdeChatEvent('win-bound', raw);
    unsubscribe();
    expect(seen[0]).toBe(raw);
    const sent = send.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sent.displayTruncated).toBe(true);
    expect((sent.result as string).length).toBeLessThan(raw.result.length - 40);
  });
});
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

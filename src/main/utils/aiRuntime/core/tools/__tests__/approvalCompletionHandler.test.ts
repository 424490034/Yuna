/**
 * @jest-environment node
 */
// info P1-F: 审批完成处理器（approvalCompletionHandler）单元测试
// info 覆盖:无待审批工具直接返回 / 有待审批工具注册并广播 / 审批决策后 resolve 触发 continue-conversation 恢复对话

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 审批注册表（core/tools/index）
jest.mock('../index', () => ({
  getApprovalRegistry: jest.fn(),
}));

// info mock StreamManager（core/stream）
jest.mock('../../stream', () => ({
  getStreamManager: jest.fn(),
}));

// info mock continue-conversation 处理器（ipcRenderer/aiToolApproval）
jest.mock('../../../../../ipcRenderer/aiToolApproval', () => ({
  getContinueConversationHandler: jest.fn(),
}));

import { handleStreamCompletion } from '../approvalCompletionHandler';
import { getApprovalRegistry } from '../index';
import { getStreamManager } from '../../stream';
import { getContinueConversationHandler } from '../../../../../ipcRenderer/aiToolApproval';
import type { AiRuntimeStreamResult } from '../../types';

// info 构造带工具调用的流结果
const buildStreamResult = (withToolCall: boolean): AiRuntimeStreamResult => ({
  text: '',
  finishReason: withToolCall ? 'tool-calls' : 'stop',
  toolCalls: withToolCall
    ? [
        {
          toolName: 'bash',
          args: { command: 'ls' },
          timestamp: Date.now(),
        },
      ]
    : [],
});

// info 构造带多个指定工具调用的流结果
const buildStreamResultWithTools = (toolNames: string[]): AiRuntimeStreamResult => ({
  text: '',
  finishReason: 'tool-calls',
  toolCalls: toolNames.map((toolName) => ({
    toolName,
    args: { command: 'ls' },
    timestamp: Date.now(),
  })),
});

describe('handleStreamCompletion 审批完成处理器', () => {
  // info mock registry / streamManager / handler
  let registry: { register: jest.Mock };
  let streamManager: { broadcastApprovalRequest: jest.Mock };
  let continueHandler: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    registry = { register: jest.fn() };
    streamManager = { broadcastApprovalRequest: jest.fn() };
    continueHandler = jest.fn(async () => undefined);
    (getApprovalRegistry as jest.Mock).mockReturnValue(registry);
    (getStreamManager as jest.Mock).mockReturnValue(streamManager);
    (getContinueConversationHandler as jest.Mock).mockReturnValue(
      continueHandler,
    );
  });

  // info 测试用例 1: 无待审批工具时直接返回 false，不注册不广播
  it('无待审批工具时返回 hasPendingApprovals=false', () => {
    const result = handleStreamCompletion('topic-1', 'exec-1', buildStreamResult(false));
    expect(result.hasPendingApprovals).toBe(false);
    expect(registry.register).not.toHaveBeenCalled();
    expect(streamManager.broadcastApprovalRequest).not.toHaveBeenCalled();
  });

  // info 测试用例 2: 有待审批工具时注册条目并广播审批请求
  it('有待审批工具时注册审批条目并广播审批请求', () => {
    const result = handleStreamCompletion('topic-1', 'exec-1', buildStreamResult(true));
    expect(result.hasPendingApprovals).toBe(true);
    expect(registry.register).toHaveBeenCalledTimes(1);
    const entry = registry.register.mock.calls[0][0];
    expect(entry.toolName).toBe('bash');
    expect(typeof entry.resolve).toBe('function');
    expect(streamManager.broadcastApprovalRequest).toHaveBeenCalledTimes(1);
    const broadcastArgs = streamManager.broadcastApprovalRequest.mock.calls[0];
    expect(broadcastArgs[0]).toBe('topic-1');
    expect(broadcastArgs[4]).toBe('bash');
    expect(broadcastArgs[5]).toEqual({ args: { command: 'ls' } });
  });

  // info 测试用例 3: 审批决策后 resolve 触发 continue-conversation 恢复对话
  it('resolve 回调触发 continue-conversation 恢复对话', async () => {
    handleStreamCompletion('topic-1', 'exec-1', buildStreamResult(true));
    const entry = registry.register.mock.calls[0][0];
    entry.resolve({
      approved: true,
      reason: 'user approved',
      updatedInput: { answers: { question_0: '1' } },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(continueHandler).toHaveBeenCalledTimes(1);
    const handlerArgs = continueHandler.mock.calls[0][0];
    expect(handlerArgs.approved).toBe(true);
    expect(handlerArgs.topicId).toBe('topic-1');
    expect(handlerArgs.anchorId).toBe('exec-1');
    expect(handlerArgs.updatedInput).toEqual({ answers: { question_0: '1' } });
  });

  // info 测试用例 4: continue-conversation 处理器未注入时不抛错，仅返回 false
  it('continue-conversation 处理器未注入时静默跳过', async () => {
    (getContinueConversationHandler as jest.Mock).mockReturnValue(undefined);
    handleStreamCompletion('topic-1', 'exec-1', buildStreamResult(true));
    const entry = registry.register.mock.calls[0][0];
    entry.resolve({ approved: false });
    await Promise.resolve();
    expect(continueHandler).not.toHaveBeenCalled();
  });

  // info 测试用例 5: 已在流中被 SDK needsApproval 广播过审批请求的工具，不再重复注册与广播
  it('已广播审批的工具跳过重复注册，仅处理未审批工具', () => {
    const alreadyHandled = new Set(['bash']);
    const result = handleStreamCompletion(
      'topic-1',
      'exec-1',
      buildStreamResultWithTools(['bash', 'read_file']),
      undefined,
      alreadyHandled,
    );
    expect(result.hasPendingApprovals).toBe(true);
    expect(registry.register).toHaveBeenCalledTimes(1);
    expect(registry.register.mock.calls[0][0].toolName).toBe('read_file');
    expect(streamManager.broadcastApprovalRequest).toHaveBeenCalledTimes(1);
    const broadcastArgs = streamManager.broadcastApprovalRequest.mock.calls[0];
    expect(broadcastArgs[4]).toBe('read_file');
  });

  // info 测试用例 6: 所有工具均已广播审批请求时，不再触发任何审批
  it('所有工具均已广播审批请求时不触发审批', () => {
    const alreadyHandled = new Set(['bash']);
    const result = handleStreamCompletion(
      'topic-1',
      'exec-1',
      buildStreamResult(true),
      undefined,
      alreadyHandled,
    );
    expect(result.hasPendingApprovals).toBe(false);
    expect(registry.register).not.toHaveBeenCalled();
    expect(streamManager.broadcastApprovalRequest).not.toHaveBeenCalled();
  });
});

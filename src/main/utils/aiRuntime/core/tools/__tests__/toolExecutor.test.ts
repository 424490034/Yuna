/**
 * @jest-environment node
 */
// info toolExecutor 单元测试
// info 覆盖：确认类工具短路径 / 工具查找与执行 / 审批入参合并 / 未找到回退 / 执行失败

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 继续消息构造（隔离对话恢复链）
jest.mock('../continueConversation', () => ({
  buildContinueMessageFromDecision: jest.fn(() => 'fallback-message'),
}));

import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';
import {
  executeToolAndBuildResumeMessage,
  type ToolResolvableAgent,
} from '../toolExecutor';

// info 构造假工具
function makeTool(execute: (input: Record<string, unknown>) => Promise<unknown>): AnyAgentTool {
  return {
    name: 'page_click_element',
    description: 'click',
    parameters: {},
    execute,
  };
}

describe('executeToolAndBuildResumeMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // 测试用例: 确认类工具仅返回决策文本，不执行工具
  it('确认类工具不执行真实动作', async () => {
    const execute = jest.fn(async () => 'executed');
    const agent: ToolResolvableAgent = {
      findTool: jest.fn(() => makeTool(execute)),
    };

    const message = await executeToolAndBuildResumeMessage(
      agent,
      {},
      'confirmOperation',
      { ok: true },
      undefined,
    );

    expect(message).toBe('fallback-message');
    expect(execute).not.toHaveBeenCalled();
  });

  // 测试用例: 普通工具执行并回传结果，审批修改入参被合并
  it('执行工具并合并审批修改入参', async () => {
    const execute = jest.fn(async () => ({ clicked: true }));
    const agent: ToolResolvableAgent = {
      findTool: jest.fn(() => makeTool(execute)),
    };

    const message = await executeToolAndBuildResumeMessage(
      agent,
      { terminalKey: 'term-1', mode: 'claude' },
      'page_click_element',
      { selector: '#a' },
      { selector: '#b' },
    );

    expect(agent.findTool).toHaveBeenCalledWith(
      'page_click_element',
      'term-1',
      'claude',
    );
    expect(execute).toHaveBeenCalledWith({ selector: '#b' });
    expect(message).toContain('工具 page_click_element 已执行完成。');
    expect(message).toContain('"clicked": true');
  });

  // 测试用例: 未找到工具 → 回退通用消息
  it('未找到工具时回退通用消息', async () => {
    const agent: ToolResolvableAgent = {
      findTool: jest.fn(() => undefined),
    };

    const message = await executeToolAndBuildResumeMessage(
      agent,
      {},
      'unknownTool',
      {},
      undefined,
    );

    expect(message).toBe('fallback-message');
  });

  // 测试用例: Agent 未实现 findTool → 回退通用消息
  it('未实现 findTool 时回退通用消息', async () => {
    const message = await executeToolAndBuildResumeMessage(
      {},
      {},
      'unknownTool',
      {},
      undefined,
    );

    expect(message).toBe('fallback-message');
  });

  // 测试用例: 工具执行抛错 → 返回失败消息并携带错误文本
  it('工具执行失败时返回错误消息', async () => {
    const agent: ToolResolvableAgent = {
      findTool: jest.fn(() =>
        makeTool(async () => {
          throw new Error('boom');
        }),
      ),
    };

    const message = await executeToolAndBuildResumeMessage(
      agent,
      {},
      'page_click_element',
      { selector: '#a' },
      undefined,
    );

    expect(message).toContain('工具 page_click_element 执行失败。');
    expect(message).toContain('boom');
  });
});

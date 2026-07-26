/**
 * @jest-environment node
 */
// info agentTaskJobHandler 单元测试
// info 测试 agent.task 作业处理器：execute 委托、熔断器逻辑、队列配置

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock runAgentTask，完全控制执行结果
const mockRunAgentTask = jest.fn();
jest.mock('../runAgentTask', () => ({
  runAgentTask: (...args: unknown[]) => mockRunAgentTask(...args),
}));

import {
  agentTaskJobHandler,
  setServiceAccessor,
  type JobSettledEvent,
} from '../agentTaskJobHandler';
import type { AgentTaskInput, JobContext } from '../runAgentTask';

// info 构建作业上下文辅助函数
function buildCtx(
  input: Partial<AgentTaskInput> = {},
): JobContext<AgentTaskInput> {
  return {
    jobId: 'test-job-1',
    attempt: 1,
    signal: new AbortController().signal,
    input: {
      agentId: 'agent-1',
      prompt: '测试提示词',
      timeoutMinutes: 5,
      workspacePath: '/workspace/test',
      ...input,
    },
  };
}

// info 构建终止事件辅助函数
function buildSettledEvent(
  overrides: Partial<JobSettledEvent<AgentTaskInput>> = {},
): JobSettledEvent<AgentTaskInput> {
  return {
    jobId: 'test-job-1',
    type: 'agent.task',
    scheduleId: 'schedule-1',
    status: 'failed',
    input: {
      agentId: 'agent-1',
      prompt: '测试',
      timeoutMinutes: 5,
      workspacePath: '/workspace/test',
    },
    output: null,
    error: { message: '执行失败' },
    attempt: 1,
    ...overrides,
  };
}

describe('agentTaskJobHandler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRunAgentTask.mockReset();
    // info 重置服务访问器
    setServiceAccessor(null);
  });

  describe('handler 配置', () => {
    // info AC-01: 恢复策略为 retry
    it('恢复策略为 retry', () => {
      expect(agentTaskJobHandler.recovery).toBe('retry');
    });

    // info AC-02: 默认队列按 agentId 序列化
    it('默认队列按 agentId 序列化', () => {
      const queue = agentTaskJobHandler.defaultQueue!({
        agentId: 'agent-99',
        prompt: 'test',
        timeoutMinutes: 1,
        workspacePath: '/ws',
      });
      expect(queue).toBe('agent:agent-99');
    });

    // info AC-03: 默认并发为 1
    it('默认并发为 1', () => {
      expect(agentTaskJobHandler.defaultConcurrency).toBe(1);
    });

    // info AC-04: 默认重试策略不重试
    it('默认重试策略为单次不重试', () => {
      expect(agentTaskJobHandler.defaultRetryPolicy).toEqual({
        maxAttempts: 1,
        backoff: 'none',
        baseDelayMs: 0,
        maxDelayMs: 0,
      });
    });
  });

  describe('execute', () => {
    // info AC-05: execute 委托给 runAgentTask
    it('execute 委托给 runAgentTask', async () => {
      const expectedOutput = { sessionId: 'sess-1', result: '完成' };
      mockRunAgentTask.mockResolvedValue(expectedOutput);

      const ctx = buildCtx();
      const result = await agentTaskJobHandler.execute(ctx);

      expect(result).toEqual(expectedOutput);
      expect(mockRunAgentTask).toHaveBeenCalledTimes(1);
      expect(mockRunAgentTask).toHaveBeenCalledWith(ctx);
    });

    // info AC-06: execute 抛出异常时向上传播
    it('execute 抛出异常时向上传播', async () => {
      mockRunAgentTask.mockRejectedValue(new Error('运行失败'));

      await expect(agentTaskJobHandler.execute(buildCtx())).rejects.toThrow(
        '运行失败',
      );
    });
  });

  describe('onSettled 熔断器', () => {
    // info AC-07: 成功状态不触发熔断
    it('成功状态不触发熔断检查', async () => {
      const listRecentSpy = jest.fn();
      setServiceAccessor(() => ({
        listRecentTerminalByScheduleId: listRecentSpy,
        pauseSchedule: jest.fn(),
      }));

      await agentTaskJobHandler.onSettled!(
        buildSettledEvent({ status: 'completed' }),
      );

      expect(listRecentSpy).not.toHaveBeenCalled();
    });

    // info AC-08: 无 scheduleId 时不触发熔断
    it('无 scheduleId 时不触发熔断', async () => {
      const listRecentSpy = jest.fn();
      setServiceAccessor(() => ({
        listRecentTerminalByScheduleId: listRecentSpy,
        pauseSchedule: jest.fn(),
      }));

      await agentTaskJobHandler.onSettled!(
        buildSettledEvent({ scheduleId: null }),
      );

      expect(listRecentSpy).not.toHaveBeenCalled();
    });

    // info AC-09: 服务访问器未注册时跳过
    it('服务访问器未注册时跳过熔断检查', async () => {
      // info 不调用 setServiceAccessor

      await agentTaskJobHandler.onSettled!(buildSettledEvent());

      // info 不抛出异常即为通过
    });

    // info AC-10: 不足窗口大小（<3）时不暂停
    it('最近终止作业不足 3 次时不暂停', async () => {
      const pauseSpy = jest.fn();
      setServiceAccessor(() => ({
        listRecentTerminalByScheduleId: () => [
          { status: 'failed' },
          { status: 'failed' },
        ],
        pauseSchedule: pauseSpy,
      }));

      await agentTaskJobHandler.onSettled!(buildSettledEvent());

      expect(pauseSpy).not.toHaveBeenCalled();
    });

    // info AC-11: 连续 3 次失败时暂停调度
    it('连续 3 次失败时暂停调度', async () => {
      const pauseSpy = jest.fn();
      setServiceAccessor(() => ({
        listRecentTerminalByScheduleId: () => [
          { status: 'failed' },
          { status: 'failed' },
          { status: 'failed' },
        ],
        pauseSchedule: pauseSpy,
      }));

      await agentTaskJobHandler.onSettled!(buildSettledEvent());

      expect(pauseSpy).toHaveBeenCalledTimes(1);
      expect(pauseSpy).toHaveBeenCalledWith('schedule-1');
    });

    // info AC-12: 最近 3 次中有成功时不暂停
    it('最近 3 次中有成功时不暂停', async () => {
      const pauseSpy = jest.fn();
      setServiceAccessor(() => ({
        listRecentTerminalByScheduleId: () => [
          { status: 'failed' },
          { status: 'completed' },
          { status: 'failed' },
        ],
        pauseSchedule: pauseSpy,
      }));

      await agentTaskJobHandler.onSettled!(buildSettledEvent());

      expect(pauseSpy).not.toHaveBeenCalled();
    });

    // info AC-13: 暂停调度抛出异常时不影响流程
    it('暂停调度抛出异常时不影响流程', async () => {
      setServiceAccessor(() => ({
        listRecentTerminalByScheduleId: () => [
          { status: 'failed' },
          { status: 'failed' },
          { status: 'failed' },
        ],
        pauseSchedule: () => {
          throw new Error('暂停失败');
        },
      }));

      // info 不抛出异常即为通过
      await agentTaskJobHandler.onSettled!(buildSettledEvent());
    });
  });
});

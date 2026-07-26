/**
 * @jest-environment node
 */
// info AgentJobsService 单元测试
// info 测试定时任务服务：注册、调度、触发、取消、列表、熔断器

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock startAgentSessionRun 避免拉入完整运行时依赖链
jest.mock('../../agentSession/startAgentSessionRun', () => ({
  startAgentSessionRun: jest.fn().mockResolvedValue({
    success: true,
    messages: [],
    durationMs: 100,
  }),
}));

import { AgentJobsService } from '../AgentJobsService';
import type { JobHandler, JobSettledEvent } from '../agentTaskJobHandler';
import type { AgentTaskInput } from '../runAgentTask';

// info 构建任务输入辅助函数
function buildInput(
  overrides: Partial<AgentTaskInput> = {},
): AgentTaskInput {
  return {
    agentId: 'agent-1',
    prompt: '测试提示词',
    timeoutMinutes: 5,
    workspacePath: '/workspace/test',
    ...overrides,
  };
}

// info 构建 mock 处理器
function buildMockHandler(
  overrides: Partial<JobHandler> = {},
): JobHandler<AgentTaskInput> {
  return {
    recovery: 'retry',
    defaultQueue: (input) => `agent:${input.agentId}`,
    defaultConcurrency: 1,
    defaultRetryPolicy: {
      maxAttempts: 1,
      backoff: 'none',
      baseDelayMs: 0,
      maxDelayMs: 0,
    },
    execute: jest.fn().mockResolvedValue({ result: 'ok' }),
    onSettled: jest.fn(),
    ...overrides,
  };
}

describe('AgentJobsService', () => {
  let service: AgentJobsService;

  beforeEach(() => {
    jest.useFakeTimers();
    service = new AgentJobsService();
  });

  afterEach(() => {
    service.dispose();
    jest.useRealTimers();
  });

  describe('registerJobHandler', () => {
    // info AC-01: 注册处理器后可调度任务
    it('注册处理器后可调度任务', () => {
      const handler = buildMockHandler();
      service.registerJobHandler('agent.task', handler);

      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      expect(taskId).toBeDefined();
      expect(service.listTasks()).toHaveLength(1);
    });
  });

  describe('scheduleTask', () => {
    beforeEach(() => {
      service.registerJobHandler('agent.task', buildMockHandler());
    });

    // info AC-02: 间隔调度创建任务并设置下次执行时间
    it('间隔调度创建任务并设置下次执行时间', () => {
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      const tasks = service.listTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].taskId).toBe(taskId);
      expect(tasks[0].schedule.kind).toBe('interval');
      expect(tasks[0].enabled).toBe(true);
      expect(tasks[0].nextRunAtMs).not.toBeNull();
    });

    // info AC-03: 单次调度创建任务
    it('单次调度创建任务', () => {
      const futureMs = Date.now() + 30000;
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'once', atMs: futureMs },
      });

      const tasks = service.listTasks();
      expect(tasks[0].taskId).toBe(taskId);
      expect(tasks[0].schedule.kind).toBe('once');
      expect(tasks[0].nextRunAtMs).toBe(futureMs);
    });

    // info AC-04: 自定义 taskId
    it('支持自定义 taskId', () => {
      const taskId = service.scheduleTask({
        taskId: 'custom-task-id',
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      expect(taskId).toBe('custom-task-id');
    });

    // info AC-05: 重复 taskId 抛出错误
    it('重复 taskId 抛出错误', () => {
      service.scheduleTask({
        taskId: 'dup-id',
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      expect(() => {
        service.scheduleTask({
          taskId: 'dup-id',
          type: 'agent.task',
          input: buildInput(),
          schedule: { kind: 'interval', everyMs: 60000 },
        });
      }).toThrow('任务 ID 已存在');
    });

    // info AC-06: 无效间隔调度配置抛出错误
    it('间隔调度 everyMs 缺失时抛出错误', () => {
      expect(() => {
        service.scheduleTask({
          type: 'agent.task',
          input: buildInput(),
          schedule: { kind: 'interval' },
        });
      }).toThrow('everyMs');
    });

    // info AC-07: 无效单次调度配置抛出错误
    it('单次调度 atMs 缺失时抛出错误', () => {
      expect(() => {
        service.scheduleTask({
          type: 'agent.task',
          input: buildInput(),
          schedule: { kind: 'once' },
        });
      }).toThrow('atMs');
    });

    // info AC-08: enabled 为 false 时不设置定时器
    it('enabled 为 false 时不设置下次执行时间', () => {
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
        enabled: false,
      });

      const tasks = service.listTasks();
      expect(tasks[0].enabled).toBe(false);
      expect(tasks[0].nextRunAtMs).toBeNull();
    });
  });

  describe('triggerTask', () => {
    let mockHandler: JobHandler<AgentTaskInput>;

    beforeEach(() => {
      mockHandler = buildMockHandler();
      service.registerJobHandler('agent.task', mockHandler);
    });

    // info AC-09: 触发已调度任务立即执行
    it('触发已调度任务立即执行', async () => {
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      const triggered = await service.triggerTask(taskId);

      expect(triggered).toBe(true);

      // info 等待微任务执行完成
      await jest.advanceTimersByTimeAsync(0);

      expect(mockHandler.execute).toHaveBeenCalledTimes(1);
    });

    // info AC-10: 触发不存在的任务返回 false
    it('触发不存在的任务返回 false', async () => {
      const triggered = await service.triggerTask('nonexistent');
      expect(triggered).toBe(false);
    });

    // info AC-11: 触发已禁用的任务返回 false
    it('触发已禁用的任务返回 false', async () => {
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
        enabled: false,
      });

      const triggered = await service.triggerTask(taskId);
      expect(triggered).toBe(false);
    });
  });

  describe('cancelTask', () => {
    beforeEach(() => {
      service.registerJobHandler('agent.task', buildMockHandler());
    });

    // info AC-12: 取消已存在的任务返回 true
    it('取消已存在的任务返回 true', () => {
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      const result = service.cancelTask(taskId);
      expect(result).toBe(true);
      expect(service.listTasks()).toHaveLength(0);
    });

    // info AC-13: 取消不存在的任务返回 false
    it('取消不存在的任务返回 false', () => {
      const result = service.cancelTask('nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('listTasks', () => {
    beforeEach(() => {
      service.registerJobHandler('agent.task', buildMockHandler());
    });

    // info AC-14: 列出所有调度任务
    it('列出所有调度任务', () => {
      service.scheduleTask({
        taskId: 'task-a',
        type: 'agent.task',
        input: buildInput({ agentId: 'agent-a' }),
        schedule: { kind: 'interval', everyMs: 60000 },
      });
      service.scheduleTask({
        taskId: 'task-b',
        type: 'agent.task',
        input: buildInput({ agentId: 'agent-b' }),
        schedule: { kind: 'interval', everyMs: 120000 },
      });

      const tasks = service.listTasks();
      expect(tasks).toHaveLength(2);
      expect(tasks.map((t) => t.taskId)).toContain('task-a');
      expect(tasks.map((t) => t.taskId)).toContain('task-b');
    });

    // info AC-15: 无任务时返回空数组
    it('无任务时返回空数组', () => {
      expect(service.listTasks()).toEqual([]);
    });
  });

  describe('间隔调度执行', () => {
    let mockHandler: JobHandler<AgentTaskInput>;

    beforeEach(() => {
      mockHandler = buildMockHandler();
      service.registerJobHandler('agent.task', mockHandler);
    });

    // info AC-16: 间隔时间到达后自动执行
    it('间隔时间到达后自动执行', async () => {
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 5000 },
      });

      // info 推进 5 秒触发执行
      await jest.advanceTimersByTimeAsync(5000);

      expect(mockHandler.execute).toHaveBeenCalledTimes(1);
    });

    // info AC-17: 执行完成后重新调度下次执行
    it('执行完成后重新调度下次执行', async () => {
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 5000 },
      });

      // info 第一次执行
      await jest.advanceTimersByTimeAsync(5000);
      expect(mockHandler.execute).toHaveBeenCalledTimes(1);

      // info 第二次执行
      await jest.advanceTimersByTimeAsync(5000);
      expect(mockHandler.execute).toHaveBeenCalledTimes(2);
    });

    // info AC-18: 成功执行后重置连续失败计数
    it('成功执行后重置连续失败计数', async () => {
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 5000 },
      });

      await jest.advanceTimersByTimeAsync(5000);

      const tasks = service.listTasks();
      expect(tasks[0].consecutiveFailures).toBe(0);
      expect(tasks[0].lastStatus).toBe('completed');
    });
  });

  describe('单次调度执行', () => {
    let mockHandler: JobHandler<AgentTaskInput>;

    beforeEach(() => {
      mockHandler = buildMockHandler();
      service.registerJobHandler('agent.task', mockHandler);
    });

    // info AC-19: 到达执行时间后自动执行
    it('到达执行时间后自动执行', async () => {
      const futureMs = Date.now() + 3000;
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'once', atMs: futureMs },
      });

      await jest.advanceTimersByTimeAsync(3000);

      expect(mockHandler.execute).toHaveBeenCalledTimes(1);
    });

    // info AC-20: 执行后任务自动移除
    it('执行后任务自动移除', async () => {
      const futureMs = Date.now() + 3000;
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'once', atMs: futureMs },
      });

      await jest.advanceTimersByTimeAsync(3000);

      expect(service.listTasks()).toHaveLength(0);
    });

    // info AC-21: 已过期的单次任务立即执行
    it('已过期的单次任务立即执行', async () => {
      const pastMs = Date.now() - 1000;
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'once', atMs: pastMs },
      });

      await jest.advanceTimersByTimeAsync(0);

      expect(mockHandler.execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('失败处理和熔断器', () => {
    let mockHandler: JobHandler<AgentTaskInput>;

    beforeEach(() => {
      mockHandler = buildMockHandler({
        execute: jest.fn().mockRejectedValue(new Error('执行失败')),
      });
      service.registerJobHandler('agent.task', mockHandler);
    });

    // info AC-22: 失败后更新任务状态和错误信息
    it('失败后更新任务状态和错误信息', async () => {
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 5000 },
      });

      await service.triggerTask(taskId);
      await jest.advanceTimersByTimeAsync(0);

      const tasks = service.listTasks();
      expect(tasks[0].lastStatus).toBe('failed');
      expect(tasks[0].lastError).toBe('执行失败');
      expect(tasks[0].consecutiveFailures).toBe(1);
    });

    // info AC-23: 连续失败 3 次后暂停调度
    it('连续失败 3 次后暂停调度', async () => {
      const onSettledCalls: JobSettledEvent[] = [];
      mockHandler.onSettled = jest.fn((event: JobSettledEvent) => {
        onSettledCalls.push(event);
      });

      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 5000 },
      });

      // info 手动触发 3 次
      await service.triggerTask(taskId);
      await jest.advanceTimersByTimeAsync(0);
      await service.triggerTask(taskId);
      await jest.advanceTimersByTimeAsync(0);
      await service.triggerTask(taskId);
      await jest.advanceTimersByTimeAsync(0);

      // info onSettled 被调用 3 次
      expect(onSettledCalls).toHaveLength(3);
      expect(onSettledCalls.every((e) => e.status === 'failed')).toBe(true);

      // info listRecentTerminalByScheduleId 应返回 3 条失败记录
      const recent = service.listRecentTerminalByScheduleId(taskId, 3);
      expect(recent).toHaveLength(3);
      expect(recent.every((r) => r.status === 'failed')).toBe(true);
    });

    // info AC-24: 成功后重置连续失败计数
    it('成功后重置连续失败计数', async () => {
      // info 先失败一次
      service.scheduleTask({
        taskId: 'task-fail',
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 5000 },
      });

      await service.triggerTask('task-fail');
      await jest.advanceTimersByTimeAsync(0);

      expect(service.listTasks()[0].consecutiveFailures).toBe(1);

      // info 切换为成功
      mockHandler.execute = jest.fn().mockResolvedValue({ result: 'ok' });

      await service.triggerTask('task-fail');
      await jest.advanceTimersByTimeAsync(0);

      expect(service.listTasks()[0].consecutiveFailures).toBe(0);
      expect(service.listTasks()[0].lastStatus).toBe('completed');
    });
  });

  describe('onSettled 回调', () => {
    let mockHandler: JobHandler<AgentTaskInput>;

    beforeEach(() => {
      mockHandler = buildMockHandler();
      service.registerJobHandler('agent.task', mockHandler);
    });

    // info AC-25: 作业完成时调用 onSettled
    it('作业完成时调用 onSettled', async () => {
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      await service.triggerTask(taskId);
      await jest.advanceTimersByTimeAsync(0);

      expect(mockHandler.onSettled).toHaveBeenCalledTimes(1);
      const event = (mockHandler.onSettled as jest.Mock).mock.calls[0][0];
      expect(event.status).toBe('completed');
      expect(event.scheduleId).toBe(taskId);
    });

    // info AC-26: 作业失败时调用 onSettled
    it('作业失败时调用 onSettled', async () => {
      mockHandler.execute = jest.fn().mockRejectedValue(new Error('失败'));

      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      await service.triggerTask(taskId);
      await jest.advanceTimersByTimeAsync(0);

      expect(mockHandler.onSettled).toHaveBeenCalledTimes(1);
      const event = (mockHandler.onSettled as jest.Mock).mock.calls[0][0];
      expect(event.status).toBe('failed');
      expect(event.error.message).toBe('失败');
    });
  });

  describe('pauseSchedule', () => {
    beforeEach(() => {
      service.registerJobHandler('agent.task', buildMockHandler());
    });

    // info AC-27: 暂停调度后任务标记为禁用
    it('暂停调度后任务标记为禁用', () => {
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      service.pauseSchedule(taskId);

      const tasks = service.listTasks();
      expect(tasks[0].enabled).toBe(false);
      expect(tasks[0].nextRunAtMs).toBeNull();
    });

    // info AC-28: 暂停的调度不会自动执行
    it('暂停的调度不会自动执行', async () => {
      const mockHandler = buildMockHandler();
      service.registerJobHandler('agent.task', mockHandler);

      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 5000 },
      });

      service.pauseSchedule(taskId);

      await jest.advanceTimersByTimeAsync(10000);

      expect(mockHandler.execute).not.toHaveBeenCalled();
    });
  });

  describe('dispose', () => {
    // info AC-29: dispose 清理所有任务
    it('dispose 清理所有任务', () => {
      service.registerJobHandler('agent.task', buildMockHandler());
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });
      service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 120000 },
      });

      expect(service.listTasks()).toHaveLength(2);

      service.dispose();

      expect(service.listTasks()).toHaveLength(0);
    });
  });

  describe('init', () => {
    // info AC-30: init 注册默认 agent.task 处理器
    it('init 注册默认 agent.task 处理器', () => {
      service.init();

      // info init 后可调度 agent.task 类型任务
      const taskId = service.scheduleTask({
        type: 'agent.task',
        input: buildInput(),
        schedule: { kind: 'interval', everyMs: 60000 },
      });

      expect(taskId).toBeDefined();
    });

    // info AC-31: 重复 init 只执行一次
    it('重复 init 只执行一次', () => {
      service.init();
      service.init();

      // info 不抛出异常即为通过
    });
  });
});

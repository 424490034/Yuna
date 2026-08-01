// info Scheduled Task 定时任务同步端点测试
// info 测试定时任务的列表、创建、更新、删除、切换、触发操作

// info 模拟 ScheduledTaskStore（隔离数据库依赖）
const mockTaskStore = {
  getAll: jest.fn(),
  getById: jest.fn(),
  createTask: jest.fn(),
  updateTask: jest.fn(),
  deleteTask: jest.fn(),
};

jest.mock('../../../store/ai/scheduledTask', () => ({
  ScheduledTaskStore: mockTaskStore,
}));

// info 模拟 AgentJobsService（隔离业务逻辑）
jest.mock('../../../../aiRuntime/agents/AgentJobsService', () => ({
  agentJobsService: {
    init: jest.fn(),
    triggerTask: jest.fn(),
  },
}));

import {
  listHandler,
  createHandler,
  updateHandler,
  deleteHandler,
  toggleHandler,
  triggerHandler,
} from '../scheduledTask';

// info 辅助函数：创建请求体
function makeRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('scheduledTaskSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('createHandler', () => {
    // info 创建定时任务
    it('应该创建定时任务', async () => {
      mockTaskStore.createTask.mockResolvedValue(undefined);

      const result = await createHandler(
        makeRequest({
          name: '测试定时任务',
          cron: '0 9 * * *',
          prompt: '每天 9 点执行',
          agentId: 'default',
          channelId: 'dingtalk',
          enabled: true,
        }),
      );

      expect(result.data).toBeDefined();
      const task = result.data as unknown as Record<string, unknown>;
      expect(task.name).toBe('测试定时任务');
      expect(task.cron).toBe('0 9 * * *');
      expect(task.enabled).toBe(true);
    });

    // info 创建禁用状态的任务
    it('应该创建禁用状态的任务', async () => {
      mockTaskStore.createTask.mockResolvedValue(undefined);

      const result = await createHandler(
        makeRequest({
          name: '禁用任务',
          cron: '0 12 * * *',
          prompt: '禁用状态',
          agentId: 'default',
          channelId: 'dingtalk',
          enabled: false,
        }),
      );

      const task = result.data as unknown as Record<string, unknown>;
      expect(task.enabled).toBe(false);
    });
  });

  describe('listHandler', () => {
    // info 查询任务列表
    it('应该查询任务列表', async () => {
      mockTaskStore.getAll.mockResolvedValue([
        { id: '1', name: '任务1', cron: '0 9 * * *', enabled: true },
      ]);

      const result = await listHandler();

      expect(result.data).toBeDefined();
      expect(Array.isArray(result.data)).toBe(true);
    });
  });

  describe('updateHandler', () => {
    // info 更新任务
    it('应该更新任务', async () => {
      mockTaskStore.getById.mockResolvedValue({
        id: 'task-1',
        name: '更新前',
        cron: '0 8 * * *',
        enabled: true,
      });
      mockTaskStore.updateTask.mockResolvedValue(undefined);

      const result = await updateHandler(
        makeRequest({
          id: 'task-1',
          patch: { name: '更新后', cron: '0 10 * * *' },
        }),
      );

      const data = result.data as Record<string, unknown>;
      expect(data.ok).toBe(true);
    });
  });

  describe('toggleHandler', () => {
    // info 切换启用状态
    it('应该切换启用状态', async () => {
      mockTaskStore.getById.mockResolvedValue({
        id: 'task-2',
        name: '切换测试',
        cron: '0 14 * * *',
        enabled: true,
      });
      mockTaskStore.updateTask.mockResolvedValue(undefined);

      const result = await toggleHandler(
        makeRequest({ id: 'task-2', enabled: false }),
      );

      const data = result.data as Record<string, unknown>;
      expect(data.ok).toBe(true);
    });
  });

  describe('triggerHandler', () => {
    // info 触发不存在的任务
    it('触发不存在的任务应该抛出错误', async () => {
      mockTaskStore.getById.mockResolvedValue(null);

      await expect(
        triggerHandler(makeRequest({ id: 'nonexistent' })),
      ).rejects.toThrow('任务不存在');
    });
  });

  describe('deleteHandler', () => {
    // info 删除任务
    it('应该删除任务', async () => {
      mockTaskStore.deleteTask.mockResolvedValue(undefined);

      const result = await deleteHandler(
        makeRequest({ id: 'task-3' }),
      );

      const data = result.data as Record<string, unknown>;
      expect(data.ok).toBe(true);
    });
  });
});
/**
 * schedulerRpc 单测：参数解析、服务调用与错误收敛。
 */

import { createSchedulerRpcHandlers, type SchedulerRpcService } from '../schedulerRpc';

/** 构造 handler 入参 */
function props(body: Record<string, unknown>): {
  requestBody: { body: Record<string, unknown> };
} {
  return { requestBody: { body } };
}

/** 构造假服务 */
function makeService(overrides: Partial<SchedulerRpcService> = {}): SchedulerRpcService {
  return {
    listTasks: async () => [],
    listTargets: async () => [],
    saveTask: async () => ({ id: 'sch.1' }),
    deleteTask: async () => undefined,
    setEnabled: async () => ({ id: 'sch.1' }),
    runNow: async () => ({ ok: true }),
    ...overrides,
  };
}

describe('createSchedulerRpcHandlers', () => {
  it('列表返回任务', async () => {
    const handlers = createSchedulerRpcHandlers(
      makeService({ listTasks: async () => [] }),
    );
    expect(await handlers.schedulerTasksList(props({}))).toEqual({
      success: true,
      tasks: [],
    });
  });

  it('保存解析入参并调用服务', async () => {
    const saveTask = jest.fn(async () => ({ id: 'sch.1' }));
    const handlers = createSchedulerRpcHandlers(makeService({ saveTask }));
    const result = await handlers.schedulerTaskSave(
      props({
        name: '日报',
        times: ['10:00'],
        sites: ['zhihu-hot'],
        pushTarget: null,
      }),
    );
    expect(result).toEqual({ success: true, task: { id: 'sch.1' } });
    expect(saveTask).toHaveBeenCalledWith({
      name: '日报',
      times: ['10:00'],
      sites: ['zhihu-hot'],
      pushTarget: null,
    });
  });

  it('保存异常收敛为失败', async () => {
    const handlers = createSchedulerRpcHandlers(
      makeService({
        saveTask: async () => {
          throw new Error('任务名称不能为空');
        },
      }),
    );
    expect(
      await handlers.schedulerTaskSave(props({ name: '', times: [], sites: [] })),
    ).toEqual({ success: false, error: '任务名称不能为空' });
  });

  it('删除缺少 id 时拒绝', async () => {
    const handlers = createSchedulerRpcHandlers(makeService());
    expect(await handlers.schedulerTaskDelete(props({}))).toEqual({
      success: false,
      error: '缺少任务 id',
    });
  });

  it('启停按布尔值调用服务', async () => {
    const setEnabled = jest.fn(async () => ({ id: 'sch.1' }));
    const handlers = createSchedulerRpcHandlers(makeService({ setEnabled }));
    await handlers.schedulerTaskToggle(props({ id: 'sch.1', enabled: true }));
    expect(setEnabled).toHaveBeenCalledWith('sch.1', true);
  });

  it('立即执行失败返回原因', async () => {
    const handlers = createSchedulerRpcHandlers(
      makeService({ runNow: async () => ({ ok: false, error: '任务正在运行' }) }),
    );
    expect(await handlers.schedulerTaskRunNow(props({ id: 'sch.1' }))).toEqual({
      success: false,
      error: '任务正在运行',
    });
  });

  it('推送目标列表返回 targets', async () => {
    const handlers = createSchedulerRpcHandlers(
      makeService({ listTargets: async () => [] }),
    );
    expect(await handlers.schedulerTargetsList(props({}))).toEqual({
      success: true,
      targets: [],
    });
  });
});

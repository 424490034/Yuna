import type { Aria2MonitorTask } from '../../types/monitor';
import { CompletionShutdownController } from '../controller';

/**
 * 构造监控任务
 * @param gid 任务标识
 * @param status 任务状态
 * @returns 监控任务
 */
const task = (
  gid: string,
  status: Aria2MonitorTask['status'] = 'active',
): Aria2MonitorTask => ({
  gid,
  name: gid,
  status,
  totalLength: 100,
  completedLength: status === 'complete' ? 100 : 50,
  downloadSpeed: 0,
  uploadSpeed: 0,
  connections: 0,
  dir: '',
  errorCode: '0',
  errorMessage: '',
  isBitTorrent: false,
  createdAt: 0,
});

/**
 * 构造控制器测试环境
 * @param initial 初始任务
 * @returns 控制器与依赖桩
 */
const fixture = (initial: Aria2MonitorTask[] = [task('one')]) => {
  let tasks = initial;
  let ready = true;
  const lease = {
    drain: jest.fn(async () => undefined),
    hasIncomingWork: jest.fn(() => false),
    release: jest.fn(),
  };
  const deps = {
    supported: true,
    getTasks: jest.fn(() => tasks),
    isReady: jest.fn(() => ready),
    probe: jest.fn(async () => undefined),
    prepare: jest.fn(() => lease),
    save: jest.fn(async () => undefined),
    requestShutdown: jest.fn(async () => undefined),
    onState: jest.fn(),
    onError: jest.fn(),
  };
  const controller = new CompletionShutdownController(deps);
  return {
    controller,
    deps,
    lease,
    setTasks: (next: Aria2MonitorTask[]) => {
      tasks = next;
      controller.evaluate();
    },
    setReady: (next: boolean) => {
      ready = next;
    },
  };
};

describe('CompletionShutdownController', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('在参与任务全部完成后先保存再请求关机', async () => {
    const f = fixture();
    await f.controller.setEnabled(true);
    expect(f.controller.getState().phase).toBe('waiting');

    f.setTasks([task('one', 'complete')]);
    await jest.advanceTimersByTimeAsync(59_000);
    expect(f.deps.requestShutdown).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1_000);
    expect(f.deps.save).toHaveBeenCalledTimes(1);
    expect(f.deps.requestShutdown).toHaveBeenCalledTimes(1);
    expect(f.deps.save.mock.invocationCallOrder[0]).toBeLessThan(
      f.deps.requestShutdown.mock.invocationCallOrder[0],
    );
    expect(f.controller.getState().phase).toBe('requested');
    f.controller.dispose();
  });

  it('存在活动、暂停或错误任务时不触发关机', async () => {
    const f = fixture();
    await f.controller.setEnabled(true);
    f.setTasks([task('one', 'error'), task('two', 'active')]);
    await jest.advanceTimersByTimeAsync(90_000);
    expect(f.deps.requestShutdown).not.toHaveBeenCalled();
    expect(f.controller.getState().phase).toBe('waiting');
    f.controller.dispose();
  });

  it('历史已完成任务不会自动触发关机', async () => {
    const f = fixture([task('old', 'complete')]);
    await f.controller.setEnabled(true);
    await jest.advanceTimersByTimeAsync(90_000);
    expect(f.deps.requestShutdown).not.toHaveBeenCalled();
    f.controller.dispose();
  });

  it('倒计时期间可以取消且不再关机', async () => {
    const f = fixture();
    await f.controller.setEnabled(true);
    f.setTasks([task('one', 'complete')]);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(f.controller.getState().phase).toBe('countdown');

    await f.controller.setEnabled(false);
    expect(f.controller.getState().phase).toBe('off');
    await jest.advanceTimersByTimeAsync(90_000);
    expect(f.deps.requestShutdown).not.toHaveBeenCalled();
    f.controller.dispose();
  });

  it('新增任务会重置倒计时', async () => {
    const f = fixture();
    await f.controller.setEnabled(true);
    f.setTasks([task('one', 'complete')]);
    await jest.advanceTimersByTimeAsync(50_000);

    f.setTasks([task('one', 'complete'), task('two', 'active')]);
    expect(f.controller.getState().phase).toBe('waiting');
    await jest.advanceTimersByTimeAsync(20_000);
    expect(f.deps.requestShutdown).not.toHaveBeenCalled();
    f.controller.dispose();
  });

  it('移除参与任务时取消计划', async () => {
    const f = fixture();
    await f.controller.setEnabled(true);
    f.setTasks([]);
    await jest.advanceTimersByTimeAsync(90_000);
    expect(f.controller.getState().phase).toBe('off');
    expect(f.deps.requestShutdown).not.toHaveBeenCalled();
    f.controller.dispose();
  });

  it('平台不支持时进入失败态并暴露原因', async () => {
    const f = fixture();
    f.deps.supported = false;
    await f.controller.setEnabled(true);
    const state = f.controller.getState();
    expect(state.phase).toBe('failed');
    expect(state.error).toBe('unavailable');
    expect(state.message).toContain('不支持');
    expect(f.deps.requestShutdown).not.toHaveBeenCalled();
    f.controller.dispose();
  });

  it('系统拒绝关机时保留失败原因且不自动重试', async () => {
    const f = fixture();
    f.deps.requestShutdown.mockRejectedValue(new Error('permission denied'));
    await f.controller.setEnabled(true);
    f.setTasks([task('one', 'complete')]);
    await jest.advanceTimersByTimeAsync(60_000);

    const state = f.controller.getState();
    expect(state.phase).toBe('failed');
    expect(state.message).toBe('permission denied');
    await jest.advanceTimersByTimeAsync(120_000);
    expect(f.deps.requestShutdown).toHaveBeenCalledTimes(1);
    f.controller.dispose();
  });

  it('保存会话失败时不请求关机', async () => {
    const f = fixture();
    f.deps.save.mockRejectedValue(new Error('disk full'));
    await f.controller.setEnabled(true);
    f.setTasks([task('one', 'complete')]);
    await jest.advanceTimersByTimeAsync(60_000);

    expect(f.deps.requestShutdown).not.toHaveBeenCalled();
    expect(f.controller.getState().phase).toBe('failed');
    expect(f.controller.getState().message).toBe('disk full');
    f.controller.dispose();
  });

  it('准备阶段出现新任务时回到等待态', async () => {
    const f = fixture();
    f.lease.drain.mockImplementation(async () => {
      f.setTasks([task('one', 'complete'), task('two', 'active')]);
    });
    await f.controller.setEnabled(true);
    f.setTasks([task('one', 'complete')]);
    await jest.advanceTimersByTimeAsync(60_000);

    expect(f.deps.requestShutdown).not.toHaveBeenCalled();
    expect(f.controller.getState().phase).toBe('waiting');
    f.controller.dispose();
  });
});

// info step-up 重授权单飞协调器测试
import { StepUpSingleFlight } from '../stepUpSingleFlightCore';

describe('StepUpSingleFlight', () => {
  it('同一 key 并发只执行一次任务并共享结果', async () => {
    const coordinator = new StepUpSingleFlight();
    let release!: (value: boolean) => void;
    const gate = new Promise<boolean>((resolve) => {
      release = resolve;
    });
    const task = jest.fn().mockReturnValue(gate);

    const first = coordinator.run('server-1', task);
    const second = coordinator.run('server-1', task);
    expect(coordinator.has('server-1')).toBe(true);

    release(true);
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(task).toHaveBeenCalledTimes(1);
    expect(coordinator.has('server-1')).toBe(false);
  });

  it('任务结束后可再次触发', async () => {
    const coordinator = new StepUpSingleFlight();
    const task = jest.fn().mockResolvedValue(false);
    await coordinator.run('server-2', task);
    await coordinator.run('server-2', task);
    expect(task).toHaveBeenCalledTimes(2);
  });
});

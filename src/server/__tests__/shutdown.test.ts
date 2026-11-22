/**
 * @jest-environment node
 */
import {
  createShutdownOrchestrator,
  isShuttingDown,
  resetShutdownState,
} from '../lifecycle';

beforeEach(() => {
  resetShutdownState();
});

describe('优雅关闭编排', () => {
  it('按声明顺序执行清理并退出', async () => {
    const order: string[] = [];
    const exit = jest.fn();
    const orchestrator = createShutdownOrchestrator({
      exit,
      steps: [
        {
          name: 'stop-timers',
          run: () => {
            order.push('stop-timers');
          },
        },
        {
          name: 'dispose-media',
          run: async () => {
            order.push('dispose-media');
          },
        },
        {
          name: 'capture-history',
          run: async () => {
            order.push('capture-history');
          },
        },
      ],
    });

    await orchestrator.shutdown('SIGTERM');

    expect(order).toEqual([
      'stop-timers',
      'dispose-media',
      'capture-history',
    ]);
    expect(isShuttingDown()).toBe(true);
    expect(orchestrator.isShuttingDown()).toBe(true);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('重复信号只执行一次清理', async () => {
    const run = jest.fn();
    const exit = jest.fn();
    const orchestrator = createShutdownOrchestrator({
      exit,
      steps: [{ name: 'cleanup', run }],
    });

    await orchestrator.shutdown('SIGINT');
    await orchestrator.shutdown('SIGTERM');
    await orchestrator.shutdown('SIGINT');

    expect(run).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('单个步骤异常后继续执行其余清理', async () => {
    const order: string[] = [];
    const exit = jest.fn();
    const orchestrator = createShutdownOrchestrator({
      exit,
      steps: [
        {
          name: 'stop-nat',
          run: () => {
            order.push('stop-nat');
            throw new Error('nat close failed');
          },
        },
        {
          name: 'dispose-plugins',
          run: () => {
            order.push('dispose-plugins');
          },
        },
        {
          name: 'close-http-server',
          run: async () => {
            order.push('close-http-server');
          },
        },
      ],
    });

    await orchestrator.shutdown('SIGTERM');

    expect(order).toEqual([
      'stop-nat',
      'dispose-plugins',
      'close-http-server',
    ]);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('清理超过超时时间后强制退出', async () => {
    const exit = jest.fn();
    const orchestrator = createShutdownOrchestrator({
      exit,
      timeoutMs: 10,
      steps: [
        {
          name: 'stuck',
          run: () => new Promise<void>(() => undefined),
        },
      ],
    });

    void orchestrator.shutdown('SIGTERM');
    await new Promise<void>((resolve) => setTimeout(resolve, 30));

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('超时先终止悬挂子进程再退出', async () => {
    const order: string[] = [];
    const exit = jest.fn(() => {
      order.push('exit');
    });
    const orchestrator = createShutdownOrchestrator({
      exit,
      timeoutMs: 10,
      onForceExit: () => {
        order.push('force-exit');
      },
      steps: [
        {
          name: 'stuck',
          run: () => new Promise<void>(() => undefined),
        },
      ],
    });

    void orchestrator.shutdown('SIGINT');
    await new Promise<void>((resolve) => setTimeout(resolve, 30));

    expect(order).toEqual(['force-exit', 'exit']);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('关闭进行中收到重复信号不重复清理', async () => {
    const run = jest.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 20)),
    );
    const exit = jest.fn();
    const orchestrator = createShutdownOrchestrator({
      exit,
      steps: [{ name: 'cleanup', run }],
    });

    const first = orchestrator.shutdown('SIGTERM');
    const second = orchestrator.shutdown('SIGINT');
    const third = orchestrator.shutdown('SIGTERM');
    await Promise.all([first, second, third]);

    expect(run).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });
});

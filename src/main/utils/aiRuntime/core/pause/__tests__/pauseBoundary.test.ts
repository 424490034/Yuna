/**
 * 暂停边界驻留与排队语义单测
 *
 * 覆盖：模型调用前驻留、工具启动前驻留、工具集包装不占用调度槽位、
 * 暂停期 steer 保持排队与恢复后按序投递。
 */
import { agentPauseGate } from '../agentPauseGate';
import {
  waitBeforeModelCall,
  waitBeforeToolStart,
  wrapToolSetWithPauseBoundary,
} from '../pauseBoundary';
import {
  orderSteerDeliveries,
  selectPendingSteerDeliveries,
  shouldDeferSteerDelivery,
} from '../pauseQueueSemantics';

/** 每个用例结束后释放暂停门，避免跨用例泄漏 */
afterEach(() => {
  agentPauseGate.resume();
});

describe('暂停边界 · 驻留等待', () => {
  it('未暂停时模型调用边界零等待返回', async () => {
    await expect(waitBeforeModelCall({ threadId: 't1' })).resolves.toBeUndefined();
    expect(agentPauseGate.activeHolds).toBe(0);
  });

  it('暂停中模型调用边界驻留至恢复', async () => {
    agentPauseGate.pause();
    let released = false;
    const pending = waitBeforeModelCall({ threadId: 't1' }).then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(released).toBe(false);
    expect(agentPauseGate.activeHolds).toBe(1);
    agentPauseGate.resume();
    await pending;
    expect(released).toBe(true);
  });

  it('暂停中工具启动边界驻留至恢复', async () => {
    agentPauseGate.pause();
    let released = false;
    const pending = waitBeforeToolStart({ threadId: 't1' }).then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(released).toBe(false);
    agentPauseGate.resume();
    await pending;
    expect(released).toBe(true);
  });

  it('单运行 abort 解除工具边界驻留且全局门保持暂停', async () => {
    const controller = new AbortController();
    agentPauseGate.pause();
    let released = false;
    const pending = waitBeforeToolStart({ threadId: 't1', signal: controller.signal }).then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await pending;
    expect(released).toBe(true);
    expect(agentPauseGate.paused).toBe(true);
  });
});

describe('暂停边界 · 工具集包装', () => {
  it('暂停期间工具 execute 不启动', async () => {
    agentPauseGate.pause();
    const executed: string[] = [];
    const tools = wrapToolSetWithPauseBoundary(
      {
        read_file: {
          execute: async () => {
            executed.push('read_file');
            return 'ok';
          },
        },
      },
      { threadId: 't1' },
    );
    const pending = (tools.read_file as { execute: () => Promise<unknown> }).execute();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(executed).toEqual([]);
    agentPauseGate.resume();
    await pending;
    expect(executed).toEqual(['read_file']);
  });

  it('未暂停时工具 execute 立即执行', async () => {
    const executed: string[] = [];
    const tools = wrapToolSetWithPauseBoundary(
      {
        write_file: {
          execute: async () => {
            executed.push('write_file');
            return 'done';
          },
        },
      },
      { threadId: 't1' },
    );
    await (tools.write_file as { execute: () => Promise<unknown> }).execute();
    expect(executed).toEqual(['write_file']);
  });

  it('无 execute 的工具条目原样保留', () => {
    const descriptor = { description: 'no execute' };
    const tools = wrapToolSetWithPauseBoundary({ some_tool: descriptor }, { threadId: 't1' });
    expect(tools.some_tool).toBe(descriptor);
  });

  it('包装不修改原工具集对象', () => {
    const original = {
      read_file: { execute: async () => 'ok' },
    };
    const tools = wrapToolSetWithPauseBoundary(original, { threadId: 't1' });
    expect(tools.read_file).not.toBe(original.read_file);
    expect(original.read_file.execute).toBeInstanceOf(Function);
  });
});

describe('暂停期排队语义', () => {
  it('暂停中暂缓投递 steer', () => {
    expect(shouldDeferSteerDelivery(true)).toBe(true);
    expect(shouldDeferSteerDelivery(false)).toBe(false);
  });

  it('恢复后按入队序号投递', () => {
    const ordered = orderSteerDeliveries([
      { sequence: 3, text: 'c' },
      { sequence: 1, text: 'a' },
      { sequence: 2, text: 'b' },
    ]);
    expect(ordered.map((item) => item.text)).toEqual(['a', 'b', 'c']);
  });

  it('跳过暂停期已消费的条目', () => {
    const pending = selectPendingSteerDeliveries(
      [
        { sequence: 1, text: 'a' },
        { sequence: 2, text: 'b' },
      ],
      new Set([1]),
    );
    expect(pending.map((item) => item.text)).toEqual(['b']);
  });
});

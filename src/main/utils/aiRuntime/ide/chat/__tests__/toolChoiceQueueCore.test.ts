// info toolChoiceQueueCore 单测：指令队列推进、生命周期与待执行预览

import { onceGen, ToolChoiceQueue } from '../toolChoiceQueueCore';
import {
  isSoftToolRequirement,
  satisfiesSoftToolRequirement,
  type SoftToolRequirement,
} from '../softToolRequirementCore';

describe('ToolChoiceQueue · 推进与解析', () => {
  it('pushOnce 产出一次并 resolve 记录标签', () => {
    const queue = new ToolChoiceQueue();
    queue.pushOnce('required', { label: 'a' });
    expect(queue.nextToolChoice()).toBe('required');
    expect(queue.hasInFlight).toBe(true);
    queue.resolve();
    expect(queue.hasInFlight).toBe(false);
    expect(queue.consumeLastServedLabel()).toBe('a');
    expect(queue.nextToolChoice()).toBeUndefined();
  });

  it('pushSequence 按序产出全部值', () => {
    const queue = new ToolChoiceQueue();
    queue.pushSequence(['auto', 'required', { type: 'tool', toolName: 'yield' }]);
    expect(queue.nextToolChoice()).toBe('auto');
    queue.resolve();
    expect(queue.nextToolChoice()).toBe('required');
    queue.resolve();
    expect(queue.nextToolChoice()).toEqual({ type: 'tool', toolName: 'yield' });
  });

  it('now 插入队首优先产出', () => {
    const queue = new ToolChoiceQueue();
    queue.pushOnce('auto', { label: 'tail' });
    queue.pushOnce('none', { label: 'head', now: true });
    expect(queue.inspect()).toEqual(['head', 'tail']);
    expect(queue.nextToolChoice()).toBe('none');
  });
});

describe('ToolChoiceQueue · 生命周期', () => {
  it('onInvoked 未实际调用时 resolve 退化为 not_invoked 拒绝', () => {
    const queue = new ToolChoiceQueue();
    const events: string[] = [];
    queue.pushOnce({ type: 'tool', toolName: 'yield' }, {
      label: 'inj',
      onInvoked: () => 'ok',
      onRejected: (info) => {
        events.push(info.reason);
        return undefined;
      },
    });
    queue.nextToolChoice();
    queue.resolve();
    expect(events).toEqual(['not_invoked']);
  });

  it('peekInFlightInvoker 标记已调用后 resolve 成功', () => {
    const queue = new ToolChoiceQueue();
    const invoked: unknown[] = [];
    queue.pushOnce({ type: 'tool', toolName: 'yield' }, {
      onInvoked: (input) => {
        invoked.push(input);
        return 'done';
      },
    });
    queue.nextToolChoice();
    const invoker = queue.peekInFlightInvoker();
    expect(invoker).toBeDefined();
    invoker?.({ ok: 1 });
    queue.resolve();
    expect(invoked).toEqual([{ ok: 1 }]);
    expect(queue.hasInFlight).toBe(false);
  });

  it('reject requeue 把丢失值重排到队首', () => {
    const queue = new ToolChoiceQueue();
    queue.pushOnce('required', {
      label: 'replay',
      onRejected: () => 'requeue',
    });
    expect(queue.nextToolChoice()).toBe('required');
    queue.reject('aborted');
    // info 重排值在队首，原一次性指令仍占位但已耗尽，下次推进时被弹出
    expect(queue.inspect()).toEqual(['replay-requeued', 'replay']);
    expect(queue.nextToolChoice()).toBe('required');
    queue.resolve();
    expect(queue.nextToolChoice()).toBeUndefined();
  });

  it('reject drop_sequence 丢弃整段序列', () => {
    const queue = new ToolChoiceQueue();
    queue.pushSequence(['auto', 'required'], {
      label: 'seq',
      onRejected: () => 'drop_sequence',
    });
    expect(queue.nextToolChoice()).toBe('auto');
    queue.reject('error');
    expect(queue.inspect()).toEqual([]);
    expect(queue.nextToolChoice()).toBeUndefined();
  });

  it('removeByLabel 命中在途时拒绝并移除', () => {
    const queue = new ToolChoiceQueue();
    const events: string[] = [];
    queue.pushOnce('required', {
      label: 'gone',
      onRejected: (info) => {
        events.push(info.reason);
        return undefined;
      },
    });
    queue.nextToolChoice();
    queue.removeByLabel('gone');
    expect(events).toEqual(['removed']);
    expect(queue.hasInFlight).toBe(false);
    expect(queue.inspect()).toEqual([]);
  });

  it('clear 拒绝在途并清空全部', () => {
    const queue = new ToolChoiceQueue();
    const events: string[] = [];
    queue.pushOnce('required', {
      onRejected: (info) => {
        events.push(info.reason);
        return undefined;
      },
    });
    queue.nextToolChoice();
    queue.clear();
    expect(events).toEqual(['cleared']);
    expect(queue.hasInFlight).toBe(false);
    expect(queue.inspect()).toEqual([]);
  });
});

describe('ToolChoiceQueue · 待执行预览', () => {
  it('登记/覆盖/移除与队首读取', () => {
    const queue = new ToolChoiceQueue();
    queue.registerPendingInvoker('p1', 'ast_edit', () => 1);
    queue.registerPendingInvoker('p2', 'todo', () => 2);
    expect(queue.hasPendingInvoker).toBe(true);
    expect(queue.peekPendingHead()).toEqual({ id: 'p2', sourceToolName: 'todo' });
    expect(queue.peekPendingInvoker()?.('x')).toBe(2);
    queue.removePendingInvoker('p2');
    expect(queue.peekPendingHead()).toEqual({ id: 'p1', sourceToolName: 'ast_edit' });
    queue.clearPendingInvokers();
    expect(queue.hasPendingInvoker).toBe(false);
  });

  it('同 id 重复登记只保留最新处理器', () => {
    const queue = new ToolChoiceQueue();
    queue.registerPendingInvoker('p1', 'edit', () => 'old');
    queue.registerPendingInvoker('p1', 'edit', () => 'new');
    expect(queue.peekPendingInvoker()?.({})).toBe('new');
  });
});

describe('softToolRequirementCore', () => {
  it('isSoftToolRequirement 区分软需求与硬选择', () => {
    const requirement: SoftToolRequirement = {
      soft: true,
      id: 'r1',
      toolName: 'resolve',
      reminder: [],
    };
    expect(isSoftToolRequirement(requirement)).toBe(true);
    expect(isSoftToolRequirement('required')).toBe(false);
    expect(isSoftToolRequirement({ type: 'tool', toolName: 'yield' })).toBe(false);
    expect(isSoftToolRequirement(undefined)).toBe(false);
  });

  it('satisfiesSoftToolRequirement 默认按工具名判定', () => {
    const requirement: SoftToolRequirement = {
      soft: true,
      id: 'r1',
      toolName: 'yield',
      reminder: [],
    };
    expect(satisfiesSoftToolRequirement(requirement, [])).toBe(false);
    expect(satisfiesSoftToolRequirement(requirement, [{ name: 'read' }])).toBe(false);
    expect(satisfiesSoftToolRequirement(requirement, [{ name: 'yield' }])).toBe(true);
    expect(
      satisfiesSoftToolRequirement(requirement, [{ name: 'yield' }, { name: 'read' }]),
    ).toBe(false);
  });

  it('satisfiesSoftToolRequirement 尊重自定义 satisfies', () => {
    const requirement: SoftToolRequirement = {
      soft: true,
      id: 'r1',
      toolName: 'bash',
      satisfies: (call) => call.arguments?.command === 'resolve x',
      reminder: [],
    };
    expect(
      satisfiesSoftToolRequirement(requirement, [
        { name: 'bash', arguments: { command: 'resolve x' } },
      ]),
    ).toBe(true);
    expect(
      satisfiesSoftToolRequirement(requirement, [
        { name: 'bash', arguments: { command: 'ls' } },
      ]),
    ).toBe(false);
  });
});

describe('onceGen', () => {
  it('只产出一个值', () => {
    expect([...onceGen('none')]).toEqual(['none']);
  });
});

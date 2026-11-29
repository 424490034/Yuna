// info Intake 摄入扇出单测：幂等三分支、过滤落库、扇出与 Eval 并行、恢复三条件

import { receiveTrigger } from './intakeCore';
import type { IntakeDeps, IntakeTrigger, SubscribedTicket } from './intakeCore';

/** 内存版依赖装配（仅测试用） */
function makeDeps(tickets: SubscribedTicket[] = []) {
  const stored = new Map<string, IntakeTrigger>();
  const dispositions: Array<{ id: string; fanout: string[]; context?: string[]; filtered?: string }> = [];
  const inputs: Array<{ ticketId: string; triggerId: string; context: boolean }> = [];
  const queuedForEval: string[] = [];
  const woken: string[] = [];

  const deps: IntakeDeps = {
    hasTrigger: (id) => stored.has(id),
    saveTrigger: (t) => {
      stored.set(t.id, t);
    },
    saveDisposition: (id, d) => {
      dispositions.push({ id, ...d });
    },
    listSubscribed: (threadKey) => tickets.filter((t) => t.threadKey === threadKey),
    addInput: (ticketId, triggerId, context) => {
      inputs.push({ ticketId, triggerId, context });
    },
    queueForEval: (triggerId) => {
      queuedForEval.push(triggerId);
    },
    wake: (ticketId) => {
      woken.push(ticketId);
    },
  };

  return { deps, stored, dispositions, inputs, queuedForEval, woken };
}

/** 组装一条 Trigger */
function makeTrigger(overrides: Partial<IntakeTrigger> = {}): IntakeTrigger {
  return {
    id: 'trg-1',
    threadKey: 'github:pr:acme/web:238',
    human: true,
    listened: true,
    at: '2026-11-29T10:12:00Z',
    ...overrides,
  };
}

/** 组装一张订阅工单 */
function makeTicket(overrides: Partial<SubscribedTicket> = {}): SubscribedTicket {
  return {
    id: 'T-1041',
    threadKey: 'github:pr:acme/web:238',
    open: true,
    contextOnly: false,
    endedByHuman: false,
    ...overrides,
  };
}

describe('intakeCore 幂等', () => {
  it('已存在返回 duplicate 且不重复落库', () => {
    const { deps, stored } = makeDeps();
    deps.saveTrigger(makeTrigger());
    const r = receiveTrigger(deps, makeTrigger());
    expect(r.result).toBe('duplicate');
    expect(stored.size).toBe(1);
  });
});

describe('intakeCore 过滤', () => {
  it('未监听返回 filtered，仍落库并记原因码', () => {
    const { deps, stored, dispositions, inputs, queuedForEval } = makeDeps([makeTicket()]);
    const r = receiveTrigger(deps, makeTrigger({ listened: false, filterCode: 'senderNotMember' }));
    expect(r.result).toBe('filtered');
    expect(stored.size).toBe(1);
    expect(dispositions[0]).toMatchObject({ filtered: 'senderNotMember', fanout: [] });
    // info 过滤在扇出之前：不投递、不入队
    expect(inputs).toHaveLength(0);
    expect(queuedForEval).toHaveLength(0);
  });
});

describe('intakeCore 扇出', () => {
  it('扇出给订阅的活跃工单并唤醒', () => {
    const { deps, dispositions, inputs, woken } = makeDeps([makeTicket()]);
    const r = receiveTrigger(deps, makeTrigger());
    expect(r.result).toBe('stored');
    expect(inputs).toEqual([{ ticketId: 'T-1041', triggerId: 'trg-1', context: false }]);
    expect(woken).toContain('T-1041');
    expect(dispositions[0]).toMatchObject({ fanout: ['T-1041'] });
  });

  it('context-only 订阅也投递但不授予恢复', () => {
    const { deps, dispositions, inputs } = makeDeps([makeTicket({ contextOnly: true })]);
    receiveTrigger(deps, makeTrigger({ human: true }));
    expect(inputs[0]?.context).toBe(true);
    expect(dispositions[0]?.context).toEqual(['T-1041']);
  });

  it('context-only Thread 不唤醒已结束工单', () => {
    const { deps, inputs } = makeDeps([makeTicket({ open: false, contextOnly: true })]);
    receiveTrigger(deps, makeTrigger({ human: true }));
    // info 已结束 + context-only：不投递
    expect(inputs).toHaveLength(0);
  });
});

describe('intakeCore 恢复三条件', () => {
  it('人发的消息可唤醒未被 stop 的已结束工单', () => {
    const { deps, inputs } = makeDeps([makeTicket({ open: false, endedByHuman: false })]);
    receiveTrigger(deps, makeTrigger({ human: true }));
    expect(inputs).toHaveLength(1);
  });

  it('机器人消息不唤醒已结束工单', () => {
    const { deps, inputs } = makeDeps([makeTicket({ open: false })]);
    receiveTrigger(deps, makeTrigger({ human: false }));
    expect(inputs).toHaveLength(0);
  });

  it('被人 stop 的工单不唤醒', () => {
    const { deps, inputs } = makeDeps([makeTicket({ open: false, endedByHuman: true })]);
    receiveTrigger(deps, makeTrigger({ human: true }));
    expect(inputs).toHaveLength(0);
  });
});

describe('intakeCore 扇出与 Eval 并行', () => {
  it('无工单拥有时即使扇出也入队 Eval', () => {
    const { deps, queuedForEval } = makeDeps([makeTicket({ contextOnly: true })]);
    receiveTrigger(deps, makeTrigger({ human: true }));
    // info context-only 不算拥有，故需入队
    expect(queuedForEval).toEqual(['trg-1']);
  });

  it('有工单拥有时不再入队 Eval', () => {
    const { deps, queuedForEval } = makeDeps([makeTicket({ open: true, contextOnly: false })]);
    receiveTrigger(deps, makeTrigger({ human: true }));
    expect(queuedForEval).toHaveLength(0);
  });

  it('非人的 Trigger 无人拥有，始终入队 Eval', () => {
    const { deps, queuedForEval } = makeDeps([makeTicket({ open: true })]);
    receiveTrigger(deps, makeTrigger({ human: false }));
    expect(queuedForEval).toEqual(['trg-1']);
  });

  it('无任何订阅时入队 Eval', () => {
    const { deps, queuedForEval, inputs } = makeDeps([]);
    receiveTrigger(deps, makeTrigger());
    expect(inputs).toHaveLength(0);
    expect(queuedForEval).toEqual(['trg-1']);
  });
});

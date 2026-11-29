// info Intake 装配单测：订阅表驱动扇出、机器人消息也扇出、contextOnly 映射、已结束工单按三条件判定

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry } from './subscriptionRegistry';
import { createIntakeDeps, type TicketStateSnapshot } from './intakeWiring';
import { receiveTrigger, type IntakeTrigger } from './intakeCore';

/** 组装 Trigger */
const makeTrigger = (overrides: Partial<IntakeTrigger> = {}): IntakeTrigger => ({
	id: 'trg-1',
	threadKey: 'github:pr:acme/web:238',
	human: true,
	listened: true,
	at: '2026-11-29T10:12:00Z',
	...overrides,
});

describe('Intake 真实装配', () => {
	/** 独立状态目录与库 */
	let stateDir: string;
	/** 领域库 */
	let store: SuperAgentStore;

	beforeEach(() => {
		stateDir = mkdtempSync(join(tmpdir(), 'sa-wiring-'));
		store = openSuperAgentStore(stateDir);
	});

	afterEach(() => {
		store.close();
		rmSync(stateDir, { recursive: true, force: true });
	});

	/** 构造装配依赖并收集副作用 */
	const build = (tickets: TicketStateSnapshot[]) => {
		const registry = openSubscriptionRegistry(store);
		const inputs: Array<{ ticketId: string; triggerId: string; context: boolean }> = [];
		const queued: string[] = [];
		const woken: string[] = [];
		const dispositions: Array<{ id: string; fanout: string[]; context?: string[]; filtered?: string }> = [];
		const triggerIds = new Set<string>();

		const stateOf = new Map(tickets.map((t) => [t.id, t]));
		const deps = createIntakeDeps({
			registry,
			readTicketState: (id) => stateOf.get(id),
			hasTrigger: (id) => triggerIds.has(id),
			saveTrigger: (t) => {
				triggerIds.add(t.id);
			},
			saveDisposition: (id, d) => {
				dispositions.push({ id, ...d });
			},
			addInput: (ticketId, triggerId, context) => {
				inputs.push({ ticketId, triggerId, context });
			},
			queueForEval: (id) => {
				queued.push(id);
			},
			wake: (id) => {
				woken.push(id);
			},
		});
		return { registry, deps, inputs, queued, woken, dispositions };
	};

	it('同一 Thread 两次事件都扇出给同一工单', () => {
		const { registry, deps, inputs } = build([{ id: 'T-1', open: true, endedByHuman: false }]);
		registry.follow({ threadKey: 'github:pr:acme/web:238', ticketId: 'T-1', own: true, at: 1 });

		receiveTrigger(deps, makeTrigger({ id: 'trg-1' }));
		receiveTrigger(deps, makeTrigger({ id: 'trg-2', at: '2026-11-29T10:20:00Z' }));

		expect(inputs.map((i) => i.triggerId)).toEqual(['trg-1', 'trg-2']);
		expect(inputs.every((i) => i.ticketId === 'T-1')).toBe(true);
	});

	it('机器人消息同样扇出给订阅工单（不检查发送者）', () => {
		const { registry, deps, inputs } = build([{ id: 'T-1', open: true, endedByHuman: false }]);
		registry.follow({ threadKey: 'github:pr:acme/web:238', ticketId: 'T-1', own: true, at: 1 });

		const r = receiveTrigger(deps, makeTrigger({ human: false }));
		expect(r.fanout).toEqual(['T-1']);
		expect(inputs).toHaveLength(1);
	});

	it('context 订阅映射为 contextOnly 投递', () => {
		const { registry, deps, inputs, dispositions } = build([
			{ id: 'T-1', open: true, endedByHuman: false },
		]);
		registry.follow({ threadKey: 'github:pr:acme/web:238', ticketId: 'T-1', context: true, at: 1 });

		receiveTrigger(deps, makeTrigger());
		expect(inputs[0].context).toBe(true);
		expect(dispositions[0].context).toEqual(['T-1']);
	});

	it('已结束且被人 stop 的工单不被扇出', () => {
		const { registry, deps, inputs } = build([{ id: 'T-1', open: false, endedByHuman: true }]);
		registry.follow({ threadKey: 'github:pr:acme/web:238', ticketId: 'T-1', own: true, at: 1 });

		receiveTrigger(deps, makeTrigger({ human: true }));
		expect(inputs).toHaveLength(0);
	});

	it('无订阅时扇出为空且入队 Eval', () => {
		const { deps, inputs, queued } = build([]);
		const r = receiveTrigger(deps, makeTrigger());
		expect(r.fanout).toEqual([]);
		expect(inputs).toHaveLength(0);
		expect(queued).toEqual(['trg-1']);
	});

	it('有活跃非 context 订阅时不入队 Eval（被拥有）', () => {
		const { registry, deps, queued } = build([{ id: 'T-1', open: true, endedByHuman: false }]);
		registry.follow({ threadKey: 'github:pr:acme/web:238', ticketId: 'T-1', own: true, at: 1 });

		receiveTrigger(deps, makeTrigger({ human: true }));
		expect(queued).toEqual([]);
	});

	it('已结束但可恢复的工单仍被扇出（人多发未 stop）', () => {
		const { registry, deps, inputs } = build([{ id: 'T-1', open: false, endedByHuman: false }]);
		registry.follow({ threadKey: 'github:pr:acme/web:238', ticketId: 'T-1', own: true, at: 1 });

		receiveTrigger(deps, makeTrigger({ human: true }));
		expect(inputs).toHaveLength(1);
	});

	it('订阅指向不存在的工单时不投递（不按已结束可恢复处理）', () => {
		// info 工单仓储里没有 T-ghost：脏订阅不得触发投递与唤醒
		const { registry, deps, inputs, woken } = build([]);
		registry.follow({ threadKey: 'github:pr:acme/web:238', ticketId: 'T-ghost', own: true, at: 1 });

		const result = receiveTrigger(deps, makeTrigger({ human: true }));
		expect(result.fanout).toEqual([]);
		expect(inputs).toHaveLength(0);
		expect(woken).toHaveLength(0);
	});
});

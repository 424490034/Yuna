// info 订阅语义单测：三类变更操作、交回限一次、拥有者判定、扇出不授权

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry } from './subscriptionRegistry';
import {
	SubscriptionRefusal,
	createHandbackLedger,
	dropSubscriptions,
	followForContext,
	followupOwners,
	handback,
	markUnrelated,
} from './subscriptionCore';

describe('订阅语义', () => {
	/** 每个用例独立状态目录与库 */
	let stateDir: string;
	/** 当前库句柄 */
	let store: SuperAgentStore;

	beforeEach(() => {
		stateDir = mkdtempSync(join(tmpdir(), 'sa-subcore-'));
		store = openSuperAgentStore(stateDir);
	});

	afterEach(() => {
		store.close();
		rmSync(stateDir, { recursive: true, force: true });
	});

	it('人可解绑整 Thread 上的全部订阅', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, at: 1 });
		registry.follow({ threadKey: 'th-1', ticketId: 'T-2', context: true, at: 2 });

		const removed = dropSubscriptions(registry, 'th-1');
		expect(removed).toEqual(['T-1', 'T-2']);
		expect(registry.subscribersOf('th-1')).toEqual([]);
	});

	it('Executor 不能解绑自有 Thread（sourceThread）', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-own', ticketId: 'T-1', own: true, at: 1 });

		expect(() => markUnrelated(registry, 'T-1', 'th-own')).toThrow(SubscriptionRefusal);
		try {
			markUnrelated(registry, 'T-1', 'th-own');
		} catch (err) {
			expect((err as SubscriptionRefusal).code).toBe('sourceThread');
		}
		// info 拒绝后订阅仍在
		expect(registry.followsOf('T-1')).toHaveLength(1);
	});

	it('Executor 可解绑自己的无关 Thread，未订阅时拒绝', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-own', ticketId: 'T-1', own: true, at: 1 });
		registry.follow({ threadKey: 'th-other', ticketId: 'T-1', context: true, at: 2 });

		expect(markUnrelated(registry, 'T-1', 'th-other')).toBe(true);
		expect(registry.followsOf('T-1').map((s) => s.threadKey)).toEqual(['th-own']);

		try {
			markUnrelated(registry, 'T-1', 'th-unknown');
			throw new Error('应当拒绝');
		} catch (err) {
			expect((err as SubscriptionRefusal).code).toBe('notFollowing');
		}
	});

	it('followForContext 建立仅上下文订阅且不改变已有自有订阅', () => {
		const registry = openSubscriptionRegistry(store);
		followForContext(registry, 'T-1', 'th-ctx', 10);
		const [sub] = registry.followsOf('T-1');
		expect(sub.context).toBe(true);
		expect(sub.own).toBe(false);

		// info 已有自有 Thread 时 followForContext 不降级
		registry.follow({ threadKey: 'th-own', ticketId: 'T-1', own: true, at: 11 });
		followForContext(registry, 'T-1', 'th-own', 12);
		const own = registry.followsOf('T-1').find((s) => s.threadKey === 'th-own');
		expect(own?.own).toBe(true);
		expect(own?.context).toBe(false);
	});

	it('followupOwners：仅人发 + 非 context + 可投递 才拥有', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, at: 1 });
		registry.follow({ threadKey: 'th-1', ticketId: 'T-2', context: true, at: 2 });
		registry.follow({ threadKey: 'th-1', ticketId: 'T-3', own: true, at: 3 });

		const subscribers = registry.subscribersOf('th-1');
		// info 人发：T-1、T-3 拥有（T-2 仅上下文不算）
		expect(followupOwners(true, subscribers, () => true)).toEqual(['T-1', 'T-3']);
		// info 机器人发：无人拥有
		expect(followupOwners(false, subscribers, () => true)).toEqual([]);
		// info 工单不可投递时不算拥有者
		expect(
			followupOwners(true, subscribers, (ticketId) => ticketId === 'T-1'),
		).toEqual(['T-1']);
	});

	it('交回限一次：二次交回被拒（handedBack）且订阅保留', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, at: 1 });
		const ledger = createHandbackLedger();

		const first = handback(ledger, {
			ticketId: 'T-1',
			triggerId: 'trg-1',
			reason: 'beyond_scope',
			owners: ['T-1'],
			at: 5,
		});
		expect(first.accepted).toBe(true);
		expect(first.allOwnersHandedBack).toBe(true);

		try {
			handback(ledger, { ticketId: 'T-1', triggerId: 'trg-1', reason: 'again', owners: ['T-1'] });
			throw new Error('应当拒绝重复交回');
		} catch (err) {
			expect((err as SubscriptionRefusal).code).toBe('handedBack');
		}
		// info 交回不解除订阅
		expect(registry.followsOf('T-1')).toHaveLength(1);
	});

	it('多拥有者需全部交回才 allOwnersHandedBack', () => {
		const ledger = createHandbackLedger();
		const owners = ['T-1', 'T-2'];

		const first = handback(ledger, { ticketId: 'T-1', triggerId: 'trg-9', reason: 'a', owners });
		expect(first.allOwnersHandedBack).toBe(false);

		const second = handback(ledger, { ticketId: 'T-2', triggerId: 'trg-9', reason: 'b', owners });
		expect(second.allOwnersHandedBack).toBe(true);
		expect(ledger.listByTrigger('trg-9')).toHaveLength(2);
	});

	it('落库台账重启后仍能拒绝重复交回', () => {
		const first = createHandbackLedger(store);
		const result = handback(first, {
			ticketId: 'T-1',
			triggerId: 'trg-persist',
			reason: 'beyond',
			owners: ['T-1'],
			at: 5,
		});
		expect(result.accepted).toBe(true);

		// info 重建台账（等价重启）后仍记录在案
		const reopened = createHandbackLedger(store);
		expect(reopened.has('T-1', 'trg-persist')).toBe(true);
		expect(() => handback(reopened, {
			ticketId: 'T-1',
			triggerId: 'trg-persist',
			reason: 'again',
			owners: ['T-1'],
		})).toThrow(SubscriptionRefusal);
	});

	it('扇出不授予权限：机器人消息扇出给订阅工单但拥有者为空', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, at: 1 });

		// info 扇出只看订阅，不看发送者
		const subscribers = registry.subscribersOf('th-1');
		expect(subscribers.map((s) => s.ticketId)).toContain('T-1');
		// info 但机器人消息无人「拥有」，须进 Eval，且不给工单任何授权
		expect(followupOwners(false, subscribers, () => true)).toEqual([]);
	});
});

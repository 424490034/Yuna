// info 订阅注册表单测：多对多增删查、重启重建、node_id 默认值

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry } from './subscriptionRegistry';

describe('订阅注册表', () => {
	/** 每个用例独立状态目录与库 */
	let stateDir: string;
	/** 当前库句柄 */
	let store: SuperAgentStore;

	beforeEach(() => {
		stateDir = mkdtempSync(join(tmpdir(), 'sa-sub-'));
		store = openSuperAgentStore(stateDir);
	});

	afterEach(() => {
		store.close();
		rmSync(stateDir, { recursive: true, force: true });
	});

	it('多对多：一个 Thread 多工单、一个工单多 Thread', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, at: 1 });
		registry.follow({ threadKey: 'th-1', ticketId: 'T-2', context: true, at: 2 });
		registry.follow({ threadKey: 'th-2', ticketId: 'T-1', context: true, at: 3 });

		expect(registry.subscribersOf('th-1').map((s) => s.ticketId)).toEqual(['T-1', 'T-2']);
		expect(registry.followsOf('T-1').map((s) => s.threadKey)).toEqual(['th-1', 'th-2']);
		expect(registry.all()).toHaveLength(3);
	});

	it('own 与 context 标记可读回', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, at: 1 });
		registry.follow({ threadKey: 'th-1', ticketId: 'T-2', context: true, at: 2 });

		const [ownSub, contextSub] = registry.subscribersOf('th-1');
		expect(ownSub.own).toBe(true);
		expect(ownSub.context).toBe(false);
		expect(contextSub.own).toBe(false);
		expect(contextSub.context).toBe(true);
	});

	it('重启后可从 Store 完整重建', () => {
		const first = openSubscriptionRegistry(store);
		first.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, at: 1 });
		first.follow({ threadKey: 'th-1', ticketId: 'T-2', context: true, at: 2 });

		// info 模拟重启：新注册表实例从同一 Store 重建
		const rebuilt = openSubscriptionRegistry(store);
		expect(rebuilt.subscribersOf('th-1').map((s) => s.ticketId)).toEqual(['T-1', 'T-2']);
		expect(rebuilt.followsOf('T-2')[0].context).toBe(true);
	});

	it('重复 follow 同一对 (thread, ticket) 覆盖而非重复插入', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, at: 1 });
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', own: true, context: true, at: 5 });

		expect(registry.subscribersOf('th-1')).toHaveLength(1);
		expect(registry.subscribersOf('th-1')[0].context).toBe(true);
	});

	it('unfollow 删除成功返回 true，重复删除返回 false', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', at: 1 });

		expect(registry.unfollow('th-1', 'T-1')).toBe(true);
		expect(registry.unfollow('th-1', 'T-1')).toBe(false);
		expect(registry.subscribersOf('th-1')).toHaveLength(0);
	});

	it('node_id 默认写入 local', () => {
		const registry = openSubscriptionRegistry(store);
		registry.follow({ threadKey: 'th-1', ticketId: 'T-1', at: 1 });

		const rows = store.listSubscriptionsByThread('th-1');
		expect(rows[0].nodeId).toBe('local');
	});

	it('查询未订阅的 Thread 或工单返回空数组', () => {
		const registry = openSubscriptionRegistry(store);
		expect(registry.subscribersOf('th-none')).toEqual([]);
		expect(registry.followsOf('T-none')).toEqual([]);
	});
});

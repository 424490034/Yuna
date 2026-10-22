/**
 * serviceVisibilityCore 单测 — 面板可见性判定（会话私有 + 终态不入账）。
 *
 * 覆盖：来源线程匹配 / 不匹配 / 双方缺省；终态（exited、failed）排除；
 * 非终态（starting、running、ready、restarting、stopping）保留；过滤后顺序稳定。
 */

import {
	filterVisibleServices,
	isServiceVisibleToOwner,
} from '../serviceVisibilityCore';
import type { DaemonSnapshot, DaemonState } from '../protocolTypes';

/** 构造运行快照 */
function snapshot(patch: Partial<DaemonSnapshot> = {}): DaemonSnapshot {
	return {
		name: 'svc',
		id: 'inst-1',
		state: 'running',
		createdAt: 1,
		startedAt: 2,
		restartCount: 0,
		outputBytes: 0,
		persist: false,
		detached: false,
		...patch,
	};
}

describe('isServiceVisibleToOwner', () => {
	it('来源线程与本会话一致时可见', () => {
		expect(isServiceVisibleToOwner(snapshot({ owner: 'thread-a' }), 'thread-a')).toBe(true);
	});

	it('来源线程属于其它会话时不可见', () => {
		expect(isServiceVisibleToOwner(snapshot({ owner: 'thread-b' }), 'thread-a')).toBe(false);
	});

	it('有来源线程的条目在会话缺省时不可见', () => {
		expect(isServiceVisibleToOwner(snapshot({ owner: 'thread-a' }), undefined)).toBe(false);
	});

	it('两侧都缺省来源线程时视为匹配', () => {
		expect(isServiceVisibleToOwner(snapshot(), undefined)).toBe(true);
	});

	it('终态 exited 与 failed 不可见', () => {
		expect(
			isServiceVisibleToOwner(snapshot({ owner: 'thread-a', state: 'exited' }), 'thread-a'),
		).toBe(false);
		expect(
			isServiceVisibleToOwner(snapshot({ owner: 'thread-a', state: 'failed' }), 'thread-a'),
		).toBe(false);
	});

	it('非终态五态均可见', () => {
		const states: DaemonState[] = ['starting', 'running', 'ready', 'restarting', 'stopping'];
		states.forEach((state) => {
			expect(isServiceVisibleToOwner(snapshot({ owner: 'thread-a', state }), 'thread-a')).toBe(
				true,
			);
		});
	});
});

describe('filterVisibleServices', () => {
	it('只保留本会话来源且非终态的条目', () => {
		const snapshots = [
			snapshot({ name: 'mine', owner: 'thread-a', state: 'running' }),
			snapshot({ name: 'other', owner: 'thread-b', state: 'running' }),
			snapshot({ name: 'exited', owner: 'thread-a', state: 'exited' }),
			snapshot({ name: 'failed', owner: 'thread-a', state: 'failed' }),
		];
		expect(filterVisibleServices(snapshots, 'thread-a').map((item) => item.name)).toEqual(['mine']);
	});

	it('会话缺省时只匹配同样缺省来源线程的条目', () => {
		const snapshots = [
			snapshot({ name: 'orphan' }),
			snapshot({ name: 'owned', owner: 'thread-a' }),
		];
		expect(filterVisibleServices(snapshots, undefined).map((item) => item.name)).toEqual([
			'orphan',
		]);
	});

	it('过滤后保持原始顺序', () => {
		const snapshots = [
			snapshot({ name: 'a', owner: 'thread-a' }),
			snapshot({ name: 'b', owner: 'thread-b' }),
			snapshot({ name: 'c', owner: 'thread-a' }),
			snapshot({ name: 'd', owner: 'thread-a', state: 'exited' }),
			snapshot({ name: 'e', owner: 'thread-a' }),
		];
		expect(filterVisibleServices(snapshots, 'thread-a').map((item) => item.name)).toEqual([
			'a',
			'c',
			'e',
		]);
	});

	it('空集合过滤结果为空数组', () => {
		expect(filterVisibleServices([], 'thread-a')).toEqual([]);
	});
});

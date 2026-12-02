// info 运行实例单测：每次启动换实例 id、重启次数递增、未启动时为空实例

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore } from './storeCore';
import { RESTART_COUNT_KEY, RUN_INSTANCE_KEY, beginRunInstance, readRunInstanceOf } from './runInstance';

describe('runInstance 运行实例', () => {
	it('未启动过时返回空实例', () => {
		const dir = mkdtempSync(join(tmpdir(), 'sa-instance-'));
		const store = openSuperAgentStore(dir);
		try {
			expect(readRunInstanceOf(store.domain)).toEqual({ masterId: '', restarts: 0 });
		} finally {
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('每次启动换实例 id 并递增重启次数', () => {
		const dir = mkdtempSync(join(tmpdir(), 'sa-instance-'));
		try {
			const first = openSuperAgentStore(dir);
			const one = beginRunInstance(first.domain);
			expect(one.restarts).toBe(1);
			expect(one.masterId).toMatch(/[0-9a-f-]{36}/);
			first.close();

			const second = openSuperAgentStore(dir);
			const two = beginRunInstance(second.domain);
			expect(two.restarts).toBe(2);
			expect(two.masterId).not.toBe(one.masterId);
			second.close();

			const third = openSuperAgentStore(dir);
			expect(readRunInstanceOf(third.domain)).toEqual(two);
			third.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('重启次数不可解析时按 0 起算', () => {
		const dir = mkdtempSync(join(tmpdir(), 'sa-instance-'));
		const store = openSuperAgentStore(dir);
		try {
			store.domain.setValue(RESTART_COUNT_KEY, 'not-a-number');
			store.domain.setValue(RUN_INSTANCE_KEY, 'stale');
			expect(readRunInstanceOf(store.domain).restarts).toBe(0);
			expect(beginRunInstance(store.domain).restarts).toBe(1);
		} finally {
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

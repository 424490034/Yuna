/**
 * serviceRegistryCore 单测 — 常驻服务注册表纯逻辑。
 *
 * 覆盖：服务名合法性；空白名视为未声明；同名替换；条目上限判定；
 * 按状态分组列举；状态文案。
 */

import {
	createServiceRegistry,
	exceedsRegistryLimit,
	formatServiceStatus,
	isBlankServiceName,
	isValidServiceName,
	SERVICE_REGISTRY_DEFAULT_LIMIT,
	type ServiceRegistryEntry,
} from '../serviceRegistryCore';
import type { DaemonSnapshot } from '../protocolTypes';

/** 构造快照 */
function snapshot(patch: Partial<DaemonSnapshot> = {}): DaemonSnapshot {
	return {
		name: 'svc',
		id: 'inst-1',
		state: 'running',
		pid: 4242,
		createdAt: 1000,
		startedAt: 2000,
		restartCount: 0,
		outputBytes: 0,
		persist: false,
		detached: false,
		...patch,
	};
}

/** 构造条目 */
function entry(patch: Partial<ServiceRegistryEntry> = {}): ServiceRegistryEntry {
	return {
		name: 'svc',
		snapshot: snapshot(),
		registeredAt: 5000,
		...patch,
	};
}

describe('isValidServiceName', () => {
	it('字母数字与点下划线连字符的短名合法', () => {
		expect(isValidServiceName('dev-server')).toBe(true);
		expect(isValidServiceName('web.1')).toBe(true);
		expect(isValidServiceName('a')).toBe(true);
	});

	it('空名、含空格、含斜杠、超长名非法', () => {
		expect(isValidServiceName('')).toBe(false);
		expect(isValidServiceName('dev server')).toBe(false);
		expect(isValidServiceName('a/b')).toBe(false);
		expect(isValidServiceName('a'.repeat(49))).toBe(false);
	});

	it('首字符为符号时非法', () => {
		expect(isValidServiceName('-dev')).toBe(false);
	});
});

describe('isBlankServiceName', () => {
	it('空白与未提供均视为未声明', () => {
		expect(isBlankServiceName(undefined)).toBe(true);
		expect(isBlankServiceName('   ')).toBe(true);
		expect(isBlankServiceName('svc')).toBe(false);
	});
});

describe('createServiceRegistry', () => {
	it('登记后可按名取回', () => {
		const registry = createServiceRegistry();
		registry.put(entry());
		expect(registry.get('svc')?.snapshot.name).toBe('svc');
		expect(registry.size()).toBe(1);
	});

	it('同名登记为替换且条目数不变', () => {
		const registry = createServiceRegistry();
		expect(registry.put(entry()).replaced).toBe(false);
		expect(registry.put(entry({ snapshot: snapshot({ id: 'inst-2' }) })).replaced).toBe(true);
		expect(registry.size()).toBe(1);
		expect(registry.get('svc')?.snapshot.id).toBe('inst-2');
	});

	it('达到条目上限时拒绝新条目', () => {
		const registry = createServiceRegistry(1);
		expect(registry.put(entry({ name: 'a' })).rejected).toBe(false);
		expect(registry.put(entry({ name: 'b' })).rejected).toBe(true);
		expect(registry.size()).toBe(1);
	});

	it('移除条目生效', () => {
		const registry = createServiceRegistry();
		registry.put(entry());
		expect(registry.remove('svc')).toBe(true);
		expect(registry.remove('svc')).toBe(false);
		expect(registry.size()).toBe(0);
	});

	it('可按状态分组列举', () => {
		const registry = createServiceRegistry();
		registry.put(entry({ name: 'a', snapshot: snapshot({ name: 'a', state: 'running' }) }));
		registry.put(entry({ name: 'b', snapshot: snapshot({ name: 'b', state: 'exited' }) }));
		expect(registry.listByState('running').map((item) => item.name)).toEqual(['a']);
		expect(registry.list()).toHaveLength(2);
	});
});

describe('exceedsRegistryLimit', () => {
	it('达到上限时判定超限', () => {
		expect(exceedsRegistryLimit(SERVICE_REGISTRY_DEFAULT_LIMIT, SERVICE_REGISTRY_DEFAULT_LIMIT)).toBe(
			true,
		);
		expect(exceedsRegistryLimit(1, SERVICE_REGISTRY_DEFAULT_LIMIT)).toBe(false);
	});
});

describe('formatServiceStatus', () => {
	it('含名称、状态、运行时长、进程标识与模式', () => {
		const text = formatServiceStatus(snapshot(), 7000);
		expect(text).toContain('svc');
		expect(text).toContain('running');
		expect(text).toContain('up 5s');
		expect(text).toContain('pid 4242');
		expect(text).toContain('session');
	});

	it('脱离模式标注为 detached', () => {
		const text = formatServiceStatus(snapshot({ detached: true }), 3000);
		expect(text).toContain('detached');
	});
});

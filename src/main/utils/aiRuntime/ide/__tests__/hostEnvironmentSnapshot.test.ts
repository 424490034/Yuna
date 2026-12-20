// info 宿主环境快照测试：同步事实缓存与异步采集去重
import { describe, expect, it, jest } from '@jest/globals';
import { collectEnvironment } from '@deepseek-ai/dsh-host-environment';

jest.mock('@deepseek-ai/dsh-host-environment', () => ({
	collectEnvironment: jest.fn(async () => ({
		os_name: 'windows',
		app_arch: 'x64',
		memory_total_bytes: 1024,
		cpu_logical_count: 2,
		missing_fields: {},
	})),
	environmentTelemetryFields: (value: Record<string, unknown>) => {
		const { missing_fields: _missing, ...fields } = value;
		return fields;
	},
}));

import {
	getHostResourceFacts,
	loadHostEnvironmentSnapshot,
	resetHostEnvironmentSnapshotForTest,
} from '../hostEnvironmentSnapshot';

const collectEnvironmentMock = collectEnvironment as jest.MockedFunction<typeof collectEnvironment>;

describe('hostEnvironmentSnapshot', () => {
	it('同步资源事实跨调用返回同一缓存对象', () => {
		resetHostEnvironmentSnapshotForTest();
		const first = getHostResourceFacts();
		const second = getHostResourceFacts();
		expect(second).toBe(first);
		expect(first.cpuLogicalCount).toBeGreaterThan(0);
	});

	it('异步完整环境并发加载只采集一次并复用结果', async () => {
		resetHostEnvironmentSnapshotForTest();
		collectEnvironmentMock.mockClear();
		const [first, second] = await Promise.all([
			loadHostEnvironmentSnapshot(),
			loadHostEnvironmentSnapshot(),
		]);
		expect(first).toBe(second);
		expect(collectEnvironmentMock).toHaveBeenCalledTimes(1);
	});
});

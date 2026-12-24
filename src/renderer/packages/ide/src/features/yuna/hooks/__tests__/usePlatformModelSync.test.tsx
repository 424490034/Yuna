/**
 * usePlatformModelSync 单测 — 平台（OpenClaw）模型桥接落库同步。
 *
 * 覆盖：挂载拉取并幂等落库（本地保留/平台整替）；签名一致跳过写入（广播回流阻断）；
 * 桥接不可达保持现状并按磁盘条目通知；设置读取失败静默跳过；settled 回调收口通知；
 * 存量清理：旧目录链路副本（oc- 提供商 + 复合条目）在平台目录有对应账户/模型时移除，
 * 用户自建条目（非复合 requestName 或平台无对应模型）与所属提供商保留。
 */
import { renderHook, waitFor } from '@testing-library/react';
import { usePlatformModelSync } from '../usePlatformModelSync';
import type { UserLlmProvider, UserModelEntry } from '../../../../../../agent-chat/src/utils/modelCatalog';

/** 平台桥接 mock 返回值（null = 桥接不可达） */
let bridgeResult: { providers: UserLlmProvider[]; entries: UserModelEntry[] } | null = null;

/** settings:get 的 mock 返回 */
let diskSnapshot: {
	models?: { providers?: UserLlmProvider[]; entries?: UserModelEntry[] };
} | null = null;

/** 模拟的 shell（记录 invoke 调用） */
const invokeCalls: string[] = [];

/** 本地示例条目/提供商 */
const LOCAL_PROVIDER: UserLlmProvider = { id: 'local-1', displayName: 'Local', paradigm: 'openai-compatible' };
const LOCAL_ENTRY: UserModelEntry = {
	id: 'entry-local',
	providerId: 'local-1',
	displayName: 'Local Model',
	requestName: 'local-model',
};

/** 平台示例条目/提供商 */
const PLATFORM_PROVIDER: UserLlmProvider = { id: 'ocp-zai', displayName: 'Zai', paradigm: 'openai-compatible' };
const PLATFORM_ENTRY: UserModelEntry = {
	id: 'ocm-zai-glm-5',
	providerId: 'ocp-zai',
	displayName: 'GLM',
	requestName: 'glm-5',
};

/** 旧目录链路副本提供商（oc- 前缀） */
const LEGACY_PROVIDER: UserLlmProvider = { id: 'oc-zai', displayName: 'Zai', paradigm: 'openai-compatible' };
/** 旧目录链路副本条目（requestName 为 providerKey/modelId 复合格式） */
const LEGACY_ENTRY: UserModelEntry = {
	id: 'legacy-entry-1',
	providerId: 'oc-zai',
	displayName: 'GLM 5',
	requestName: 'zai/glm-5',
};
/** 旧链路提供商下用户自建条目（requestName 非复合格式） */
const LEGACY_MANUAL_ENTRY: UserModelEntry = {
	id: 'legacy-entry-manual',
	providerId: 'oc-zai',
	displayName: '自定义模型',
	requestName: 'my-custom-model',
};
/** 平台无对应模型的旧链路条目（requestName 复合但平台目录不存在） */
const LEGACY_ORPHAN_ENTRY: UserModelEntry = {
	id: 'legacy-entry-orphan',
	providerId: 'oc-zai',
	displayName: '孤儿模型',
	requestName: 'zai/glm-orphan',
};

jest.mock('../../../../../../agent-chat/src/components/settings/openclawModelBridge', () => ({
	fetchOpenClawModelBridge: () => Promise.resolve(bridgeResult),
}));

/** 构造壳层 mock */
function makeShell(): NonNullable<Window['yunaShell']> {
	return {
		invoke: (channel: string) => {
			invokeCalls.push(channel);
			if (channel === 'settings:get') {
				return Promise.resolve(diskSnapshot);
			}
			return Promise.resolve({ ok: true });
		},
	} as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染 hook（记录本地域写回与 settled 通知） */
function renderSync(signalTick: number) {
	const appliedProviders: UserLlmProvider[][] = [];
	const appliedEntries: UserModelEntry[][] = [];
	const settledEntries: UserModelEntry[][] = [];
	renderHook(() =>
		usePlatformModelSync({
			shell: makeShell(),
			syncTick: signalTick,
			onChangeModelProviders: (p) => appliedProviders.push(p),
			onChangeModelEntries: (e) => appliedEntries.push(e),
			onModelsSettled: (e) => settledEntries.push(e),
		}),
	);
	return { appliedProviders, appliedEntries, settledEntries };
}

describe('usePlatformModelSync 平台模型落库同步', () => {
	beforeEach(() => {
		bridgeResult = null;
		diskSnapshot = null;
		invokeCalls.length = 0;
	});

	it('首次同步：平台条目落库（本地保留、平台整替），settled 收到合并条目', async () => {
		diskSnapshot = { models: { providers: [LOCAL_PROVIDER], entries: [LOCAL_ENTRY] } };
		bridgeResult = { providers: [PLATFORM_PROVIDER], entries: [PLATFORM_ENTRY] };
		const { appliedProviders, appliedEntries, settledEntries } = renderSync(0);
		await waitFor(() => {
			expect(appliedEntries).toHaveLength(1);
		});
		expect(appliedProviders[0]).toEqual([LOCAL_PROVIDER, PLATFORM_PROVIDER]);
		expect(appliedEntries[0]).toEqual([LOCAL_ENTRY, PLATFORM_ENTRY]);
		expect(settledEntries[0]).toEqual([LOCAL_ENTRY, PLATFORM_ENTRY]);
	});

	it('签名一致（磁盘已是最新）时跳过写入，settled 仍按磁盘条目通知', async () => {
		const merged = [LOCAL_ENTRY, PLATFORM_ENTRY];
		diskSnapshot = { models: { providers: [LOCAL_PROVIDER, PLATFORM_PROVIDER], entries: merged } };
		bridgeResult = { providers: [PLATFORM_PROVIDER], entries: [PLATFORM_ENTRY] };
		const { appliedProviders, appliedEntries, settledEntries } = renderSync(0);
		await waitFor(() => {
			expect(settledEntries).toHaveLength(1);
		});
		expect(appliedEntries).toHaveLength(0);
		expect(appliedProviders).toHaveLength(0);
		expect(settledEntries[0]).toEqual(merged);
	});

	it('桥接不可达时不写库，settled 按磁盘现状通知', async () => {
		diskSnapshot = { models: { providers: [LOCAL_PROVIDER], entries: [LOCAL_ENTRY] } };
		bridgeResult = null;
		const { appliedEntries, settledEntries } = renderSync(0);
		await waitFor(() => {
			expect(settledEntries).toHaveLength(1);
		});
		expect(appliedEntries).toHaveLength(0);
		expect(settledEntries[0]).toEqual([LOCAL_ENTRY]);
	});

	it('settings:get 抛错时静默跳过本轮', async () => {
		const failing = {
			invoke: (channel: string) => {
				if (channel === 'settings:get') {
					return Promise.reject(new Error('rpc down'));
				}
				return Promise.resolve({ ok: true });
			},
		} as unknown as NonNullable<Window['yunaShell']>;
		const appliedEntries: UserModelEntry[][] = [];
		const settledEntries: UserModelEntry[][] = [];
		renderHook(() =>
			usePlatformModelSync({
				shell: failing,
				syncTick: 0,
				onChangeModelProviders: () => undefined,
				onChangeModelEntries: (e) => appliedEntries.push(e),
				onModelsSettled: (e) => settledEntries.push(e),
			}),
		);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(appliedEntries).toHaveLength(0);
		expect(settledEntries).toHaveLength(0);
	});

	it('存量清理：平台有对应账户/模型的 oc- 副本提供商与条目被移除，平台条目整替落库', async () => {
		diskSnapshot = {
			models: {
				providers: [LOCAL_PROVIDER, LEGACY_PROVIDER],
				entries: [LOCAL_ENTRY, LEGACY_ENTRY],
			},
		};
		bridgeResult = { providers: [PLATFORM_PROVIDER], entries: [PLATFORM_ENTRY] };
		const { appliedProviders, appliedEntries } = renderSync(0);
		await waitFor(() => {
			expect(appliedEntries).toHaveLength(1);
		});
		expect(appliedProviders[0]).toEqual([LOCAL_PROVIDER, PLATFORM_PROVIDER]);
		expect(appliedEntries[0]).toEqual([LOCAL_ENTRY, PLATFORM_ENTRY]);
	});

	it('存量清理：用户自建条目（平台无对应模型）保留，提供商因有条目保留', async () => {
		diskSnapshot = {
			models: {
				providers: [LOCAL_PROVIDER, LEGACY_PROVIDER],
				entries: [LOCAL_ENTRY, LEGACY_MANUAL_ENTRY],
			},
		};
		bridgeResult = { providers: [PLATFORM_PROVIDER], entries: [PLATFORM_ENTRY] };
		const { appliedProviders, appliedEntries } = renderSync(0);
		await waitFor(() => {
			expect(appliedEntries).toHaveLength(1);
		});
		expect(appliedProviders[0]).toEqual([LOCAL_PROVIDER, LEGACY_PROVIDER, PLATFORM_PROVIDER]);
		expect(appliedEntries[0]).toEqual([LOCAL_ENTRY, LEGACY_MANUAL_ENTRY, PLATFORM_ENTRY]);
	});

	it('存量清理：复合 requestName 但平台目录无对应模型的条目保留', async () => {
		diskSnapshot = {
			models: {
				providers: [LOCAL_PROVIDER, LEGACY_PROVIDER],
				entries: [LOCAL_ENTRY, LEGACY_ORPHAN_ENTRY],
			},
		};
		bridgeResult = { providers: [PLATFORM_PROVIDER], entries: [PLATFORM_ENTRY] };
		const { appliedProviders, appliedEntries } = renderSync(0);
		await waitFor(() => {
			expect(appliedEntries).toHaveLength(1);
		});
		expect(appliedProviders[0]).toEqual([LOCAL_PROVIDER, LEGACY_PROVIDER, PLATFORM_PROVIDER]);
		expect(appliedEntries[0]).toEqual([LOCAL_ENTRY, LEGACY_ORPHAN_ENTRY, PLATFORM_ENTRY]);
	});
});

/**
 * settingsActionsRpc.modelCatalog.test — 模型发现权威缓存接线
 * 覆盖：成功合并落库、失败回落 stale 缓存、无缓存维持失败语义、连续未出现移除
 */

// info 隔离窗口模块重依赖链（本套件仅测非 OAuth 发现分支的缓存行为）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	broadcastYunaUiSettings: jest.fn(),
	broadcastYunaSettingsChanged: jest.fn(),
}));
jest.mock('../workspaceWindowRoots', () => ({
	readIdeRootForWindow: () => '/tmp/yuna-fake-ws',
	readIdeIdentityForWindow: () => null,
}));
// info 身份预设读取与代理解析按最小面桩（真实链路重依赖 IDE 聊天服务）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
	readProviderIdentitySettings: () => undefined,
}));
jest.mock('../../../../aiRuntime/ide/chat/ideProviderProxyStore', () => ({
	resolveIdeProviderFetch: async () => globalThis.fetch,
}));

import settingsActionsRpc from '../settingsActionsRpc';
import { IDE_YUNA_SETTINGS_GLOBAL_KEY } from '../../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { readProviderModelCatalog } from '../../../../aiHelper/ai/provider/providerModelCatalogStore';
import { resetProviderModelCatalogStorageForTest } from '../../../../aiHelper/ai/provider/providerModelCatalogStorage';

type Props = Parameters<typeof settingsActionsRpc>[0];
type RpcResp = {
	ok: boolean;
	models?: Array<{ id: string; displayName?: string }>;
	stale?: boolean;
	staleAt?: number;
	message?: string;
};

/** 构造模型发现 RPC 入参 */
function makeDiscoverProps(providerId: string): Props {
	return {
		requestBody: {
			body: {
				action: 'settings:discoverProviderModels',
				payload: {
					provider: {
						id: providerId,
						paradigm: 'openai-compatible',
						baseURL: 'https://api.example.test/v1',
						apiKey: 'sk-test',
					},
				},
			},
		},
	} as unknown as Props;
}

/** 安装返回 OpenAI 模型列表的 fetch 桩（宽松对象形状，规避环境无 Response 全局） */
function installModelsFetch(models: string[]): void {
	globalThis.fetch = (async () => ({
		ok: true,
		status: 200,
		statusText: 'OK',
		json: async () => ({ data: models.map((id) => ({ id })) }),
		text: async () => JSON.stringify({ data: models.map((id) => ({ id })) }),
	})) as unknown as typeof globalThis.fetch;
}

/** 安装直接抛错的 fetch 桩（模拟网络失败） */
function installFailingFetch(): void {
	globalThis.fetch = (async () => {
		throw new Error('network down');
	}) as unknown as typeof globalThis.fetch;
}

/** 原始 fetch 引用（测试结束还原） */
const originalFetch = globalThis.fetch;

beforeEach(() => {
	// info 重置设置存储与模型目录独立存储单例（每用例全新权威缓存）
	delete (globalThis as Record<string, unknown>)[IDE_YUNA_SETTINGS_GLOBAL_KEY];
	resetProviderModelCatalogStorageForTest();
});

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe('settings:discoverProviderModels 权威缓存', () => {
	it('拉取成功合并落库并返回目录（含保留模型）', async () => {
		installModelsFetch(['m-a', 'm-b']);
		const first = (await settingsActionsRpc(makeDiscoverProps('prov-1'))) as RpcResp;
		expect(first.ok).toBe(true);
		expect(first.models?.map((m) => m.id)).toEqual(['m-a', 'm-b']);

		// info 上游抖动：m-b 未返回，m-c 新增；m-b 应保留一次
		installModelsFetch(['m-a', 'm-c']);
		const second = (await settingsActionsRpc(makeDiscoverProps('prov-1'))) as RpcResp;
		expect(second.ok).toBe(true);
		expect(second.models?.map((m) => m.id)).toEqual(['m-a', 'm-c', 'm-b']);
		expect(second.stale).toBeUndefined();
	});

	it('连续两次未返回的模型被移除', async () => {
		installModelsFetch(['m-a', 'm-b']);
		await settingsActionsRpc(makeDiscoverProps('prov-1'));
		installModelsFetch(['m-a']);
		await settingsActionsRpc(makeDiscoverProps('prov-1'));
		installModelsFetch(['m-a']);
		const third = (await settingsActionsRpc(makeDiscoverProps('prov-1'))) as RpcResp;
		expect(third.models?.map((m) => m.id)).toEqual(['m-a']);
		// info 权威缓存同步收敛：m-b 不再在库
		expect(readProviderModelCatalog('prov-1')?.models.map((m) => m.id)).toEqual(['m-a']);
	});

	it('刷新失败回落权威缓存并标注 stale', async () => {
		installModelsFetch(['m-a', 'm-b']);
		await settingsActionsRpc(makeDiscoverProps('prov-1'));
		installFailingFetch();
		const resp = (await settingsActionsRpc(makeDiscoverProps('prov-1'))) as RpcResp;
		expect(resp.ok).toBe(true);
		expect(resp.stale).toBe(true);
		expect(typeof resp.staleAt).toBe('number');
		expect(resp.models?.map((m) => m.id)).toEqual(['m-a', 'm-b']);
	});

	it('无缓存刷新失败维持失败语义', async () => {
		installFailingFetch();
		const resp = (await settingsActionsRpc(makeDiscoverProps('prov-1'))) as RpcResp;
		expect(resp.ok).toBe(false);
		expect(resp.message).toContain('network down');
		expect(resp.models).toBeUndefined();
	});

	it('失败回落不影响缓存内容（下次成功仍基于原目录合并）', async () => {
		installModelsFetch(['m-a']);
		await settingsActionsRpc(makeDiscoverProps('prov-1'));
		installFailingFetch();
		await settingsActionsRpc(makeDiscoverProps('prov-1'));
		installModelsFetch(['m-a', 'm-b']);
		const resp = (await settingsActionsRpc(makeDiscoverProps('prov-1'))) as RpcResp;
		// info 失败路径未计入未出现次数：m-b 新增、无模型被误移除
		expect(resp.models?.map((m) => m.id)).toEqual(['m-a', 'm-b']);
		const catalog = readProviderModelCatalog('prov-1');
		expect(catalog?.models.every((m) => m.missCount === 0)).toBe(true);
	});
});

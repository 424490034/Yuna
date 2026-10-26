/**
 * settingsActionsRpc.oauthDiscover.test — OAuth 提供商模型发现改走通道权威来源
 * 覆盖：codex/claude 静态表零网络、antigravity 动态发现成功/失败
 */

// info 隔离窗口模块重依赖链（本套件仅测 OAuth 发现分支路径）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	broadcastYunaUiSettings: jest.fn(),
}));
jest.mock('../workspaceWindowRoots', () => ({
	readIdeRootForWindow: () => '/tmp/yuna-fake-ws',
}));

import settingsActionsRpc from '../settingsActionsRpc';
import { CLAUDE_OAUTH_MODELS } from '../../../../aiRuntime/ide/chat/providerOAuthDiscovery';

type Props = Parameters<typeof settingsActionsRpc>[0];
type RpcResp = { ok: boolean; models?: { id: string; displayName?: string }[]; message?: string };

/** 构造 RPC 入参 */
function makeProps(action: string, payload: Record<string, unknown>): Props {
	return { requestBody: { body: { action, payload } } } as unknown as Props;
}

/** 原始 fetch 引用（测试结束还原，防污染其他套件） */
const originalFetch = globalThis.fetch;

/** fetch 调用计数（断言静态表路径零网络） */
let fetchCallCount = 0;

/** fetch 桩实现（宽松签名，规避 typeof fetch 的 preconnect 等附加属性要求） */
type StubFetch = (...args: unknown[]) => Promise<unknown>;

/** 安装 fetch 桩（计数 + 委托给定实现） */
function installFetchStub(impl: StubFetch): void {
	fetchCallCount = 0;
	globalThis.fetch = (async (...args: unknown[]) => {
		fetchCallCount += 1;
		return impl(...args);
	}) as unknown as typeof globalThis.fetch;
}

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe('discoverProviderModels：OAuth 提供商走通道权威发现', () => {
	it('codex 提供商 → 按 plan 返回静态表且零网络请求', async () => {
		installFetchStub(async () => {
			throw new Error('codex 静态表不应发起网络请求');
		});

		const resp = (await settingsActionsRpc(
			makeProps('settings:discoverProviderModels', {
				provider: {
					id: 'codex-1',
					paradigm: 'openai-compatible',
					codexAuth: { accessToken: 'tok', planType: 'pro' },
				},
			}),
		)) as RpcResp;

		expect(resp.ok).toBe(true);
		expect(resp.models?.length ?? 0).toBeGreaterThan(0);
		expect(resp.models?.some((m) => m.id === 'gpt-5.3-codex')).toBe(true);
		expect(fetchCallCount).toBe(0);
	});

	it('claude 提供商 → 静态表全量返回且零网络请求', async () => {
		installFetchStub(async () => {
			throw new Error('claude 静态表不应发起网络请求');
		});

		const resp = (await settingsActionsRpc(
			makeProps('settings:discoverProviderModels', {
				provider: {
					id: 'claude-1',
					paradigm: 'anthropic',
					oauthAuth: { provider: 'claude', accessToken: 'tok' },
				},
			}),
		)) as RpcResp;

		expect(resp.ok).toBe(true);
		expect(resp.models?.map((m) => m.id)).toEqual(
			CLAUDE_OAUTH_MODELS.map((m) => m.id)
		);
		expect(fetchCallCount).toBe(0);
	});

	it('antigravity 提供商 → 动态发现成功返回模型列表', async () => {
		installFetchStub(async () => ({
			ok: true,
			status: 200,
			statusText: 'OK',
			text: async () =>
				JSON.stringify({ models: { 'gemini-3-pro-preview': {} } }),
		}));

		const resp = (await settingsActionsRpc(
			makeProps('settings:discoverProviderModels', {
				provider: {
					id: 'ag-1',
					paradigm: 'gemini',
					oauthAuth: {
						provider: 'antigravity',
						accessToken: 'tok',
						projectId: 'proj-1',
					},
				},
			}),
		)) as RpcResp;

		expect(resp.ok).toBe(true);
		expect(resp.models?.map((m) => m.id)).toEqual(['gemini-3-pro-preview']);
	});

	it('antigravity 提供商 → 端点全失败时返回失败信息', async () => {
		installFetchStub(async () => {
			throw new Error('network down');
		});

		const resp = (await settingsActionsRpc(
			makeProps('settings:discoverProviderModels', {
				provider: {
					id: 'ag-2',
					paradigm: 'gemini',
					oauthAuth: { provider: 'antigravity', accessToken: 'tok' },
				},
			}),
		)) as RpcResp;

		expect(resp.ok).toBe(false);
		expect(resp.message).toContain('network down');
	});
});

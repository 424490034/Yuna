// info yunaProviderMigration 单测：幂等迁移 / OAuth 跳过 / 元数据查重 / paradigm 映射
// info 隔离重依赖：electron-store 用内存实现，provider 服务与运行时同步全部 mock
jest.mock('electron-store', () => {
	const stores = new Map<string, Map<string, unknown>>();
	return jest.fn().mockImplementation(({ name }: { name: string }) => {
		if (!stores.has(name)) {
			stores.set(name, new Map());
		}
		const map = stores.get(name) as Map<string, unknown>;
		return {
			get: (key: string) => map.get(key),
			set: (key: string, value: unknown) => {
				map.set(key, value);
			},
			delete: (key: string) => {
				map.delete(key);
			},
		};
	});
});
jest.mock('../../../../openclaw/services/providers/provider-service', () => ({
	getProviderService: jest.fn(),
}));
jest.mock('../../../../openclaw/services/providers/provider-runtime-sync', () => ({
	syncSavedProviderToRuntime: jest.fn(),
	syncDefaultProviderToRuntime: jest.fn(),
}));
jest.mock('../../../../openclaw/services/providers/provider-store', () => ({
	providerAccountToConfig: jest.fn(() => ({ id: 'stub' })),
}));
jest.mock('../../../../nodeServer/server/openclaw/instance', () => ({
	getGatewayManager: jest.fn(() => ({})),
}));
jest.mock('../openclawAccountCache', () => ({
	refreshOpenClawAccountCache: jest.fn(),
}));
jest.mock('../../../../logger', () => ({
	aiLogger: { info: jest.fn(), warn: jest.fn() },
}));

import Store from 'electron-store';
import { runYunaProviderMigrationOnce } from '../yunaProviderMigration';
import { StoreStorageKey } from '../../../../../consts';
import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { refreshOpenClawAccountCache } from '../openclawAccountCache';
import type { ProviderAccount } from '../../../../openclaw/shared/providers/types';

/** 与迁移模块共享同一内存 store（按 name 分桶） */
const store = new Store<Record<string, unknown>>({ name: 'ide-yuna-settings' });

/** 测试用本地 provider 快照形状 */
interface TestProvider {
	id: string;
	displayName?: string;
	paradigm?: string;
	apiKey?: string;
	baseURL?: string;
	migratedToAccountId?: string;
	oauthAuth?: unknown;
}

/** 构造 providerService mock（内存账户列表 + 默认账户；onCreate 模拟迁移窗口内的并发写入） */
function setupProviderService(onCreate?: () => void) {
	const accounts: ProviderAccount[] = [];
	let defaultAccountId: string | null = null;
	(getProviderService as jest.Mock).mockReturnValue({
		listAccounts: jest.fn(async () => accounts),
		createAccount: jest.fn(async (account: ProviderAccount) => {
			onCreate?.();
			accounts.push({ ...account, metadata: { ...account.metadata } });
			return { ...account, metadata: { ...account.metadata } };
		}),
		getDefaultAccountId: jest.fn(async () => defaultAccountId),
		setDefaultAccount: jest.fn(async (id: string) => {
			defaultAccountId = id;
		}),
	});
	return accounts;
}

/** 写入 IDE 快照 models 段 */
function seedSnapshot(providers: TestProvider[]): void {
	store.set(StoreStorageKey.IdeYunaSettingsStore, {
		models: { providers, entries: [] },
	});
}

/** 读取快照 providers */
function readProviders(): TestProvider[] {
	const snapshot = store.get(StoreStorageKey.IdeYunaSettingsStore) as
		| { models?: { providers?: TestProvider[] } }
		| undefined;
	return snapshot?.models?.providers ?? [];
}

beforeEach(() => {
	jest.clearAllMocks();
	store.delete(StoreStorageKey.IdeYunaSettingsStore);
});

describe('runYunaProviderMigrationOnce', () => {
	it('openai-compatible 本地 provider 迁移为 custom 账户并补 /v1', async () => {
		const accounts = setupProviderService();
		seedSnapshot([
			{
				id: 'p-openai',
				displayName: 'My Gateway',
				paradigm: 'openai-compatible',
				apiKey: 'sk-1',
				baseURL: 'https://api.example.com',
			},
		]);

		await runYunaProviderMigrationOnce();

		expect(accounts).toHaveLength(1);
		expect(accounts[0].vendorId).toBe('custom');
		expect(accounts[0].apiProtocol).toBe('openai-completions');
		expect(accounts[0].baseUrl).toBe('https://api.example.com/v1');
		expect(accounts[0].metadata?.migratedFromProviderId).toBe('p-openai');
		expect(readProviders()[0].migratedToAccountId).toBe(accounts[0].id);
		expect(refreshOpenClawAccountCache).toHaveBeenCalled();
	});

	it('OAuth 类与无 key 的 provider 跳过迁移', async () => {
		const accounts = setupProviderService();
		seedSnapshot([
			{ id: 'p-oauth', paradigm: 'anthropic', apiKey: 'sk-1', oauthAuth: { provider: 'claude' } },
			{ id: 'p-empty', paradigm: 'openai-compatible', apiKey: '' },
		]);

		await runYunaProviderMigrationOnce();

		expect(accounts).toHaveLength(0);
		expect(readProviders()[0].migratedToAccountId).toBeUndefined();
	});

	it('anthropic/gemini paradigm 映射到对应厂商与协议', async () => {
		const accounts = setupProviderService();
		seedSnapshot([
			{ id: 'p-a', paradigm: 'anthropic', apiKey: 'sk-a' },
			{ id: 'p-g', paradigm: 'gemini', apiKey: 'sk-g' },
		]);

		await runYunaProviderMigrationOnce();

		expect(accounts[0].vendorId).toBe('anthropic');
		expect(accounts[0].apiProtocol).toBe('anthropic-messages');
		expect(accounts[1].vendorId).toBe('google');
		expect(accounts[1].apiProtocol).toBeUndefined();
	});

	it('二次运行幂等：已迁移条目不重复建账户', async () => {
		const accounts = setupProviderService();
		seedSnapshot([
			{ id: 'p-1', paradigm: 'openai-compatible', apiKey: 'sk-1' },
		]);

		await runYunaProviderMigrationOnce();
		expect(accounts).toHaveLength(1);

		await runYunaProviderMigrationOnce();
		expect(accounts).toHaveLength(1);
	});

	it('快照标记丢失时按元数据查重补标记，不重复建账户', async () => {
		const accounts = setupProviderService();
		seedSnapshot([{ id: 'p-1', paradigm: 'openai-compatible', apiKey: 'sk-1' }]);

		await runYunaProviderMigrationOnce();
		const firstAccountId = accounts[0].id;

		// info 模拟渲染层全量回写覆盖迁移标记
		seedSnapshot([{ id: 'p-1', paradigm: 'openai-compatible', apiKey: 'sk-1' }]);

		await runYunaProviderMigrationOnce();
		expect(accounts).toHaveLength(1);
		expect(readProviders()[0].migratedToAccountId).toBe(firstAccountId);
	});

	it('回写合并最新快照：迁移窗口内并发写入的新 provider 不被覆盖', async () => {
		const accounts = setupProviderService(() => {
			// info 模拟渲染层在迁移期间并发保存（新增 provider）
			const snapshot = store.get(StoreStorageKey.IdeYunaSettingsStore) as
				| { models?: { providers?: TestProvider[] } }
				| undefined;
			const current = snapshot?.models?.providers ?? [];
			store.set(StoreStorageKey.IdeYunaSettingsStore, {
				...snapshot,
				models: {
					...snapshot?.models,
					providers: [
						...current,
						{ id: 'p-new', paradigm: 'openai-compatible', apiKey: 'sk-new' },
					],
				},
			});
		});
		seedSnapshot([{ id: 'p-1', paradigm: 'openai-compatible', apiKey: 'sk-1' }]);

		await runYunaProviderMigrationOnce();

		const providers = readProviders();
		expect(providers.some((provider) => provider.id === 'p-new')).toBe(true);
		expect(providers.find((provider) => provider.id === 'p-1')?.migratedToAccountId).toBe(
			accounts[0].id,
		);
	});

	it('无默认账户时把首个迁移账户设为默认', async () => {
		setupProviderService();
		seedSnapshot([{ id: 'p-1', paradigm: 'openai-compatible', apiKey: 'sk-1' }]);

		await runYunaProviderMigrationOnce();

		const setDefault = (getProviderService() as unknown as {
			setDefaultAccount: jest.Mock;
		}).setDefaultAccount;
		expect(setDefault).toHaveBeenCalledTimes(1);
	});
});

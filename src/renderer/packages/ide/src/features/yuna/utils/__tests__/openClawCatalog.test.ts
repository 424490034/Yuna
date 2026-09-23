// src/renderer/packages/ide/src/features/yuna/utils/__tests__/openClawCatalog.test.ts
// info OpenClaw 目录桥接纯逻辑契约测试：映射（oc: 前缀/去重）/选择落地（entry+provider 写入形状）
import {
	applyOpenClawCatalogSelection,
	filterAddedCatalogItems,
	mapOpenClawCatalogItems,
	sanitizeOpenClawProviderId,
} from '../openClawCatalog';
import type { UserModelEntry, UserLlmProvider } from '../modelCatalog';

/** 构造 settings 模型条目（仅填契约断言所需字段） */
function makeEntry(overrides: Partial<UserModelEntry>): UserModelEntry {
	return {
		id: overrides.id ?? `entry-${Math.random().toString(36).slice(2, 8)}`,
		providerId: overrides.providerId ?? 'p1',
		displayName: overrides.displayName ?? '',
		requestName: overrides.requestName ?? '',
		maxOutputTokens: 16384,
		temperatureMode: 'auto',
	};
}

/** 构造 settings provider（仅填契约断言所需字段） */
function makeProvider(overrides: Partial<UserLlmProvider>): UserLlmProvider {
	return {
		id: overrides.id ?? 'p1',
		displayName: overrides.displayName ?? 'Provider',
		paradigm: overrides.paradigm ?? 'openai-compatible',
		apiKey: overrides.apiKey,
		baseURL: overrides.baseURL,
	};
}

describe('sanitizeOpenClawProviderId', () => {
	it('常规 provider 名加 oc- 前缀', () => {
		expect(sanitizeOpenClawProviderId('zai')).toBe('oc-zai');
	});

	it('大小写与特殊字符清洗为小写连字符', () => {
		expect(sanitizeOpenClawProviderId('OpenAI Inc.')).toBe('oc-openai-inc');
	});

	it('空/全符号名回退 default', () => {
		expect(sanitizeOpenClawProviderId('')).toBe('oc-default');
		expect(sanitizeOpenClawProviderId('  --  ')).toBe('oc-default');
	});
});

describe('mapOpenClawCatalogItems', () => {
	it('目录项映射为 oc: 前缀选择器条目', () => {
		const items = mapOpenClawCatalogItems(
			[{ id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai', contextWindow: 128000 }],
			[]
		);
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			id: 'oc:zai/glm-4.6',
			label: 'GLM-4.6',
			description: 'zai/glm-4.6',
			providerLabel: 'zai',
			catalogId: 'zai/glm-4.6',
			provider: 'zai',
			alreadyAdded: false,
		});
	});

	it('缺 name 时 label 回退目录 id', () => {
		const items = mapOpenClawCatalogItems([{ id: 'zai/glm-4.6', provider: 'zai' }], []);
		expect(items[0]?.label).toBe('zai/glm-4.6');
	});

	it('settings entries 已有同 requestName 条目时标记 alreadyAdded（大小写不敏感）', () => {
		const entries = [makeEntry({ requestName: ' ZAI/GLM-4.6 ' })];
		const items = mapOpenClawCatalogItems([{ id: 'zai/glm-4.6', provider: 'zai' }], entries);
		expect(items[0]?.alreadyAdded).toBe(true);
	});

	it('缺 id 的畸形目录项被跳过', () => {
		const items = mapOpenClawCatalogItems(
			[{ id: '', provider: 'zai' }, { id: 'zai/glm-4.6', provider: 'zai' }],
			[]
		);
		expect(items).toHaveLength(1);
	});

	it('空目录输入返回空数组', () => {
		expect(mapOpenClawCatalogItems([], [])).toEqual([]);
	});
});

describe('filterAddedCatalogItems', () => {
	it('过滤 alreadyAdded 条目，仅保留可添加项', () => {
		const items = mapOpenClawCatalogItems(
			[{ id: 'zai/glm-4.6', provider: 'zai' }, { id: 'zai/glm-5', provider: 'zai' }],
			[makeEntry({ requestName: 'zai/glm-4.6' })]
		);
		const rest = filterAddedCatalogItems(items);
		expect(rest.map((i) => i.catalogId)).toEqual(['zai/glm-5']);
	});
});

describe('applyOpenClawCatalogSelection', () => {
	it('首选落地：追加 oc- provider（apiKey 空串/baseURL 取目录项）+ entry + 启用 id', () => {
		const next = applyOpenClawCatalogSelection({
			providers: [],
			entries: [],
			enabledIds: [],
			catalog: {
				id: 'zai/glm-4.6',
				name: 'GLM-4.6',
				provider: 'zai',
				baseUrl: 'https://api.example.com/v1',
				contextWindow: 128000,
			},
		});

		expect(next.providers).toHaveLength(1);
		expect(next.providers[0]).toMatchObject({
			id: 'oc-zai',
			displayName: 'zai',
			paradigm: 'openai-compatible',
			apiKey: '',
			baseURL: 'https://api.example.com/v1',
		});
		expect(next.entries).toHaveLength(1);
		expect(next.entries[0]).toMatchObject({
			providerId: 'oc-zai',
			displayName: 'GLM-4.6',
			requestName: 'zai/glm-4.6',
			maxOutputTokens: 16384,
			temperatureMode: 'auto',
			contextWindowTokens: 128000,
		});
		expect(next.enabledIds).toContain(next.entries[0]?.id);
		expect(next.entryId).toBe(next.entries[0]?.id);
	});

	it('目录项无 baseUrl 时 provider 不携带 baseURL 字段', () => {
		const next = applyOpenClawCatalogSelection({
			providers: [],
			entries: [],
			enabledIds: [],
			catalog: { id: 'zai/glm-4.6', provider: 'zai' },
		});
		expect(next.providers[0]?.baseURL).toBeUndefined();
	});

	it('幂等：重复选择同目录模型不产生重复 entry/provider，回填既有 entryId', () => {
		const first = applyOpenClawCatalogSelection({
			providers: [],
			entries: [],
			enabledIds: [],
			catalog: { id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai' },
		});
		const second = applyOpenClawCatalogSelection({
			providers: first.providers,
			entries: first.entries,
			enabledIds: first.enabledIds,
			catalog: { id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai' },
		});
		expect(second.entryId).toBe(first.entryId);
		expect(second.entries).toHaveLength(1);
		expect(second.providers).toHaveLength(1);
	});

	it('同 provider 已存在（用户已配置 apiKey）时复用不覆盖', () => {
		const existing = makeProvider({ id: 'oc-zai', displayName: 'zai', apiKey: 'sk-existing' });
		const next = applyOpenClawCatalogSelection({
			providers: [existing],
			entries: [],
			enabledIds: [],
			catalog: { id: 'zai/glm-4.6', provider: 'zai' },
		});
		expect(next.providers).toHaveLength(1);
		expect(next.providers[0]?.apiKey).toBe('sk-existing');
		expect(next.entries[0]?.providerId).toBe('oc-zai');
	});

	it('同 requestName 不同大小写已存在时仅切换默认，不新增', () => {
		const existing = makeEntry({ requestName: 'ZAI/GLM-4.6' });
		const next = applyOpenClawCatalogSelection({
			providers: [],
			entries: [existing],
			enabledIds: [existing.id],
			catalog: { id: 'zai/glm-4.6', provider: 'zai' },
		});
		expect(next.entryId).toBe(existing.id);
		expect(next.entries).toHaveLength(1);
	});

	it('畸形目录 id（空）时返回原状态且 entryId 为空串', () => {
		const providers = [makeProvider({})];
		const entries = [makeEntry({ requestName: 'a/b' })];
		const next = applyOpenClawCatalogSelection({
			providers,
			entries,
			enabledIds: [entries[0]!.id],
			catalog: { id: '   ', provider: 'zai' },
		});
		expect(next.entryId).toBe('');
		expect(next.providers).toBe(providers);
		expect(next.entries).toBe(entries);
	});
});

describe('多模态标记桥接（账户 enableVision）', () => {
	const catalog = [{ id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai' }];

	it('mapOpenClawCatalogItems：账户 enableVision=true 桥接到条目 supportsVision', () => {
		const vision = new Map([['zai', true]]);
		const items = mapOpenClawCatalogItems(catalog, [], vision);
		expect(items[0].supportsVision).toBe(true);
	});

	it('mapOpenClawCatalogItems：账户未开启多模态时不落地标记（保守禁用）', () => {
		const vision = new Map([['zai', false]]);
		const items = mapOpenClawCatalogItems(catalog, [], vision);
		expect(items[0].supportsVision).toBeUndefined();
	});

	it('applyOpenClawCatalogSelection：catalog.supportsVision 落地 entry 标记', () => {
		const next = applyOpenClawCatalogSelection({
			providers: [],
			entries: [],
			enabledIds: [],
			catalog: { id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai', supportsVision: true },
		});
		expect(next.entries[0].supportsVision).toBe(true);
	});

	it('applyOpenClawCatalogSelection：既有条目缺标记时升级为 true', () => {
		const existing = makeEntry({ requestName: 'zai/glm-4.6' });
		const next = applyOpenClawCatalogSelection({
			providers: [],
			entries: [existing],
			enabledIds: [],
			catalog: { id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai', supportsVision: true },
		});
		expect(next.entryId).toBe(existing.id);
		const upgraded = next.entries.find((e) => e.id === existing.id);
		expect(upgraded?.supportsVision).toBe(true);
	});

	it('applyOpenClawCatalogSelection：未携带标记时既有条目保持原状', () => {
		const existing = makeEntry({ requestName: 'zai/glm-4.6' });
		const next = applyOpenClawCatalogSelection({
			providers: [],
			entries: [existing],
			enabledIds: [],
			catalog: { id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai' },
		});
		const untouched = next.entries.find((e) => e.id === existing.id);
		expect(untouched?.supportsVision).toBeUndefined();
	});
});

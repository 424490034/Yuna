/**
 * modelSelectorIndex 停用过滤 — 选择器下拉项过滤测试
 * 覆盖：disabledProviderKeys 命中剔除、平台/本地策略键口径、未传时零行为变化
 */
import {
	buildModelPickerItems,
	buildModelSelectorIndex,
	type ModelSelectorIndex,
} from '../modelSelectorIndex';
import type { TFunction } from '../../i18n';
import type { UserLlmProvider, UserModelEntry } from '../modelCatalog';

/** 构造测试用提供商 */
function makeProvider(id: string, migratedToAccountId?: string): UserLlmProvider {
	return { id, displayName: `供应商-${id}`, paradigm: 'openai-compatible', migratedToAccountId };
}

/** 构造测试用模型条目 */
function makeEntry(id: string, providerId: string): UserModelEntry {
	return { id, providerId, displayName: `模型-${id}`, requestName: `req-${id}` };
}

/** 构建测试索引 */
function buildIndex(): ModelSelectorIndex {
	const providers = [makeProvider('ocp-acc1'), makeProvider('p-local')];
	const entries = [makeEntry('m-a', 'ocp-acc1'), makeEntry('m-b', 'p-local')];
	return buildModelSelectorIndex(entries, ['m-a', 'm-b'], providers);
}

/** 验证停用提供商的模型从选择项剔除 */
describe('buildModelPickerItems 停用过滤', () => {
	/** 极简翻译桩（key 原样返回） */
	const t: TFunction = (key: string) => key;

	it('平台提供商停用（按账户 id 命中）时其模型被剔除', () => {
		const items = buildModelPickerItems(buildIndex(), t, { disabledProviderKeys: new Set(['acc1']) });
		expect(items.map((item) => item.id)).toEqual(['m-b']);
	});

	it('本地提供商停用（按 provider id 命中）时其模型被剔除', () => {
		const items = buildModelPickerItems(buildIndex(), t, { disabledProviderKeys: new Set(['p-local']) });
		expect(items.map((item) => item.id)).toEqual(['m-a']);
	});

	it('未传停用集合时行为与既有完全一致', () => {
		const items = buildModelPickerItems(buildIndex(), t);
		expect(items.map((item) => item.id)).toEqual(['m-a', 'm-b']);
	});

	it('孤儿条目（无提供商记录）按 providerId 直接命中策略键', () => {
		const providers = [makeProvider('p-local')];
		const entries = [makeEntry('m-a', 'p-local'), makeEntry('m-x', 'p-gone')];
		const index = buildModelSelectorIndex(entries, ['m-a', 'm-x'], providers);
		const items = buildModelPickerItems(index, t, { disabledProviderKeys: new Set(['p-gone']) });
		expect(items.map((item) => item.id)).toEqual(['m-a']);
	});
});

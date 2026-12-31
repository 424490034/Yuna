/**
 * modelBridgeCatalog 停用过滤 — 设置快照派生面板选择项测试
 * 覆盖：providerPolicies 停用提供商条目剔除、resolveDefaultModel 不受影响
 */
import { buildModelPickerItems, resolveDefaultModel, type Translate } from '../modelBridgeCatalog';
import type { LoadedSettingsSnapshot } from '../../panelEntry';

/*
 * 面板入口 mock：panelEntry 运行时链拉起 AgentChatPanel → react-markdown（ESM），
 * jsdom + CJS 转换边界无法加载；被测函数仅消费其中三个目录纯函数，
 * 其真实实现位于 utils/modelCatalog（panelEntry 仅转发），此处原样转发真实实现。
 */
jest.mock('../../panelEntry', () => {
	// 读取目录纯函数的真实实现
	const catalog = jest.requireActual('../../utils/modelCatalog');
	return {
		coerceDefaultModel: catalog.coerceDefaultModel,
		mergeEnabledIdsWithAllModels: catalog.mergeEnabledIdsWithAllModels,
		paradigmForModelEntry: catalog.paradigmForModelEntry,
	};
});

/** 构造测试快照 */
function makeSnapshot(providerPolicies?: LoadedSettingsSnapshot['providerPolicies']): LoadedSettingsSnapshot {
	return {
		defaultModel: 'm-a',
		providerPolicies,
		models: {
			providers: [
				{ id: 'ocp-acc1', displayName: '平台供应商', paradigm: 'openai-compatible' },
				{ id: 'p-local', displayName: '本地供应商', paradigm: 'openai-compatible' },
			],
			entries: [
				{ id: 'm-a', providerId: 'ocp-acc1', displayName: '模型A', requestName: 'req-a' },
				{ id: 'm-b', providerId: 'p-local', displayName: '模型B', requestName: 'req-b' },
			],
			enabledIds: ['m-a', 'm-b'],
		},
	};
}

/** 验证快照侧停用提供商过滤 */
describe('modelBridgeCatalog 停用过滤', () => {
	/** 极简翻译桩（key 原样返回） */
	const t: Translate = (key: string) => key;

	it('停用平台提供商（按账户 id 键）时其模型不再出现在选择项', () => {
		const items = buildModelPickerItems(makeSnapshot({ acc1: { disabledReason: '维护中' } }), t);
		expect(items.map((item) => item.id)).toEqual(['m-b']);
	});

	it('停用本地提供商（按 provider id 键）时其模型不再出现在选择项', () => {
		const items = buildModelPickerItems(makeSnapshot({ 'p-local': { disabledReason: '停用' } }), t);
		expect(items.map((item) => item.id)).toEqual(['m-a']);
	});

	it('无策略表时选择项与既有行为一致', () => {
		const items = buildModelPickerItems(makeSnapshot(), t);
		expect(items.map((item) => item.id)).toEqual(['m-a', 'm-b']);
	});

	it('resolveDefaultModel 校验口径不受停用策略影响（沿用既有语义）', () => {
		const snapshot = makeSnapshot({ acc1: { disabledReason: '维护中' } });
		expect(resolveDefaultModel(snapshot)).toBe('m-a');
	});
});

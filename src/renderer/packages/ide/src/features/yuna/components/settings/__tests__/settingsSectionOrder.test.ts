/**
 * settingsSectionOrder.test — 设置页分区/tab 顺序常量与排序工具契约。
 */
import { ALL_SETTINGS_NAV_IDS } from '../../../../../../../agent-chat/src/types/settingsNav';
import {
	SETTINGS_NAV_ORDER,
	SETTINGS_NAV_SECTIONS,
	SETTINGS_TAB_ORDER,
	orderSettingsItems,
	orderSettingsNavIds,
} from '../../../../../../../agent-chat/src/components/settings/settingsSectionOrder';

describe('设置分区顺序常量', () => {
	it('nav 顺序覆盖全部一级导航且无重复、无缺失', () => {
		expect(SETTINGS_NAV_ORDER).toHaveLength(ALL_SETTINGS_NAV_IDS.length);
		expect([...SETTINGS_NAV_ORDER].sort()).toEqual([...ALL_SETTINGS_NAV_IDS].sort());
		expect(new Set(SETTINGS_NAV_ORDER).size).toBe(SETTINGS_NAV_ORDER.length);
	});

	it('分区展开顺序与 nav 顺序一致', () => {
		const flattened = SETTINGS_NAV_SECTIONS.reduce<string[]>(
			(acc, section) => acc.concat(section.items),
			[],
		);
		expect(flattened).toEqual([...SETTINGS_NAV_ORDER]);
	});

	it('各面板 tab 顺序声明完整且无重复', () => {
		expect(SETTINGS_TAB_ORDER.general).toEqual(['preferences', 'appearance', 'editor', 'autoUpdate']);
		expect(SETTINGS_TAB_ORDER.models).toEqual(['models', 'localGateway', 'modelPricing', 'plan']);
		expect(SETTINGS_TAB_ORDER.agents).toEqual(['agents', 'prompts', 'team', 'bots']);
		expect(SETTINGS_TAB_ORDER.search).toEqual(['search', 'browser', 'indexing']);
		expect(SETTINGS_TAB_ORDER.tools).toEqual([
			'builtinTools',
			'codeCli',
			'languageServers',
			'debugAdapters',
		]);
		expect(SETTINGS_TAB_ORDER.externalCalls).toEqual(['browser', 'tts', 'stt']);
		for (const tabIds of Object.values(SETTINGS_TAB_ORDER)) {
			expect(new Set(tabIds).size).toBe(tabIds.length);
		}
	});
});

describe('顺序排序工具', () => {
	it('按显式顺序重排，常量缺失项按原始顺序保留在末尾', () => {
		const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
		expect(orderSettingsItems(['c', 'a'], items).map((item) => item.id)).toEqual(['c', 'a', 'b']);
	});

	it('常量中缺失的 id 安全忽略，不产生空项', () => {
		const items = [{ id: 'a' }, { id: 'b' }];
		expect(orderSettingsItems(['x', 'b'], items).map((item) => item.id)).toEqual(['b', 'a']);
	});

	it('重复输入 id 去重且空顺序保持原始顺序', () => {
		const items = [{ id: 'a' }, { id: 'a' }, { id: 'b' }];
		expect(orderSettingsItems([], items).map((item) => item.id)).toEqual(['a', 'b']);
	});

	it('nav id 排序复用显式分区顺序，未知 id 保留在末尾', () => {
		const extra = [...ALL_SETTINGS_NAV_IDS].reverse();
		expect(orderSettingsNavIds(extra)).toEqual([...SETTINGS_NAV_ORDER]);
	});
});

import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { readIdeXdevSettings, writeIdeXdevEnabled } from '../ideXdevSettingsCore';

describe('xd 设置读取真实设置快照根键', () => {
	const store = getIdeYunaSettingsStore();
	let previous: unknown;

	beforeEach(() => {
		previous = store.get(StoreStorageKey.IdeYunaSettingsStore);
	});

	afterEach(() => {
		store.set(StoreStorageKey.IdeYunaSettingsStore, previous ?? {});
	});

	it('读取 IDE_YUNA_SETTINGS_STORE.agent 下的 xdev 三项', () => {
		store.set(StoreStorageKey.IdeYunaSettingsStore, {
			agent: {
				xdevTools: false,
				xdevDocs: 'inline',
				xdevInlineDevices: ['device-a'],
			},
		});

		expect(readIdeXdevSettings()).toEqual({
			enabled: false,
			docsMode: 'inline',
			inlineDevices: ['device-a'],
		});
	});

	it('写入 xdevTools 落在根快照 agent 域且保留同级字段', () => {
		store.set(StoreStorageKey.IdeYunaSettingsStore, {
			agent: { xdevTools: true, other: 'keep' },
			ui: { colorMode: 'dark' },
		});

		writeIdeXdevEnabled(false);

		expect(store.get(StoreStorageKey.IdeYunaSettingsStore)).toMatchObject({
			agent: { xdevTools: false, other: 'keep' },
			ui: { colorMode: 'dark' },
		});
	});
});

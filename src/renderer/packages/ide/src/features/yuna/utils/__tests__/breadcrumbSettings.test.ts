/**
 * breadcrumbSettings 单测：面包屑配置归一与读写（localStore 键独立于 EditorSettings）。
 */
import { resetLocalStoreForTests } from '../../../../../../agent-chat/src/utils/localStore';
import {
	DEFAULT_BREADCRUMB_SETTINGS,
	normalizeBreadcrumbSettings,
	readBreadcrumbSettings,
	writeBreadcrumbSettings,
} from '../../../../../../agent-chat/src/utils/breadcrumbSettings';

describe('normalizeBreadcrumbSettings 归一', () => {
	it('空输入回落官方默认（filePath/symbolPath=on、icons=true）', () => {
		expect(normalizeBreadcrumbSettings(undefined)).toEqual(DEFAULT_BREADCRUMB_SETTINGS);
	});

	it('合法值原样保留', () => {
		expect(
			normalizeBreadcrumbSettings({ filePath: 'last', symbolPath: 'off', icons: false })
		).toEqual({ filePath: 'last', symbolPath: 'off', icons: false });
	});

	it('非法模式回落 on，非法布尔回落 true', () => {
		expect(
			normalizeBreadcrumbSettings({
				filePath: 'bogus',
				symbolPath: 42,
				icons: 'yes',
			} as unknown as Record<string, unknown>)
		).toEqual(DEFAULT_BREADCRUMB_SETTINGS);
	});
});

describe('readBreadcrumbSettings/writeBreadcrumbSettings 存取', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
	});

	it('未写入时读出官方默认', () => {
		expect(readBreadcrumbSettings()).toEqual(DEFAULT_BREADCRUMB_SETTINGS);
	});

	it('写入后读出一致', () => {
		writeBreadcrumbSettings({ filePath: 'last', symbolPath: 'on', icons: true });
		expect(readBreadcrumbSettings()).toEqual({ filePath: 'last', symbolPath: 'on', icons: true });
	});

	it('写入非法形状读出归一默认', () => {
		writeBreadcrumbSettings({ bogus: 1 } as unknown as { filePath: 'on'; symbolPath: 'on'; icons: true });
		expect(readBreadcrumbSettings()).toEqual(DEFAULT_BREADCRUMB_SETTINGS);
	});
});

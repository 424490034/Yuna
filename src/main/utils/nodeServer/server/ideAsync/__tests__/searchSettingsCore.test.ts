/**
 * searchSettingsCore 测试：偏好读取归一、排除项分层、忽略文件开关与文件大小上限。
 */
import { SEARCH_SETTINGS_PREFERENCE_KEY, DEFAULT_SEARCH_SETTINGS } from '../../../../../../shared/ide/searchSettings';
import { clearPreferencesForTests, writePreferences } from '../preferencesStoreCore';
import {
	buildEffectiveExcludePatterns,
	readSearchSettingsFromPreferences,
	resolveMaxFileSizeBytes,
	resolveRespectGitIgnore,
} from '../searchSettingsCore';

describe('searchSettingsCore', () => {
	beforeEach(() => {
		clearPreferencesForTests();
	});

	it('未写入偏好时返回默认设置', () => {
		expect(readSearchSettingsFromPreferences()).toEqual(DEFAULT_SEARCH_SETTINGS);
	});

	it('读取偏好并归一非法字段', () => {
		writePreferences({
			[SEARCH_SETTINGS_PREFERENCE_KEY]: {
				searchExclude: ['**/dist', 42],
				useIgnoreFiles: false,
				useGlobalIgnoreFiles: true,
				maxResults: null,
			},
		});
		const settings = readSearchSettingsFromPreferences();
		expect(settings.searchExclude).toEqual(['**/dist']);
		expect(settings.useIgnoreFiles).toBe(false);
		// info 主开关关闭时全局忽略强制关闭
		expect(settings.useGlobalIgnoreFiles).toBe(false);
		expect(settings.maxResults).toBeNull();
	});

	it('respectExcludeSettings 开启时叠加面板/设置/默认排除', () => {
		const settings = {
			...DEFAULT_SEARCH_SETTINGS,
			searchExclude: ['**/dist'],
			filesExclude: ['**/out'],
		};
		const patterns = buildEffectiveExcludePatterns(settings, ['**/tmp']);
		expect(patterns).toEqual(
			expect.arrayContaining(['**/tmp', '**/dist', '**/out', '**/node_modules']),
		);
	});

	it('respectExcludeSettings 关闭时仅保留永远生效的兜底排除', () => {
		const settings = {
			...DEFAULT_SEARCH_SETTINGS,
			respectExcludeSettings: false,
			searchExclude: ['**/dist'],
			filesExclude: ['**/out'],
		};
		const patterns = buildEffectiveExcludePatterns(settings, ['**/tmp']);
		expect(patterns).not.toContain('**/dist');
		expect(patterns).not.toContain('**/out');
		expect(patterns).not.toContain('**/tmp');
		expect(patterns).toContain('**/node_modules');
		expect(patterns).toContain('**/.git');
	});

	it('忽略文件层为设置主开关与面板快捷开关的交集', () => {
		expect(resolveRespectGitIgnore(DEFAULT_SEARCH_SETTINGS)).toBe(true);
		expect(resolveRespectGitIgnore({ ...DEFAULT_SEARCH_SETTINGS, useIgnoreFiles: false })).toBe(false);
		expect(resolveRespectGitIgnore({ ...DEFAULT_SEARCH_SETTINGS, respectGitIgnore: false })).toBe(false);
	});

	it('文件大小上限取用户设置与调用方安全上限的较小值', () => {
		const hardCap = 4 * 1024 * 1024;
		expect(resolveMaxFileSizeBytes(DEFAULT_SEARCH_SETTINGS, hardCap)).toBe(hardCap);
		expect(
			resolveMaxFileSizeBytes({ ...DEFAULT_SEARCH_SETTINGS, maxFileSizeMb: 1 }, hardCap),
		).toBe(1024 * 1024);
		expect(
			resolveMaxFileSizeBytes({ ...DEFAULT_SEARCH_SETTINGS, maxFileSizeMb: 0 }, hardCap),
		).toBe(hardCap);
	});
});

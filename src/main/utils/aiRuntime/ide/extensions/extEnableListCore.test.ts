/**
 * extEnableListCore 单测：跨层追加合并、启用扣除与接管标记。
 */
import {
	extensionEnableOwnerOf,
	isExtensionDisabledByLayers,
	resolveExtensionEnablement,
} from './extEnableListCore';
import type { SettingsFileLayers } from '../settings/settingsScopeTypes';

/** 构造分层快照 */
function layersOf(input: {
	user?: Record<string, unknown>;
	project?: Record<string, unknown>;
	scopes?: SettingsFileLayers['scopes'];
}): SettingsFileLayers {
	return { user: input.user ?? {}, project: input.project ?? {}, scopes: input.scopes ?? [] };
}

describe('resolveExtensionEnablement', () => {
	it('禁用列表跨层追加而不替换', () => {
		const result = resolveExtensionEnablement({
			layers: layersOf({
				user: { 'extensions.disabledExtensions': ['a'] },
				project: { 'extensions.disabledExtensions': ['b'] },
			}),
			cwd: '/w',
			platform: 'linux',
		});
		expect(result.disabledIds).toEqual(['a', 'b']);
	});

	it('项目启用列表从全局禁用中扣除（重新启用）', () => {
		const result = resolveExtensionEnablement({
			layers: layersOf({
				user: { 'extensions.disabledExtensions': ['a', 'b'] },
				project: { 'extensions.enabledExtensions': ['a'] },
			}),
			cwd: '/w',
			platform: 'linux',
		});
		expect(result.disabledIds).toEqual(['b']);
		expect(result.enabledIds).toEqual(['a']);
	});

	it('路径作用域列表参与合并并接管 id', () => {
		const result = resolveExtensionEnablement({
			layers: layersOf({
				project: { 'extensions.disabledExtensions': ['a'] },
				scopes: [{ paths: ['/w'], values: { 'extensions.disabledExtensions': ['b'] } }],
			}),
			cwd: '/w/sub',
			platform: 'linux',
		});
		expect(result.disabledIds).toEqual(['a', 'b']);
		expect(extensionEnableOwnerOf(result, 'A')).toBe('project');
		expect(extensionEnableOwnerOf(result, 'b')).toBe('path');
	});

	it('大小写不同的重复 id 只保留一次', () => {
		const result = resolveExtensionEnablement({
			layers: layersOf({
				user: { 'extensions.disabledExtensions': ['Demo.Ext', 'demo.ext'] },
				project: { 'extensions.disabledExtensions': ['DEMO.EXT', 'x'] },
			}),
			cwd: '/w',
			platform: 'linux',
		});
		expect(result.disabledIds).toEqual(['Demo.Ext', 'x']);
		expect(isExtensionDisabledByLayers(result, 'demo.ext')).toBe(true);
	});

	it('用户层单独命名不视为接管（允许面板全局写入）', () => {
		const result = resolveExtensionEnablement({
			layers: layersOf({ user: { 'extensions.disabledExtensions': ['a'] } }),
			cwd: '/w',
			platform: 'linux',
		});
		expect(extensionEnableOwnerOf(result, 'a')).toBeUndefined();
	});
});

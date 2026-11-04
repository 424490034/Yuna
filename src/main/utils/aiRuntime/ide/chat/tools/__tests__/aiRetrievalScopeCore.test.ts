/**
 * aiRetrievalScopeCore 测试：开关关闭使用 oh-my-pi 宽口径范围，开启继承 IDE 设置。
 */
import { DEFAULT_SEARCH_SETTINGS } from '../../../../../../../shared/ide/searchSettings';
import {
	OHP_DEFAULT_RETRIEVAL_EXCLUDES,
	filterNativeToolEntries,
	resolveAiRetrievalScope,
	shouldPreferNativeSearchTools,
} from '../aiRetrievalScopeCore';

describe('resolveAiRetrievalScope', () => {
	it('关闭开关：仅排除 .git/node_modules，保留后端语言目录与隐藏文件', () => {
		const scope = resolveAiRetrievalScope({
			...DEFAULT_SEARCH_SETTINGS,
			aiUseIdeSearchSettings: false,
			searchExclude: ['**/dist'],
			filesExclude: ['**/target'],
			useIgnoreFiles: false,
			respectGitIgnore: false,
			followSymlinks: true,
		});
		expect(scope.useIdeSettings).toBe(false);
		expect(scope.exclude).toEqual([...OHP_DEFAULT_RETRIEVAL_EXCLUDES]);
		expect(scope.exclude).not.toContain('**/dist');
		expect(scope.exclude).not.toContain('**/target');
		expect(scope.exclude).not.toContain('**/.venv');
		expect(scope.exclude).not.toContain('**/__pycache__');
		expect(scope.respectGitIgnore).toBe(true);
		expect(scope.respectGlobalIgnore).toBe(true);
		expect(scope.respectParentIgnore).toBe(true);
		expect(scope.followSymlinks).toBe(false);
		expect(scope.smartCase).toBe(false);
		expect(scope.maxFileSizeMb).toBe(0);
		expect(scope.maxResults).toBeNull();
		expect(scope.includeHidden).toBe(true);
	});

	it('开关决定是否优先 omp 原生 grep/glob', () => {
		expect(
			shouldPreferNativeSearchTools({ ...DEFAULT_SEARCH_SETTINGS, aiUseIdeSearchSettings: false }),
		).toBe(true);
		expect(
			shouldPreferNativeSearchTools({ ...DEFAULT_SEARCH_SETTINGS, aiUseIdeSearchSettings: true }),
		).toBe(false);
	});

	it('开启 IDE 设置时从原生工具集移除 grep/glob', () => {
		const entries = { read: 1, grep: 2, glob: 3, write: 4 };
		expect(filterNativeToolEntries(entries, true)).toEqual({ read: 1, write: 4 });
		expect(filterNativeToolEntries(entries, false)).toBe(entries);
	});

	it('开启开关：叠加 IDE 排除项并遵循忽略文件快捷开关', () => {
		const scope = resolveAiRetrievalScope({
			...DEFAULT_SEARCH_SETTINGS,
			aiUseIdeSearchSettings: true,
			searchExclude: ['**/dist'],
			filesExclude: ['**/target'],
			useIgnoreFiles: false,
			respectGitIgnore: true,
			followSymlinks: true,
			maxFileSizeMb: 5,
			maxResults: 1000,
		});
		expect(scope.useIdeSettings).toBe(true);
		expect(scope.exclude).toEqual(
			expect.arrayContaining(['**/dist', '**/target', '**/node_modules', '**/.git']),
		);
		expect(scope.respectGitIgnore).toBe(false);
		expect(scope.followSymlinks).toBe(true);
		expect(scope.maxFileSizeMb).toBe(5);
		expect(scope.maxResults).toBe(1000);
		expect(scope.includeHidden).toBe(false);
	});
});

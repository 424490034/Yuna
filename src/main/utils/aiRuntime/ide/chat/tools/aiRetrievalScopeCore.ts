/**
 * aiRetrievalScopeCore — AI 检索工具生效范围（纯函数）。
 *
 * 开关开启：继承 IDE 搜索设置（排除项/忽略文件快捷开关/编码等）。
 * 开关关闭：使用 oh-my-pi 默认宽口径范围——仅跳过 `.git` 与 `node_modules`，
 * 不额外排除 target/dist/.venv/__pycache__ 等语言构建目录，保证多语言与后端源码可检索；
 * 其余目录过滤交给 `.gitignore`/`.ignore`。
 */
import type { SearchSettings } from '../../../../../../shared/ide/searchSettings';
import {
	ALWAYS_ON_EXCLUDES,
	DEFAULT_FILES_EXCLUDE,
	DEFAULT_SEARCH_EXCLUDE,
	mergeExcludePatterns,
} from '../../../../nodeServer/server/ideAsync/searchExcludeDefaults';

/** oh-my-pi 默认检索范围排除项（仅 VCS 元数据与依赖目录） */
export const OHP_DEFAULT_RETRIEVAL_EXCLUDES: readonly string[] = ['**/.git', '**/node_modules'];

/** AI 检索生效范围 */
export interface AiRetrievalScope {
	/** 是否继承 IDE 搜索设置 */
	useIdeSettings: boolean;
	/** 生效排除 glob */
	exclude: string[];
	/** 是否遵循工作区忽略文件 */
	respectGitIgnore: boolean;
	/** 是否遵循 git 全局忽略文件 */
	respectGlobalIgnore: boolean;
	/** 是否遵循父目录忽略文件 */
	respectParentIgnore: boolean;
	/** 是否跟随符号链接 */
	followSymlinks: boolean;
	/** 是否启用智能大小写 */
	smartCase: boolean;
	/** 文件编码（规范名） */
	encoding: string;
	/** 用户单文件大小上限（MB；0 = 不限制） */
	maxFileSizeMb: number;
	/** 用户结果上限（null = 不限制） */
	maxResults: number | null;
	/** 是否包含隐藏文件（oh-my-pi 默认包含） */
	includeHidden: boolean;
}

/** 是否关闭 IDE 搜索继承（关闭时优先 omp 原生 grep/glob） */
export function shouldPreferNativeSearchTools(settings: SearchSettings): boolean {
	return settings.aiUseIdeSearchSettings !== true;
}

/**
 * 过滤原生工具条目：开启 IDE 搜索继承时移除原生 grep/glob，
 * 保留项目内实现（其执行时会读取用户搜索设置）。
 */
export function filterNativeToolEntries<T>(
	entries: Record<string, T>,
	useIdeSearchSettings: boolean,
): Record<string, T> {
	if (!useIdeSearchSettings) {
		return entries;
	}
	return Object.fromEntries(
		Object.entries(entries).filter(([name]) => name !== 'grep' && name !== 'glob'),
	);
}

/** 求 AI 检索生效范围 */
export function resolveAiRetrievalScope(settings: SearchSettings): AiRetrievalScope {
	if (settings.aiUseIdeSearchSettings !== true) {
		return {
			useIdeSettings: false,
			exclude: [...OHP_DEFAULT_RETRIEVAL_EXCLUDES],
			respectGitIgnore: true,
			respectGlobalIgnore: true,
			respectParentIgnore: true,
			followSymlinks: false,
			smartCase: false,
			encoding: 'utf8',
			maxFileSizeMb: 0,
			maxResults: null,
			includeHidden: true,
		};
	}
	return {
		useIdeSettings: true,
		exclude:
			settings.respectExcludeSettings !== true
				? mergeExcludePatterns(ALWAYS_ON_EXCLUDES)
				: mergeExcludePatterns(
						settings.searchExclude,
						DEFAULT_SEARCH_EXCLUDE,
						settings.filesExclude,
						DEFAULT_FILES_EXCLUDE,
					),
		respectGitIgnore: settings.useIgnoreFiles && settings.respectGitIgnore,
		respectGlobalIgnore: settings.useGlobalIgnoreFiles,
		respectParentIgnore: settings.useParentIgnoreFiles,
		followSymlinks: settings.followSymlinks,
		smartCase: settings.smartCase,
		encoding: settings.encoding,
		maxFileSizeMb: settings.maxFileSizeMb,
		maxResults: settings.maxResults,
		includeHidden: false,
	};
}

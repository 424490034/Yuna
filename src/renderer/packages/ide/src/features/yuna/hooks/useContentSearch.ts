import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readSearchSettings, toMaxFileSizeBytes } from '../utils/searchSettings';

/** yunaShell API 类型（与渲染层 Window['yunaShell'] 一致） */
type Shell = NonNullable<Window['yunaShell']>;

/** 单条匹配（与主进程 ContentSearchFileGroup 契约一致） */
export interface ContentSearchMatch {
	line: number;
	col: number;
	preview: string;
	ranges: Array<{ start: number; end: number }>;
	/** 上下文行（--context 展开模式；不参与命中计数与替换） */
	isContext?: boolean;
}

/** 单文件匹配组 */
export interface ContentSearchFileGroup {
	rootKey: string;
	rel: string;
	fileName: string;
	matches: ContentSearchMatch[];
}

/** 搜索开关与输入集合 */
export interface ContentSearchInputs {
	query: string;
	replacement: string;
	matchCase: boolean;
	wholeWord: boolean;
	isRegex: boolean;
	include: string;
	exclude: string;
	respectGitIgnore: boolean;
	/** 上下文行数（0 = 关闭展开；2 = 命中前后 2 行） */
	contextLines: number;
}

/** 目录搜索范围（Find in Folder；null = 全工作区） */
export interface FindScope {
	rootKey: string;
	dirRel: string;
}

/** 单根搜索失败信息（主进程回传，用于面板提示而非静默丢结果） */
export interface ContentSearchError {
	rootKey: string;
	message: string;
}

/** 防抖时长（ms） */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * 全文搜索状态机：输入 → 300ms 防抖 → search:contentSearch RPC → 分组结果。
 * 正则非法即时校验（不入 RPC）；空查询直接清空结果；
 * 搜索发起时经 onRecord 记录历史（query/include/exclude）。
 */
export function useContentSearch(params: {
	shell: Shell | undefined;
	inputs: ContentSearchInputs;
	/** 目录范围（null 表示全工作区全部根） */
	findScope: FindScope | null;
	/** 搜索发起回调（非空查询时调用；历史记录用） */
	onRecord?: (kind: 'query' | 'include' | 'exclude', value: string) => void;
}) {
	const { shell, inputs, findScope, onRecord } = params;
	const [groups, setGroups] = useState<ContentSearchFileGroup[]>([]);
	const [total, setTotal] = useState(0);
	const [truncated, setTruncated] = useState(false);
	const [searching, setSearching] = useState(false);
	const [regexError, setRegexError] = useState<string | null>(null);
	const [errors, setErrors] = useState<ContentSearchError[]>([]);
	// 搜索请求序号：仅采纳最后一次请求结果（防抖竞态兜底）
	const runIdRef = useRef(0);
	// 手动重搜序号（替换后刷新结果）
	const [refreshKey, setRefreshKey] = useState(0);
	/** 手动触发一次重新搜索（替换完成后刷新匹配） */
	const rerun = useCallback(() => setRefreshKey((k) => k + 1), []);

	/** glob 输入解析（空白或逗号分隔多规则） */
	const parseGlobs = useCallback((raw: string): string[] => raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean), []);

	/** 正则即时校验（非法时标记错误且不发起搜索） */
	useEffect(() => {
		if (!inputs.isRegex || !inputs.query) {
			setRegexError(null);
			return;
		}
		try {
			new RegExp(inputs.query, inputs.matchCase ? '' : 'i');
			setRegexError(null);
		} catch (e) {
			setRegexError(e instanceof Error ? e.message : String(e));
		}
	}, [inputs.isRegex, inputs.query, inputs.matchCase]);

	/** 防抖执行搜索 */
	useEffect(() => {
		const q = inputs.query.trim();
		if (!shell || !q || regexError) {
			runIdRef.current += 1;
			setGroups([]);
			setTotal(0);
			setTruncated(false);
			setSearching(false);
			setErrors([]);
			return;
		}
		const runId = ++runIdRef.current;
		setSearching(true);
		// info 搜索发起即记录历史（防抖落地后一次）
		onRecord?.('query', q);
		if (inputs.include.trim()) {
			onRecord?.('include', inputs.include.trim());
		}
		if (inputs.exclude.trim()) {
			onRecord?.('exclude', inputs.exclude.trim());
		}
		const timer = window.setTimeout(() => {
			void (async () => {
				try {
					// info 设置在每次搜索发起时读取：设置页改动立即对下一次搜索生效
					const settings = readSearchSettings();
					const maxFileSize = toMaxFileSizeBytes(settings.maxFileSizeMb);
					const r = (await shell.invoke('search:contentSearch', {
						query: q,
						matchCase: inputs.matchCase,
						wholeWord: inputs.wholeWord,
						isRegex: inputs.isRegex,
						include: parseGlobs(inputs.include),
						exclude: parseGlobs(inputs.exclude),
						searchExclude: settings.searchExclude,
						filesExclude: settings.filesExclude,
						// info 面板开关与设置项的 useIgnoreFiles 取交集：任一关闭即不使用排除与忽略文件
						respectGitIgnore: inputs.respectGitIgnore && settings.useIgnoreFiles,
						respectGlobalIgnore: settings.useGlobalIgnoreFiles,
						respectParentIgnore: settings.useParentIgnoreFiles,
						followSymlinks: settings.followSymlinks,
						smartCase: settings.smartCase,
						encoding: settings.encoding,
						contextLines: inputs.contextLines,
						...(maxFileSize ? { maxFileSize } : {}),
						// info null = 不限量；主进程在缺省时兜底为 20000
						...(settings.maxResults ? { maxResults: settings.maxResults } : {}),
						...(findScope
							? { dirScope: { rootKey: findScope.rootKey, dirRel: findScope.dirRel } }
							: {}),
					})) as {
						ok?: boolean;
						groups?: ContentSearchFileGroup[];
						total?: number;
						truncated?: boolean;
						errors?: ContentSearchError[];
					};
					if (runId !== runIdRef.current) {
						return;
					}
					setGroups(Array.isArray(r?.groups) ? r.groups : []);
					setTotal(typeof r?.total === 'number' ? r.total : 0);
					setTruncated(r?.truncated === true);
					setErrors(Array.isArray(r?.errors) ? r.errors : []);
					setSearching(false);
				} catch {
					// 请求失败兜底：仅当前序号时清空结果态，防止 searching 永久卡死
					if (runId !== runIdRef.current) {
						return;
					}
					setGroups([]);
					setTotal(0);
					setTruncated(false);
					setSearching(false);
					setErrors([]);
				}
			})();
		}, SEARCH_DEBOUNCE_MS);
		return () => {
			window.clearTimeout(timer);
		};
	}, [shell, inputs, findScope, regexError, parseGlobs, refreshKey, onRecord]);

	return useMemo(
		() => ({ groups, total, truncated, searching, regexError, errors, rerun }),
		[groups, total, truncated, searching, regexError, errors, rerun],
	);
}

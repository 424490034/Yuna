import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { EditorTab } from '../editor/EditorTabBar';
import { useContentSearch, type ContentSearchFileGroup, type ContentSearchMatch, type FindScope } from '../../hooks/useContentSearch';
import { useSearchHistory } from '../../hooks/useSearchHistory';
import { buildTextReplacer, replaceOneMatch, type TextReplaceOptions } from '../../utils/contentReplaceUtils';
import { shouldIgnoreComposerKeyForIme } from '../../utils/composerImeGuard';
import { byteOffsetToColumn } from '../../utils/searchMatchColumns';
import { formatAllResultsForClipboard } from '../../utils/searchResultFormat';
import {
	SEARCH_INCLUDE_PRESETS,
	readSearchSettings,
	toggleIncludePreset,
	writeSearchSettings,
	type SearchSettings,
} from '../../utils/searchSettings';
import { SearchResultsList, type SearchResultsListHandle } from './SearchResultsList';

// info 替换预览含 Monaco DiffEditor：懒加载分包与守卫并行 await，守卫只在创建编辑器前把关，
// 不串行阻塞分包传输，避免拉长 Suspense hydration 暴露窗口
const SearchReplacePreview = lazy(async () => {
	const [, m] = await Promise.all([
		import('../../../../ide/src/features/yuna/extensions/monacoServiceGraphReady').then((g) =>
			g.ensureMonacoServiceGraphReady(),
		),
		import('./SearchReplacePreview'),
	]);
	return { default: m.SearchReplacePreview };
});
import type { SettingsNavId } from '../../types/settingsNav';

type Shell = NonNullable<Window['yunaShell']>;

/**
 * 搜索失败错误码 → 文案键。
 * 未登记的码（如 rg stderr 原文）直接展示原文，便于用户与日志对照定位。
 */
const SEARCH_ERROR_TEXT: Record<string, string> = {
	'no-workspace': 'search.errorNoWorkspace',
	'no-searchable-root': 'search.errorNoRoot',
	'search-rpc-failed': 'search.errorRpcFailed',
};

type Props = {
	shell: Shell | undefined;
	/** 面板当前可见（保活挂载下隐藏时为 false，禁止消费全局快捷键） */
	active: boolean;
	/** Find in Folder 范围（null = 全工作区全部根） */
	findScope: FindScope | null;
	/** 清除目录范围（回到全工作区） */
	onClearFindScope: () => void;
	/** 快速打开 seed：非空时注入查询框并聚焦（seed 后回调清空） */
	seedQuery: string;
	/** seed 已消费（父层清空 draft） */
	onSeedConsumed: () => void;
	/** openTabs（非激活 dirty 文件替换跳过判定） */
	openTabs: EditorTab[];
	/** 激活编辑器缓冲替换（AppMainWorkspace 实现：激活 tab 命中时改内存并标 dirty） */
	replaceInActiveBuffer: (rootKey: string, rel: string, fn: (text: string) => { text: string; count: number }) => Promise<{ handled: boolean; count: number }>;
	/** 打开匹配行（编辑器 tab 携带 rootKey 与 revealLine；selection 提供时按匹配区间选中） */
	onOpenMatch: (
		rel: string,
		rootKey: string,
		line: number,
		selection?: { startColumn: number; endColumn: number },
	) => void;
	/** 替换成功后收尾（toast 计数由本面板经 notify 提示；此回调联动 SCM/git 刷新） */
	onAfterReplace: () => void;
	/** 轻提示（替换计数/跳过提示） */
	notify: (msg: string) => void;
	/** 多根展示名 */
	rootNameOf: (rootKey: string) => string;
	/** 打开设置页指定分类（用于「打开搜索设置」入口） */
	openSettingsPage?: (nav: SettingsNavId) => void;
	/** 把某文件内全部命中放到编辑器光标处（多光标编辑） */
	onAddCursorsAtMatches: (rel: string, rootKey: string, matches: Array<{ line: number; startColumn: number; endColumn: number }>) => void;
};

/**
 * 全文搜索面板：查询/替换双输入 + 三开关 +
 * include/exclude + 分组树 + 计数 + 混合替换（预览确认 → 激活缓冲/磁盘双路执行）。
 */
export const SearchPanel = memo(function SearchPanel({
	shell,
	active,
	findScope,
	onClearFindScope,
	seedQuery,
	onSeedConsumed,
	openTabs,
	replaceInActiveBuffer,
	onOpenMatch,
	onAfterReplace,
	notify,
	rootNameOf,
	openSettingsPage,
	onAddCursorsAtMatches,
}: Props) {
	const { t } = useI18n();
	// info 把已知错误码翻成文案；未登记的码（rg stderr 原文）保持原样透出便于排查
	const errorText = useCallback((code: string): string => {
		const key = SEARCH_ERROR_TEXT[code];
		return key ? t(key) : code;
	}, [t]);
	// 查询与替换输入
	const [query, setQuery] = useState('');
	const [replacement, setReplacement] = useState('');
	// 面板快捷开关初始值来自主进程偏好（三开关跨会话保留）
	const [initialSearchSettings] = useState(() => readSearchSettings());
	// 三开关（大小写/整词/正则）+ 保留大小写替换
	const [matchCase, setMatchCase] = useState(initialSearchSettings.matchCase);
	const [wholeWord, setWholeWord] = useState(initialSearchSettings.wholeWord);
	const [isRegex, setIsRegex] = useState(initialSearchSettings.isRegex);
	const [preserveCase, setPreserveCase] = useState(false);
	// 上下文行展开（0 = 关闭；2 = 命中前后 2 行）
	const [contextLines, setContextLines] = useState(0);
	// include/exclude 输入（空白分隔多 glob）与展开态
	const [include, setInclude] = useState('');
	const [exclude, setExclude] = useState('');
	const [globOpen, setGlobOpen] = useState(false);
	// 替换区展开态（VS Code 语义：点击箭头展开替换框）
	const [replaceOpen, setReplaceOpen] = useState(true);
	// 遵循 .gitignore（忽略文件层；初始值与持久化快捷开关一致）
	const [respectGitIgnore, setRespectGitIgnore] = useState(initialSearchSettings.respectGitIgnore);
	// 使用排除设置（排除层，默认开启；与忽略文件层正交）
	const [respectExcludeSettings, setRespectExcludeSettings] = useState(initialSearchSettings.respectExcludeSettings);
	// 替换预览范围（null = 未打开预览）
	const [previewFiles, setPreviewFiles] = useState<ContentSearchFileGroup[] | null>(null);
	// 替换执行进行中
	const [replaceBusy, setReplaceBusy] = useState(false);
	// 查询输入框 ref（seed 注入时聚焦；Ctrl+↓ 切到替换框）
	const queryInputRef = useRef<HTMLInputElement>(null);
	// 替换输入框 ref（Ctrl+↑ 从替换框切回查询框）
	const replaceInputRef = useRef<HTMLInputElement>(null);
	// 结果列表命令句柄（F4/Shift+F4 导航、聚焦列表、展开/折叠全部）
	const listRef = useRef<SearchResultsListHandle | null>(null);
	// 移除的匹配/文件（× 后不参与替换与计数；重搜后清空）
	const [dismissedMatches, setDismissedMatches] = useState<ReadonlySet<string>>(new Set());
	const [dismissedFiles, setDismissedFiles] = useState<ReadonlySet<string>>(new Set());

	/** 匹配唯一键（rootKey:rel:line:col） */
	const matchKeyOf = useCallback((g: ContentSearchFileGroup, m: ContentSearchMatch): string => `${g.rootKey}:${g.rel}:${m.line}:${m.col}`, []);
	/** 文件唯一键（rootKey:rel） */
	const fileKeyOf = useCallback((g: ContentSearchFileGroup): string => `${g.rootKey}:${g.rel}`, []);

	/** 合并写入搜索快捷开关（主进程偏好持久化，跨会话保留） */
	const patchSearchQuickToggle = useCallback((patch: Partial<SearchSettings>) => {
		writeSearchSettings({ ...readSearchSettings(), ...patch });
	}, []);

	/** 切换区分大小写并持久化 */
	const handleToggleMatchCase = useCallback(() => {
		setMatchCase((prev) => {
			const next = !prev;
			patchSearchQuickToggle({ matchCase: next });
			return next;
		});
	}, [patchSearchQuickToggle]);

	/** 切换全词匹配并持久化 */
	const handleToggleWholeWord = useCallback(() => {
		setWholeWord((prev) => {
			const next = !prev;
			patchSearchQuickToggle({ wholeWord: next });
			return next;
		});
	}, [patchSearchQuickToggle]);

	/** 切换正则模式并持久化 */
	const handleToggleRegex = useCallback(() => {
		setIsRegex((prev) => {
			const next = !prev;
			patchSearchQuickToggle({ isRegex: next });
			return next;
		});
	}, [patchSearchQuickToggle]);

	/** 切换遵循忽略文件并持久化 */
	const handleToggleRespectGitIgnore = useCallback((next: boolean) => {
		setRespectGitIgnore(next);
		patchSearchQuickToggle({ respectGitIgnore: next });
	}, [patchSearchQuickToggle]);

	/** 切换使用排除设置并持久化 */
	const handleToggleRespectExcludeSettings = useCallback((next: boolean) => {
		setRespectExcludeSettings(next);
		patchSearchQuickToggle({ respectExcludeSettings: next });
	}, [patchSearchQuickToggle]);
	// 搜索历史（workspace 域四组；↑↓ 循环游标）
	const { history, record } = useSearchHistory(shell);
	const historyCursorRef = useRef(-1);

	const inputs = useMemo(
		() => ({ query, replacement, matchCase, wholeWord, isRegex, include, exclude, respectGitIgnore, respectExcludeSettings, contextLines }),
		[query, replacement, matchCase, wholeWord, isRegex, include, exclude, respectGitIgnore, respectExcludeSettings, contextLines],
	);
	const { groups, truncated, searching, regexError, errors, showLineNumbers, rerun } = useContentSearch({ shell, inputs, findScope, onRecord: record });

	// info 搜索条件变化即失效移除记录（旧结果集的移除键对新结果无意义）
	useEffect(() => {
		setDismissedMatches(new Set());
		setDismissedFiles(new Set());
	}, [inputs, findScope]);

	// 过滤后的分组（移除文件/匹配后）：驱动列表渲染、计数与替换范围
	const filteredGroups = useMemo(
		() =>
			groups
				.filter((g) => !dismissedFiles.has(fileKeyOf(g)))
				.map((g) => ({ ...g, matches: g.matches.filter((m) => !dismissedMatches.has(matchKeyOf(g, m))) }))
				.filter((g) => g.matches.length > 0),
		[groups, dismissedFiles, dismissedMatches, fileKeyOf, matchKeyOf],
	);
	// 过滤后命中总数（排除移除项与上下文行）
	const filteredTotal = useMemo(
		() => filteredGroups.reduce((acc, g) => acc + g.matches.filter((m) => !m.isContext).length, 0),
		[filteredGroups],
	);

	/** 移除单条匹配 */
	const handleDismissMatch = useCallback(
		(group: ContentSearchFileGroup, match: ContentSearchMatch) => {
			setDismissedMatches((prev) => new Set(prev).add(matchKeyOf(group, match)));
		},
		[matchKeyOf],
	);

	/** 移除整个文件 */
	const handleDismissFile = useCallback(
		(group: ContentSearchFileGroup) => {
			setDismissedFiles((prev) => new Set(prev).add(fileKeyOf(group)));
		},
		[fileKeyOf],
	);

	/** 替换选项（供执行器与预览；preserveCase 仅在替换路径生效） */
	const replaceOptions = useMemo(
		(): TextReplaceOptions => ({ query: query.trim(), replacement, matchCase, wholeWord, isRegex, preserveCase }),
		[query, replacement, matchCase, wholeWord, isRegex, preserveCase],
	);

	/** quickOpen seed 注入：写入查询框并聚焦 */
	useEffect(() => {
		if (!seedQuery) {
			return;
		}
		setQuery(seedQuery);
		onSeedConsumed();
		queryInputRef.current?.focus();
	}, [seedQuery, onSeedConsumed]);

	/** 汇总信息（结果计数 + 文件数；已排除移除项） */
	const summary = useMemo(() => {
		return { fileCount: filteredGroups.length, hitCount: filteredTotal };
	}, [filteredGroups.length, filteredTotal]);

	/** 查询输入框 ↑↓ 键循环历史（VS Code 语义：↑ 上一条，↓ 回到草稿） */
	const handleQueryKeyDown = useCallback(
		(e: React.KeyboardEvent<HTMLInputElement>) => {
			// info 输入法组合期间 ↑↓ 用于移动候选词，不触发历史切换与焦点跳转
			if (shouldIgnoreComposerKeyForIme(e)) {
				return;
			}
			// info Ctrl+↓ 切到替换输入框；替换区收起时改为聚焦结果列表（输入框与结果列表之间循环）
			if (e.ctrlKey && e.key === 'ArrowDown') {
				e.preventDefault();
				if (replaceOpen) {
					replaceInputRef.current?.focus();
				} else {
					listRef.current?.focusList();
				}
				return;
			}
			if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
				return;
			}
			const list = history.query;
			if (list.length === 0) {
				return;
			}
			e.preventDefault();
			const cursor = historyCursorRef.current;
			if (e.key === 'ArrowUp') {
				const next = cursor < 0 ? 0 : Math.min(cursor + 1, list.length - 1);
				historyCursorRef.current = next;
				setQuery(list[next] ?? '');
			} else {
				const next = cursor - 1;
				historyCursorRef.current = next;
				setQuery(next < 0 ? '' : list[next] ?? '');
			}
		},
		[history.query, replaceOpen],
	);

	/** 替换输入框：Ctrl+↑ 切回查询输入框 */
	const handleReplaceKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.ctrlKey && e.key === 'ArrowUp') {
			e.preventDefault();
			queryInputRef.current?.focus();
		}
	}, []);

	/** 结果区：Ctrl+↑ 回到查询输入框（结果列表 → 输入框） */
	const handleResultsKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
		if (e.ctrlKey && e.key === 'ArrowUp') {
			e.preventDefault();
			queryInputRef.current?.focus();
		}
	}, []);

	/**
	 * 面板级快捷键（仅可见时生效）：
	 * - F4 / Shift+F4 循环选中上/下一个结果
	 * - Ctrl+Shift+J 展开/折叠「包含/排除」查询详情
	 * - Ctrl+Shift+H 展开替换区
	 * 仅在存在可导航结果时消费 F4，避免抢编辑器按键。
	 * 保活挂载：视图切换后面板不卸载，隐藏时必须注销，避免抢其它视图的按键。
	 */
	useEffect(() => {
		if (!active) {
			return;
		}
		const onKeyDown = (e: KeyboardEvent) => {
			const primary = e.ctrlKey || e.metaKey;
			if (e.key === 'F4') {
				if (filteredGroups.length === 0) {
					return;
				}
				e.preventDefault();
				// info 选中后把焦点移入结果列表：后续 Enter / 复制 / 多光标作用于选中项
				if (e.shiftKey) {
					listRef.current?.selectPrev();
				} else {
					listRef.current?.selectNext();
				}
				listRef.current?.focusList();
				return;
			}
			if (primary && e.shiftKey) {
				const key = e.key.toLowerCase();
				if (key === 'j') {
					e.preventDefault();
					setGlobOpen((v) => !v);
					return;
				}
				if (key === 'h') {
					e.preventDefault();
					setReplaceOpen(true);
				}
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [active, filteredGroups.length]);

	/** 把某文件全部命中放到编辑器光标处（多光标） */
	const handleAddCursors = useCallback(
		(group: ContentSearchFileGroup) => {
			// info 上下文行不是命中，不参与多光标
			const positions = group.matches
				.filter((m) => !m.isContext)
				.map((m) => {
					const first = m.ranges && m.ranges.length > 0 ? m.ranges[0] : null;
					return first
						? {
								line: m.line,
								startColumn: byteOffsetToColumn(m.preview, first.start),
								endColumn: byteOffsetToColumn(m.preview, first.end),
							}
						: { line: m.line, startColumn: 1, endColumn: 1 };
				});
			if (positions.length === 0) {
				notify(t('search.addCursorsNoMatch'));
				return;
			}
			onAddCursorsAtMatches(group.rel, group.rootKey, positions);
		},
		[onAddCursorsAtMatches, notify, t],
	);

	/** 复制全部结果（按文件分组，`路径` + 缩进的 `行,列: 内容` 列表） */
	const handleCopyAllResults = useCallback(() => {
		const text = formatAllResultsForClipboard(
			filteredGroups.map((g) => ({ rel: g.rel, matches: g.matches })),
		);
		if (text.length === 0) {
			return;
		}
		// info 非安全上下文下 navigator.clipboard 可能整体缺失，需先判存再写
		const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
		if (!clipboard) {
			notify(t('search.copyFailed'));
			return;
		}
		void clipboard
			.writeText(text)
			.then(() => notify(t('search.copyAllDone', { count: String(summary.hitCount) })))
			.catch(() => notify(t('search.copyFailed')));
	}, [filteredGroups, notify, t, summary.hitCount]);

	/** 点击匹配行打开（携带首个匹配区间，落地为编辑器选中） */
	const handleOpenMatch = useCallback(
		(group: ContentSearchFileGroup, match: ContentSearchMatch) => {
			const first = match.ranges && match.ranges.length > 0 ? match.ranges[0] : null;
			const selection = first
				? {
					startColumn: byteOffsetToColumn(match.preview, first.start),
					endColumn: byteOffsetToColumn(match.preview, first.end),
				}
				: undefined;
			onOpenMatch(group.rel, group.rootKey, match.line, selection);
		},
		[onOpenMatch],
	);

	/** 判定某文件对应 openTab 是否 dirty（非激活 dirty 文件主进程替换会丢失 draft，跳过） */
	const isDirtyTab = useCallback(
		(group: ContentSearchFileGroup): boolean => {
			const normRel = group.rel.replace(/\\/g, '/');
			return openTabs.some(
				(tab) => tab.filePath.replace(/\\/g, '/') === normRel && (tab.rootKey ?? 'main') === group.rootKey && tab.dirty === true,
			);
		},
		[openTabs],
	);

	/** 全部替换执行（混合策略：激活缓冲 / dirty 跳过 / 主进程磁盘批写） */
	const executeReplace = useCallback(
		async (files: ContentSearchFileGroup[]) => {
			if (!shell || files.length === 0) {
				return;
			}
			setReplaceBusy(true);
			try {
				let totalCount = 0;
				let replacedFiles = 0;
				let skipped = 0;
				const diskFiles: Array<{ rootKey: string; rel: string }> = [];
				for (const group of files) {
					// 激活 tab 命中：直接改编辑器缓冲（保留 undo，dirty 自然产生）
					const r = await replaceInActiveBuffer(group.rootKey, group.rel, (text) =>
						buildTextReplacer(replaceOptions)(text),
					);
					if (r.handled) {
						totalCount += r.count;
						if (r.count > 0) {
							replacedFiles += 1;
						}
						continue;
					}
					// 非激活且 dirty：跳过（避免磁盘新内容与内存 draft 冲突）
					if (isDirtyTab(group)) {
						skipped += 1;
						continue;
					}
					diskFiles.push({ rootKey: group.rootKey, rel: group.rel });
				}
				if (diskFiles.length > 0) {
					const resp = (await shell.invoke('search:contentReplace', {
						...replaceOptions,
						respectGitIgnore,
						respectExcludeSettings,
						files: diskFiles,
					})) as { ok?: boolean; files?: Array<{ count: number }>; total?: number };
					if (resp?.ok) {
						totalCount += typeof resp.total === 'number' ? resp.total : 0;
						replacedFiles += Array.isArray(resp.files) ? resp.files.filter((f) => f.count > 0).length : 0;
					}
				}
				if (totalCount === 0 && skipped === 0) {
					notify(t('search.replaceNoop'));
				} else {
					notify(t('search.replaceDone', { count: String(totalCount), files: String(replacedFiles) }));
					if (skipped > 0) {
						notify(t('search.replaceSkipped', { count: String(skipped) }));
					}
				}
				// info 替换内容记入历史（去重置顶由 record 保证）
				record('replace', replacement);
				onAfterReplace();
				rerun();
			} finally {
				setReplaceBusy(false);
			}
		},
		[shell, replaceInActiveBuffer, replaceOptions, isDirtyTab, respectGitIgnore, respectExcludeSettings, notify, t, onAfterReplace, rerun, record, replacement],
	);

	/** 单条替换（激活缓冲优先，其余磁盘读改写；位置内容校验失败则提示重搜） */
	const handleReplaceMatch = useCallback(
		async (group: ContentSearchFileGroup, match: ContentSearchMatch) => {
			if (!shell || replaceBusy) {
				return;
			}
			setReplaceBusy(true);
			try {
				const expected = match.preview.slice(match.ranges[0]?.start ?? 0, match.ranges[0]?.end ?? 0);
				const applyOne = (text: string) => replaceOneMatch(text, replaceOptions, { line: match.line, ranges: match.ranges }, expected);
				// info 缓冲路径：位置校验失败（null）归一为 0 命中，由 stale 提示兜底
				const r = await replaceInActiveBuffer(group.rootKey, group.rel, (text) => applyOne(text) ?? { text, count: 0 });
				if (!r.handled) {
					if (isDirtyTab(group)) {
						notify(t('search.replaceSkippedOne'));
						return;
					}
					const read = (await shell.invoke('fs:readFile', group.rel, { rootKey: group.rootKey })) as {
						ok?: boolean;
						content?: string;
					};
					if (!read?.ok || typeof read.content !== 'string') {
						notify(t('search.replaceNoop'));
						return;
					}
					const applied = applyOne(read.content);
					if (!applied || applied.count === 0) {
						notify(t('search.replaceStale'));
						rerun();
						return;
					}
					const write = (await shell.invoke('fs:writeFile', group.rel, applied.text, '', { rootKey: group.rootKey })) as {
						ok?: boolean;
					};
					if (!write?.ok) {
						notify(t('search.replaceNoop'));
						return;
					}
				} else if (r.count === 0) {
					notify(t('search.replaceStale'));
					rerun();
					return;
				}
				rerun();
			} finally {
				setReplaceBusy(false);
			}
		},
		[shell, replaceBusy, replaceOptions, replaceInActiveBuffer, isDirtyTab, notify, t, rerun],
	);

	/** 文件级替换（预览弹层确认后按单文件批执行） */
	const handleReplaceFile = useCallback(
		(group: ContentSearchFileGroup) => {
			if (replaceBusy) {
				return;
			}
			setPreviewFiles([group]);
		},
		[replaceBusy],
	);

	/** 全部替换入口：打开预览（确认后执行；范围 = 移除后的过滤分组） */
	const handleReplaceAll = useCallback(() => {
		if (replaceBusy || filteredGroups.length === 0) {
			return;
		}
		setPreviewFiles(filteredGroups);
	}, [replaceBusy, filteredGroups]);

	/** 预览确认回调（executeReplace 复用） */
	const handlePreviewConfirm = useCallback(async () => {
		if (previewFiles) {
			await executeReplace(previewFiles);
		}
		setPreviewFiles(null);
	}, [previewFiles, executeReplace]);

	/** 正则错误态（输入框即时提示） */
	const regexInvalid = regexError != null;

	/** 文件类型预设 chip 点击：toggle include 输入框中对应 glob（复用 parseGlobs 同语义分隔） */
	const handleTogglePreset = useCallback(
		(glob: string) => {
			setInclude((prev) => toggleIncludePreset(prev, glob));
		},
		[],
	);

	/** 预设是否已激活（chip 高亮态，与 include 输入内容实时联动） */
	const presetActive = useCallback(
		(glob: string): boolean => include.split(/[\s,]+/).filter(Boolean).includes(glob),
		[include],
	);

	return (
		<>
			<div className="ref-search-panel">
				<div className="ref-search-input-row">
					<button
						type="button"
						className={`ref-search-replace-toggle ${replaceOpen ? 'is-open' : ''}`}
						aria-expanded={replaceOpen}
						title={t('search.toggleReplace')}
						onClick={() => setReplaceOpen(!replaceOpen)}
					>
						▸
					</button>
					<div className="ref-search-input-wrap">
						<input
							ref={queryInputRef}
							type="text"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							onKeyDown={handleQueryKeyDown}
							className={`ref-search-input ${regexInvalid ? 'is-invalid' : ''}`}
							placeholder={t('search.queryPlaceholder')}
							aria-label={t('app.tabSearch')}
						/>
						<div className="ref-search-switches">
							<button type="button" className={`ref-search-switch ${matchCase ? 'is-on' : ''}`} title={t('search.matchCase')} aria-pressed={matchCase} onClick={handleToggleMatchCase}>Aa</button>
							<button type="button" className={`ref-search-switch ${wholeWord ? 'is-on' : ''}`} title={t('search.wholeWord')} aria-pressed={wholeWord} onClick={handleToggleWholeWord}>ab</button>
							<button type="button" className={`ref-search-switch ${isRegex ? 'is-on' : ''}`} title={t('search.regex')} aria-pressed={isRegex} onClick={handleToggleRegex}>.*</button>
						</div>
					</div>
				</div>
				{replaceOpen ? (
					<div className="ref-search-input-row ref-search-input-row--replace">
						<span className="ref-search-replace-spacer" aria-hidden />
						<div className="ref-search-input-wrap">
							<input
								type="text"
								ref={replaceInputRef}
								value={replacement}
								onChange={(e) => setReplacement(e.target.value)}
								onKeyDown={handleReplaceKeyDown}
								className="ref-search-input"
								placeholder={t('search.replacePlaceholder')}
								aria-label={t('search.replacePlaceholder')}
							/>
							<div className="ref-search-switches">
								<button type="button" className={`ref-search-switch ${preserveCase ? 'is-on' : ''}`} title={t('search.preserveCase')} aria-pressed={preserveCase} onClick={() => setPreserveCase(!preserveCase)}>AB</button>
							</div>
						</div>
					</div>
				) : null}
				{globOpen ? (
					<>
						<input
							type="text"
							value={include}
							onChange={(e) => setInclude(e.target.value)}
							className="ref-search-glob-input"
							placeholder={t('search.includePlaceholder')}
							aria-label={t('search.includePlaceholder')}
						/>
						<div className="ref-search-preset-row" role="group" aria-label={t('search.includePresets')}>
							<span className="ref-search-preset-title">{t('search.includePresets')}</span>
							{SEARCH_INCLUDE_PRESETS.map((preset) => (
								<button
									key={preset.value}
									type="button"
									className={`ref-search-preset-chip${presetActive(preset.value) ? ' is-active' : ''}`}
									aria-pressed={presetActive(preset.value)}
									title={preset.value}
									onClick={() => handleTogglePreset(preset.value)}
								>
									{preset.label}
								</button>
							))}
						</div>
						<input
							type="text"
							value={exclude}
							onChange={(e) => setExclude(e.target.value)}
							className="ref-search-glob-input"
							placeholder={t('search.excludePlaceholder')}
							aria-label={t('search.excludePlaceholder')}
						/>
						<label className="ref-search-ignore-toggle">
							<input type="checkbox" checked={respectGitIgnore} onChange={(e) => handleToggleRespectGitIgnore(e.target.checked)} />
							{t('search.respectIgnoreFiles')}
						</label>
						<label className="ref-search-ignore-toggle">
							<input type="checkbox" checked={respectExcludeSettings} onChange={(e) => handleToggleRespectExcludeSettings(e.target.checked)} />
							{t('search.respectExcludeSettings')}
						</label>
						{openSettingsPage ? (
							<button
								type="button"
								className="ref-search-open-settings"
								title={t('search.openSettings')}
								onClick={() => openSettingsPage('search')}
							>
								{t('search.openSettings')}
							</button>
						) : null}
					</>
				) : null}
				<div className="ref-search-meta-row">
					<button
						type="button"
						className={`ref-search-glob-toggle ${contextLines > 0 ? 'is-open' : ''}`}
						aria-expanded={contextLines > 0}
						title={t('search.toggleContext')}
						onClick={() => setContextLines(contextLines > 0 ? 0 : 2)}
					>
						⋮
					</button>
					<button
						type="button"
						className={`ref-search-glob-toggle ${globOpen ? 'is-open' : ''}`}
						aria-expanded={globOpen}
						title={t('search.toggleInclude')}
						onClick={() => setGlobOpen(!globOpen)}
					>
						…
					</button>
					{query.trim() ? (
						regexInvalid ? (
							<span className="ref-search-regex-error" title={regexError ?? ''}>{t('search.regexErrorHint')}</span>
						) : (
							<span
								className="ref-search-summary"
								title={t('search.summaryTitle', { count: String(summary.hitCount), files: String(summary.fileCount) })}
							>
								{/* info 搜索进行中展示加载文案，避免与结果区 loading 卡片同时出现旧计数 */}
								{searching
									? t('search.searching')
									: `${t('search.resultsSummary', { count: String(summary.hitCount), files: String(summary.fileCount) })}${truncated ? ` · ${t('search.truncatedHint')}` : ''}`}
							</span>
						)
					) : null}
					{replaceOpen && query.trim() && !regexInvalid && !searching && filteredGroups.length > 0 ? (
						<button type="button" className="ref-search-replace-all" disabled={replaceBusy} onClick={handleReplaceAll}>
							{t('search.replaceAll')}
						</button>
					) : null}
					{query.trim() && !regexInvalid && !searching && filteredGroups.length > 0 ? (
						<span className="ref-search-meta-actions">
							<button
								type="button"
								className="ref-search-meta-btn"
								title={t('search.expandAll')}
								aria-label={t('search.expandAll')}
								onClick={() => listRef.current?.expandAll()}
							>
								⊞
							</button>
							<button
								type="button"
								className="ref-search-meta-btn"
								title={t('search.collapseAll')}
								aria-label={t('search.collapseAll')}
								onClick={() => listRef.current?.collapseAll()}
							>
								⊟
							</button>
							<button
								type="button"
								className="ref-search-meta-btn"
								title={t('search.copyAll')}
								aria-label={t('search.copyAll')}
								onClick={handleCopyAllResults}
							>
								⎘
							</button>
						</span>
					) : null}
				</div>
				{findScope ? (
					<div className="ref-search-scope-chip">
						<span className="ref-search-scope-text">
							{t('explorer.searchScopeLabel', { dir: findScope.dirRel || rootNameOf(findScope.rootKey) })}
						</span>
						<button type="button" className="ref-search-scope-clear" aria-label={t('common.cancel')} onClick={onClearFindScope}>
							×
						</button>
					</div>
				) : null}
				<div className="ref-search-results-wrap">
					{errors.length > 0 ? (
						<div className="ref-search-error-box" role="alert">
							<p className="ref-search-error-title">{t('search.errorHint')}</p>
							{errors.map((e, i) => (
								<p key={`${e.rootKey}:${i}`} className="ref-search-error-item">
									{e.rootKey ? `${rootNameOf(e.rootKey)}：${errorText(e.message)}` : errorText(e.message)}
								</p>
							))}
						</div>
					) : null}
					{searching && filteredGroups.length === 0 ? (
						// info 搜索进行中且尚无增量结果：结果区居中展示加载卡片
						<div className="ref-settings-open-loading" role="status" aria-live="polite">
							<span className="ref-settings-open-loading-spinner" aria-hidden />
							<span>{t('search.searching')}</span>
						</div>
					) : !query.trim() ? (
						<div className="ref-editor-sidebar-empty">
							<p className="ref-editor-sidebar-empty-copy">{t('search.searchHint')}</p>
						</div>
					) : regexInvalid ? (
						<div className="ref-editor-sidebar-empty">
							<p className="ref-editor-sidebar-empty-copy">{t('search.regexErrorHint')}</p>
						</div>
					) : groups.length === 0 ? (
						<div className="ref-editor-sidebar-empty">
							<p className="ref-editor-sidebar-empty-copy">{t('search.noResults')}</p>
						</div>
					) : filteredGroups.length === 0 ? (
						<div className="ref-editor-sidebar-empty">
							<p className="ref-editor-sidebar-empty-copy">{t('search.allDismissed')}</p>
						</div>
					) : (
						<>
							<SearchResultsList
								ref={listRef}
								groups={filteredGroups}
								onKeyDownCapture={handleResultsKeyDown}
								onOpenMatch={handleOpenMatch}
								onReplaceMatch={(g, m) => void handleReplaceMatch(g, m)}
								onReplaceFile={handleReplaceFile}
								onDismissMatch={handleDismissMatch}
								onDismissFile={handleDismissFile}
								replaceBusy={replaceBusy}
								rootNameOf={rootNameOf}
								replaceText={replaceOpen ? replacement : ''}
								showLineNumbers={showLineNumbers}
								onAddCursorsAtMatches={handleAddCursors}
							/>
							{searching ? (
								// info 流式搜索进行中：增量结果已可见，底部轻量 loading 行提示仍在扫描
								<div className="ref-search-streaming-hint" role="status">
									<span className="ref-settings-open-loading-spinner" aria-hidden />
									<span>{t('search.searching')}</span>
								</div>
							) : null}
						</>
					)}
				</div>
			</div>
			{previewFiles ? (
				<Suspense fallback={null}>
					<SearchReplacePreview
						shell={shell}
						files={previewFiles}
						replaceOptions={replaceOptions}
						onConfirm={() => handlePreviewConfirm()}
						onCancel={() => setPreviewFiles(null)}
					/>
				</Suspense>
			) : null}
		</>
	);
});

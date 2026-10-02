import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { EditorTab } from '../editor/EditorTabBar';
import { useContentSearch, type ContentSearchFileGroup, type ContentSearchMatch, type FindScope } from '../../hooks/useContentSearch';
import { useSearchHistory } from '../../hooks/useSearchHistory';
import { buildTextReplacer, replaceOneMatch, type TextReplaceOptions } from '../../utils/contentReplaceUtils';
import { byteOffsetToColumn } from '../../utils/searchMatchColumns';
import { SearchResultsList } from './SearchResultsList';
import { SearchReplacePreview } from './SearchReplacePreview';
import type { SettingsNavId } from '../../types/settingsNav';

type Shell = NonNullable<Window['yunaShell']>;

type Props = {
	shell: Shell | undefined;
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
};

/**
 * 全文搜索面板：查询/替换双输入 + 三开关 +
 * include/exclude + 分组树 + 计数 + 混合替换（预览确认 → 激活缓冲/磁盘双路执行）。
 */
export const SearchPanel = memo(function SearchPanel({
	shell,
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
}: Props) {
	const { t } = useI18n();
	// 查询与替换输入
	const [query, setQuery] = useState('');
	const [replacement, setReplacement] = useState('');
	// 三开关（大小写/整词/正则）+ 保留大小写替换
	const [matchCase, setMatchCase] = useState(false);
	const [wholeWord, setWholeWord] = useState(false);
	const [isRegex, setIsRegex] = useState(false);
	const [preserveCase, setPreserveCase] = useState(false);
	// 上下文行展开（0 = 关闭；2 = 命中前后 2 行）
	const [contextLines, setContextLines] = useState(0);
	// include/exclude 输入（空白分隔多 glob）与展开态
	const [include, setInclude] = useState('');
	const [exclude, setExclude] = useState('');
	const [globOpen, setGlobOpen] = useState(false);
	// 替换区展开态（VS Code 语义：点击箭头展开替换框）
	const [replaceOpen, setReplaceOpen] = useState(true);
	// 遵循 .gitignore（默认开启）
	const [respectGitIgnore, setRespectGitIgnore] = useState(true);
	// 替换预览范围（null = 未打开预览）
	const [previewFiles, setPreviewFiles] = useState<ContentSearchFileGroup[] | null>(null);
	// 替换执行进行中
	const [replaceBusy, setReplaceBusy] = useState(false);
	// 查询输入框 ref（seed 注入时聚焦）
	const queryInputRef = useRef<HTMLInputElement>(null);
	// 移除的匹配/文件（× 后不参与替换与计数；重搜后清空）
	const [dismissedMatches, setDismissedMatches] = useState<ReadonlySet<string>>(new Set());
	const [dismissedFiles, setDismissedFiles] = useState<ReadonlySet<string>>(new Set());

	/** 匹配唯一键（rootKey:rel:line:col） */
	const matchKeyOf = useCallback((g: ContentSearchFileGroup, m: ContentSearchMatch): string => `${g.rootKey}:${g.rel}:${m.line}:${m.col}`, []);
	/** 文件唯一键（rootKey:rel） */
	const fileKeyOf = useCallback((g: ContentSearchFileGroup): string => `${g.rootKey}:${g.rel}`, []);
	// 搜索历史（workspace 域四组；↑↓ 循环游标）
	const { history, record } = useSearchHistory(shell);
	const historyCursorRef = useRef(-1);

	const inputs = useMemo(
		() => ({ query, replacement, matchCase, wholeWord, isRegex, include, exclude, respectGitIgnore, contextLines }),
		[query, replacement, matchCase, wholeWord, isRegex, include, exclude, respectGitIgnore, contextLines],
	);
	const { groups, truncated, searching, regexError, errors, rerun } = useContentSearch({ shell, inputs, findScope, onRecord: record });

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
		[history.query],
	);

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
		[shell, replaceInActiveBuffer, replaceOptions, isDirtyTab, respectGitIgnore, notify, t, onAfterReplace, rerun, record, replacement],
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
							<button type="button" className={`ref-search-switch ${matchCase ? 'is-on' : ''}`} title={t('search.matchCase')} aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>Aa</button>
							<button type="button" className={`ref-search-switch ${wholeWord ? 'is-on' : ''}`} title={t('search.wholeWord')} aria-pressed={wholeWord} onClick={() => setWholeWord(!wholeWord)}>ab</button>
							<button type="button" className={`ref-search-switch ${isRegex ? 'is-on' : ''}`} title={t('search.regex')} aria-pressed={isRegex} onClick={() => setIsRegex(!isRegex)}>.*</button>
						</div>
					</div>
				</div>
				{replaceOpen ? (
					<div className="ref-search-input-row ref-search-input-row--replace">
						<span className="ref-search-replace-spacer" aria-hidden />
						<div className="ref-search-input-wrap">
							<input
								type="text"
								value={replacement}
								onChange={(e) => setReplacement(e.target.value)}
								className="ref-search-input"
								placeholder={t('search.replacePlaceholder')}
								aria-label={t('search.toggleReplace')}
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
						<input
							type="text"
							value={exclude}
							onChange={(e) => setExclude(e.target.value)}
							className="ref-search-glob-input"
							placeholder={t('search.excludePlaceholder')}
							aria-label={t('search.excludePlaceholder')}
						/>
						<label className="ref-search-ignore-toggle">
							<input type="checkbox" checked={respectGitIgnore} onChange={(e) => setRespectGitIgnore(e.target.checked)} />
							{t('search.respectGitIgnore')}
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
							<span className="ref-search-summary">
								{t('search.resultsSummary', { count: String(summary.hitCount), files: String(summary.fileCount) })}
								{truncated ? ` · ${t('search.truncatedHint')}` : ''}
								{searching ? ` · ${t('search.searching')}` : ''}
							</span>
						)
					) : null}
					{replaceOpen && query.trim() && !regexInvalid && filteredGroups.length > 0 ? (
						<button type="button" className="ref-search-replace-all" disabled={replaceBusy} onClick={handleReplaceAll}>
							{t('search.replaceAll')}
						</button>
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
						<div className="ref-search-error-box">
							<p className="ref-search-error-title">{t('search.errorHint')}</p>
							{errors.map((e) => (
								<p key={e.rootKey} className="ref-search-error-item">
									{e.rootKey}: {e.message}
								</p>
							))}
						</div>
					) : null}
					{!query.trim() ? (
						<div className="ref-editor-sidebar-empty">
							<p className="ref-editor-sidebar-empty-copy">{t('search.searchHint')}</p>
						</div>
					) : regexInvalid ? (
						<div className="ref-editor-sidebar-empty">
							<p className="ref-editor-sidebar-empty-copy">{t('search.regexErrorHint')}</p>
						</div>
					) : groups.length === 0 ? (
						<div className="ref-editor-sidebar-empty">
							<p className="ref-editor-sidebar-empty-copy">{searching ? t('search.searching') : t('search.noResults')}</p>
						</div>
					) : filteredGroups.length === 0 ? (
						<div className="ref-editor-sidebar-empty">
							<p className="ref-editor-sidebar-empty-copy">{t('search.allDismissed')}</p>
						</div>
					) : (
						<SearchResultsList
							groups={filteredGroups}
							onOpenMatch={handleOpenMatch}
							onReplaceMatch={(g, m) => void handleReplaceMatch(g, m)}
							onReplaceFile={handleReplaceFile}
							onDismissMatch={handleDismissMatch}
							onDismissFile={handleDismissFile}
							replaceBusy={replaceBusy}
							rootNameOf={rootNameOf}
						/>
					)}
				</div>
			</div>
			{previewFiles ? (
				<SearchReplacePreview
					shell={shell}
					files={previewFiles}
					replaceOptions={replaceOptions}
					onConfirm={() => handlePreviewConfirm()}
					onCancel={() => setPreviewFiles(null)}
				/>
			) : null}
		</>
	);
});

import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useI18n } from '../../i18n';
import type { ContentSearchFileGroup, ContentSearchMatch } from '../../hooks/useContentSearch';
import { extraLineCountOf, formatMatchForClipboard, lineNoTextOf, previewWithReplace, shouldShowLineNo } from '../../utils/searchResultFormat';

/** 结果文件组超过该数量时默认仅展开前 N 个（大结果折叠降噪） */
const COLLAPSE_THRESHOLD = 12;
/** 虚拟行高（px；head/line 统一固定 22px） */
const ROW_H = 22;
/** 虚拟滚动 overscan 行数 */
const OVERSCAN = 10;
/** 行 hover title 截断长度（超长文本会挤爆 tooltip） */
const TITLE_MAX = 999;

type Props = {
	/** 搜索结果分组（按文件；已过滤移除项） */
	groups: ContentSearchFileGroup[];
	/** 点击匹配行打开（编辑器 tab 携带 rootKey 与行号） */
	onOpenMatch: (group: ContentSearchFileGroup, match: ContentSearchMatch) => void;
	/** 单条替换（hover 按钮触发；替换后由父层重新搜索） */
	onReplaceMatch: (group: ContentSearchFileGroup, match: ContentSearchMatch) => void;
	/** 文件级替换（文件头按钮触发） */
	onReplaceFile: (group: ContentSearchFileGroup) => void;
	/** 移除单条匹配（不参与替换与计数） */
	onDismissMatch: (group: ContentSearchFileGroup, match: ContentSearchMatch) => void;
	/** 移除整个文件（不参与替换与计数） */
	onDismissFile: (group: ContentSearchFileGroup) => void;
	/** 替换进行中（行内按钮禁用） */
	replaceBusy: boolean;
	/** 多根展示名（rootKey → 展示名；主项目不出现在行内） */
	rootNameOf: (rootKey: string) => string;
	/** 替换文本（非空时在每个命中后内联展示替换结果） */
	replaceText: string;
	/** search.showLineNumbers：是否显示行号列（多行匹配的 +N 标记始终显示） */
	showLineNumbers: boolean;
	/** 全部光标放到结果处（当前选中文件的所有命中） */
	onAddCursorsAtMatches: (group: ContentSearchFileGroup) => void;
	/** 结果区捕获阶段按键（如 Ctrl+↑ 回到查询框；需在结果行自身处理前先响应） */
	onKeyDownCapture?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
};

/** 当前选中项（供父层执行打开/复制/多光标） */
export interface ActiveSearchMatch {
	group: ContentSearchFileGroup;
	match: ContentSearchMatch;
}

/** 命令式句柄：供父层快捷键（F4/Shift+F4/聚焦列表/展开折叠）驱动 */
export interface SearchResultsListHandle {
	/** 选中下一个结果（循环） */
	selectNext: () => void;
	/** 选中上一个结果（循环） */
	selectPrev: () => void;
	/** 焦点移入结果列表 */
	focusList: () => void;
	/** 读取当前选中项（无选中返回 null） */
	getActive: () => ActiveSearchMatch | null;
	/** 清除选中（结果集变化时调用，避免残留失效选中） */
	clearActive: () => void;
	/** 展开全部分组 */
	expandAll: () => void;
	/** 折叠全部分组 */
	collapseAll: () => void;
}

/** 展平后的虚拟节点（文件头 / 匹配行） */
type FlatNode =
	| { kind: 'head'; group: ContentSearchFileGroup; key: string }
	| { kind: 'line'; group: ContentSearchFileGroup; match: ContentSearchMatch; key: string };

/**
 * 按 ranges 切分 preview 为「原片段 + 命中片段」，并在每个命中后插入替换预览。
 * 替换文本为空时退化为纯高亮（与编辑器默认表现一致）。
 */
function HighlightedPreview({
	preview,
	ranges,
	replaceText,
}: {
	preview: string;
	ranges: Array<{ start: number; end: number }>;
	replaceText: string;
}) {
	const segments = useMemo(() => {
		const valid = ranges.filter((r) => r.start >= 0 && r.end > r.start && r.start < preview.length);
		if (valid.length === 0) {
			return null;
		}
		const parts: Array<{ text: string; hit: boolean }> = [];
		let cursor = 0;
		for (const r of valid) {
			if (r.start < cursor) {
				continue;
			}
			if (r.start > cursor) {
				parts.push({ text: preview.slice(cursor, r.start), hit: false });
			}
			parts.push({ text: preview.slice(r.start, Math.min(r.end, preview.length)), hit: true });
			cursor = Math.min(r.end, preview.length);
		}
		if (cursor < preview.length) {
			parts.push({ text: preview.slice(cursor), hit: false });
		}
		return parts;
	}, [preview, ranges]);
	if (!segments) {
		return <span className="ref-search-line-text">{preview}</span>;
	}
	return (
		<span className="ref-search-line-text">
			{segments.map((s, i) =>
				s.hit ? (
					<span key={i}>
						<mark className="ref-search-line-mark">{s.text}</mark>
						{replaceText ? <span className="ref-search-line-replace-inline">{replaceText}</span> : null}
					</span>
				) : (
					<span key={i}>{s.text}</span>
				),
			)}
		</span>
	);
}

/** 文件头行（memo：折叠切换/替换/移除各自独立重渲） */
const SearchGroupHeadRow = memo(function SearchGroupHeadRow({
	group,
	collapsed,
	rootName,
	replaceBusy,
	active,
	onToggle,
	onReplaceFile,
	onDismissFile,
}: {
	group: ContentSearchFileGroup;
	collapsed: boolean;
	rootName: string;
	replaceBusy: boolean;
	active: boolean;
	onToggle: () => void;
	onReplaceFile: () => void;
	onDismissFile: () => void;
}) {
	const { t } = useI18n();
	const dir = [rootName, group.rel.split('/').slice(0, -1).join('/')].filter(Boolean).join('/');
	return (
		<div className={`ref-search-group-head ${active ? 'is-active' : ''}`} style={{ height: ROW_H }}>
			<button
				type="button"
				className="ref-search-group-toggle"
				role="treeitem"
				aria-expanded={!collapsed}
				aria-level={1}
				aria-label={t('search.ariaFile', { path: group.rel, count: String(group.matches.length) })}
				onClick={onToggle}
			>
				<span className={`ref-search-group-chev ${collapsed ? 'is-collapsed' : ''}`}>▸</span>
				<span className="ref-search-group-name" title={group.rel}>{group.fileName}</span>
				<span className="ref-search-group-dir">{dir}</span>
				<span className="ref-search-group-count">{group.matches.length}</span>
			</button>
			<button
				type="button"
				className="ref-search-inline-btn ref-search-dismiss"
				title={t('search.replaceFile')}
				disabled={replaceBusy}
				onClick={onReplaceFile}
			>
				⤵
			</button>
			<button
				type="button"
				className="ref-search-inline-btn ref-search-dismiss"
				title={t('search.dismissFile')}
				disabled={replaceBusy}
				onClick={onDismissFile}
			>
				×
			</button>
		</div>
	);
});

/** 匹配行（memo：单条操作不触发全表重渲） */
const SearchMatchRow = memo(function SearchMatchRow({
	match,
	replaceBusy,
	active,
	showLineNumbers,
	replaceText,
	onActivate,
	onOpen,
	onReplace,
	onDismiss,
}: {
	match: ContentSearchMatch;
	replaceBusy: boolean;
	active: boolean;
	showLineNumbers: boolean;
	replaceText: string;
	onActivate: () => void;
	onOpen: () => void;
	onReplace: () => void;
	onDismiss: () => void;
}) {
	const { t } = useI18n();
	// info 多行匹配（跨行正则）：行号列追加 +N 标记，且该情况下行号列强制可见
	const extraLines = extraLineCountOf(match);
	const showLineNo = shouldShowLineNo(match, showLineNumbers);
	const lineNoText = lineNoTextOf(match, showLineNumbers);
	const rowTitle = previewWithReplace(match, replaceText).trim().slice(0, TITLE_MAX);
	return (
		<div
			className={`ref-search-line ${match.isContext ? 'ref-search-line--context' : ''} ${active ? 'is-active' : ''}`}
			style={{ height: ROW_H }}
			role="treeitem"
			aria-level={2}
			aria-selected={active}
			aria-label={t('search.ariaMatch', { line: String(match.line), text: match.preview.trim().slice(0, TITLE_MAX) })}
			onClick={onActivate}
			onDoubleClick={onOpen}
			title={rowTitle}
		>
			<span
				className={`ref-search-line-no ${showLineNo ? 'is-show' : ''}`}
				title={t('search.matchTitle', { line: String(match.line), extra: extraLines > 0 ? t('search.matchMoreLines', { count: String(extraLines) }) : '' })}
			>
				{lineNoText}
			</span>
			<HighlightedPreview preview={match.preview} ranges={match.ranges} replaceText={replaceText} />
			{match.isContext ? null : (
				<>
					<button
						type="button"
						className="ref-search-inline-btn ref-search-line-replace"
						title={t('search.replaceOne')}
						disabled={replaceBusy}
						onClick={(e) => {
							e.stopPropagation();
							onReplace();
						}}
					>
						⤵
					</button>
					<button
						type="button"
						className="ref-search-inline-btn ref-search-line-dismiss ref-search-dismiss"
						title={t('search.dismissMatch')}
						disabled={replaceBusy}
						onClick={(e) => {
							e.stopPropagation();
							onDismiss();
						}}
					>
						×
					</button>
				</>
			)}
		</div>
	);
});

/**
 * 搜索结果虚拟列表：分组展平为节点数组（大结果默认折叠超出阈值部分），
 * 经 @tanstack/react-virtual 仅渲染视口窗口行（1000+ 结果不再整表铺 DOM）。
 *
 * 键盘导航语义：
 * - F4 / Shift+F4 循环选中上/下一个结果（选中不打开文件）
 * - Enter 打开选中结果；双击行同样打开
 * - Ctrl+C 复制选中行（`行,列: 内容` 格式）；Shift+Alt+C 复制选中文件路径
 * - Ctrl+Shift+L 把选中文件的所有命中一次性放到编辑器光标处
 */
export const SearchResultsList = memo(
	forwardRef<SearchResultsListHandle, Props>(function SearchResultsList({
		groups,
		onOpenMatch,
		onReplaceMatch,
		onReplaceFile,
		onDismissMatch,
		onDismissFile,
		replaceBusy,
		rootNameOf,
		replaceText,
		showLineNumbers,
		onAddCursorsAtMatches,
		onKeyDownCapture,
	}, ref) {
		const { t } = useI18n();
		// 虚拟滚动容器
		const parentRef = useRef<HTMLDivElement>(null);
		// 空集合常量（避免 memo 重算）
		const EMPTY_SET: ReadonlySet<string> = useMemo(() => new Set(), []);
		// 默认折叠集合（结果组超阈值时仅前 N 个展开；结果集变化自动重算）
		const defaultCollapsed = useMemo(() => {
			if (groups.length <= COLLAPSE_THRESHOLD) {
				return EMPTY_SET;
			}
			const next = new Set<string>();
			groups.forEach((g, i) => {
				if (i >= COLLAPSE_THRESHOLD) {
					next.add(`${g.rootKey}:${g.rel}`);
				}
			});
			return next;
		}, [groups, EMPTY_SET]);
		// 用户手动展开/折叠覆盖（结果集重算后不残留生效键，无副作用）
		const [expandedOverrides, setExpandedOverrides] = useState<ReadonlySet<string>>(new Set());
		const [collapsedOverrides, setCollapsedOverrides] = useState<ReadonlySet<string>>(new Set());
		// 当前选中行 key（F4/点击设置；驱动高亮与命令作用对象）
		const [activeKey, setActiveKey] = useState<string | null>(null);

		// 生效折叠集合 = 默认折叠 − 手动展开 + 手动折叠
		const collapsedKeys = useMemo(() => {
			if (expandedOverrides.size === 0 && collapsedOverrides.size === 0) {
				return defaultCollapsed;
			}
			const next = new Set(defaultCollapsed);
			expandedOverrides.forEach((k) => next.delete(k));
			collapsedOverrides.forEach((k) => next.add(k));
			return next;
		}, [defaultCollapsed, expandedOverrides, collapsedOverrides]);

		/** 切换文件组折叠（记录用户覆盖，默认折叠不被写坏） */
		const toggleGroup = useCallback((key: string, collapsed: boolean) => {
			if (collapsed) {
				setExpandedOverrides((prev) => new Set(prev).add(key));
				setCollapsedOverrides((prev) => {
					if (!prev.has(key)) {
						return prev;
					}
					const next = new Set(prev);
					next.delete(key);
					return next;
				});
			} else {
				setCollapsedOverrides((prev) => new Set(prev).add(key));
				setExpandedOverrides((prev) => {
					if (!prev.has(key)) {
						return prev;
					}
					const next = new Set(prev);
					next.delete(key);
					return next;
				});
			}
		}, []);

		// 分组展平为虚拟节点（折叠组仅产生 head 节点）
		const flat = useMemo(() => {
			const nodes: FlatNode[] = [];
			for (const group of groups) {
				const key = `${group.rootKey}:${group.rel}`;
				nodes.push({ kind: 'head', group, key });
				if (!collapsedKeys.has(key)) {
					group.matches.forEach((match, mi) => {
						// info 用组内下标保证行 key 唯一（同一行多命中区间不会撞 key）
						nodes.push({ kind: 'line', group, match, key: `${key}:${match.line}:${mi}` });
					});
				}
			}
			return nodes;
		}, [groups, collapsedKeys]);

		// 可导航行下标（仅未折叠的命中行；上下文行不参与 F4 导航）
		const lineIndices = useMemo(() => {
			const out: number[] = [];
			flat.forEach((n, i) => {
				if (n.kind === 'line' && !n.match.isContext) {
					out.push(i);
				}
			});
			return out;
		}, [flat]);

		const virtualizer = useVirtualizer({
			count: flat.length,
			getScrollElement: () => parentRef.current,
			estimateSize: () => ROW_H,
			overscan: OVERSCAN,
		});

		// 选中行滚动进视口（虚拟列表只渲染窗口，未滚动则选中项不可见）
		useEffect(() => {
			if (!activeKey) {
				return;
			}
			const idx = flat.findIndex((n) => n.kind === 'line' && n.key === activeKey);
			if (idx >= 0) {
				virtualizer.scrollToIndex(idx, { align: 'auto' });
			}
		}, [activeKey, flat, virtualizer]);

		// 结果集变化后原选中可能已失效（被折叠/被移除/重新搜索），清除避免命令落到错行
		useEffect(() => {
			if (activeKey && !flat.some((n) => n.kind === 'line' && n.key === activeKey)) {
				setActiveKey(null);
			}
		}, [flat, activeKey]);

		/** 读取当前选中节点 */
		const readActive = useCallback((): ActiveSearchMatch | null => {
			if (!activeKey) {
				return null;
			}
			const node = flat.find((n) => n.kind === 'line' && n.key === activeKey);
			return node && node.kind === 'line' ? { group: node.group, match: node.match } : null;
		}, [activeKey, flat]);

		/** 循环选中第 n 个可导航行（n 越界按长度取模） */
		const selectNth = useCallback(
			(step: number) => {
				if (lineIndices.length === 0) {
					return;
				}
				const cur = activeKey ? lineIndices.findIndex((i) => flat[i]?.key === activeKey) : -1;
				// info cur=-1（无选中）时 step=1 落到首行，step=-1 落到末行
				const base = cur < 0 ? (step > 0 ? -1 : 0) : cur;
				const next = (base + step + lineIndices.length) % lineIndices.length;
				const node = flat[lineIndices[next]];
				if (node) {
					setActiveKey(node.key);
				}
			},
			[activeKey, flat, lineIndices],
		);

		useImperativeHandle(
			ref,
			(): SearchResultsListHandle => ({
				selectNext: () => selectNth(1),
				selectPrev: () => selectNth(-1),
				focusList: () => parentRef.current?.focus(),
				getActive: readActive,
				clearActive: () => setActiveKey(null),
				expandAll: () => {
					setExpandedOverrides(new Set());
					setCollapsedOverrides(new Set());
				},
				collapseAll: () => setCollapsedOverrides(new Set(groups.map((g) => `${g.rootKey}:${g.rel}`))),
			}),
			[selectNth, readActive, groups],
		);

		/** 选中并打开（Enter / 双击）；保留选中态，便于打开后继续用复制/多光标命令 */
		const openActiveOr = useCallback(
			(node: { group: ContentSearchFileGroup; match: ContentSearchMatch } | null) => {
				if (node) {
					onOpenMatch(node.group, node.match);
				}
			},
			[onOpenMatch],
		);

		/** 结果列表键盘：Enter 打开 / 复制类命令作用当前选中 */
		const handleListKeyDown = useCallback(
			(e: React.KeyboardEvent<HTMLDivElement>) => {
				const active = readActive();
				if (e.key === 'Enter') {
					e.preventDefault();
					openActiveOr(active);
					return;
				}
				// info 复制类快捷键仅在有选中时生效，且不在输入框上下文（容器本身即结果区）
				if (!active) {
					return;
				}
				const primary = e.ctrlKey || e.metaKey;
				// Ctrl+C 复制选中行
				if (primary && !e.shiftKey && !e.altKey && (e.key === 'c' || e.key === 'C')) {
					e.preventDefault();
					void writeClipboardText(formatMatchForClipboard(active.match));
					return;
				}
				// Shift+Alt+C / Ctrl+Alt+C 复制文件路径
				if (e.altKey && e.shiftKey && (e.key === 'c' || e.key === 'C')) {
					e.preventDefault();
					void writeClipboardText(active.group.rel);
					return;
				}
				if (primary && e.altKey && (e.key === 'c' || e.key === 'C')) {
					e.preventDefault();
					void writeClipboardText(active.group.rel);
					return;
				}
				// Ctrl+Shift+L 全部光标放到结果处
				if (primary && e.shiftKey && (e.key === 'l' || e.key === 'L')) {
					e.preventDefault();
					onAddCursorsAtMatches(active.group);
				}
			},
			[readActive, openActiveOr, onAddCursorsAtMatches],
		);

		// 当前选中行所属文件（用于文件头高亮）
		const activeGroupKey = useMemo(() => {
			if (!activeKey) {
				return null;
			}
			const node = flat.find((n) => n.kind === 'line' && n.key === activeKey);
			return node && node.kind === 'line' ? `${node.group.rootKey}:${node.group.rel}` : null;
		}, [activeKey, flat]);

		return (
			<div
				className="ref-search-results"
				ref={parentRef}
				tabIndex={0}
				role="tree"
				aria-label={t('search.resultsAriaLabel')}
				onKeyDownCapture={onKeyDownCapture}
				onKeyDown={handleListKeyDown}
			>
				<div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
					{virtualizer.getVirtualItems().map((vi) => {
						const node = flat[vi.index]!;
						return (
							<div
								key={node.key}
								data-index={vi.index}
								ref={virtualizer.measureElement}
								className="ref-search-virtual-item"
								style={{ transform: `translateY(${vi.start}px)` }}
							>
								{node.kind === 'head' ? (
									<SearchGroupHeadRow
										group={node.group}
										collapsed={collapsedKeys.has(node.key)}
										rootName={rootNameOf(node.group.rootKey)}
										replaceBusy={replaceBusy}
										active={activeGroupKey === node.key}
										onToggle={() => toggleGroup(node.key, collapsedKeys.has(node.key))}
										onReplaceFile={() => onReplaceFile(node.group)}
										onDismissFile={() => onDismissFile(node.group)}
									/>
								) : (
									<SearchMatchRow
										match={node.match}
										replaceBusy={replaceBusy}
										active={node.key === activeKey}
										showLineNumbers={showLineNumbers}
										replaceText={replaceText}
										onActivate={() => setActiveKey(node.key)}
										onOpen={() => openActiveOr({ group: node.group, match: node.match })}
										onReplace={() => onReplaceMatch(node.group, node.match)}
										onDismiss={() => onDismissMatch(node.group, node.match)}
									/>
								)}
							</div>
						);
					})}
				</div>
			</div>
		);
	}),
);

/** 写剪贴板（失败静默：复制是辅助动作，不该打断主流程） */
async function writeClipboardText(text: string): Promise<void> {
	try {
		// info 非安全上下文下 navigator.clipboard 可能整体缺失，需先判存
		const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
		if (!clipboard) {
			return;
		}
		await clipboard.writeText(text);
	} catch {
		// info 权限受限时忽略
	}
}

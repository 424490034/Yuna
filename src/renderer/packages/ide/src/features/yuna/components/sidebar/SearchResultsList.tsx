import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useI18n } from '../../i18n';
import type { ContentSearchFileGroup, ContentSearchMatch } from '../../hooks/useContentSearch';

/** 结果文件组超过该数量时默认仅展开前 N 个（大结果折叠降噪） */
const COLLAPSE_THRESHOLD = 12;
/** 虚拟行高（px；head/line 统一固定 22px） */
const ROW_H = 22;
/** 虚拟滚动 overscan 行数 */
const OVERSCAN = 10;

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
};

/** 展平后的虚拟节点（文件头 / 匹配行） */
type FlatNode =
	| { kind: 'head'; group: ContentSearchFileGroup; key: string }
	| { kind: 'line'; group: ContentSearchFileGroup; match: ContentSearchMatch; key: string };

/** 匹配区间高亮渲染：按 ranges 切分 preview 为原片段 + mark 片段 */
function HighlightedPreview({ preview, ranges }: { preview: string; ranges: Array<{ start: number; end: number }> }) {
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
			{segments.map((s, i) => (s.hit ? <mark key={i} className="ref-search-line-mark">{s.text}</mark> : <span key={i}>{s.text}</span>))}
		</span>
	);
}

/** 文件头行（memo：折叠切换/替换/移除各自独立重渲） */
const SearchGroupHeadRow = memo(function SearchGroupHeadRow({
	group,
	collapsed,
	rootName,
	replaceBusy,
	onToggle,
	onReplaceFile,
	onDismissFile,
}: {
	group: ContentSearchFileGroup;
	collapsed: boolean;
	rootName: string;
	replaceBusy: boolean;
	onToggle: () => void;
	onReplaceFile: () => void;
	onDismissFile: () => void;
}) {
	const { t } = useI18n();
	return (
		<div className="ref-search-group-head" style={{ height: ROW_H }}>
			<button type="button" className="ref-search-group-toggle" aria-expanded={!collapsed} onClick={onToggle}>
				<span className={`ref-search-group-chev ${collapsed ? 'is-collapsed' : ''}`}>▸</span>
				<span className="ref-search-group-name" title={group.rel}>{group.fileName}</span>
				<span className="ref-search-group-dir">{[rootName, group.rel.split('/').slice(0, -1).join('/')].filter(Boolean).join('/')}</span>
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
	group,
	match,
	replaceBusy,
	onOpen,
	onReplace,
	onDismiss,
}: {
	group: ContentSearchFileGroup;
	match: ContentSearchMatch;
	replaceBusy: boolean;
	onOpen: () => void;
	onReplace: () => void;
	onDismiss: () => void;
}) {
	const { t } = useI18n();
	return (
		<div
			className={`ref-search-line ${match.isContext ? 'ref-search-line--context' : ''}`}
			style={{ height: ROW_H }}
			onClick={onOpen}
			title={`${group.rel}:${match.line}`}
		>
			<span className="ref-search-line-no">{match.line}</span>
			<HighlightedPreview preview={match.preview} ranges={match.ranges} />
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
 */
export const SearchResultsList = memo(function SearchResultsList({
	groups,
	onOpenMatch,
	onReplaceMatch,
	onReplaceFile,
	onDismissMatch,
	onDismissFile,
	replaceBusy,
	rootNameOf,
}: Props) {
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
				for (const match of group.matches) {
					nodes.push({ kind: 'line', group, match, key: `${key}:${match.line}:${match.col}` });
				}
			}
		}
		return nodes;
	}, [groups, collapsedKeys]);

	const virtualizer = useVirtualizer({
		count: flat.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => ROW_H,
		overscan: OVERSCAN,
	});

	return (
		<div className="ref-search-results" ref={parentRef}>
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
									onToggle={() => toggleGroup(node.key, collapsedKeys.has(node.key))}
									onReplaceFile={() => onReplaceFile(node.group)}
									onDismissFile={() => onDismissFile(node.group)}
								/>
							) : (
								<SearchMatchRow
									group={node.group}
									match={node.match}
									replaceBusy={replaceBusy}
									onOpen={() => onOpenMatch(node.group, node.match)}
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
});

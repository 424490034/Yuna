import {
	Fragment,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
	type ReactNode,
} from 'react';
import { IconChevron } from '../../common/icons';
import { FileTypeIcon } from '../../common/fileTypeIcons';
import { buildScmTree, sortScmPaths, type ScmTreeNode } from '../../../utils/scmResourceTree';
import { moveFocus } from '../../../utils/scmSelection';
import {
	computeScmTreeVirtualWindow,
	createInitialScmTreeVirtualWindow,
	SCM_TREE_ROW_HEIGHT,
	SCM_TREE_VIRTUALIZE_THRESHOLD,
	type ScmTreeVirtualWindow,
} from './scmTreeVirtualWindow';
import type { ScmGroup, ScmResource, ScmSortKey, ScmViewMode } from './types';

/** 树选择上下文 */
export interface ScmResourceTreeSelection {
	/** 已选中路径集合 */
	selected: ReadonlySet<string>;
	/** 当前焦点路径 */
	focusRel: string | null;
	/** 行点击（含修饰键分流） */
	onRowClick(rel: string, event: ReactMouseEvent): void;
	/** 移动焦点 */
	onMoveFocus(rel: string | null): void;
	/** 全选 */
	onSelectAll(): void;
	/** 清空选择 */
	onClear(): void;
}

/** 文件夹无障碍文案 */
export interface ScmResourceTreeLabels {
	/** 文件夹 */
	folder: string;
	/** 展开 */
	expand: string;
	/** 折叠 */
	collapse: string;
}

/** 资源树组件入参 */
export interface ScmResourceTreeProps {
	/** 分组数据 */
	group: ScmGroup;
	/** 视图模式 */
	viewMode: ScmViewMode;
	/** 列表排序键 */
	sortKey: ScmSortKey;
	/** 选择上下文 */
	selection: ScmResourceTreeSelection;
	/** 行渲染器 */
	renderRow(resource: ScmResource, depth: number, showDir: boolean): ReactNode;
	/** 文件夹无障碍文案 */
	labels: ScmResourceTreeLabels;
	/** 空态文案 */
	emptyLabel: string;
	/** 目录行内动作（入参为该目录下全部文件路径） */
	renderFolderActions?(dirRels: string[]): ReactNode;
	/** 范围选择（Shift 导航） */
	onRangeSelect(rel: string): void;
	/** 切换焦点行选中态 */
	onToggleFocus(rel: string): void;
	/** 自动定位目标行 */
	revealRel?: string;
	/** 自动定位信号（目标未变也能再次触发） */
	revealToken?: number;
	/** 树模式是否压缩单链目录（默认压缩） */
	compactFolders?: boolean;
}

/** 键盘可见行 */
interface ScmVisibleNode {
	/** 完整相对路径 */
	rel: string;
	/** 展示名 */
	name: string;
	/** 是否目录 */
	isDirectory: boolean;
	/** 缩进层级 */
	depth: number;
	/** 父目录路径 */
	parentRel: string | null;
	/** 文件资源（目录为空） */
	resource?: ScmResource;
}

/** 路径归一化（统一正斜杠） */
function normalizeRel(rel: string): string {
	return rel.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
}

/** 取文件名 */
function baseName(rel: string): string {
	return normalizeRel(rel).split('/').pop() ?? rel;
}

/** 深度优先展开可见节点（折叠目录跳过子级） */
function flattenNodes(
	nodes: readonly ScmTreeNode[],
	depth: number,
	parentRel: string | null,
	collapsed: ReadonlySet<string>,
	resources: ReadonlyMap<string, ScmResource>,
	out: ScmVisibleNode[],
): void {
	for (const node of nodes) {
		out.push({
			rel: node.rel,
			name: node.name,
			isDirectory: node.isDirectory,
			depth,
			parentRel,
			resource: node.isDirectory ? undefined : resources.get(node.rel),
		});
		if (node.isDirectory && !collapsed.has(node.rel)) {
			flattenNodes(node.children, depth + 1, node.rel, collapsed, resources, out);
		}
	}
}

/** 收集目录下全部文件路径 */
function collectFileRels(nodes: readonly ScmTreeNode[]): string[] {
	const out: string[] = [];
	const walk = (list: readonly ScmTreeNode[]) => {
		for (const node of list) {
			if (node.isDirectory) {
				walk(node.children);
			} else {
				out.push(node.rel);
			}
		}
	};
	walk(nodes);
	return out;
}

/** 渲染层级缩进占位（每级 8px 由样式控制） */
function renderIndent(depth: number): ReactNode {
	if (depth <= 0) {
		return null;
	}
	return Array.from({ length: depth }, (_, index) => (
		<span key={index} className="ref-scmv-indent-guide" aria-hidden />
	));
}

/** 资源树：树/列表两种模式、目录折叠与键盘导览 */
export function ScmResourceTree({
	group,
	viewMode,
	sortKey,
	selection,
	renderRow,
	labels,
	emptyLabel,
	renderFolderActions,
	onRangeSelect,
	onToggleFocus,
	revealRel,
	revealToken,
	compactFolders = true,
}: ScmResourceTreeProps) {
	const isList = viewMode === 'list';
	const { focusRel, selected, onMoveFocus, onSelectAll, onClear } = selection;
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
	const typeBufferRef = useRef<{ text: string; timer: number | null }>({ text: '', timer: null });
	// 树容器引用（自动定位滚动限定在本组）
	const treeRef = useRef<HTMLDivElement>(null);
	// 焦点移动回调最新引用（避免定位副作用依赖函数身份）
	const moveFocusRef = useRef(onMoveFocus);
	moveFocusRef.current = onMoveFocus;
	// 已消费的定位信号（数据刷新但目标未变时不重复抢焦点）
	const consumedRevealRef = useRef<string | null>(null);

	// 相对路径到资源的映射（树节点与资源路径以正斜杠建立关联）
	const resourcesByRel = useMemo(() => {
		const map = new Map<string, ScmResource>();
		for (const resource of group.resources) {
			map.set(normalizeRel(resource.rel), resource);
		}
		return map;
	}, [group.resources]);

	// 树模式构建压缩目录树；列表模式无需建树
	const tree = useMemo(
		() => (isList ? [] : buildScmTree(group.resources.map((resource) => normalizeRel(resource.rel)), compactFolders)),
		[group.resources, isList, compactFolders],
	);

	// 目录路径到其下文件路径集合（目录行动作入参）
	const folderFiles = useMemo(() => {
		const map = new Map<string, string[]>();
		const walk = (nodes: readonly ScmTreeNode[]) => {
			for (const node of nodes) {
				if (!node.isDirectory) {
					continue;
				}
				map.set(node.rel, collectFileRels(node.children));
				walk(node.children);
			}
		};
		walk(tree);
		return map;
	}, [tree]);

	// 树模式可见节点（受折叠态影响）
	const visibleNodes = useMemo(() => {
		const out: ScmVisibleNode[] = [];
		flattenNodes(tree, 0, null, collapsed, resourcesByRel, out);
		return out;
	}, [tree, collapsed, resourcesByRel]);

	// 列表模式排序后的资源
	const sortedResources = useMemo(() => {
		if (!isList) {
			return [];
		}
		const labelByRel = new Map<string, string>();
		for (const resource of group.resources) {
			labelByRel.set(normalizeRel(resource.rel), resource.label);
		}
		const paths = sortScmPaths(
			group.resources.map((resource) => normalizeRel(resource.rel)),
			sortKey,
			(rel) => labelByRel.get(rel) ?? '',
		);
		const out: ScmResource[] = [];
		for (const rel of paths) {
			const resource = resourcesByRel.get(rel);
			if (resource) {
				out.push(resource);
			}
		}
		return out;
	}, [isList, group.resources, sortKey, resourcesByRel]);

	// 键盘导览用的可见序列（列表模式为排序后的平铺行）
	const navNodes = useMemo<ScmVisibleNode[]>(() => {
		if (!isList) {
			return visibleNodes;
		}
		return sortedResources.map((resource) => {
			const rel = normalizeRel(resource.rel);
			return {
				rel,
				name: baseName(rel),
				isDirectory: false,
				depth: -1,
				parentRel: null,
				resource,
			};
		});
	}, [isList, visibleNodes, sortedResources]);
	// 最新导航序列引用：自动定位的 rAF 中需要读取展开目录后的新序列
	const navNodesRef = useRef(navNodes);
	navNodesRef.current = navNodes;
	// 当前可见行数（树模式为折叠后的节点，列表模式为排序后的资源）
	const rowCount = isList ? sortedResources.length : visibleNodes.length;
	// 虚拟窗口状态：首帧只渲染有限行，避免第一次 render 即挂载全量变更行
	const [virtualWindow, setVirtualWindow] = useState<ScmTreeVirtualWindow>(() =>
		createInitialScmTreeVirtualWindow(rowCount),
	);
	// 最近一次虚拟窗口引用，避免同一窗口重复 setState
	const virtualWindowRef = useRef(virtualWindow);
	virtualWindowRef.current = virtualWindow;

	/** 按滚动容器当前位置重算虚拟窗口（不在标准滚动容器内时保持全量） */
	const updateVirtualWindow = useCallback(() => {
		const treeEl = treeRef.current;
		const count = isList ? sortedResources.length : visibleNodes.length;
		if (!treeEl) {
			return;
		}
		const scrollEl = treeEl.closest('.ref-scm-changes-body') as HTMLElement | null;
		let next: ScmTreeVirtualWindow;
		if (!scrollEl) {
			next = computeScmTreeVirtualWindow({
				itemCount: count,
				viewportTop: 0,
				viewportHeight: 0,
				treeTop: 0,
			});
		} else {
			// info 视图隐藏时滚动容器高度为 0：保留上一次窗口，不能退化为全量渲染
			if (scrollEl.clientHeight <= 0) {
				return;
			}
			const scrollRect = scrollEl.getBoundingClientRect();
			const treeRect = treeEl.getBoundingClientRect();
			next = computeScmTreeVirtualWindow({
				itemCount: count,
				viewportTop: scrollEl.scrollTop,
				viewportHeight: scrollEl.clientHeight,
				treeTop: treeRect.top - scrollRect.top + scrollEl.scrollTop,
			});
		}
		const prev = virtualWindowRef.current;
		if (
			prev.start === next.start &&
			prev.end === next.end &&
			prev.virtualized === next.virtualized &&
			prev.topSpacer === next.topSpacer &&
			prev.bottomSpacer === next.bottomSpacer
		) {
			return;
		}
		virtualWindowRef.current = next;
		setVirtualWindow(next);
	}, [isList, sortedResources.length, visibleNodes.length]);
	// 自动定位 effect 的稳定引用：目录展开导致行数变化时不能重跑并取消已排队的 rAF
	const updateVirtualWindowRef = useRef(updateVirtualWindow);
	updateVirtualWindowRef.current = updateVirtualWindow;

	// 滚动/尺寸变化时更新窗口；卸载时释放监听
	useLayoutEffect(() => {
		const treeEl = treeRef.current;
		if (!treeEl) {
			return undefined;
		}
		const scrollEl = treeEl.closest('.ref-scm-changes-body') as HTMLElement | null;
		updateVirtualWindow();
		if (!scrollEl) {
			return undefined;
		}
		const handleScroll = (): void => {
			updateVirtualWindow();
		};
		scrollEl.addEventListener('scroll', handleScroll, { passive: true });
		const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleScroll) : null;
		observer?.observe(scrollEl);
		return () => {
			scrollEl.removeEventListener('scroll', handleScroll);
			observer?.disconnect();
		};
	}, [updateVirtualWindow]);

	// 每次渲染后同步树偏移（上方分组展开/收起会移动树的位置）；窗口不变时不会触发重渲染
	useLayoutEffect(() => {
		updateVirtualWindow();
	});

	// 自动定位：展开祖先目录后滚动并聚焦目标行（目标不在本组时不做任何事）
	useEffect(() => {
		if (!revealRel) {
			return;
		}
		const target = normalizeRel(revealRel);
		if (!resourcesByRel.has(target)) {
			return;
		}
		const key = `${target}#${revealToken ?? 0}`;
		if (consumedRevealRef.current === key) {
			return;
		}
		consumedRevealRef.current = key;
		if (!isList) {
			const segments = target.split('/');
			if (segments.length > 1) {
				const ancestors: string[] = [];
				let prefix = '';
				for (let index = 0; index < segments.length - 1; index += 1) {
					prefix = prefix ? `${prefix}/${segments[index]}` : segments[index]!;
					ancestors.push(prefix);
				}
				setCollapsed((prev) => {
					const next = new Set(prev);
					let changed = false;
					for (const ancestor of ancestors) {
						if (next.delete(ancestor)) {
							changed = true;
						}
					}
					return changed ? next : prev;
				});
			}
		}
		const frame = window.requestAnimationFrame(() => {
			/** 查找并定位目标行（虚拟窗口更新后再尝试） */
			const focusTargetRow = (): void => {
				const rows = treeRef.current?.querySelectorAll<HTMLElement>('.ref-scmv-row');
				if (!rows) {
					return;
				}
				const row = Array.from(rows).find((item) => normalizeRel(item.dataset.rel ?? '') === target);
				if (!row) {
					return;
				}
				row.scrollIntoView({ block: 'nearest' });
				moveFocusRef.current(target);
			};
			const treeEl = treeRef.current;
			const scrollEl = treeEl?.closest('.ref-scm-changes-body') as HTMLElement | null;
			const latestNodes = navNodesRef.current;
			if (treeEl && scrollEl && latestNodes.length > SCM_TREE_VIRTUALIZE_THRESHOLD) {
				const index = latestNodes.findIndex((node) => node.rel === target);
				if (index >= 0) {
					const scrollRect = scrollEl.getBoundingClientRect();
					const treeRect = treeEl.getBoundingClientRect();
					const treeTop = treeRect.top - scrollRect.top + scrollEl.scrollTop;
					const rowTop = treeTop + index * SCM_TREE_ROW_HEIGHT;
					const rowBottom = rowTop + SCM_TREE_ROW_HEIGHT;
					const viewTop = scrollEl.scrollTop;
					const viewBottom = viewTop + scrollEl.clientHeight;
					if (rowTop < viewTop || rowBottom > viewBottom) {
						scrollEl.scrollTop = Math.max(
							0,
							rowTop - Math.max(0, (scrollEl.clientHeight - SCM_TREE_ROW_HEIGHT) / 2),
						);
						updateVirtualWindowRef.current();
						// info 等虚拟窗口渲染出目标行后再聚焦
						window.requestAnimationFrame(focusTargetRow);
						return;
					}
				}
			}
			focusTargetRow();
		});
		return () => window.cancelAnimationFrame(frame);
	}, [revealRel, revealToken, isList, resourcesByRel]);

	/** 切换目录折叠 */
	const toggleDir = useCallback((rel: string) => {
		setCollapsed((prev) => {
			const next = new Set(prev);
			if (next.has(rel)) {
				next.delete(rel);
			} else {
				next.add(rel);
			}
			return next;
		});
	}, []);

	/** 应用焦点移动并处理 Shift 范围选择 */
	const applyFocus = useCallback(
		(rel: string | null, shift: boolean) => {
			if (!rel) {
				return;
			}
			if (shift) {
				onRangeSelect(rel);
			}
			onMoveFocus(rel);
		},
		[onMoveFocus, onRangeSelect],
	);

	/** 前缀匹配跳转：从当前焦点之后查找首个匹配行 */
	const handleTypeAhead = useCallback(
		(char: string) => {
			const buffer = typeBufferRef.current;
			if (buffer.timer !== null) {
				window.clearTimeout(buffer.timer);
			}
			buffer.text += char.toLowerCase();
			buffer.timer = window.setTimeout(() => {
				buffer.text = '';
				buffer.timer = null;
			}, 500);
			if (navNodes.length === 0) {
				return;
			}
			const current = navNodes.findIndex((node) => node.rel === focusRel);
			const start = current >= 0 ? current + 1 : 0;
			for (let offset = 0; offset < navNodes.length; offset += 1) {
				const node = navNodes[(start + offset) % navNodes.length]!;
				if (node.name.toLowerCase().startsWith(buffer.text)) {
					onMoveFocus(node.rel);
					return;
				}
			}
		},
		[navNodes, focusRel, onMoveFocus],
	);

	/** 键盘导览：移动、折叠、全选与首字符跳转 */
	const handleKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			const rels = navNodes.map((node) => node.rel);
			const index = focusRel ? rels.indexOf(focusRel) : -1;
			const current = index >= 0 ? navNodes[index] : undefined;
			if (event.ctrlKey || event.metaKey) {
				if (event.key.toLowerCase() === 'a') {
					event.preventDefault();
					onSelectAll();
					return;
				}
				if (event.key === ' ') {
					event.preventDefault();
					if (focusRel) {
						onToggleFocus(focusRel);
					}
					return;
				}
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				onClear();
				return;
			}
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				const target = moveFocus(rels, focusRel, event.key === 'ArrowDown' ? 1 : -1);
				applyFocus(target, event.shiftKey);
				return;
			}
			if (event.key === 'Home' || event.key === 'End') {
				event.preventDefault();
				const target = event.key === 'Home' ? navNodes[0] : navNodes[navNodes.length - 1];
				applyFocus(target?.rel ?? null, event.shiftKey);
				return;
			}
			if (event.key === 'PageDown' || event.key === 'PageUp') {
				event.preventDefault();
				if (navNodes.length === 0) {
					return;
				}
				const delta = event.key === 'PageDown' ? 10 : -10;
				const base = index >= 0 ? index : delta > 0 ? -1 : navNodes.length;
				const next = Math.max(0, Math.min(navNodes.length - 1, base + delta));
				applyFocus(navNodes[next]?.rel ?? null, event.shiftKey);
				return;
			}
			if (event.key === 'ArrowLeft') {
				event.preventDefault();
				if (!current) {
					return;
				}
				if (current.isDirectory && !collapsed.has(current.rel)) {
					toggleDir(current.rel);
					return;
				}
				if (current.parentRel) {
					applyFocus(current.parentRel, event.shiftKey);
				}
				return;
			}
			if (event.key === 'ArrowRight') {
				event.preventDefault();
				if (!current || !current.isDirectory) {
					return;
				}
				if (collapsed.has(current.rel)) {
					toggleDir(current.rel);
					return;
				}
				const firstChild = navNodes[index + 1];
				if (firstChild && firstChild.parentRel === current.rel) {
					applyFocus(firstChild.rel, event.shiftKey);
				}
				return;
			}
			if (event.key === ' ') {
				if (current?.isDirectory) {
					event.preventDefault();
					toggleDir(current.rel);
				}
				return;
			}
			if (event.key.length === 1 && !event.altKey) {
				handleTypeAhead(event.key);
			}
		},
		[applyFocus, collapsed, focusRel, handleTypeAhead, navNodes, onClear, onSelectAll, onToggleFocus, toggleDir],
	);

	// 卸载时清理按键缓冲计时器
	useEffect(
		() => () => {
			const timer = typeBufferRef.current.timer;
			if (timer !== null) {
				window.clearTimeout(timer);
			}
		},
		[],
	);

	const isEmpty = group.resources.length === 0;
	// 数据量在本帧刚跨过阈值时先用安全窗口，不等布局 effect，避免瞬时全量挂载
	let effectiveWindow = virtualWindow;
	if (rowCount <= SCM_TREE_VIRTUALIZE_THRESHOLD) {
		effectiveWindow = { start: 0, end: rowCount, virtualized: false, topSpacer: 0, bottomSpacer: 0 };
	} else if (!virtualWindow.virtualized) {
		effectiveWindow = createInitialScmTreeVirtualWindow(rowCount);
	}
	// 虚拟窗口仅对超大分组生效：渲染区间与上下占位保持滚动总高度不变
	const listStart = effectiveWindow.virtualized ? Math.min(effectiveWindow.start, sortedResources.length) : 0;
	const listEnd = effectiveWindow.virtualized
		? Math.min(Math.max(effectiveWindow.end, listStart), sortedResources.length)
		: sortedResources.length;
	const nodeStart = effectiveWindow.virtualized ? Math.min(effectiveWindow.start, visibleNodes.length) : 0;
	const nodeEnd = effectiveWindow.virtualized
		? Math.min(Math.max(effectiveWindow.end, nodeStart), visibleNodes.length)
		: visibleNodes.length;
	const virtualPadding =
		effectiveWindow.virtualized && (effectiveWindow.topSpacer > 0 || effectiveWindow.bottomSpacer > 0)
			? { paddingTop: `${effectiveWindow.topSpacer}px`, paddingBottom: `${effectiveWindow.bottomSpacer}px` }
			: undefined;

	return (
		<div
			ref={treeRef}
			className={`ref-scmv-tree${isList ? ' is-list' : ''}${isEmpty ? ' is-empty' : ''}`}
			role="tree"
			aria-multiselectable
			data-group={group.id}
			style={virtualPadding}
			onKeyDown={handleKeyDown}
		>
			{isEmpty ? <div className="ref-scmv-group-empty">{emptyLabel}</div> : null}
			{!isEmpty && isList
				? sortedResources.slice(listStart, listEnd).map((resource) => (
						<Fragment key={resource.rel}>{renderRow(resource, -1, true)}</Fragment>
					))
				: null}
			{!isEmpty && !isList
				? visibleNodes.slice(nodeStart, nodeEnd).map((node) => {
						if (!node.isDirectory) {
							if (!node.resource) {
								return null;
							}
							return <Fragment key={node.rel}>{renderRow(node.resource, node.depth, false)}</Fragment>;
						}
						const isCollapsed = collapsed.has(node.rel);
						return (
							<div
								key={node.rel}
								className={`ref-scmv-dir-row${isCollapsed ? ' is-collapsed' : ''}`}
								role="treeitem"
								aria-expanded={!isCollapsed}
								aria-level={node.depth + 1}
								aria-selected={selected.has(node.rel)}
								aria-label={`${labels.folder} ${node.name}`}
								tabIndex={focusRel === node.rel ? 0 : -1}
								data-dir={node.rel}
								title={node.rel}
								onClick={() => onMoveFocus(node.rel)}
								onKeyDown={(event) => {
									if (event.key === 'Enter' || event.key === ' ') {
										event.preventDefault();
										event.stopPropagation();
										toggleDir(node.rel);
									}
								}}
							>
								{renderIndent(node.depth)}
								<button
									type="button"
									className={`ref-scmv-dir-twistie${isCollapsed ? ' is-collapsed' : ''}`}
									aria-label={isCollapsed ? labels.expand : labels.collapse}
									title={isCollapsed ? labels.expand : labels.collapse}
									onClick={(event) => {
										// 箭头只切换折叠，不改变焦点
										event.stopPropagation();
										toggleDir(node.rel);
									}}
								>
									<IconChevron className={`ref-scmv-twistie${isCollapsed ? ' is-collapsed' : ''}`} />
								</button>
								<FileTypeIcon fileName={node.name} isDirectory />
								<span className="ref-scmv-dir-name">{node.name}</span>
								{renderFolderActions ? (
									<div className="ref-scmv-dir-actions">
										{renderFolderActions(folderFiles.get(node.rel) ?? [])}
									</div>
								) : null}
							</div>
						);
					})
				: null}
		</div>
	);
}

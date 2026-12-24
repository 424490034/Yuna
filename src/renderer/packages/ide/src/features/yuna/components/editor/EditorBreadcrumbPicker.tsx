/**
 * EditorBreadcrumbPicker — 面包屑轻量浮层（目录兄弟条目 / 文件内符号复用）。
 *
 * 交互：fuzzy 过滤输入框（命中高亮）、条目带文件/kind 图标、
 * Alt+Enter 在侧边组打开选中项、键盘 ↑↓/Home/End/Enter 导航。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnchoredPopover } from '../common/AnchoredPopover';
import { fuzzyMatchRanges } from '../../../../../../agent-chat/src/explorer/explorerFilterCore';
import { movePickerSelection } from '../../utils/breadcrumbSymbols';
import { BreadcrumbFileIcon } from './BreadcrumbFileIcon';
import { BreadcrumbSymbolIcon } from './BreadcrumbSymbolIcon';

/** 浮层条目（路径条目或符号条目的统一形态） */
export interface BreadcrumbPickerItem {
	/** 唯一键（同列表内不重复） */
	key: string;
	/** 主文案 */
	label: string;
	/** 次文案（符号种类 / 文件相对目录） */
	detail?: string;
	/** 是否目录（路径条目专用：决定文件/目录图标） */
	isDirectory?: boolean;
	/** 符号种类（符号条目专用：决定 kind 图标） */
	symbolKind?: string;
}

/** 浮层组件 props */
interface EditorBreadcrumbPickerProps {
	/** 锚点元素（浮层贴其边缘展开） */
	anchorEl: HTMLElement | null;
	/** 条目列表（空数组不渲染行） */
	items: BreadcrumbPickerItem[];
	/** 标题（浮层顶部提示，如「选择同级条目」「符号」） */
	title: string;
	/** 选中回调（第二参数 aside=true 表示侧边组打开） */
	onPick: (item: BreadcrumbPickerItem, aside: boolean) => void;
	/** 关闭回调（Esc / 点击外部） */
	onClose: () => void;
}

/** 键盘导航关注的按键集合（命中才拦截默认行为） */
const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

/** 面包屑轻量浮层（fuzzy 过滤 + 图标 + 键盘导航 + Alt 侧边打开） */
export function EditorBreadcrumbPicker({
	anchorEl,
	items,
	title,
	onPick,
	onClose,
}: EditorBreadcrumbPickerProps) {
	// 当前键盘选中索引
	const [selected, setSelected] = useState(0);
	// 过滤关键词（空 = 全量）
	const [filter, setFilter] = useState('');
	// 选中行引用（键盘移动后滚动到可见）
	const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

	// fuzzy 过滤后的条目（label 命中才保留）
	const filtered = useMemo(() => {
		const query = filter.trim();
		if (!query) {
			return items;
		}
		return items.filter((item) => fuzzyMatchRanges(item.label, query).length > 0);
	}, [items, filter]);

	// 打开/列表变化时重置选中到首项
	useEffect(() => {
		setSelected(0);
	}, [filtered]);

	// 键盘移动后滚动选中行到可见
	useEffect(() => {
		rowRefs.current.get(selected)?.scrollIntoView({ block: 'nearest' });
	}, [selected]);

	// 键盘导航（↑↓/Home/End 移动，Enter 选中，Alt+Enter 侧边打开，Esc 关闭）
	const onKeyDown = useCallback(
		(e: React.KeyboardEvent) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				e.stopPropagation();
				const item = filtered[selected];
				if (item) {
					onPick(item, e.altKey);
				}
				return;
			}
			if (NAV_KEYS.has(e.key)) {
				e.preventDefault();
				e.stopPropagation();
				setSelected((cur) => movePickerSelection(cur, e.key, filtered.length));
			}
		},
		[filtered, selected, onPick]
	);

	// 输入框键盘事件代理：容器 onKeyDown 在 input 聚焦时不触发（focus 在子元素），需单独桥接
	const onFilterKeyDown = useCallback(
		(e: React.KeyboardEvent) => {
			onKeyDown(e);
		},
		[onKeyDown]
	);

	// 点击行选中（aside=false 主区打开）
	const handleRowClick = useCallback(
		(item: BreadcrumbPickerItem, aside: boolean) => {
			onPick(item, aside);
		},
		[onPick]
	);

	// 渲染条目图标（符号条目 kind 图标 / 路径条目文件目录图标）
	const renderItemIcon = useCallback((item: BreadcrumbPickerItem) => {
		if (item.symbolKind) {
			return <BreadcrumbSymbolIcon kind={item.symbolKind} />;
		}
		if (item.isDirectory != null) {
			return <BreadcrumbFileIcon name={item.label} isDirectory={item.isDirectory} />;
		}
		return null;
	}, []);

	return (
		<AnchoredPopover
			anchorEl={anchorEl}
			onClose={onClose}
			className="ref-bc-picker"
			estimatedWidth={280}
			estimatedHeight={240}
		>
			{/* 键盘焦点容器：tabIndex 保证键盘 ↑↓/Enter 导航可达（列表行 button 自带焦点能力但容器需先聚焦） */}
			<div
				className="ref-bc-picker-body"
				role="listbox"
				aria-label={title}
				tabIndex={0}
				onKeyDown={onKeyDown}
			>
				<div className="ref-bc-picker-title">{title}</div>
				{/* fuzzy 过滤输入框（官方 picker 高亮树输入；↑↓ 仍走容器导航桥接） */}
				<input
					type="text"
					className="ref-bc-picker-filter"
					aria-label={title}
					placeholder="…"
					value={filter}
					onChange={(e) => setFilter(e.target.value)}
					onKeyDown={onFilterKeyDown}
				/>
				{filtered.map((item, idx) => {
					// fuzzy 命中区间（过滤态高亮；空查询无高亮）
					const ranges = filter.trim() ? fuzzyMatchRanges(item.label, filter) : [];
					return (
						<button
							type="button"
							key={item.key}
							ref={(el) => {
								if (el) {
									rowRefs.current.set(idx, el);
								} else {
									rowRefs.current.delete(idx);
								}
							}}
							role="option"
							aria-selected={idx === selected}
							className={`ref-bc-picker-row ${idx === selected ? 'is-selected' : ''}`}
							onMouseEnter={() => setSelected(idx)}
							onClick={(e) => handleRowClick(item, e.altKey)}
						>
							<span className="ref-bc-picker-row-icon" aria-hidden>
								{renderItemIcon(item)}
							</span>
							<span className="ref-bc-picker-label">
								<HighlightLabel label={item.label} ranges={ranges} />
							</span>
							{item.detail ? <span className="ref-bc-picker-detail">{item.detail}</span> : null}
						</button>
					);
				})}
				{filtered.length === 0 ? <div className="ref-bc-picker-empty">∅</div> : null}
			</div>
		</AnchoredPopover>
	);
}

/** 命中高亮子标签（按 fuzzy 区间切片加 <mark>） */
function HighlightLabel({ label, ranges }: { label: string; ranges: { start: number; end: number }[] }) {
	// 无命中：纯文本
	if (ranges.length === 0) {
		return <>{label}</>;
	}
	const parts: React.ReactNode[] = [];
	let cursor = 0;
	for (const range of ranges) {
		if (range.start > cursor) {
			parts.push(label.slice(cursor, range.start));
		}
		parts.push(<mark key={`${range.start}`}>{label.slice(range.start, range.end)}</mark>);
		cursor = range.end;
	}
	if (cursor < label.length) {
		parts.push(label.slice(cursor));
	}
	return <>{parts}</>;
}

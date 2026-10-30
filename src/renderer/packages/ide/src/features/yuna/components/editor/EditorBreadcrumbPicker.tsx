/**
 * EditorBreadcrumbPicker — 面包屑轻量浮层（目录兄弟条目 / 文件内符号复用）。
 * 复用通用锚定弹层（视口钳制 + 点击外部/Esc 关闭），叠加键盘 ↑↓/Home/End/Enter 导航。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnchoredPopover } from '../common/AnchoredPopover';
import { movePickerSelection } from '../../utils/breadcrumbSymbols';

/** 浮层条目（路径条目或符号条目的统一形态） */
export interface BreadcrumbPickerItem {
	/** 唯一键（同列表内不重复） */
	key: string;
	/** 主文案 */
	label: string;
	/** 次文案（符号种类 / 文件相对目录） */
	detail?: string;
}

/** 浮层组件 props */
interface EditorBreadcrumbPickerProps {
	/** 锚点元素（浮层贴其边缘展开） */
	anchorEl: HTMLElement | null;
	/** 条目列表（空数组不渲染行） */
	items: BreadcrumbPickerItem[];
	/** 标题（浮层顶部提示，如「选择同级条目」「符号」） */
	title: string;
	/** 选中回调（Enter 或点击） */
	onPick: (item: BreadcrumbPickerItem) => void;
	/** 关闭回调（Esc / 点击外部） */
	onClose: () => void;
}

/** 键盘导航关注的按键集合（命中才拦截默认行为） */
const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

/** 面包屑轻量浮层（路径段与符号段通用） */
export function EditorBreadcrumbPicker({
	anchorEl,
	items,
	title,
	onPick,
	onClose,
}: EditorBreadcrumbPickerProps) {
	// 当前键盘选中索引
	const [selected, setSelected] = useState(0);
	// 选中行引用（键盘移动后滚动到可见）
	const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

	// 打开/列表变化时重置选中到首项
	useEffect(() => {
		setSelected(0);
	}, [items]);

	// 键盘移动后滚动选中行到可见
	useEffect(() => {
		rowRefs.current.get(selected)?.scrollIntoView({ block: 'nearest' });
	}, [selected]);

	// 键盘导航（↑↓/Home/End 移动，Enter 选中，Esc 交由 AnchoredPopover 关闭）
	const onKeyDown = useCallback(
		(e: React.KeyboardEvent) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				e.stopPropagation();
				const item = items[selected];
				if (item) {
					onPick(item);
				}
				return;
			}
			if (NAV_KEYS.has(e.key)) {
				e.preventDefault();
				e.stopPropagation();
				setSelected((cur) => movePickerSelection(cur, e.key, items.length));
			}
		},
		[items, selected, onPick]
	);

	// 点击行选中
	const handleRowClick = useCallback(
		(item: BreadcrumbPickerItem) => {
			onPick(item);
		},
		[onPick]
	);

	return (
		<AnchoredPopover
			anchorEl={anchorEl}
			onClose={onClose}
			className="ref-bc-picker"
			estimatedWidth={280}
			estimatedHeight={200}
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
				{items.map((item, idx) => (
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
						onClick={() => handleRowClick(item)}
					>
						<span className="ref-bc-picker-label">{item.label}</span>
						{item.detail ? <span className="ref-bc-picker-detail">{item.detail}</span> : null}
					</button>
				))}
			</div>
		</AnchoredPopover>
	);
}

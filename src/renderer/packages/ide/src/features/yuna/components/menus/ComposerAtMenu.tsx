import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { computeClampedPopoverLayout, POPOVER_VIEW_MARGIN } from '../../utils/anchorPopoverLayout';
import type { CaretRectSnapshot } from '../../utils/caretRectSnapshot';
import type { AtMenuItem } from '../../utils/composerAtMention';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { estimateAtMenuContentHeightPx } from '../../utils/pretextLayout';
import { AtIcon } from './composerAtMenuIcons';

type Props = {
	open: boolean;
	items: AtMenuItem[];
	/** 工作区文件 IPC 搜索进行中（可与静态项并存） */
	fileSearchLoading?: boolean;
	highlightIndex: number;
	caretRect: CaretRectSnapshot | null;
	onHighlight: (index: number) => void;
	onSelect: (item: AtMenuItem) => void;
	onClose: () => void;
	/** 子视图面包屑（知识库 / 某库文档）；null 表示主视图 */
	breadcrumb?: string | null;
	/** 行尾箭头点击（知识库行 → 展开文档列表） */
	onSubmenu?: (item: AtMenuItem) => void;
	/** 弹层挂载容器；嵌入面板传 .yuna-scope，未传时保持挂载 body */
	container?: HTMLElement | null;
};

export function ComposerAtMenu({
	open,
	items,
	fileSearchLoading = false,
	highlightIndex,
	caretRect,
	onHighlight,
	onSelect,
	onClose,
	breadcrumb = null,
	onSubmenu,
	container,
}: Props) {
	const menuRef = useRef<HTMLDivElement>(null);

	useLayoutEffect(() => {
		if (!open) {
			return;
		}
		const onDoc = (e: MouseEvent) => {
			const t = e.target as Node;
			if (menuRef.current?.contains(t)) {
				return;
			}
			onClose();
		};
		document.addEventListener('mousedown', onDoc);
		return () => document.removeEventListener('mousedown', onDoc);
	}, [open, onClose]);

	/** 键盘上下选中项超出 max-height 滚动区时，滚入可视区域 */
	useLayoutEffect(() => {
		if (!open || items.length === 0) {
			return;
		}
		const root = menuRef.current;
		if (!root) {
			return;
		}
		const safeHi = Math.min(Math.max(0, highlightIndex), items.length - 1);
		const row = root.querySelector<HTMLElement>(`[data-at-menu-idx="${safeHi}"]`);
		row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [open, items, highlightIndex]);

	if (!open || !caretRect) {
		return null;
	}

	const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
	const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
	const menuWidth = Math.min(340, vw - 2 * POPOVER_VIEW_MARGIN);
	const loadingExtraPx = fileSearchLoading ? 28 : 0;
	const pretexMenuBodyPx = estimateAtMenuContentHeightPx(items, menuWidth) + loadingExtraPx;
	const estHeight = Math.min(
		Math.max(pretexMenuBodyPx, items.length ? 48 : fileSearchLoading ? 52 : 44),
		vh * 0.45
	);

	// 使用统一的 popover 定位逻辑（自动处理上/下展开、视口边界裁剪）
	const anchorRect = new DOMRect(caretRect.left, caretRect.top, caretRect.width, caretRect.height);
	const layout = computeClampedPopoverLayout(anchorRect, {
		viewportWidth: vw,
		viewportHeight: vh,
		menuWidth,
		contentHeight: estHeight,
	});

	const posStyle: React.CSSProperties = {
		position: 'fixed',
		left: layout.left,
		width: layout.width,
		maxHeight: layout.maxHeightPx,
		zIndex: 20000,
	};
	if (layout.top !== undefined) {
		posStyle.top = layout.top;
	}
	if (layout.bottom !== undefined) {
		posStyle.bottom = layout.bottom;
	}

	if (items.length === 0) {
		return createPortal(
			<div
				ref={menuRef}
				className="ref-at-menu ref-at-menu--empty"
				style={posStyle}
				onMouseDown={(e) => e.preventDefault()}
				role="status"
			>
				<div className="ref-at-menu-empty-msg">
					{fileSearchLoading ? '正在加载文件索引…' : '无匹配项'}
				</div>
			</div>,
			container ?? document.body
		);
	}

	const safeHi = Math.min(highlightIndex, items.length - 1);

	return createPortal(
		<div
			ref={menuRef}
			className="ref-at-menu"
			role="listbox"
			aria-activedescendant={items[safeHi] ? `at-item-${items[safeHi].id}` : undefined}
			style={posStyle}
			onMouseDown={(e) => e.preventDefault()}
		>
			{breadcrumb ? (
				<div className="ref-at-menu-breadcrumb" role="presentation">
					{breadcrumb}
				</div>
			) : null}
			{fileSearchLoading ? (
				<div className="ref-at-menu-loading-hint" role="status">
					正在更新文件匹配…
				</div>
			) : null}
			{items.map((it, i) => (
				<button
					key={it.id}
					type="button"
					id={`at-item-${it.id}`}
					data-at-menu-idx={i}
					role="option"
					aria-selected={i === highlightIndex}
					className={`ref-at-menu-row ${i === safeHi ? 'is-active' : ''}`}
					onMouseEnter={() => onHighlight(i)}
					onClick={() => onSelect(it)}
				>
					<span className="ref-at-menu-row-ico" aria-hidden>
						{it.id.startsWith('ws:') ? (
							<FileTypeIcon fileName={it.label} isDirectory={false} className="ref-at-menu-ico" />
						) : (
							<AtIcon kind={it.icon} />
						)}
					</span>
					<span className="ref-at-menu-row-text">
						<span className="ref-at-menu-row-label">{it.label}</span>
						{it.subtitle ? <span className="ref-at-menu-row-sub">{it.subtitle}</span> : null}
					</span>
					{it.submenu ? (
						<span
							className="ref-at-menu-chev"
							role="button"
							aria-label="展开"
							onMouseDown={(e) => e.preventDefault()}
							onClick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								onSubmenu?.(it);
							}}
						>
							›
						</span>
					) : null}
					{i === safeHi ? (
						<kbd className="ref-at-menu-kbd" aria-hidden>
							↵
						</kbd>
					) : null}
				</button>
			))}
		</div>,
		container ?? document.body
	);
}

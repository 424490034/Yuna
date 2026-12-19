import { useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { computeClampedPopoverLayout, POPOVER_VIEW_MARGIN } from '../../utils/anchorPopoverLayout';
import type { CaretRectSnapshot } from '../../utils/caretRectSnapshot';
import type { AtMenuItem } from '../../utils/composerAtMention';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { estimateAtMenuContentHeightPx } from '../../utils/pretextLayout';
import { useI18n } from '../../i18n';
import { AtIcon } from './composerAtMenuIcons';

/** 辅助角色行显示名 i18n 键映射（与设置页角色行同口径，未收录角色回退原始 key） */
const ROLE_LABEL_KEYS: Record<string, string> = {
	title: 'settings.roleModels.title.label',
	memory: 'settings.roleModels.memory.label',
	summary: 'settings.roleModels.summary.label',
	speech: 'settings.roleModels.speech.label',
	commit: 'settings.roleModels.commit.label',
	advisor: 'settings.roleModels.advisor.label',
	judge: 'settings.roleModels.judge.label',
	vision: 'settings.roleModels.vision.label',
	translate: 'settings.roleModels.translate.label',
	formatClean: 'settings.roleModels.formatClean.label',
	formatBeautify: 'settings.roleModels.formatBeautify.label',
};

/** 分组标题行高度估算补偿（与 slash 菜单分组标题行高同量级） */
const SECTION_HEAD_ESTIMATE_PX = 24;

/** 菜单渲染块：分组标题或数据行（行携带原列表下标，高亮与键盘导航按下标定位） */
type AtMenuChunk =
	| { kind: 'head'; key: string; label: string }
	| { kind: 'row'; key: string; item: AtMenuItem; index: number };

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
	const { t } = useI18n();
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

	// info 分类分组（H1）：相邻同 category 项前插入分组标题（模型 / 辅助角色），无分类项不分组且重置分组态
	const chunks = useMemo<AtMenuChunk[]>(() => {
		const out: AtMenuChunk[] = [];
		let lastCategory: string | null = null;
		items.forEach((it, i) => {
			if (it.category && it.category !== lastCategory) {
				out.push({
					kind: 'head',
					key: `head-${it.category}`,
					label: it.category === 'model' ? t('composer.atMenu.sectionModels') : t('composer.atMenu.sectionRoles'),
				});
			}
			lastCategory = it.category ?? null;
			out.push({ kind: 'row', key: it.id, item: it, index: i });
		});
		return out;
	}, [items, t]);

	if (!open || !caretRect) {
		return null;
	}

	/** 角色行显示名（命中映射走 i18n 显示名，未知角色回退原始 key） */
	const resolveRoleLabel = (role: string): string => {
		const key = ROLE_LABEL_KEYS[role];
		return key ? t(key) : role;
	};

	const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
	const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
	const menuWidth = Math.min(340, vw - 2 * POPOVER_VIEW_MARGIN);
	const loadingExtraPx = fileSearchLoading ? 28 : 0;
	// info 分组标题行占位计入内容高度估算，避免分组后 popover 高度预估偏低
	const headExtraPx = chunks.filter((c) => c.kind === 'head').length * SECTION_HEAD_ESTIMATE_PX;
	const pretexMenuBodyPx = estimateAtMenuContentHeightPx(items, menuWidth) + loadingExtraPx + headExtraPx;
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
			{chunks.map((chunk) =>
				chunk.kind === 'head' ? (
					// info 分组标题（复用 slash 菜单分组标题口径；role="presentation" 不参与 listbox 语义）
					<div key={chunk.key} className="ref-slash-menu-section-head" role="presentation">
						{chunk.label}
					</div>
				) : (
					<button
						key={chunk.key}
						type="button"
						id={`at-item-${chunk.item.id}`}
						data-at-menu-idx={chunk.index}
						role="option"
						aria-selected={chunk.index === highlightIndex}
						aria-disabled={chunk.item.disabled || undefined}
						className={`ref-at-menu-row ${chunk.index === safeHi ? 'is-active' : ''} ${chunk.item.disabled ? 'is-disabled' : ''}`}
						onMouseEnter={() => {
							if (!chunk.item.disabled) {
								onHighlight(chunk.index);
							}
						}}
						onClick={() => {
							if (!chunk.item.disabled) {
								onSelect(chunk.item);
							}
						}}
					>
						<span className="ref-at-menu-row-ico" aria-hidden>
							{chunk.item.fileNode?.kind === 'dir' ||
							chunk.item.fileNode?.kind === 'root' ||
							chunk.item.icon === 'folder' ? (
								<AtIcon kind="folder" />
							) : chunk.item.id.startsWith('ws:') || chunk.item.id.startsWith('wsfile:') ? (
								<FileTypeIcon fileName={chunk.item.label} isDirectory={false} className="ref-at-menu-ico" />
							) : (
								<AtIcon kind={chunk.item.icon} />
							)}
						</span>
						<span className="ref-at-menu-row-text">
							<span className="ref-at-menu-row-label">
								{chunk.item.category === 'role' ? resolveRoleLabel(chunk.item.label) : chunk.item.label}
							</span>
							{chunk.item.subtitle ? <span className="ref-at-menu-row-sub">{chunk.item.subtitle}</span> : null}
						</span>
						{chunk.item.submenu && !chunk.item.disabled ? (
							<span
								className="ref-at-menu-chev"
								role="button"
								aria-label="展开"
								onMouseDown={(e) => e.preventDefault()}
								onClick={(e) => {
									e.preventDefault();
									e.stopPropagation();
									onSubmenu?.(chunk.item);
								}}
							>
								›
							</span>
						) : null}
						{chunk.index === safeHi ? (
							<kbd className="ref-at-menu-kbd" aria-hidden>
								↵
							</kbd>
						) : null}
					</button>
				),
			)}
		</div>,
		container ?? document.body
	);
}

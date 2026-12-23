import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { computeClampedPopoverLayout, POPOVER_VIEW_MARGIN } from '../../utils/anchorPopoverLayout';
import type { CaretRectSnapshot } from '../../utils/caretRectSnapshot';
import type { ComposerCommandMenuRow } from '../../utils/composerSlashCommands';
import { useI18n } from '../../i18n';

/** 斜杠命令行标签（/name + 查询前缀高亮） */
function SlashCommandLabel({ label, query }: { label: string; query: string }) {
	const name = label.startsWith('/') ? label.slice(1) : label;
	const q = query.toLowerCase();
	const n = name.toLowerCase();
	let matchLen = 0;
	if (q.length > 0) {
		for (let i = 0; i < Math.min(q.length, n.length); i++) {
			if (n[i] === q[i]) {
				matchLen++;
			} else {
				break;
			}
		}
	}
	return (
		<span className="ref-slash-menu-label">
			<span className="ref-slash-menu-slash">/</span>
			{matchLen > 0 ? (
				<>
					<span className="ref-slash-menu-match">{name.slice(0, matchLen)}</span>
					<span className="ref-slash-menu-name-rest">{name.slice(matchLen)}</span>
				</>
			) : (
				<span className="ref-slash-menu-name-rest">{name}</span>
			)}
		</span>
	);
}

/** 技能行标签（./slug + 查询前缀高亮） */
function SkillInvokeLabel({ slug, query }: { slug: string; query: string }) {
	const q = query.toLowerCase();
	const s = slug.toLowerCase();
	let matchLen = 0;
	if (q.length > 0) {
		for (let i = 0; i < Math.min(q.length, s.length); i++) {
			if (s[i] === q[i]) {
				matchLen++;
			} else {
				break;
			}
		}
	}
	return (
		<span className="ref-slash-menu-label">
			<span className="ref-slash-menu-slash">./</span>
			{matchLen > 0 ? (
				<>
					<span className="ref-slash-menu-match">{slug.slice(0, matchLen)}</span>
					<span className="ref-slash-menu-name-rest">{slug.slice(matchLen)}</span>
				</>
			) : (
				<span className="ref-slash-menu-name-rest">{slug}</span>
			)}
		</span>
	);
}

type Props = {
	open: boolean;
	query: string;
	/** 含分组标题的展示行（命令 + 技能） */
	rows: ComposerCommandMenuRow[];
	highlightIndex: number;
	caretRect: CaretRectSnapshot | null;
	onHighlight: (index: number) => void;
	/** 选中可执行行（命令/技能/子命令；高亮序号按可执行行计，不含标题） */
	onSelect: (row: Extract<ComposerCommandMenuRow, { kind: 'command' | 'skill' | 'subcommand' }>) => void;
	onClose: () => void;
	/** 打开「全部斜杠命令」帮助弹层（空态与列表尾部入口） */
	onOpenHelp?: (anchorRect: DOMRect) => void;
	/** 打开技能管理设置页（菜单底部「管理技能」入口） */
	onOpenManageSkills?: () => void;
	/** 弹层挂载容器；嵌入面板传 .yuna-scope，未传时保持挂载 body */
	container?: HTMLElement | null;
};

export function ComposerSlashMenu({
	open,
	query,
	rows,
	highlightIndex,
	caretRect,
	onHighlight,
	onSelect,
	onClose,
	onOpenHelp,
	onOpenManageSkills,
	container,
}: Props) {
	const { t } = useI18n();
	const menuRef = useRef<HTMLDivElement>(null);

	useLayoutEffect(() => {
		/* 与下方 render 一致：未展示菜单时不挂监听，避免 menuRef 为空时误把全屏点击都当成「点外侧」 */
		if (!open || !caretRect) {
			return;
		}
		const onDoc = (e: MouseEvent) => {
			const node = e.target as Node;
			if (menuRef.current?.contains(node)) {
				return;
			}
			onClose();
		};
		document.addEventListener('mousedown', onDoc);
		return () => document.removeEventListener('mousedown', onDoc);
	}, [open, caretRect, onClose]);

	useLayoutEffect(() => {
		if (!open || rows.length === 0) {
			return;
		}
		const root = menuRef.current;
		if (!root) {
			return;
		}
		// info 高亮序号按可执行行计（标题不占位），滚动跟随定位对应 data-idx 行
		const actionableCount = rows.reduce((n, r) => (r.kind === 'header' ? n : n + 1), 0);
		const safeHi = Math.min(Math.max(0, highlightIndex), Math.max(0, actionableCount - 1));
		const row = root.querySelector<HTMLElement>(`[data-slash-menu-idx="${safeHi}"]`);
		row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [open, rows, highlightIndex]);

	if (!open || !caretRect) {
		return null;
	}

	const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
	const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
	const menuWidth = Math.min(380, vw - 2 * POPOVER_VIEW_MARGIN);
	// info 行高按描述 2 行截断估算；footer 为单条通栏（约 32px）
	const rowH = 74;
	const headH = 30;
	const footerH = onOpenHelp || onOpenManageSkills ? 34 : 0;
	// info 高度估算不足会触发纵向滚动条挤占宽度（余量放宽）
	const estHeight = Math.min(
		rows.length === 0
			? 56 + footerH
			: Math.max(rows.reduce((h, r) => h + (r.kind === 'header' ? headH : rowH), 8) + footerH, 48),
		vh * 0.45
	);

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
		zIndex: 20001,
	};
	if (layout.top !== undefined) {
		posStyle.top = layout.top;
	}
	if (layout.bottom !== undefined) {
		posStyle.bottom = layout.bottom;
	}

	if (rows.length === 0) {
		return createPortal(
			<div
				ref={menuRef}
				className="ref-slash-menu ref-slash-menu--empty"
				style={posStyle}
				onMouseDown={(e) => e.preventDefault()}
				role="status"
			>
				<div className="ref-slash-menu-empty">{t('slashCmd.noMatch')}</div>
				{onOpenHelp || onOpenManageSkills ? (
					<div className="ref-slash-menu-footer">
						{onOpenHelp ? (
							<button
								type="button"
								className="ref-slash-menu-footer-btn"
								onClick={(e) => onOpenHelp(e.currentTarget.getBoundingClientRect())}
							>
								{t('slashCmd.helpViewAll')}
							</button>
						) : null}
						{onOpenManageSkills ? (
							<button type="button" className="ref-slash-menu-footer-btn" onClick={() => onOpenManageSkills()}>
								{t('slashCmd.manageSkills')}
							</button>
						) : null}
					</div>
				) : null}
			</div>,
			container ?? document.body
		);
	}

	// info 可执行序号计数器：标题不占键盘位，命令/技能行按出现顺序编号
	let actionIdx = -1;
	const safeHi = Math.min(Math.max(0, highlightIndex), Math.max(0, rows.reduce((n, r) => (r.kind === 'header' ? n : n + 1), 0) - 1));

	return createPortal(
		<div
			ref={menuRef}
			className="ref-slash-menu"
			role="listbox"
			aria-label={t('slashCmd.menuAria')}
			style={posStyle}
			onMouseDown={(e) => e.preventDefault()}
		>
			{rows.map((row) => {
				if (row.kind === 'header') {
					return (
						<div key={row.id} className="ref-slash-menu-section-head" role="presentation">
							{row.label}
						</div>
					);
				}
				actionIdx += 1;
				const idx = actionIdx;
				const isActive = idx === safeHi;
				if (row.kind === 'subcommand') {
					const it = row.row;
					return (
						<button
							key={`subcommand-${it.name}`}
							type="button"
							data-slash-menu-idx={idx}
							role="option"
							aria-selected={isActive}
							className={`ref-slash-menu-row ${isActive ? 'is-active' : ''}`}
							title={it.description}
							onMouseEnter={() => onHighlight(idx)}
							onClick={() => onSelect({ kind: 'subcommand', row: it })}
						>
							<div className="ref-slash-menu-row-main">
								<span className="ref-slash-menu-label">
									<span className="ref-slash-menu-slash">/</span>
									<span className="ref-slash-menu-match">{it.name}</span>
								</span>
								{it.usage ? <span className="ref-slash-menu-hint">{it.usage}</span> : null}
								{isActive ? (
									<kbd className="ref-slash-menu-kbd" aria-hidden>
										↵
									</kbd>
								) : null}
							</div>
							<div className="ref-slash-menu-desc">{it.description}</div>
						</button>
					);
				}
				if (row.kind === 'skill') {
					const it = row.row;
					const desc = it.description || it.name;
					return (
						<button
							key={`skill-${it.id}`}
							type="button"
							data-slash-menu-idx={idx}
							role="option"
							aria-selected={isActive}
							className={`ref-slash-menu-row ${isActive ? 'is-active' : ''}`}
							title={desc}
							onMouseEnter={() => onHighlight(idx)}
							onClick={() => onSelect({ kind: 'skill', row: it })}
						>
							<div className="ref-slash-menu-row-main">
								<SkillInvokeLabel slug={it.slug} query={query} />
								{isActive ? (
									<kbd className="ref-slash-menu-kbd" aria-hidden>
										↵
									</kbd>
								) : null}
							</div>
							<div className="ref-slash-menu-desc">{desc}</div>
						</button>
					);
				}
				const it = row.row;
				return (
					<button
						key={`command-${it.id}`}
						type="button"
						data-slash-menu-idx={idx}
						role="option"
						aria-selected={isActive}
						className={`ref-slash-menu-row ${isActive ? 'is-active' : ''}`}
						title={it.description}
						onMouseEnter={() => onHighlight(idx)}
						onClick={() => onSelect({ kind: 'command', row: it })}
					>
						<div className="ref-slash-menu-row-main">
							<SlashCommandLabel label={it.label} query={query} />
							{it.inlineHint ? (
								<span className="ref-slash-menu-hint" aria-hidden>
									{it.inlineHint}
								</span>
							) : null}
							{isActive ? (
								<kbd className="ref-slash-menu-kbd" aria-hidden>
									↵
								</kbd>
							) : null}
						</div>
						<div className="ref-slash-menu-desc">{it.description}</div>
					</button>
				);
			})}
			{onOpenHelp || onOpenManageSkills ? (
				<div className="ref-slash-menu-footer">
					{onOpenHelp ? (
						<button
							type="button"
							className="ref-slash-menu-footer-btn"
							onClick={(e) => onOpenHelp(e.currentTarget.getBoundingClientRect())}
						>
							{t('slashCmd.helpViewAll')}
						</button>
					) : null}
					{onOpenManageSkills ? (
						<button type="button" className="ref-slash-menu-footer-btn" onClick={() => onOpenManageSkills()}>
							{t('slashCmd.manageSkills')}
						</button>
					) : null}
				</div>
			) : null}
		</div>,
		container ?? document.body
	);
}

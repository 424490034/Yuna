import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { ScmCodicon, type ScmCodiconName } from './scm/ScmCodicon';
import {
	computePopoverLayout,
	computeSubmenuLayout,
	type PopoverLayout,
} from './scm/popoverLayout';

/** 菜单项定义（渲染即菜单；动作由调用方闭包提供） */
export type ScmMenuItem = {
	key: string;
	label: string;
	/** 点击动作（子菜单容器项可缺省，仅 hover 展开） */
	onClick?: () => void;
	danger?: boolean;
	disabled?: boolean;
	/** 勾选态（渲染 ✓ 前缀，视图/排序切换项用） */
	checked?: boolean;
	/** 图标（存在时以图标替代勾选列） */
	icon?: ScmCodiconName;
	/** 由上下文菜单插件贡献渲染的自定义图标节点。 */
	customIcon?: ReactNode;
	/** 仅用于展示的在线快捷键键帽，不负责执行命令。 */
	shortcut?: ReactNode;
	/** 执行动作前是否由菜单统一关闭；DSH 动作由共享解析实例自行关闭。 */
	closeOnSelect?: boolean;
	/** 该项之前渲染分隔线（菜单分组） */
	separatorBefore?: boolean;
	/** 子菜单（存在时该项作为容器项，hover 展开；仅支持一层） */
	children?: ScmMenuItem[];
};

type Props = {
	x: number;
	y: number;
	items: ScmMenuItem[];
	onClose: () => void;
	/** 层级（缺省 12000；需要盖住快速选择浮层时传入更高值） */
	zIndex?: number;
	/** 插件组件贡献区，位于普通动作之后、footer 动作之前。 */
	content?: ReactNode;
	/** 位于插件内容之后的动作；与普通动作共享菜单行和子菜单能力。 */
	footerItems?: readonly ScmMenuItem[];
	/** 保留动作声明的首个分隔线，DSH 契约要求按声明位置精确呈现。 */
	preserveLeadingSeparator?: boolean;
	/** DSH 共享菜单的退场阶段；阶段结束时由服务从统一状态中移除弹层。 */
	exiting?: 'replace' | 'dismiss' | null;
};

/** 子菜单面板宽度估算（与 .ref-explorer-ctx-menu min-width 一致，用于左侧翻转与视口钳制） */
const SUB_WIDTH = 220;

/**
 * SCM 右键菜单（轻量自绘，复用资源管理器菜单样式与视口钳制模式）。
 * 支持勾选态、分隔线与一层子菜单（hover 展开，fixed 定位不受父级滚动裁剪）。
 */
export function ScmContextMenu({ x, y, items, onClose, zIndex, content, footerItems, preserveLeadingSeparator, exiting }: Props) {
	const { t } = useI18n();
	const menuRef = useRef<HTMLDivElement>(null);
	// 子菜单 portal 根（渲染于 document.body，脱离菜单根的 backdrop-filter/overflow 影响）
	const subPortalRef = useRef<HTMLDivElement>(null);
	// 子菜单面板（用于测量内容高度后再次钳制）
	const subPanelRef = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<PopoverLayout | null>(null);
	// 当前展开的子菜单（key + 触发行视口矩形，用于子面板定位）
	const [openSub, setOpenSub] = useState<{ key: string; rect: DOMRect } | null>(null);
	// 实测后的子菜单布局（key 与当前展开项一致时生效）
	const [subLayout, setSubLayout] = useState<{ key: string; layout: PopoverLayout } | null>(null);
	// 子菜单 hover 关闭延迟计时器（父项与子面板之间的移动桥接）
	const subCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	// 主菜单定位：按内容高度把面板完整钳制在视口内
	useLayoutEffect(() => {
		const measure = () => {
			const el = menuRef.current;
			if (!el || typeof window === 'undefined') {
				setPos(null);
				return;
			}
			setPos(
				computePopoverLayout({
					x,
					y,
					width: el.offsetWidth,
					contentHeight: el.scrollHeight,
					viewport: { width: window.innerWidth, height: window.innerHeight },
				}),
			);
		};
		measure();
		window.addEventListener('resize', measure);
		return () => window.removeEventListener('resize', measure);
	}, [x, y]);

	// 子菜单实测：内容可能很高，测量后用真实高度重新钳制底部位置
	useLayoutEffect(() => {
		if (!openSub || typeof window === 'undefined') {
			setSubLayout(null);
			return;
		}
		const measure = () => {
			const el = subPanelRef.current;
			const layout = computeSubmenuLayout({
				anchor: openSub.rect,
				width: SUB_WIDTH,
				contentHeight: el?.scrollHeight ?? 120,
				viewport: { width: window.innerWidth, height: window.innerHeight },
			});
			setSubLayout({ key: openSub.key, layout });
		};
		measure();
		window.addEventListener('resize', measure);
		return () => window.removeEventListener('resize', measure);
	}, [openSub]);

	// 菜单坐标变化（重新打开）时收起子菜单
	useEffect(() => {
		setOpenSub(null);
	}, [x, y]);

	useEffect(() => {
		const onDown = (e: MouseEvent) => {
			const target = e.target as Node;
			// info 子菜单 portal 渲染于菜单根之外，外点关闭判定需同时覆盖两个根
			if (menuRef.current?.contains(target) || subPortalRef.current?.contains(target)) {
				return;
			}
			// 显式触发按钮自己负责开关；先关闭会破坏同一个按钮的 toggle 语义。
			if ((e.target as Element | null)?.closest?.('[data-context-menu-trigger]')) {
				return;
			}
			onClose();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				onClose();
			}
		};
		window.addEventListener('mousedown', onDown, true);
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('mousedown', onDown, true);
			window.removeEventListener('keydown', onKey);
		};
	}, [onClose]);

	// 卸载时清理子菜单关闭计时器
	useEffect(() => {
		return () => {
			if (subCloseTimer.current) {
				clearTimeout(subCloseTimer.current);
			}
		};
	}, []);

	/** 立即展开指定子菜单（清除挂起的关闭计时） */
	const enterSub = useCallback((key: string, rect: DOMRect) => {
		if (subCloseTimer.current) {
			clearTimeout(subCloseTimer.current);
			subCloseTimer.current = null;
		}
		setOpenSub({ key, rect });
	}, []);

	/** 延迟收起子菜单（hover 桥接：给鼠标移入子面板留窗口） */
	const leaveSub = useCallback(() => {
		if (subCloseTimer.current) {
			clearTimeout(subCloseTimer.current);
		}
		subCloseTimer.current = setTimeout(() => setOpenSub(null), 120);
	}, []);

	/** 即时收起子菜单（鼠标移入其他顶层项时，消除延迟残留） */
	const collapseSub = useCallback(() => {
		if (subCloseTimer.current) {
			clearTimeout(subCloseTimer.current);
			subCloseTimer.current = null;
		}
		setOpenSub(null);
	}, []);

	// 子菜单当前使用的布局（先按估算高度占位，实测后替换）
	const activeSubLayout: PopoverLayout | null = openSub
		? (subLayout?.key === openSub.key
			? subLayout.layout
			: computeSubmenuLayout({
					anchor: openSub.rect,
					width: SUB_WIDTH,
					contentHeight: 120,
					viewport: {
						width: typeof window === 'undefined' ? 0 : window.innerWidth,
						height: typeof window === 'undefined' ? 0 : window.innerHeight,
					},
				}))
		: null;
	// 子菜单是否已完成实测（未完成时隐藏，避免错误位置闪烁）
	const subMeasured = openSub !== null && subLayout?.key === openSub.key;

	/** 渲染单条菜单项内容（勾选前缀 + 标签） */
	const renderItemContent = (item: ScmMenuItem): ReactNode => (
		<>
			{item.customIcon !== undefined ? (
				<span className="ref-explorer-ctx-item-icon">{item.customIcon}</span>
			) : item.icon ? (
				<span className="ref-explorer-ctx-item-icon">
					<ScmCodicon name={item.icon} />
				</span>
			) : (
				<span className="ref-explorer-ctx-check">{item.checked ? '✓' : ''}</span>
			)}
			<span className="ref-explorer-ctx-item-label">{item.label}</span>
			{item.shortcut !== undefined ? <span className="ref-dsh-ctx-shortcut">{item.shortcut}</span> : null}
		</>
	);

	/** 渲染叶子菜单项内容（禁用渲染为 div 且带 is-disabled 变暗态，其余为 button；点击后统一收起菜单） */
	const renderLeafInner = (item: ScmMenuItem): ReactNode => {
		const cls = `ref-explorer-ctx-item ${item.danger ? 'ref-explorer-ctx-item--danger' : ''} ${
			item.checked ? 'ref-explorer-ctx-item--checked' : ''
		}`;
		if (item.disabled) {
			return (
				<div className={`${cls} is-disabled`} role="menuitem" aria-disabled>
					{renderItemContent(item)}
				</div>
			);
		}
		return (
			<button
				type="button"
				role="menuitem"
				className={cls}
				onClick={() => {
					if (item.closeOnSelect !== false) onClose();
					item.onClick?.();
				}}
			>
				{renderItemContent(item)}
			</button>
		);
	};

	/** 渲染一个动作区；子区保留自己的首项分隔语义，不借用前后区的前一项。 */
	const renderItems = (list: readonly ScmMenuItem[], separateFirst = false): ReactNode =>
		list.map((item, index) => {
			const prev = list[index - 1];
			const hasLeadingDivider = separateFirst || preserveLeadingSeparator === true;
			const divider =
				item.separatorBefore && (prev !== undefined || hasLeadingDivider)
					? <div key={`${item.key}-sep`} className="ref-explorer-ctx-divider" role="separator" />
					: null;
			const node: ReactNode = item.children ? (
				<div
					key={item.key}
					onMouseEnter={(e) => enterSub(item.key, e.currentTarget.getBoundingClientRect())}
					onMouseLeave={leaveSub}
				>
					<button type="button" role="menuitem" aria-haspopup="menu" className="ref-explorer-ctx-item ref-explorer-ctx-item--submenu">
						<span className="ref-explorer-ctx-item-label">{item.label}</span>
						<span className="ref-explorer-ctx-item-arrow">▸</span>
					</button>
				</div>
			) : (
				<div key={item.key} onMouseEnter={collapseSub}>
					{renderLeafInner(item)}
				</div>
			);
			return (
				<Fragment key={item.key}>
					{divider}
					{node}
				</Fragment>
			);
		});

	// 当前展开的子菜单数据源与触发行矩形（父项被移除/重开时自然不渲染）
	const openSubParent = openSub ? items.find((it) => it.key === openSub.key) : undefined;
	const openSubFooterParent = openSub ? footerItems?.find((it) => it.key === openSub.key) : undefined;
	const openSubOwner = openSubParent ?? openSubFooterParent;
	const openSubRect = openSub?.rect;

	return createPortal(
		<div
			ref={menuRef}
			className={`ref-explorer-ctx-menu ref-scm-ctx${exiting ? ` is-exiting is-exiting--${exiting}` : ''}`}
			role="menu"
			data-context-menu=""
			data-dsh-menu-phase={exiting ?? 'enter'}
			style={{
				left: pos?.left ?? x,
				top: pos?.top ?? y,
				maxHeight: pos?.maxHeight,
				visibility: pos ? 'visible' : 'hidden',
				...(zIndex ? { zIndex } : null),
			}}
			onMouseDown={(e) => e.stopPropagation()}
			aria-label={t('scm.contextMenuLabel')}
		>
			{renderItems(items)}
			{content}
			{footerItems?.length ? <div className="ref-dsh-ctx-footer">{renderItems(footerItems, true)}</div> : null}
			{/* 子菜单面板：portal 渲染到 body —— 主题会给菜单根加 backdrop-filter（成为 fixed 后代的包含块），
			    在菜单根内渲染会被其 overflow 裁剪并撑出滚动区；portal 到 body 后 fixed 定位回归视口基准 */}
			{openSubOwner?.children && activeSubLayout && openSubRect
				? createPortal(
						<div
							ref={(node) => {
								subPortalRef.current = node;
								subPanelRef.current = node;
							}}
							className="ref-explorer-ctx-menu ref-explorer-ctx-menu--sub"
							role="menu"
							style={{
								left: activeSubLayout.left,
								top: activeSubLayout.top,
								maxHeight: activeSubLayout.maxHeight,
								visibility: subMeasured ? 'visible' : 'hidden',
								...(zIndex ? { zIndex: zIndex + 100 } : null),
							}}
							onMouseDown={(e) => e.stopPropagation()}
							onMouseEnter={() => enterSub(openSubOwner.key, openSubRect)}
							onMouseLeave={leaveSub}
						>
							{/* info 子面板内项不绑定 collapseSub（否则 hover 即关闭所在面板） */}
							{openSubOwner.children.map((child) => (
								<div key={child.key}>{renderLeafInner(child)}</div>
							))}
						</div>,
						document.body,
					)
				: null}
		</div>,
		document.body,
	);
}

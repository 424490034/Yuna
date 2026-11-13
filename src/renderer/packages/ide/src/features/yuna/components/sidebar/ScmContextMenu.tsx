import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { ScmCodicon, type ScmCodiconName } from './scm/ScmCodicon';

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
};

/** 子菜单面板宽度估算（与 .ref-explorer-ctx-menu min-width 一致，用于左侧翻转与视口钳制） */
const SUB_WIDTH = 220;
/** 菜单面板与视口边缘的安全边距 */
const VIEWPORT_MARGIN = 8;

/**
 * SCM 右键菜单（轻量自绘，复用资源管理器菜单样式与视口钳制模式）。
 * 支持勾选态、分隔线与一层子菜单（hover 展开，fixed 定位不受父级滚动裁剪）。
 */
export function ScmContextMenu({ x, y, items, onClose }: Props) {
	const { t } = useI18n();
	const menuRef = useRef<HTMLDivElement>(null);
	// 子菜单 portal 根（渲染于 document.body，脱离菜单根的 backdrop-filter/overflow 影响）
	const subPortalRef = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
	// 当前展开的子菜单（key + 触发行视口矩形，用于子面板定位）
	const [openSub, setOpenSub] = useState<{ key: string; rect: DOMRect } | null>(null);
	// 子菜单 hover 关闭延迟计时器（父项与子面板之间的移动桥接）
	const subCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		const el = menuRef.current;
		if (!el || typeof window === 'undefined') {
			setPos(null);
			return;
		}
		const margin = 8;
		setPos({
			left: Math.max(margin, Math.min(x, window.innerWidth - el.offsetWidth - margin)),
			top: Math.max(margin, Math.min(y, window.innerHeight - el.offsetHeight - margin)),
			maxHeight: Math.max(160, window.innerHeight - margin * 2),
		});
	}, [x, y]);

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

	/** 子菜单面板视口钳制位置（右侧放不下翻转左侧，垂直方向夹取） */
	const subPos = (() => {
		if (!openSub) {
			return null;
		}
		const rect = openSub.rect;
		let left = rect.right + 2;
		if (left + SUB_WIDTH > window.innerWidth - VIEWPORT_MARGIN) {
			left = rect.left - SUB_WIDTH - 2;
		}
		left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - SUB_WIDTH - VIEWPORT_MARGIN));
		const top = Math.max(VIEWPORT_MARGIN, Math.min(rect.top - 4, window.innerHeight - VIEWPORT_MARGIN - 120));
		return { left, top };
	})();

	/** 渲染单条菜单项内容（勾选前缀 + 标签） */
	const renderItemContent = (item: ScmMenuItem): ReactNode => (
		<>
			{item.icon ? (
				<span className="ref-explorer-ctx-item-icon">
					<ScmCodicon name={item.icon} />
				</span>
			) : (
				<span className="ref-explorer-ctx-check">{item.checked ? '✓' : ''}</span>
			)}
			<span className="ref-explorer-ctx-item-label">{item.label}</span>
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
					onClose();
					item.onClick?.();
				}}
			>
				{renderItemContent(item)}
			</button>
		);
	};

	/** 渲染顶层项列表（separatorBefore 项前插分组分隔线；子菜单容器 hover 展开，叶子项 hover 即时收起子菜单） */
	const renderItems = (): ReactNode =>
		items.map((item, index) => {
			const prev = items[index - 1];
			const divider =
				item.separatorBefore && prev ? <div key={`${item.key}-sep`} className="ref-explorer-ctx-divider" role="separator" /> : null;
			const node: ReactNode = item.children ? (
				<div
					key={item.key}
					// info 子菜单容器：hover 展开子面板（矩形取容器行本身，与按钮同尺寸）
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
	const openSubRect = openSub?.rect;

	return (
		<div
			ref={menuRef}
			className="ref-explorer-ctx-menu ref-scm-ctx"
			role="menu"
			style={{
				left: pos?.left ?? x,
				top: pos?.top ?? y,
				maxHeight: pos?.maxHeight,
				visibility: pos ? 'visible' : 'hidden',
			}}
			onMouseDown={(e) => e.stopPropagation()}
			aria-label={t('scm.contextMenuLabel')}
		>
			{renderItems()}
			{/* 子菜单面板：portal 渲染到 body —— 主题会给菜单根加 backdrop-filter（成为 fixed 后代的包含块），
			    在菜单根内渲染会被其 overflow 裁剪并撑出滚动区；portal 到 body 后 fixed 定位回归视口基准 */}
			{openSubParent?.children && subPos && openSubRect
				? createPortal(
						<div
							ref={subPortalRef}
							className="ref-explorer-ctx-menu ref-explorer-ctx-menu--sub"
							role="menu"
							style={{ left: subPos.left, top: subPos.top, visibility: 'visible' }}
							onMouseDown={(e) => e.stopPropagation()}
							onMouseEnter={() => enterSub(openSubParent.key, openSubRect)}
							onMouseLeave={leaveSub}
						>
							{/* info 子面板内项不绑定 collapseSub（否则 hover 即关闭所在面板） */}
							{openSubParent.children.map((child) => (
								<div key={child.key}>{renderLeafInner(child)}</div>
							))}
						</div>,
						document.body,
					)
				: null}
		</div>
	);
}

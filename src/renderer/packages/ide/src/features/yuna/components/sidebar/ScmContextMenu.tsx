import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';

/** 菜单项定义（渲染即菜单；动作由行组件闭包提供） */
export type ScmMenuItem = {
	key: string;
	label: string;
	onClick: () => void;
	danger?: boolean;
	disabled?: boolean;
};

type Props = {
	x: number;
	y: number;
	items: ScmMenuItem[];
	onClose: () => void;
};

/**
 * SCM 变更行右键菜单（轻量自绘，复用资源管理器菜单样式与视口钳制模式）。
 */
export function ScmContextMenu({ x, y, items, onClose }: Props) {
	const { t } = useI18n();
	const menuRef = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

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

	useEffect(() => {
		const onDown = (e: MouseEvent) => {
			if (menuRef.current?.contains(e.target as Node)) {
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

	const renderItems = (): ReactNode =>
		items.map((item) =>
			item.disabled ? (
				<div key={item.key} className="ref-explorer-ctx-item is-disabled" role="menuitem" aria-disabled>
					{item.label}
				</div>
			) : (
				<button
					key={item.key}
					type="button"
					role="menuitem"
					className={`ref-explorer-ctx-item ${item.danger ? 'ref-explorer-ctx-item--danger' : ''}`}
					onClick={() => {
						onClose();
						item.onClick();
					}}
				>
					{item.label}
				</button>
			),
		);

	return (
		<div
			ref={menuRef}
			className="ref-explorer-ctx-menu"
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
		</div>
	);
}

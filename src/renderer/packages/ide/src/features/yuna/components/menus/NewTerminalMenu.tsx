import { useEffect, useRef } from 'react';
import { useI18n } from '../../i18n';

type NewTerminalMenuProps = {
	/** 关闭菜单回调（点击菜单项或点击外部时触发） */
	onClose: () => void;
	/** 新建常规终端 */
	onNewTerminal: () => void;
	/** 新建 mise 终端（注入 CodeCli 工具环境） */
	onNewMiseTerminal: () => void;
};

/**
 * 新建终端下拉操作框：复刻顶部文件菜单的 ref-menu-dropdown 结构，
 * 由「+」按钮触发展开，提供「新建终端 / 新建 mise 终端」两个入口。
 */
export function NewTerminalMenu({ onClose, onNewTerminal, onNewMiseTerminal }: NewTerminalMenuProps) {
	const { t } = useI18n();
	// 菜单根节点引用：点击外部关闭的判定锚点
	const rootRef = useRef<HTMLDivElement | null>(null);

	// 点击菜单外部或 Escape 时关闭菜单
	useEffect(() => {
		const handlePointerDown = (event: MouseEvent) => {
			if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
				onClose();
			}
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				onClose();
			}
		};
		document.addEventListener('mousedown', handlePointerDown);
		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handlePointerDown);
			document.removeEventListener('keydown', handleKeyDown);
		};
	}, [onClose]);

	return (
		<div className="ref-menu-dropdown" role="menu" aria-label={t('app.newTerminalMenuAria')} ref={rootRef}>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				onClick={() => {
					onNewTerminal();
					onClose();
				}}
			>
				<span>{t('app.menuNewTerminal')}</span>
			</button>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				onClick={() => {
					onNewMiseTerminal();
					onClose();
				}}
			>
				<span>{t('app.menuNewMiseTerminal')}</span>
			</button>
		</div>
	);
}

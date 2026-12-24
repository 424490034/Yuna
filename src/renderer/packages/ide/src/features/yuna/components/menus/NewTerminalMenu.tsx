import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../../../../agent-chat/src/i18n';

type NewTerminalMenuProps = {
	/** 关闭菜单回调（点击菜单项或点击外部时触发） */
	onClose: () => void;
	/** 新建常规终端 */
	onNewTerminal: () => void;
	/** 新建 mise 终端（注入 CodeCli 工具环境） */
	onNewMiseTerminal: () => void;
	/** 锚点元素（「+」按钮包装节点）：portal 后按其矩形计算 fixed 定位 */
	anchorEl?: HTMLElement | null;
};

/**
 * 新建终端下拉操作框：复刻顶部文件菜单的 ref-menu-dropdown 结构，
 * 由「+」按钮触发展开，提供「新建终端 / 新建 mise 终端」两个入口。
 * 经 portal 挂载到 document.body：终端面板的 overflow:hidden 祖先会裁剪内联下拉，
 * 且右侧聊天栏层叠上下文会压过中间列内部 z-index，内联渲染会被聊天面板遮挡。
 */
export function NewTerminalMenu({ onClose, onNewTerminal, onNewMiseTerminal, anchorEl }: NewTerminalMenuProps) {
	const { t } = useI18n();
	// 菜单根节点引用：点击外部关闭的判定锚点
	const rootRef = useRef<HTMLDivElement | null>(null);
	// info portal 后脱离锚点容器，按锚点矩形计算 fixed 坐标（右/下缘溢出时向内翻转）
	const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

	// 依据锚点矩形计算 fixed 坐标（窗口尺寸/滚动变化时重算）
	useLayoutEffect(() => {
		if (!anchorEl) {
			setPos(null);
			return;
		}
		const compute = () => {
			const rect = anchorEl.getBoundingClientRect();
			const menu = rootRef.current;
			const menuW = menu?.offsetWidth ?? 176;
			const menuH = menu?.offsetHeight ?? 96;
			const margin = 8;
			let left = rect.left;
			if (left + menuW > window.innerWidth - margin) {
				left = Math.max(margin, rect.right - menuW);
			}
			let top = rect.bottom + 6;
			if (top + menuH > window.innerHeight - margin) {
				top = Math.max(margin, rect.top - menuH - 6);
			}
			setPos({ top, left });
		};
		compute();
		const onWin = () => compute();
		window.addEventListener('resize', onWin);
		window.addEventListener('scroll', onWin, true);
		return () => {
			window.removeEventListener('resize', onWin);
			window.removeEventListener('scroll', onWin, true);
		};
	}, [anchorEl]);

	// 点击菜单外部或 Escape 时关闭菜单；锚点（+按钮）点击豁免，交由宿主 toggle 正常切换
	useEffect(() => {
		const handlePointerDown = (event: MouseEvent) => {
			const target = event.target as Node;
			if (rootRef.current && !rootRef.current.contains(target) && !(anchorEl && anchorEl.contains(target))) {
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
	}, [onClose, anchorEl]);

	return createPortal(
		<div
			className="ref-menu-dropdown"
			role="menu"
			aria-label={t('app.newTerminalMenuAria')}
			ref={rootRef}
			style={{
				position: 'fixed',
				top: pos?.top ?? -9999,
				left: pos?.left ?? -9999,
				// info 双保险：收缩适应内容宽度，防任何全局规则把菜单拉成全屏宽
				width: 'fit-content',
				// info 顶层菜单下拉约定（.ref-menu-dropdown z-index 30000）：
				// 编辑器右栏聊天区存在同层 20100 的内联提升元素，20001 级输入区浮层约定压不过，
				// 顶层操作下拉必须使用菜单级 30000（勿内联覆盖为更低值）
				zIndex: 30000,
				visibility: pos ? 'visible' : 'hidden',
			}}
		>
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
		</div>,
		// info 禁止直接挂 document.body：Main.style.ts 的 `body > div { width: 100vw; height: 100vh }`
		// 会把 body 直子节点强制全屏（曾导致本菜单覆盖整个软件屏幕）；挂 #root 内脱离该规则命中
		document.getElementById('root') ?? document.body,
	);
}

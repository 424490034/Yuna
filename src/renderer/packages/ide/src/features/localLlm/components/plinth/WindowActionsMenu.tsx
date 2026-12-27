/**
 * 本地模型窗口「窗口操作」菜单：放在左侧导航底部，提供最小化 / 最大化还原 / 关闭窗口。
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import {
	BlockOutlined,
	BorderOutlined,
	CloseOutlined,
	MinusOutlined,
	MoreOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { RailItem } from '../../theme/plinthShell.styles';
import { useLocalLlmWindowActions } from '../../hooks/useLocalLlmWindowActions';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

/** 菜单锚点容器 */
const Wrap = styled.div`
	width: 100%;
	display: flex;
	flex-direction: column;
	align-items: stretch;
`;

/** 弹出菜单（固定定位，避免被 Rail 滚动容器裁剪） */
const Panel = styled.div<{ $left: number; $top: number }>`
	position: fixed;
	left: ${({ $left }) => $left}px;
	top: ${({ $top }) => $top}px;
	z-index: 9000;
	min-width: 152px;
	padding: 8px;
	display: flex;
	flex-direction: column;
	gap: 4px;
	border-radius: 16px;
	background: ${theme.background};
	border: 1px solid ${theme.border};
	box-shadow: 0 14px 36px rgba(0, 0, 0, 0.28);
`;

/** 菜单项 */
const Item = styled.button`
	display: flex;
	align-items: center;
	gap: 10px;
	width: 100%;
	padding: 9px 12px;
	border: none;
	border-radius: 12px;
	background: transparent;
	color: ${theme.textPrimary};
	font-size: 13px;
	text-align: left;
	cursor: pointer;

	&:hover:not(:disabled) {
		background: ${theme.overlay};
	}

	&:disabled {
		opacity: 0.45;
		cursor: default;
	}
`;

/** 关闭项使用危险色 */
const DangerItem = styled(Item)`
	color: var(--void-danger, #ef4444);
`;

/** 本地模型窗口「窗口操作」菜单 */
export function WindowActionsMenu(): ReactElement {
	/** 界面文案翻译函数 */
	const t = useLocalLlmT();
	/** 窗口操作状态 */
	const { maximized, busy, refresh, minimize, toggleMaximize, close } = useLocalLlmWindowActions();
	/** 菜单是否展开 */
	const [open, setOpen] = useState(false);
	/** 弹出位置 */
	const [pos, setPos] = useState({ left: 90, top: 400 });
	/** 触发按钮 */
	const buttonRef = useRef<HTMLButtonElement | null>(null);
	/** 菜单容器 */
	const panelRef = useRef<HTMLDivElement | null>(null);

	/** 点击菜单外关闭 */
	useEffect(() => {
		if (!open) {
			return;
		}
		const onDown = (event: PointerEvent): void => {
			const target = event.target as Node | null;
			if (!target) {
				return;
			}
			if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) {
				return;
			}
			setOpen(false);
		};
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key === 'Escape') {
				setOpen(false);
			}
		};
		document.addEventListener('pointerdown', onDown);
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('pointerdown', onDown);
			document.removeEventListener('keydown', onKeyDown);
		};
	}, [open]);

	/** 展开 / 收起，并在展开时按按钮位置计算菜单坐标、同步最新窗口状态 */
	const toggle = useCallback((): void => {
		if (!open && buttonRef.current) {
			const rect = buttonRef.current.getBoundingClientRect();
			setPos({
				left: Math.round(rect.right + 10),
				top: Math.max(80, Math.min(Math.round(rect.top - 128), window.innerHeight - 200)),
			});
			refresh();
		}
		setOpen((value) => !value);
	}, [open, refresh]);

	/** 执行窗口操作后收起菜单 */
	const runAndClose = useCallback((action: () => void): void => {
		action();
		setOpen(false);
	}, []);

	return (
		<Wrap>
			<RailItem
				ref={buttonRef}
				type="button"
				$active={open}
				title={t('llm.窗口操作')}
				aria-label={t('llm.窗口操作')}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={toggle}
			>
				<MoreOutlined />
				<span>{t('llm.窗口')}</span>
			</RailItem>
			{open ? (
				<Panel
					ref={panelRef}
					$left={pos.left}
					$top={pos.top}
					role="menu"
					aria-label={t('llm.窗口操作菜单')}
				>
					<Item type="button" role="menuitem" disabled={busy} onClick={() => runAndClose(minimize)}>
						<MinusOutlined />
						<span>{t('llm.最小化')}</span>
					</Item>
					<Item type="button" role="menuitem" disabled={busy} onClick={() => runAndClose(toggleMaximize)}>
						{maximized ? <BlockOutlined /> : <BorderOutlined />}
						<span>{maximized ? t('llm.还原窗口') : t('llm.最大化')}</span>
					</Item>
					<DangerItem type="button" role="menuitem" disabled={busy} onClick={() => runAndClose(close)}>
						<CloseOutlined />
						<span>{t('llm.关闭窗口')}</span>
					</DangerItem>
				</Panel>
			) : null}
		</Wrap>
	);
}

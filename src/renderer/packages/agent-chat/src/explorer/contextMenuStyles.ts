/**
 * contextMenuStyles — 资源管理器右键菜单视觉层（从 ExplorerContextMenu 拆出的 styled-components 定义）：
 * 尺寸/圆角/内距为编辑器菜单规格（min-width 160 / item 24px / radius 8+6），
 * 配色全部走 --void-* 主题令牌，与顶栏菜单观感一致。
 */

import styled from 'styled-components';

/** 菜单容器（主题令牌配色：--void-* 背景/边框/前景/阴影；8px 圆角、上下 4px 内距） */
export const MenuBox = styled.div<{ $ready: boolean }>`
	position: fixed;
	z-index: 30000;
	min-width: 160px;
	font-size: 13px;
	color: var(--void-fg-1);
	background: var(--void-bg-1);
	border: 1px solid var(--void-border);
	border-radius: 8px;
	box-shadow: var(--void-shadow-card);
	padding: 4px 0;
	overflow: hidden;
	visibility: ${(p) => (p.$ready ? 'visible' : 'hidden')};
`;

/** 菜单项行（24px 高、0 4px 外距、6px 圆角；hover 浅灰底 + 前景提亮，随主题切换） */
export const MenuItemButton = styled.button`
	display: flex;
	align-items: center;
	width: calc(100% - 8px);
	margin: 0 4px;
	height: 24px;
	padding: 0;
	border: none;
	border-radius: 6px;
	background: transparent;
	color: inherit;
	font-size: 12px;
	line-height: 1;
	cursor: pointer;
	text-align: left;
	&:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.08);
		color: var(--void-fg-0);
	}
	/* 浅色主题 hover 底色改用主题面板灰阶 */
	:root[data-color-scheme='light'] &:hover:not(:disabled) {
		background: var(--void-bg-3);
	}
	&:disabled {
		color: var(--void-fg-3);
		cursor: default;
	}
`;

/** 项标签（flex 1、0 2em 内距、溢出省略） */
export const ItemLabel = styled.span`
	flex: 1 1 auto;
	padding: 0 2em;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
`;

/** 快捷键标签（flex 2、右置、opacity 0.7） */
export const ItemKey = styled.span`
	flex: 2 1 auto;
	padding: 0 2em;
	text-align: right;
	opacity: 0.7;
	white-space: nowrap;
`;

/** 分组分隔线（1px 底边，主题弱边框色；4px 0.8em 外距） */
export const MenuSeparator = styled.div`
	height: 0;
	margin: 4px 0.8em;
	border-bottom: 1px solid var(--void-border-soft);
`;

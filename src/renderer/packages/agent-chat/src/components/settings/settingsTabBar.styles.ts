/**
 * 设置页共享 Tab 样式（styled-components）。
 *
 * 由生态页 TabBar 泛化而来：颜色/圆角一律取主题 CSS 变量（--void-*），
 * 间距/字号/圆角取 ide styles 设计令牌；供各聚合设置面板复用。
 */

import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

/** 聚合面板容器 */
export const SettingsTabPanel = styled.div`
	display: flex;
	flex-direction: column;
	gap: ${Spacing.MDL};
	padding: ${Spacing.XS} ${Spacing.XS} ${Spacing.XL};
`;

/** Tab 栏 */
export const SettingsTabBar = styled.div`
	display: flex;
	flex-wrap: wrap;
	gap: ${Spacing.XSM};
	padding-bottom: ${Spacing.XS};
	border-bottom: 1px solid var(--void-border-soft);
`;

/** Tab 按钮 */
export const SettingsTabButton = styled.button<{ $active?: boolean }>`
	appearance: none;
	border: 1px solid ${(props) => (props.$active ? 'var(--void-border-soft)' : 'transparent')};
	border-radius: ${Radius.Medium};
	background: ${(props) => (props.$active ? 'var(--void-bg-1)' : 'transparent')};
	color: ${(props) => (props.$active ? 'var(--void-fg-0)' : 'var(--void-fg-2)')};
	font-size: ${FontSize.Small};
	padding: ${Spacing.XSM} ${Spacing.MD};
	cursor: pointer;

	&:hover {
		color: var(--void-fg-0);
	}
`;

/** Tab 内容容器：非激活 tab 保持挂载但隐藏，保住面板内部表单状态 */
export const SettingsTabBody = styled.div<{ $hidden?: boolean }>`
	display: ${(props) => (props.$hidden ? 'none' : 'block')};
`;

/**
 * 生态设置页样式（styled-components）。
 *
 * 颜色/圆角一律取 Yuna 主题 CSS 变量（--void-*），随深浅色与自定义主题切换。
 */

import styled from 'styled-components';

/** 面板容器 */
export const Panel = styled.div`
	display: flex;
	flex-direction: column;
	gap: 14px;
	padding: 4px 2px 24px;
`;

/** 顶部说明 */
export const Lead = styled.p`
	margin: 0;
	color: var(--void-fg-2);
	font-size: 13px;
	line-height: 1.6;
`;

/** 分组容器 */
export const Section = styled.section`
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 14px 16px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-lg, 12px);
	background: var(--void-bg-1);
`;

/** 分组标题行 */
export const SectionHead = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
`;

/** 分组标题 */
export const SectionTitle = styled.h3`
	margin: 0;
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 600;
`;

/** 工具条 */
export const Toolbar = styled.div`
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 8px;
`;

/** 次要操作按钮 */
export const ActionButton = styled.button`
	appearance: none;
	border: 1px solid var(--void-border-soft);
	border-radius: 8px;
	background: transparent;
	color: var(--void-fg-0);
	font-size: 12px;
	padding: 5px 10px;
	cursor: pointer;

	&:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
`;

/** 危险操作按钮 */
export const DangerButton = styled(ActionButton)`
	color: var(--void-danger, #d9534f);
`;

/** 错误文本 */
export const ErrorText = styled.p`
	margin: 0;
	color: var(--void-danger, #d9534f);
	font-size: 12px;
`;

/** 弱化说明文本 */
export const Muted = styled.span`
	color: var(--void-fg-3);
	font-size: 12px;
`;

/** 条形统计行 */
export const StatRow = styled.div`
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
`;

/** 统计徽标 */
export const StatBadge = styled.span`
	padding: 2px 8px;
	border-radius: 999px;
	border: 1px solid var(--void-border-soft);
	color: var(--void-fg-2);
	font-size: 11px;
`;

/** 条目列表 */
export const CardList = styled.ul`
	display: flex;
	flex-direction: column;
	gap: 8px;
	margin: 0;
	padding: 0;
	list-style: none;
`;

/** 单条卡片 */
export const Card = styled.li`
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 12px;
	padding: 10px 12px;
	border: 1px solid var(--void-border-soft);
	border-radius: 10px;
`;

/** 卡片主区 */
export const CardMain = styled.div`
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
`;

/** 卡片标题 */
export const CardTitle = styled.div`
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 500;
	overflow-wrap: anywhere;
`;

/** 卡片描述 */
export const CardDesc = styled.div`
	color: var(--void-fg-2);
	font-size: 12px;
	line-height: 1.5;
	overflow-wrap: anywhere;
`;

/** 路径文本 */
export const PathText = styled.div`
	color: var(--void-fg-3);
	font-size: 11px;
	overflow-wrap: anywhere;
`;

/** 徽标行 */
export const BadgeRow = styled.div`
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
`;

/** 徽标 */
export const Badge = styled.span<{ $tone?: 'project' | 'user' | 'plugin' | 'builtin' | 'muted' }>`
	padding: 1px 8px;
	border-radius: 999px;
	border: 1px solid var(--void-border-soft);
	color: ${(props) =>
		props.$tone === 'project'
			? 'var(--void-accent, #4c8dff)'
			: props.$tone === 'muted'
				? 'var(--void-fg-3)'
				: 'var(--void-fg-2)'};
	font-size: 11px;
`;

/** 空态 */
export const Empty = styled.p`
	margin: 0;
	color: var(--void-fg-3);
	font-size: 12px;
`;

/** 开关行 */
export const SwitchRow = styled.label`
	display: flex;
	align-items: flex-start;
	gap: 10px;
	padding: 10px 12px;
	border: 1px solid var(--void-border-soft);
	border-radius: 10px;
	cursor: pointer;
`;

/** 开关行文案块 */
export const SwitchText = styled.div`
	display: flex;
	flex-direction: column;
	gap: 2px;
`;

/** 开关标题 */
export const SwitchTitle = styled.span`
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 500;
`;

/** 开关提示 */
export const SwitchHint = styled.span`
	color: var(--void-fg-3);
	font-size: 11px;
	line-height: 1.5;
`;

/** Tab 栏 */
export const TabBar = styled.div`
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	padding-bottom: 4px;
	border-bottom: 1px solid var(--void-border-soft);
`;

/** Tab 按钮 */
export const TabButton = styled.button<{ $active?: boolean }>`
	appearance: none;
	border: 1px solid ${(props) => (props.$active ? 'var(--void-border-soft)' : 'transparent')};
	border-radius: 8px;
	background: ${(props) => (props.$active ? 'var(--void-bg-1)' : 'transparent')};
	color: ${(props) => (props.$active ? 'var(--void-fg-0)' : 'var(--void-fg-2)')};
	font-size: 12px;
	padding: 6px 12px;
	cursor: pointer;

	&:hover {
		color: var(--void-fg-0);
	}
`;

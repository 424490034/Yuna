/**
 * SettingsAccountPoolCard 样式（styled-components）。
 * 颜色走 Yuna 主题 --void-* 变量，字号/字重/间距/圆角走 ide styles 设计令牌。
 */
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

/** 条目列表 */
export const EntryList = styled.ul`
	list-style: none;
	margin: 0;
	padding: 0;
	display: flex;
	flex-direction: column;
	gap: ${Spacing.SM};
`;

/** 单条条目 */
export const EntryItem = styled.li`
	display: flex;
	flex-direction: column;
	gap: ${Spacing.SM};
	padding: ${Spacing.SMD} ${Spacing.MD};
	border: 1px solid var(--void-border-soft);
	border-radius: ${Radius.XLarge};
	background: var(--void-bg-2);
`;

/** 条目字段横排 */
export const EntryFields = styled.div`
	display: flex;
	align-items: flex-start;
	gap: ${Spacing.SM};
	flex-wrap: wrap;
`;

/** 账户多选行 */
export const AccountPicker = styled.div`
	display: flex;
	flex-wrap: wrap;
	gap: ${Spacing.SM};
`;

/** 账户多选按钮 */
export const AccountChip = styled.button`
	display: inline-flex;
	align-items: center;
	gap: ${Spacing.XSM};
	height: 28px;
	padding: 0 ${Spacing.MD};
	border: 1px solid var(--void-border-soft);
	border-radius: ${Radius.Medium};
	background: var(--void-bg-1);
	color: var(--void-fg-2);
	font-size: ${FontSize.Small};
	font-family: inherit;
	cursor: pointer;
	&:hover {
		color: var(--void-fg-0);
		border-color: var(--void-border);
	}
	&.is-on {
		color: var(--void-fg-0);
		border-color: var(--void-ring);
		background: var(--void-bg-3);
	}
`;

/** 删除按钮 */
export const DeleteButton = styled.button`
	display: inline-flex;
	align-items: center;
	align-self: flex-end;
	gap: ${Spacing.XSM};
	height: 31px;
	padding: 0 ${Spacing.MD};
	border: 1px solid var(--void-border-soft);
	border-radius: ${Radius.Medium};
	background: var(--void-bg-1);
	color: var(--void-fg-2);
	font-size: ${FontSize.Small};
	font-family: inherit;
	cursor: pointer;
	&:hover {
		color: var(--void-status-danger);
		border-color: color-mix(in srgb, var(--void-status-danger) 35%, var(--void-border-soft));
	}
`;

/** 添加按钮 */
export const AddButton = styled.button`
	align-self: flex-start;
	height: 31px;
	padding: 0 ${Spacing.MD};
	border: 1px solid var(--void-border);
	border-radius: ${Radius.Medium};
	background: var(--void-bg-2);
	color: var(--void-fg-1);
	font-size: ${FontSize.Small};
	font-weight: ${FontWeight.Medium};
	font-family: inherit;
	cursor: pointer;
	&:hover:not(:disabled) {
		background: var(--void-bg-3);
		color: var(--void-fg-0);
	}
	&:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
`;

/** 保存行 */
export const SaveRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: ${Spacing.SM};
	flex-wrap: wrap;
`;

/** 保存按钮 */
export const SaveButton = styled.button`
	height: 30px;
	padding: 0 ${Spacing.LG};
	border: 1px solid var(--void-border);
	border-radius: ${Radius.Medium};
	background: var(--void-bg-3);
	color: var(--void-fg-0);
	font-size: ${FontSize.Small};
	font-weight: ${FontWeight.SemiBold};
	font-family: inherit;
	cursor: pointer;
	&:hover:not(:disabled) {
		border-color: var(--void-ring);
	}
	&:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
`;

/** 校验错误提示 */
export const ErrorNote = styled.p`
	margin: 0;
	padding: ${Spacing.SM} ${Spacing.MD};
	border: 1px solid color-mix(in srgb, var(--void-status-danger) 35%, var(--void-border-soft));
	border-radius: ${Radius.Medium};
	background: color-mix(in srgb, var(--void-status-danger) 6%, var(--void-bg-1));
	color: var(--void-status-danger);
	font-size: ${FontSize.Small};
	line-height: 1.5;
`;

/** 统计网格 */
export const StatsGrid = styled.div`
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
	gap: ${Spacing.SM};
`;

/** 统计单元 */
export const StatsCell = styled.div`
	display: flex;
	flex-direction: column;
	gap: ${Spacing.XS};
	padding: ${Spacing.SM} ${Spacing.MD};
	border: 1px solid var(--void-border-soft);
	border-radius: ${Radius.Medium};
	background: var(--void-bg-2);
`;

/** 统计标签 */
export const StatsLabel = styled.span`
	color: var(--void-fg-3);
	font-size: ${FontSize.XSmall};
`;

/** 统计值 */
export const StatsValue = styled.span`
	color: var(--void-fg-0);
	font-size: ${FontSize.SmallMedium};
	font-weight: ${FontWeight.SemiBold};
`;

/** 空态提示 */
export const EmptyNote = styled.p`
	margin: 0;
	padding: ${Spacing.XXL} ${Spacing.LG};
	border: 1px dashed var(--void-border-soft);
	border-radius: ${Radius.XLarge};
	background: var(--void-bg-1);
	color: var(--void-fg-3);
	font-size: ${FontSize.Small};
	line-height: 1.5;
	text-align: center;
`;

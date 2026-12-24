/**
 * SettingsCompactionThresholdsCard 样式（styled-components）。
 * 颜色走 Yuna 主题 CSS 变量（--void-*），字号/字重/间距/圆角走 ide styles 设计令牌，禁止硬编码。
 */
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

/** 区块卡片容器（下间距与 ref-settings-agent-card 同为 28px） */
export const Card = styled.div`
	display: flex;
	flex-direction: column;
	gap: ${Spacing.SMD};
	padding: ${Spacing.MDL} ${Spacing.LG};
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-lg, 12px);
	background: var(--void-bg-1);
	margin-bottom: ${Spacing.XXL};
`;

/** 标题与开关行 */
export const HeadRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: ${Spacing.LG};
`;

/** 标题 */
export const Title = styled.div`
	color: var(--void-fg-0);
	font-size: ${FontSize.Medium};
	font-weight: ${FontWeight.SemiBold};
`;

/** 卡片说明（与同页卡片说明同为 12px） */
export const Desc = styled.p`
	margin: 0;
	color: var(--void-fg-2);
	font-size: ${FontSize.Small};
	line-height: 1.5;
`;

/** 匹配语义行内说明（与同页说明口径同为 12px） */
export const MatchHint = styled.p`
	margin: 0;
	color: var(--void-fg-3);
	font-size: ${FontSize.Small};
	line-height: 1.5;
`;

/** 条目列表 */
export const EntryList = styled.ul`
	list-style: none;
	margin: 0;
	padding: 0;
	display: flex;
	flex-direction: column;
	gap: ${Spacing.SM};
`;

/** 单条条目行（圆角与同页条目卡同为 12px） */
export const EntryItem = styled.li`
	display: flex;
	flex-direction: column;
	gap: ${Spacing.SM};
	padding: ${Spacing.SMD} ${Spacing.MD};
	border: 1px solid var(--void-border-soft);
	border-radius: ${Radius.XLarge};
	background: var(--void-bg-2);
`;

/** 条目字段横排（匹配键 + 两个数字字段 + 删除） */
export const EntryFields = styled.div`
	display: flex;
	align-items: flex-start;
	gap: ${Spacing.SM};
	flex-wrap: wrap;
`;

/**
 * 字段纵列（标签 + 输入 + 脚注）。
 * info 挂入 ref-settings-field 字段族（携带 mac-codex 输入皮肤选择器命中条件），
 * 双类提升特异性压过族基础间距，保持卡内紧凑排布。
 */
export const FieldCol = styled.label`
	&& {
		display: flex;
		flex-direction: column;
		gap: ${Spacing.XS};
		min-width: 0;
		margin-bottom: 0;
	}
`;

/** 字段标签（与同页说明口径同为 12px） */
export const FieldLabel = styled.span`
	color: var(--void-fg-2);
	font-size: ${FontSize.Small};
`;

/**
 * 匹配键文本输入。
 * info 双类特异性压过字段族基础皮肤（padding/圆角/底色维持卡内规格），
 * mac-codex 下皮肤规则以更高特异性命中（背景/描边/焦点阴影随主题）。
 */
export const MatchInput = styled.input`
	&& {
		flex: 1 1 180px;
		width: 180px;
		height: 33px;
		padding: 0 ${Spacing.SMD};
		border: 1px solid var(--void-border-soft);
		border-radius: ${Radius.Medium};
		background: var(--void-bg-2);
		color: var(--void-fg-0);
		font-size: ${FontSize.SmallMedium};
		font-family: inherit;
		outline: none;
	}
`;

/**
 * 数字输入（基础窗口 / 固定阈值共用）。
 * info 双类特异性压过字段族基础皮肤（padding/圆角/底色维持卡内规格），
 * mac-codex 下皮肤规则以更高特异性命中（背景/描边/焦点阴影随主题）。
 */
export const NumberInput = styled.input`
	&& {
		width: 120px;
		height: 33px;
		padding: 0 ${Spacing.SMD};
		border: 1px solid var(--void-border-soft);
		border-radius: ${Radius.Medium};
		background: var(--void-bg-2);
		color: var(--void-fg-0);
		font-size: ${FontSize.SmallMedium};
		font-family: inherit;
		outline: none;
	}
`;

/** 字段脚注说明 */
export const FieldHint = styled.span`
	color: var(--void-fg-3);
	font-size: ${FontSize.XSmall};
	line-height: 1.4;
`;

/** 行删除按钮（带边框形态，与工具权限规则删除按钮同规格） */
export const DeleteButton = styled.button`
	display: inline-flex;
	align-items: center;
	gap: ${Spacing.XSM};
	padding: ${Spacing.SM} ${Spacing.MD};
	border: 1px solid var(--void-border-soft);
	border-radius: ${Radius.Medium};
	background: var(--void-bg-1);
	color: var(--void-fg-2);
	font-size: ${FontSize.Small};
	font-family: inherit;
	cursor: pointer;
	flex: none;
	&:hover {
		color: var(--void-status-danger);
		border-color: color-mix(in srgb, var(--void-status-danger) 35%, var(--void-border-soft));
		background: color-mix(in srgb, var(--void-status-danger) 6%, var(--void-bg-1));
	}
`;

/** 空态提示（居中虚线块形态，与受限目录卡空态同口径） */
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

/** 添加条目按钮（字重/高度与同页添加按钮同规格） */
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

/** 底部保存行 */
export const SaveRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: ${Spacing.SM};
`;

/** 保存按钮（loading 期间禁用，主题令牌口径） */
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

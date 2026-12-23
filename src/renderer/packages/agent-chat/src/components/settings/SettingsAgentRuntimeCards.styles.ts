/**
 * SettingsAgentRuntimeCards 样式（styled-components）。
 * 颜色走 Yuna 主题 --void-* 变量，字号/字重/间距/圆角走 ide styles 设计令牌。
 */
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

export {
	EntryList,
	EntryItem,
	EntryFields,
	AccountPicker,
	AccountChip,
	DeleteButton,
	AddButton,
	SaveRow,
	SaveButton,
	ErrorNote,
	StatsGrid,
	StatsCell,
	StatsLabel,
	StatsValue,
	EmptyNote,
} from './SettingsAccountPoolCard.styles';

/** 卡片容器（与同页设置卡同规格） */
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

/** 标题行 */
export const HeadRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: ${Spacing.LG};
`;

/** 卡片标题 */
export const Title = styled.div`
	color: var(--void-fg-0);
	font-size: ${FontSize.Medium};
	font-weight: ${FontWeight.SemiBold};
`;

/** 区块小标题 */
export const SectionTitle = styled.div`
	color: var(--void-fg-1);
	font-size: ${FontSize.SmallMedium};
	font-weight: ${FontWeight.SemiBold};
`;

/** 卡片说明 */
export const Desc = styled.p`
	margin: 0;
	color: var(--void-fg-2);
	font-size: ${FontSize.Small};
	line-height: 1.5;
`;

/** 辅助提示 */
export const Hint = styled.p`
	margin: 0;
	color: var(--void-fg-3);
	font-size: ${FontSize.XSmall};
	line-height: 1.5;
`;

/** 字段纵列 */
export const FieldCol = styled.label`
	&& {
		display: flex;
		flex-direction: column;
		gap: ${Spacing.XS};
		min-width: 0;
		margin-bottom: 0;
	}
`;

/** 字段标签 */
export const FieldLabel = styled.span`
	color: var(--void-fg-2);
	font-size: ${FontSize.Small};
`;

/** 文本输入 */
export const TextInput = styled.input`
	&& {
		width: 100%;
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

/** 数字输入 */
export const NumberInput = styled.input`
	&& {
		width: 110px;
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

/** 原生下拉 */
export const NativeSelect = styled.select`
	&& {
		width: 100%;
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

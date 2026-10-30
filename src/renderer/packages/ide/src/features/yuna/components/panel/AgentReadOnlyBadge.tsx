// info 只读会话徽标：只读聚焦会话子任务的标识（子任务卡与右侧栏会话面板共用）
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

// info 徽标容器（弱化灰调 pill，与状态徽标体系同形态）
const Badge = styled.span`
	display: inline-flex;
	align-items: center;
	padding: 0 ${Spacing.XS};
	border: 1px solid ${Color.BorderColor};
	border-radius: ${Radius.Small};
	font-size: ${FontSize.XSmall};
	color: ${Color.TextSecondary};
	white-space: nowrap;
`;

type Props = {
	/** 徽标文案（i18n 由调用方解析后传入） */
	label: string;
};

/** 只读会话徽标：readOnly 条目展示「只读」pill，普通条目由调用方条件渲染不挂载 */
export function AgentReadOnlyBadge({ label }: Props) {
	return <Badge>{label}</Badge>;
}

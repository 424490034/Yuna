// info 只读会话徽标：只读聚焦会话子任务的标识（子任务卡与右侧栏会话面板共用）
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';

// info 徽标容器（status 令牌弱化 pill，与 ref-mcp-status 徽标体系同形态）
const Badge = styled.span`
	display: inline-flex;
	align-items: center;
	padding: 2px 8px;
	border-radius: 5px;
	font-size: ${FontSize.XXSmall};
	font-weight: ${FontWeight.SemiBold};
	color: var(--void-status-warning);
	background: var(--void-status-warning-soft);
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

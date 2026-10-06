/**
 * SettingsLanguageServersPanel 样式（styled-components；颜色/字号/字重一律取设计令牌）。
 */
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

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
	color: ${Color.TextSecondary};
	font-size: ${FontSize.Small};
	line-height: 1.6;
`;

/** 总开关行 */
export const SwitchRow = styled.label`
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 12px 14px;
	border: 1px solid ${Color.BorderColor};
	border-radius: 10px;
	background: ${Color.CardBg};
	color: ${Color.TextPrimary};
	font-size: ${FontSize.Medium};
	font-weight: ${FontWeight.Medium};
	cursor: pointer;
`;

/** 开关补充说明 */
export const SwitchHint = styled.span`
	color: ${Color.TextDesc};
	font-size: ${FontSize.XSmall};
	font-weight: ${FontWeight.Regular};
`;

/** 单条服务器卡片 */
export const Card = styled.div`
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 14px;
	border: 1px solid ${Color.BorderColor};
	border-radius: 10px;
	background: ${Color.Background};
`;

/** 卡片头（名称 + 元信息） */
export const CardHead = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
`;

/** 名称 */
export const Title = styled.div`
	color: ${Color.TextPrimary};
	font-size: ${FontSize.Medium};
	font-weight: ${FontWeight.SemiBold};
`;

/** 元信息 */
export const Meta = styled.div`
	color: ${Color.TextDesc};
	font-size: ${FontSize.XSmall};
`;

/** 建议提示（有环境信号时） */
export const Recommended = styled.div`
	color: ${Color.Primary};
	font-size: ${FontSize.XSmall};
`;

/** 次级说明 */
export const Muted = styled.div`
	color: ${Color.TextSecondary};
	font-size: ${FontSize.XSmall};
`;

/** 错误文本 */
export const ErrorText = styled.div`
	color: ${Color.Error};
	font-size: ${FontSize.XSmall};
`;

/** 操作行 */
export const Actions = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
`;

/** 操作按钮 */
export const Button = styled.button<{ $variant?: 'primary' | 'ghost' | 'danger' }>`
	padding: 6px 12px;
	border-radius: 8px;
	font-size: ${FontSize.Small};
	cursor: pointer;
	border: 1px solid ${(p) => (p.$variant === 'primary' ? Color.Primary : Color.BorderColor)};
	background: ${(p) => (p.$variant === 'primary' ? Color.Primary : Color.Background)};
	color: ${(p) =>
		p.$variant === 'primary' ? Color.TextOnPrimary : p.$variant === 'danger' ? Color.Error : Color.TextPrimary};
	&:disabled {
		opacity: 0.55;
		cursor: default;
	}
`;

/** 进度轨道 */
export const ProgressTrack = styled.div`
	height: 4px;
	border-radius: 999px;
	background: ${Color.BorderColor};
	overflow: hidden;
`;

/** 进度条 */
export const ProgressFill = styled.div<{ $percent: number }>`
	height: 100%;
	width: ${(p) => `${Math.max(0, Math.min(100, p.$percent))}%`};
	background: ${Color.Primary};
	transition: width 0.2s ease;
`;

/** 删除确认条 */
export const ConfirmBar = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 10px 12px;
	border: 1px solid ${Color.Warning};
	border-radius: 8px;
	color: ${Color.TextPrimary};
	font-size: ${FontSize.Small};
`;

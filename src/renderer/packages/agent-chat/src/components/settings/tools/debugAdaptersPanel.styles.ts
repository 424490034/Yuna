/**
 * DebugAdaptersPanel 样式（styled-components）。
 *
 * 颜色/圆角/边框一律取 Yuna 主题 CSS 变量（--void-*，随 data-color-scheme 明暗切换），
 * 卡片外观复用 ref-settings-agent-card 共享类，只补本面板所需布局。
 */
import styled from 'styled-components';

/** 面板容器 */
export const Panel = styled.div`
	display: flex;
	flex-direction: column;
	padding: 4px 2px 24px;
`;

/** 顶部说明 */
export const Lead = styled.p`
	margin: 0 0 12px;
	color: var(--void-fg-2);
	font-size: 13px;
	line-height: 1.6;
`;

/** 工具栏（重新检测 + 汇总） */
export const Toolbar = styled.div`
	display: flex;
	align-items: center;
	gap: 12px;
	margin-bottom: 12px;
`;

/** 汇总文案 */
export const Summary = styled.span`
	color: var(--void-fg-3);
	font-size: 12px;
`;

/** 次级说明 */
export const Muted = styled.div`
	color: var(--void-fg-2);
	font-size: 12px;
	line-height: 1.5;
`;

/** 错误文本 */
export const ErrorText = styled.div`
	color: var(--void-status-error);
	font-size: 12px;
	line-height: 1.5;
`;

/** 卡片内容布局（外观沿用 ref-settings-agent-card 共享类） */
export const Card = styled.div`
	display: flex;
	flex-direction: column;
	gap: 6px;
`;

/** 字段行（布局取 ref-settings-git-field 共享类） */
export const Field = styled.div``;

/** 卡片头（名称 + 状态徽标） */
export const CardHead = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
`;

/** 名称行（名称 + 推荐标记） */
export const TitleRow = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
`;

/** 适配器名称 */
export const Title = styled.div`
	color: var(--void-fg-0);
	font-size: 14px;
	font-weight: 600;
	word-break: break-all;
`;

/** 推荐标记 */
export const Recommended = styled.span`
	padding: 1px 8px;
	border: 1px solid color-mix(in srgb, var(--void-ring) 55%, transparent);
	border-radius: 999px;
	color: var(--void-ring);
	font-size: 11px;
	white-space: nowrap;
`;

/** 可用性徽标 */
export const Badge = styled.span<{ $available: boolean }>`
	padding: 2px 10px;
	border-radius: 999px;
	font-size: 11px;
	white-space: nowrap;
	${(p) =>
		p.$available
			? `
		border: 1px solid color-mix(in srgb, var(--void-ring) 45%, transparent);
		background: color-mix(in srgb, var(--void-ring) 12%, transparent);
		color: var(--void-ring);
	`
			: `
		border: 1px solid color-mix(in srgb, var(--void-status-warning) 55%, transparent);
		background: color-mix(in srgb, var(--void-status-warning) 10%, transparent);
		color: var(--void-status-warning);
	`}
`;

/** 字段行标签 */
export const FieldLabel = styled.span`
	color: var(--void-fg-2);
	font-size: 12px;
	white-space: nowrap;
`;

/** 字段行取值 */
export const FieldValue = styled.span`
	color: var(--void-fg-1);
	font-size: 12px;
	text-align: right;
	word-break: break-all;
`;

/** 等宽命令文本 */
export const Code = styled.code`
	padding: 2px 6px;
	border: 1px solid var(--void-border-soft);
	border-radius: 6px;
	background: var(--void-bg-2);
	color: var(--void-fg-1);
	font-size: 12px;
	font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	word-break: break-all;
`;

/** 安装方式区块 */
export const InstallBlock = styled.div`
	display: flex;
	flex-direction: column;
	gap: 8px;
	margin-top: 10px;
	padding-top: 10px;
	border-top: 1px solid var(--void-border-soft);
`;

/** 安装方式标题行 */
export const InstallHead = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
`;

/** 安装方式类型标签 */
export const KindTag = styled.span`
	padding: 1px 8px;
	border: 1px solid var(--void-border-soft);
	border-radius: 999px;
	background: var(--void-bg-2);
	color: var(--void-fg-2);
	font-size: 11px;
`;

/** 安装方式操作行 */
export const InstallRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
`;

/** 安装地址文本 */
export const UrlText = styled.span`
	color: var(--void-fg-2);
	font-size: 12px;
	word-break: break-all;
`;

/** 安装补充说明 */
export const Note = styled.div`
	color: var(--void-fg-3);
	font-size: 11px;
	line-height: 1.5;
`;

/** 操作按钮 */
export const Button = styled.button`
	font-size: 12px;
	font-weight: 500;
	padding: 5px 12px;
	border-radius: 8px;
	font-family: inherit;
	cursor: pointer;
	white-space: nowrap;
	border: 1px solid var(--void-border);
	background: var(--void-bg-2);
	color: var(--void-fg-1);
	&:hover:not(:disabled) {
		background: var(--void-bg-3);
		color: var(--void-fg-0);
	}
	&:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
`;

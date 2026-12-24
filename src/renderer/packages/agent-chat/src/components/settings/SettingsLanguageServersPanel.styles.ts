/**
 * SettingsLanguageServersPanel 样式（styled-components）。
 *
 * 设计约束（决策 9）：环境探测结果只用于「是否主动提示下载」，
 * 绝不据此置灰 / 禁用 / 隐藏任何条目；无环境信号的语言同样可下载并完整使用。
 *
 * 颜色/圆角一律取 Yuna 主题 CSS 变量（--void-*，随 data-color-scheme 深浅色与用户自定义主题切换），
 * 与设置页其他面板保持同一令牌口径。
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

/** 总开关行 */
export const SwitchRow = styled.label`
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 12px 14px;
	border: 1px solid var(--void-border-soft);
	border-radius: 10px;
	background: var(--void-bg-1);
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 500;
	cursor: pointer;
	/* 窄容器时说明文字换行到下一行，标题不被挤压竖排 */
	flex-wrap: wrap;
`;

/** 总开关标题文字 */
export const SwitchTitle = styled.span`
	/* 标题文字不折行且占据剩余空间 */
	white-space: nowrap;
	flex: 1 1 auto;
	min-width: 0;
`;

/** 开关补充说明 */
export const SwitchHint = styled.span`
	color: var(--void-fg-3);
	font-size: 11px;
	font-weight: 400;
`;

/** 单条服务器卡片 */
export const Card = styled.div`
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 14px 16px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-lg, 12px);
	background: var(--void-bg-1);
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
	color: var(--void-fg-0);
	font-size: 14px;
	font-weight: 600;
`;

/** 元信息 */
export const Meta = styled.div`
	color: var(--void-fg-3);
	font-size: 11px;
`;

/** 建议提示（有环境信号时） */
export const Recommended = styled.div`
	color: var(--void-ring);
	font-size: 11px;
`;

/** 次级说明 */
export const Muted = styled.div`
	color: var(--void-fg-2);
	font-size: 11px;
`;

/** 错误文本 */
export const ErrorText = styled.div`
	color: var(--void-status-error);
	font-size: 11px;
`;

/** 操作行 */
export const Actions = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
`;

/** 操作按钮：默认次级样式，primary 为强调实心底，danger 为危险描边样式 */
export const Button = styled.button<{ $variant?: 'primary' | 'ghost' | 'danger' }>`
	font-size: 12px;
	font-weight: 500;
	padding: 6px 12px;
	border-radius: 8px;
	font-family: inherit;
	cursor: pointer;
	border: 1px solid var(--void-border);
	background: var(--void-bg-2);
	color: var(--void-fg-1);
	&:hover:not(:disabled) {
		background: var(--void-bg-3);
		color: var(--void-fg-0);
	}
	/* info 主操作按钮：跟随主题强调色（--void-ring 为强调色实际值变量） */
	${(p) =>
		p.$variant === 'primary'
			? `
		border-color: color-mix(in srgb, var(--void-ring) 72%, black 28%);
		background: var(--void-ring);
		color: var(--void-accent-contrast);
		&:hover:not(:disabled) {
			background: color-mix(in srgb, var(--void-ring) 88%, white 12%);
			color: var(--void-accent-contrast);
		}
	`
			: ''}
	/* info 危险操作按钮：跟随主题错误语义色 */
	${(p) =>
		p.$variant === 'danger'
			? `
		border-color: color-mix(in srgb, var(--void-status-error) 45%, transparent);
		background: transparent;
		color: var(--void-status-error);
		&:hover:not(:disabled) {
			background: var(--void-status-error-soft, color-mix(in srgb, var(--void-status-error) 12%, transparent));
			color: var(--void-status-error);
		}
	`
			: ''}
	&:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
`;

/** 进度轨道 */
export const ProgressTrack = styled.div`
	height: 4px;
	border-radius: 999px;
	background: var(--void-bg-3);
	overflow: hidden;
`;

/** 进度条 */
export const ProgressFill = styled.div<{ $percent: number }>`
	height: 100%;
	width: ${(p) => `${Math.max(0, Math.min(100, p.$percent))}%`};
	background: var(--void-ring);
	transition: width 0.2s ease;
`;

/** 设置项行（标题 + 控件 + 说明纵向排布） */
export const SettingRow = styled.div`
	display: flex;
	flex-direction: column;
	gap: 6px;
`;

/** 文本输入（市场源地址等） */
export const TextInput = styled.input`
	height: 30px;
	padding: 0 10px;
	border: 1px solid var(--void-border);
	border-radius: 8px;
	background: var(--void-bg-2);
	color: var(--void-fg-0);
	font-size: 12px;
	font-family: inherit;
	outline: none;
	&:focus-visible {
		border-color: var(--void-ring);
	}
`;

/** 同步结论摘要行 */
export const SyncResultRow = styled.div`
	color: var(--void-fg-1);
	font-size: 12px;
`;

/** 同步明细列表（跳过 / 失败逐条列出，超出高度滚动） */
export const SyncDetailList = styled.div`
	display: flex;
	flex-direction: column;
	gap: 4px;
	max-height: 160px;
	overflow-y: auto;
	padding: 8px 10px;
	border: 1px solid var(--void-border-soft);
	border-radius: 8px;
	background: var(--void-bg-2);
	color: var(--void-fg-2);
	font-size: 11px;
	line-height: 1.5;
`;

/** 同步明细单条 */
export const SyncDetailItem = styled.div`
	word-break: break-all;
`;

/** 进度文案（阶段名 · x/y · 当前扩展） */
export const ProgressLabel = styled.div`
	color: var(--void-fg-2);
	font-size: 11px;
	word-break: break-all;
`;

/** 删除确认条 */
export const ConfirmBar = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 10px 12px;
	border: 1px solid color-mix(in srgb, var(--void-status-warning) 55%, transparent);
	border-radius: 8px;
	color: var(--void-fg-0);
	font-size: 12px;
`;

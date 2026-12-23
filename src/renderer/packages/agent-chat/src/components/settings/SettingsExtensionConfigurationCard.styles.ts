/**
 * SettingsExtensionConfigurationCard 样式（styled-components）。
 *
 * 交互范式与「编码 CLI」设置一致：扩展列表（logo + 展示名 + 可配置项数）→ 点击行弹 Modal。
 * 颜色/圆角一律取 Yuna 主题 CSS 变量（--void-*），与设置页其他面板同一令牌口径，禁止硬编码色值。
 */
import styled from 'styled-components';

/** 区块卡片容器 */
export const Card = styled.div`
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 14px 16px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-lg, 12px);
	background: var(--void-bg-1);
`;

/** 卡片头（标题 + 说明） */
export const CardHead = styled.div`
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 12px;
`;

/** 标题 */
export const Title = styled.div`
	color: var(--void-fg-0);
	font-size: 14px;
	font-weight: 600;
`;

/** 头部说明 */
export const Muted = styled.div`
	color: var(--void-fg-2);
	font-size: 11px;
`;

/** 错误文本 */
export const ErrorText = styled.div`
	color: var(--void-status-error);
	font-size: 11px;
`;

/** 扩展列表 */
export const ExtList = styled.ul`
	list-style: none;
	margin: 0;
	padding: 0;
	display: flex;
	flex-direction: column;
	gap: 6px;
`;

/** 单个扩展行（可点击） */
export const ExtRow = styled.li`
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 9px 12px;
	border: 1px solid var(--void-border-soft);
	border-radius: 10px;
	background: var(--void-bg-2);
	cursor: pointer;
	&:hover {
		background: var(--void-bg-3);
		border-color: var(--void-border);
	}
`;

/** 扩展 logo（圆形底、字母回落） */
export const ExtIcon = styled.span`
	width: 28px;
	height: 28px;
	flex: none;
	border-radius: 8px;
	background: var(--void-bg-3);
	color: var(--void-fg-2);
	font-size: 13px;
	font-weight: 600;
	display: flex;
	align-items: center;
	justify-content: center;
	overflow: hidden;
`;

/** logo 图片 */
export const ExtIconImg = styled.img`
	width: 100%;
	height: 100%;
	object-fit: contain;
`;

/** 扩展名与元信息列 */
export const ExtInfo = styled.span`
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
	flex: 1;
`;

/** 扩展展示名 */
export const ExtName = styled.span`
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 500;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
`;

/** 扩展元信息（配置项数 · 版本） */
export const ExtMeta = styled.span`
	color: var(--void-fg-3);
	font-size: 11px;
`;

/** 行尾箭头 */
export const ExtChevron = styled.span`
	color: var(--void-fg-3);
	font-size: 12px;
	flex: none;
`;

/** 弹框内配置项列表 */
export const ConfigList = styled.div`
	display: flex;
	flex-direction: column;
	gap: 14px;
	max-height: 60vh;
	overflow-y: auto;
	padding-right: 4px;
`;

/** 单条配置项（标题 + 控件 + 说明纵向排布） */
export const ConfigItem = styled.div`
	display: flex;
	flex-direction: column;
	gap: 6px;
`;

/** 配置项标题行 */
export const ConfigLabel = styled.div`
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 500;
	word-break: break-all;
`;

/** 配置项说明 */
export const ConfigDesc = styled.div`
	color: var(--void-fg-2);
	font-size: 11px;
	line-height: 1.5;
	word-break: break-all;
`;

/** 配置控件（布尔/枚举/数字/文本共用容器） */
export const ConfigControl = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
`;

/** 文本/数字输入 */
export const ConfigInput = styled.input`
	height: 30px;
	padding: 0 10px;
	border: 1px solid var(--void-border);
	border-radius: 8px;
	background: var(--void-bg-2);
	color: var(--void-fg-0);
	font-size: 12px;
	font-family: inherit;
	outline: none;
	width: 100%;
	&:focus-visible {
		border-color: var(--void-ring);
	}
`;

/** 下拉选择 */
export const ConfigSelect = styled.select`
	height: 30px;
	padding: 0 8px;
	border: 1px solid var(--void-border);
	border-radius: 8px;
	background: var(--void-bg-2);
	color: var(--void-fg-0);
	font-size: 12px;
	font-family: inherit;
	outline: none;
	max-width: 320px;
	&:focus-visible {
		border-color: var(--void-ring);
	}
`;

/** 弹框底部操作区（左：重置；右：取消/保存） */
export const ModalFooter = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
`;

/** 底部次级按钮组 */
export const FooterActions = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
`;

/** 通用操作按钮（沿用主题令牌口径） */
export const ActionButton = styled.button<{ $variant?: 'primary' | 'ghost' }>`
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
	&:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	${(p) =>
		p.$variant === 'primary'
			? `
		border-color: color-mix(in srgb, var(--void-ring) 72%, var(--void-bg-0) 28%);
		background: var(--void-ring);
		color: var(--void-accent-contrast);
		&:hover:not(:disabled) {
			background: color-mix(in srgb, var(--void-ring) 88%, var(--void-bg-0) 12%);
			color: var(--void-accent-contrast);
		}
	`
			: ''}
`;

/** 只读 JSON 文本域（超出编辑器能力的形态回落展示，不静默丢数据） */
export const ReadonlyJson = styled.pre`
	margin: 0;
	padding: 8px 10px;
	border: 1px solid var(--void-border-soft);
	border-radius: 8px;
	background: var(--void-bg-2);
	color: var(--void-fg-2);
	font-size: 11px;
	line-height: 1.5;
	max-height: 180px;
	overflow: auto;
	white-space: pre-wrap;
	word-break: break-all;
`;

/**
 * 「语音朗读」区块样式（styled-components）。
 *
 * 颜色一律取主题 CSS 变量（--void-*），随深浅色与自定义主题切换。
 */

import styled from 'styled-components';

/** 区块容器 */
export const Section = styled.section`
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 14px 16px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-lg, 12px);
	background: var(--void-bg-1);
`;

/** 区块标题 */
export const SectionTitle = styled.h2`
	margin: 0;
	color: var(--void-fg-0);
	font-size: 14px;
	font-weight: 600;
	line-height: 1.45;
`;

/** 区块说明 */
export const CardDesc = styled.p`
	margin: 0;
	color: var(--void-fg-3);
	font-size: 12px;
	line-height: 1.45;
`;

/** 字段行 */
export const FieldRow = styled.div`
	display: flex;
	flex-direction: column;
	gap: 6px;
`;

/** 字段标签 */
export const FieldLabel = styled.label`
	color: var(--void-fg-0);
	font-size: 12px;
	font-weight: 500;
	line-height: 1.5;
`;

/** 音色文本输入框 */
export const TextInput = styled.input`
	box-sizing: border-box;
	width: 100%;
	max-width: 360px;
	min-height: 40px;
	padding: 9px 12px;
	border: 1px solid var(--void-border);
	border-radius: 10px;
	background: var(--void-bg-1);
	color: var(--void-fg-0);
	font-size: 13px;
	line-height: 1.35;

	&:focus {
		outline: none;
		border-color: var(--void-input-focus-border, var(--void-fg-3));
		box-shadow: var(--void-input-focus-shadow, none);
	}
`;

/** 语速数字输入框 */
export const NumberInput = styled(TextInput)`
	max-width: 96px;
	text-align: center;
`;

/** 横向操作行 */
export const ActionsRow = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
`;

/** 字段提示 */
export const FieldHint = styled.p`
	margin: 0;
	color: var(--void-fg-3);
	font-size: 11px;
	line-height: 1.5;
`;

/** 恢复默认按钮 */
export const ResetButton = styled.button`
	appearance: none;
	border: 1px solid var(--void-border);
	border-radius: 6px;
	background: transparent;
	color: var(--void-fg-0);
	font-size: 12px;
	padding: 6px 12px;
	cursor: pointer;

	&:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
`;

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

/** 开关字段行（左文案 + 右开关） */
export const SwitchRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
`;

/** 开关文案列 */
export const SwitchTextCol = styled.div`
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
`;

/** 开关标题 */
export const SwitchTitle = styled.div`
	color: var(--void-fg-0);
	font-size: 12px;
	font-weight: 500;
	line-height: 1.5;
`;

/** 音量滑杆行 */
export const SliderRow = styled.div`
	display: flex;
	align-items: center;
	gap: 10px;
`;

/** 音量滑杆 */
export const VolumeSlider = styled.input`
	flex: 1;
	max-width: 260px;
	accent-color: var(--void-accent, var(--void-fg-1));
`;

/** 滑杆当前值 */
export const SliderValue = styled.span`
	min-width: 32px;
	color: var(--void-fg-1);
	font-size: 12px;
	font-variant-numeric: tabular-nums;
	text-align: right;
`;

/** 覆盖卡片列表 */
export const OverrideList = styled.div`
	display: flex;
	flex-direction: column;
	gap: 10px;
`;

/** 入口覆盖卡片 */
export const OverrideCard = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 12px 14px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-md, 10px);
	background: var(--void-bg-1);
`;

/** 覆盖卡片文案列 */
export const OverrideCardText = styled.div`
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
`;

/** 覆盖卡片标题 */
export const OverrideCardTitle = styled.div`
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 600;
	line-height: 1.45;
`;

/** 覆盖卡片描述 / 摘要 */
export const OverrideCardDesc = styled.div`
	color: var(--void-fg-3);
	font-size: 12px;
	line-height: 1.45;
	word-break: break-word;
`;

/** 覆盖卡片操作列 */
export const OverrideCardActions = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
	flex-shrink: 0;
`;

/** 跟随全局 / 自定义 分段按钮组 */
export const SegmentRow = styled.div`
	display: inline-flex;
	gap: 4px;
	padding: 3px;
	border: 1px solid var(--void-border-soft);
	border-radius: 999px;
	background: var(--void-bg-1);
`;

/** 分段按钮 */
export const SegmentButton = styled.button<{ $active?: boolean }>`
	appearance: none;
	border: none;
	border-radius: 999px;
	padding: 4px 12px;
	background: ${(props) => (props.$active ? 'var(--void-bg-3)' : 'transparent')};
	color: ${(props) => (props.$active ? 'var(--void-fg-0)' : 'var(--void-fg-3)')};
	font-size: 12px;
	line-height: 1.4;
	cursor: pointer;

	&:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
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

/** 缓存占用文本 */
export const CacheUsageText = styled.span`
	color: var(--void-fg-2);
	font-size: 12px;
	line-height: 1.5;
	font-variant-numeric: tabular-nums;
`;

/** 音色档案行（名称 + 引擎胶囊 + 音色标识 + 操作列；hover 轻微提亮） */
export const ProfileRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 10px 12px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-md, 10px);
	background: var(--void-bg-1);
	transition: background 120ms ease;

	&:hover {
		background: var(--void-bg-2);
	}
`;

/** 档案行文案列 */
export const ProfileRowText = styled.div`
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
`;

/** 档案行标题行（名称 + 引擎胶囊） */
export const ProfileRowTitle = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 600;
	line-height: 1.45;
`;

/** 引擎胶囊（edge / gptsovits 行内标签） */
export const EngineBadge = styled.span`
	padding: 1px 8px;
	border: 1px solid var(--void-border-soft);
	border-radius: 999px;
	color: var(--void-fg-2);
	font-size: 11px;
	font-weight: 400;
	line-height: 1.5;
	white-space: nowrap;
`;

/** 档案音色标识 */
export const ProfileVoiceLabel = styled.div`
	color: var(--void-fg-2);
	font-size: 12px;
	line-height: 1.45;
	word-break: break-word;
`;

/** 档案操作列 */
export const ProfileRowActions = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
	flex-shrink: 0;
`;

/** 档案行内编辑表单容器 */
export const ProfileFormBox = styled.div`
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 12px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-md, 10px);
	background: var(--void-bg-2);
`;

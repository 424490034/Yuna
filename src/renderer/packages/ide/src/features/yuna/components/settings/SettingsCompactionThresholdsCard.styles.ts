/**
 * SettingsCompactionThresholdsCard 样式（styled-components）。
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

/** 标题与开关行 */
export const HeadRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
`;

/** 标题 */
export const Title = styled.div`
	color: var(--void-fg-0);
	font-size: 14px;
	font-weight: 600;
`;

/** 卡片说明 */
export const Desc = styled.p`
	margin: 0;
	color: var(--void-fg-2);
	font-size: 11px;
	line-height: 1.5;
`;

/** 匹配语义行内说明 */
export const MatchHint = styled.p`
	margin: 0;
	color: var(--void-fg-3);
	font-size: 11px;
	line-height: 1.5;
`;

/** 条目列表 */
export const EntryList = styled.ul`
	list-style: none;
	margin: 0;
	padding: 0;
	display: flex;
	flex-direction: column;
	gap: 8px;
`;

/** 单条条目行 */
export const EntryItem = styled.li`
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 10px 12px;
	border: 1px solid var(--void-border-soft);
	border-radius: 10px;
	background: var(--void-bg-2);
`;

/** 条目字段横排（匹配键 + 两个数字字段 + 删除） */
export const EntryFields = styled.div`
	display: flex;
	align-items: flex-start;
	gap: 8px;
	flex-wrap: wrap;
`;

/** 字段纵列（标签 + 输入 + 脚注） */
export const FieldCol = styled.label`
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
`;

/** 字段标签 */
export const FieldLabel = styled.span`
	color: var(--void-fg-2);
	font-size: 11px;
`;

/** 匹配键文本输入 */
export const MatchInput = styled.input`
	flex: 1 1 180px;
	width: 180px;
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

/** 数字输入（基础窗口 / 固定阈值共用） */
export const NumberInput = styled.input`
	width: 120px;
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

/** 字段脚注说明 */
export const FieldHint = styled.span`
	color: var(--void-fg-3);
	font-size: 11px;
	line-height: 1.4;
`;

/** 行删除按钮 */
export const DeleteButton = styled.button`
	display: inline-flex;
	align-items: center;
	gap: 4px;
	height: 30px;
	padding: 0 8px;
	border: none;
	border-radius: 8px;
	background: transparent;
	color: var(--void-fg-3);
	font-size: 11px;
	font-family: inherit;
	cursor: pointer;
	flex: none;
	&:hover {
		color: var(--void-status-error);
		background: var(--void-bg-3);
	}
`;

/** 空态提示 */
export const EmptyNote = styled.p`
	margin: 0;
	padding: 10px 12px;
	border: 1px dashed var(--void-border-soft);
	border-radius: 10px;
	background: var(--void-bg-2);
	color: var(--void-fg-3);
	font-size: 11px;
	line-height: 1.5;
`;

/** 添加条目按钮 */
export const AddButton = styled.button`
	align-self: flex-start;
	height: 28px;
	padding: 0 12px;
	border: 1px solid var(--void-border);
	border-radius: 8px;
	background: var(--void-bg-2);
	color: var(--void-fg-1);
	font-size: 12px;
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
	gap: 8px;
`;

/** 保存按钮（loading 期间禁用，主题令牌口径） */
export const SaveButton = styled.button`
	height: 30px;
	padding: 0 16px;
	border: 1px solid var(--void-border);
	border-radius: 8px;
	background: var(--void-bg-3);
	color: var(--void-fg-0);
	font-size: 12px;
	font-weight: 600;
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

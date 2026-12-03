/**
 * 「桌宠」区块样式（styled-components）。
 *
 * 颜色一律取主题 CSS 变量（--void-*），随深浅色与自定义主题切换。
 */

import styled from 'styled-components';

/** 区块容器（无卡片边框，分区卡片由 PetBlock 提供） */
export const SettingsSection = styled.section`
	display: flex;
	flex-direction: column;
	gap: 12px;
`;

/** 兼容别名：既有引用（计价面板等）沿用带边框卡片 */
export const Section = styled.section`
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 14px 16px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-lg, 12px);
	background: var(--void-bg-1);
`;

/** 功能分区卡片（外部调用风格：独立标题 + 描述 + 卡片内容） */
export const PetBlock = styled.section`
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 14px 16px;
	border: 1px solid var(--void-border-soft);
	border-radius: var(--void-radius-lg, 12px);
	background: var(--void-bg-1);
`;

/** 功能分区标题 */
export const PetBlockTitle = styled.h3`
	margin: 0;
	color: var(--void-fg-0);
	font-size: 13px;
	font-weight: 600;
	line-height: 1.45;
`;

/** 功能分区描述 */
export const PetBlockDesc = styled.p`
	margin: 0;
	color: var(--void-fg-3);
	font-size: 12px;
	line-height: 1.45;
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

/** 分组小标题 */
export const GroupTitle = styled.h3`
	margin: 4px 0 0;
	color: var(--void-fg-2);
	font-size: 12px;
	font-weight: 600;
	line-height: 1.5;
`;

/** 字段行 */
export const FieldRow = styled.div`
	display: flex;
	flex-direction: column;
	gap: 6px;
`;

/** 开关字段行（标签与开关同行） */
export const ToggleRow = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
`;

/** 开关行左侧文本列（标题 + 提示） */
export const ToggleTextCol = styled.div`
	display: flex;
	flex-direction: column;
	gap: 6px;
	min-width: 0;
`;

/** 开关行标题 */
export const ToggleLabel = styled.span`
	color: var(--void-fg-0);
	font-size: 12px;
	font-weight: 500;
	line-height: 1.5;
`;

/** 字段提示 */
export const FieldHint = styled.p`
	margin: 0;
	color: var(--void-fg-3);
	font-size: 11px;
	line-height: 1.5;
`;

/** 音量滑杆行（滑杆 + 数值回显） */
export const SliderRow = styled.div`
	display: flex;
	align-items: center;
	gap: 12px;
`;

/** 音量滑杆（accent 色随主题） */
export const VolumeSlider = styled.input`
	flex: 1;
	max-width: 280px;
	accent-color: var(--void-accent);
`;

/** 滑杆数值回显 */
export const SliderValue = styled.span`
	min-width: 32px;
	color: var(--void-fg-2);
	font-size: 12px;
	text-align: right;
`;

/** 横向操作行 */
export const ActionsRow = styled.div`
	display: flex;
	align-items: center;
	gap: 8px;
`;

/** 数字输入框 */
export const NumberInput = styled.input`
	box-sizing: border-box;
	width: 96px;
	min-height: 32px;
	padding: 6px 10px;
	border: 1px solid var(--void-border);
	border-radius: 6px;
	background: var(--void-bg-0);
	color: var(--void-fg-0);
	font-size: 13px;
	text-align: center;

	&:focus {
		outline: none;
		border-color: var(--void-accent);
	}
`;

/** 次要操作按钮（上传/恢复默认音） */
export const SecondaryButton = styled.button`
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

/** 隐藏的原生文件选择框（由按钮触发） */
export const HiddenFileInput = styled.input`
	display: none;
`;


/** 价目行（条目横排） */
export const PriceRow = styled.div`
	display: flex;
	align-items: flex-end;
	gap: 8px;
	flex-wrap: wrap;
`;

/** 价目模型 id 输入（只读展示/新增输入复用） */
export const PriceModelIdInput = styled.input`
	flex: 1 1 160px;
	min-width: 120px;
	padding: 5px 8px;
	border-radius: var(--void-radius-sm, 6px);
	border: 1px solid var(--void-border-soft);
	background: var(--void-bg-1);
	color: var(--void-fg-1);
	font-size: 12px;
`;

/** 价目列（标签 + 输入纵向排） */
export const PriceCol = styled.label`
	display: flex;
	flex-direction: column;
	gap: 3px;
	font-size: 11px;
	color: var(--void-fg-3);
`;

/** 价目删除按钮 */
export const PriceDeleteButton = styled.button`
	border: none;
	background: transparent;
	color: var(--void-status-error);
	font-size: 12px;
	cursor: pointer;
	padding: 4px 6px;
	border-radius: var(--void-radius-sm, 6px);
`;

/** 价目新增按钮 */
export const PriceAddButton = styled.button`
	border: none;
	background: var(--void-accent);
	color: var(--void-on-accent);
	font-size: 12px;
	cursor: pointer;
	padding: 5px 12px;
	border-radius: var(--void-radius-sm, 6px);

	&:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
`;


/** 峰谷模式切换行 */
export const PeakModeRow = styled.div`
	display: flex;
	gap: 6px;
	flex-wrap: wrap;
`;

/** 峰谷模式选项（胶囊切换） */
export const PeakModeOption = styled.button<{ $active: boolean }>`
	border: 1px solid var(--void-border-soft);
	background: ({ $active }) => ($active ? 'var(--void-accent)' : 'transparent');
	color: ({ $active }) => ($active ? 'var(--void-on-accent)' : 'var(--void-fg-2)');
	font-size: 12px;
	padding: 4px 12px;
	border-radius: var(--void-radius-sm, 6px);
	cursor: pointer;
`;

/** 音源优先级切换行 */
export const PriorityRow = styled.div`
	display: flex;
	gap: 6px;
	flex-wrap: wrap;
`;

/** 音源优先级选项 */
export const PriorityOption = styled.button<{ $active: boolean }>`
	border: 1px solid var(--void-border-soft);
	background: ${({ $active }) => ($active ? 'var(--void-accent)' : 'transparent')};
	color: ${({ $active }) => ($active ? 'var(--void-on-accent)' : 'var(--void-fg-2)')};
	font-size: 12px;
	padding: 4px 12px;
	border-radius: var(--void-radius-sm, 6px);
	cursor: pointer;

	&:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
`;

/** 峰谷时段行 */
export const PeakHoursRow = styled.div`
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 12px;
	color: var(--void-fg-2);
`;

/** 峰谷小时输入 */
export const PeakHourInput = styled(NumberInput)`
	width: 52px;
`;

/** 时段连接符 */
export const PeakDash = styled.span`
	color: var(--void-fg-3);
`;

/** 日期表编辑容器（标签流式排列） */
export const DateListEditor = styled.div`
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	max-height: 120px;
	overflow-y: auto;
`;

/** 日期标签 */
export const DateListTag = styled.span<{ $builtin?: boolean }>`
	display: inline-flex;
	align-items: center;
	gap: 4px;
	padding: 2px 8px;
	border-radius: 999px;
	font-size: 11px;
	background: ({ $builtin }) =>
		$builtin ? 'color-mix(in srgb, var(--void-accent) 14%, transparent)' : 'var(--void-bg-1)';
	border: 1px solid var(--void-border-soft);
	color: var(--void-fg-2);
`;

/** 日期表输入 */
export const DateListInput = styled.input`
	width: 140px;
	padding: 5px 8px;
	border-radius: var(--void-radius-sm, 6px);
	border: 1px solid var(--void-border-soft);
	background: var(--void-bg-1);
	color: var(--void-fg-1);
	font-size: 12px;
`;

/** 日期表添加按钮 */
export const DateListAddButton = styled.button`
	border: none;
	background: var(--void-accent);
	color: var(--void-on-accent);
	font-size: 12px;
	cursor: pointer;
	padding: 5px 12px;
	border-radius: var(--void-radius-sm, 6px);
	width: fit-content;

	&:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
`;

/** 日期标签删除按钮 */
export const DateTagDelete = styled.button`
	border: none;
	background: transparent;
	color: var(--void-status-error);
	font-size: 11px;
	cursor: pointer;
	padding: 0 2px;

	&:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
`;


/** 价目条目峰谷覆盖切换按钮 */
export const PeakOverrideToggle = styled.button`
	border: none;
	background: transparent;
	color: var(--void-accent);
	font-size: 12px;
	cursor: pointer;
	padding: 4px 6px;
	border-radius: var(--void-radius-sm, 6px);

	&:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
`;

/** 峰谷覆盖展开区（条目下方满行） */
export const PeakOverrideBox = styled.div`
	display: flex;
	align-items: flex-end;
	gap: 8px;
	flex-wrap: wrap;
	padding: 8px 10px;
	border: 1px dashed var(--void-border-soft);
	border-radius: var(--void-radius-md, 10px);
	width: 100%;
`;

/** 独立时段行（展开区内） */
export const PeakHoursRowInline = styled.div`
	display: flex;
	align-items: center;
	gap: 4px;
	font-size: 12px;
	color: var(--void-fg-2);
`;

/** 展开区内删除按钮 */
export const DateTagRemove = styled.button`
	border: none;
	background: transparent;
	color: var(--void-status-error);
	font-size: 12px;
	cursor: pointer;
	padding: 2px 4px;
`;

/** 设置行内下拉选择（原生 select，随主题令牌） */
export const SelectInput = styled.select`
	box-sizing: border-box;
	min-width: 148px;
	min-height: 32px;
	padding: 6px 10px;
	border: 1px solid var(--void-border);
	border-radius: 6px;
	background: var(--void-bg-0);
	color: var(--void-fg-0);
	font-size: 13px;

	&:focus {
		outline: none;
		border-color: var(--void-accent);
	}

	&:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
`;

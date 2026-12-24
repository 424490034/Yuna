/**
 * 平台提供商模型选择字段：可搜索单选（主模型）/ 多选（备选模型）下拉。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import type { UseOpenClawModelDiscoveryResult } from '../../hooks/useOpenClawModelDiscovery';
import {
	addOpenClawModel,
	buildOpenClawModelOptions,
	normalizeOpenClawModels,
	removeOpenClawModel,
	toggleOpenClawModel,
} from '../../utils/openClawModelPickerCore';
import { useModelPickerPopoverLayout } from '../panel/useModelPickerPopoverLayout';
import { OpenClawModelPickerPopover } from './OpenClawModelPickerPopover';
import { OpenClawModelPickerTrigger } from './OpenClawModelPickerTrigger';
import { resolveOpenClawModelPickerStatus } from './openClawModelPickerStatus';

/** 单选 / 多选选择绑定 */
export type OpenClawModelFieldSelection =
	| { mode: 'single'; value: string; onChange: (next: string) => void }
	| { mode: 'multiple'; values: string[]; onChange: (next: string[]) => void };

/** 字段入参 */
export interface OpenClawModelPickerFieldProps {
	/** 字段标题 */
	label: string;
	/** 选择绑定（单选或多选） */
	selection: OpenClawModelFieldSelection;
	/** 模型发现状态与动作 */
	discovery: UseOpenClawModelDiscoveryResult;
	/** 字段说明文案 */
	hint?: string;
	/** 测试标识前缀 */
	testId?: string;
}

/**
 * 模型选择字段
 */
export function OpenClawModelPickerField(props: OpenClawModelPickerFieldProps) {
	const { label, selection, discovery, hint, testId = 'openclaw-model-picker' } = props;
	const { t } = useI18n();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const rootRef = useRef<HTMLDivElement | null>(null);
	const triggerRef = useRef<HTMLButtonElement | null>(null);
	const popoverRef = useRef<HTMLDivElement | null>(null);
	const { container, layout } = useModelPickerPopoverLayout({ open, anchorRef: triggerRef });

	/** 是否多选 */
	const multiple = selection.mode === 'multiple';
	/** 当前已选模型 id（多选保留选择顺序；单选空串视为未选） */
	const selectedIds = useMemo(() => {
		if (selection.mode === 'multiple') {
			return normalizeOpenClawModels(selection.values);
		}
		const value = selection.value.trim();
		return value ? [value] : [];
	}, [selection]);
	/** 下拉选项：拉取结果 + 已选自定义模型 */
	const options = useMemo(
		() => buildOpenClawModelOptions(discovery.models, selectedIds),
		[discovery.models, selectedIds],
	);

	/** 关闭下拉并清空搜索 */
	const closePicker = useCallback(() => {
		setOpen(false);
		setQuery('');
	}, []);
	/** 打开下拉并触发按当前表单来源拉取 */
	const openPicker = useCallback(() => {
		setQuery('');
		setOpen(true);
		void discovery.load();
	}, [discovery]);
	/** 切换下拉展开状态 */
	const togglePicker = useCallback(() => {
		if (open) {
			closePicker();
			return;
		}
		openPicker();
	}, [closePicker, open, openPicker]);

	// info 点击字段与浮层之外关闭下拉（浮层经 portal 挂载，需同时判定两者）
	useEffect(() => {
		if (!open) {
			return;
		}
		const handlePointerDown = (event: MouseEvent) => {
			const target = event.target as Node | null;
			if (!target) {
				return;
			}
			if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) {
				return;
			}
			closePicker();
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				// info 消费 Esc：关闭下拉后不连带关闭设置抽屉
				event.preventDefault();
				event.stopPropagation();
				closePicker();
				triggerRef.current?.focus();
			}
		};
		document.addEventListener('mousedown', handlePointerDown);
		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handlePointerDown);
			document.removeEventListener('keydown', handleKeyDown);
		};
	}, [closePicker, open]);

	/** 选择 / 切换候选模型：多选保持展开，单选写回后关闭 */
	const handleSelect = useCallback(
		(modelId: string) => {
			if (selection.mode === 'multiple') {
				selection.onChange(toggleOpenClawModel(selection.values, modelId));
				return;
			}
			selection.onChange(modelId);
			closePicker();
		},
		[closePicker, selection],
	);
	/** 加入手动输入的模型名：多选清空搜索继续选择，单选写回后关闭 */
	const handleAddCustom = useCallback(
		(modelId: string) => {
			const trimmed = modelId.trim();
			if (!trimmed) {
				return;
			}
			if (selection.mode === 'multiple') {
				selection.onChange(addOpenClawModel(selection.values, trimmed));
				setQuery('');
				return;
			}
			selection.onChange(trimmed);
			closePicker();
		},
		[closePicker, selection],
	);
	/** 移除一个已选模型（多选标签按钮） */
	const handleRemove = useCallback(
		(modelId: string) => {
			if (selection.mode !== 'multiple') {
				return;
			}
			selection.onChange(removeOpenClawModel(selection.values, modelId));
		},
		[selection],
	);
	/** 强制重新拉取模型列表 */
	const handleRefresh = useCallback(() => {
		void discovery.load({ force: true });
	}, [discovery]);

	// info 状态行：加载中 > 失败 > 来源变更 > 后端提示 > 已拉取数量
	const status = useMemo(() => resolveOpenClawModelPickerStatus(t, discovery), [discovery, t]);

	/** 浮层动态定位样式（静态样式由 ref-model-dd / ref-ocp-mp-dd 承载） */
	const popoverStyle = useMemo<CSSProperties | null>(() => {
		if (!layout) {
			return null;
		}
		return {
			left: layout.left,
			width: layout.width,
			maxHeight: layout.maxHeight,
			top: layout.top ?? undefined,
			bottom: layout.bottom ?? undefined,
		};
	}, [layout]);

	return (
		<div
			ref={rootRef}
			className="ref-settings-field ref-settings-field--compact ref-ocp-mp-field"
			data-testid={testId}
		>
			<OpenClawModelPickerTrigger
				label={label}
				multiple={multiple}
				selectedIds={selectedIds}
				open={open}
				triggerRef={triggerRef}
				onToggle={togglePicker}
				onRemove={handleRemove}
				testId={testId}
			/>
			{status ? (
				<p className={`ref-settings-field-hint ref-ocp-mp-status is-${status.tone}`}>
					{status.text}
				</p>
			) : null}
			{hint ? <p className="ref-settings-field-hint">{hint}</p> : null}
			{open && container && popoverStyle
				? createPortal(
						<OpenClawModelPickerPopover
							multiple={multiple}
							options={options}
							selectedIds={selectedIds}
							query={query}
							onQueryChange={setQuery}
							onSelect={handleSelect}
							onAddCustom={handleAddCustom}
							onClose={closePicker}
							onRefresh={handleRefresh}
							loading={discovery.loading}
							statusText={status?.text ?? null}
							statusTone={status?.tone ?? 'info'}
							selectionLabel={label}
							popoverRef={popoverRef}
							style={popoverStyle}
						/>,
						container,
					)
				: null}
		</div>
	);
}

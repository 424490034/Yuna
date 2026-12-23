/**
 * 平台提供商模型选择触发器：字段标题 + 下拉触发按钮 + 已选模型标签。
 */
import type { RefObject } from 'react';
import { useI18n } from '../../i18n';

/** 触发器入参 */
export interface OpenClawModelPickerTriggerProps {
	/** 字段标题 */
	label: string;
	/** 是否多选 */
	multiple: boolean;
	/** 已选模型 id（保持选择顺序） */
	selectedIds: string[];
	/** 下拉是否展开 */
	open: boolean;
	/** 触发按钮引用（弹层定位锚点） */
	triggerRef: RefObject<HTMLButtonElement | null>;
	/** 切换下拉展开 */
	onToggle: () => void;
	/** 移除一个已选模型 */
	onRemove: (modelId: string) => void;
	/** 测试标识前缀 */
	testId: string;
}

/**
 * 模型选择触发器
 */
export function OpenClawModelPickerTrigger(props: OpenClawModelPickerTriggerProps) {
	const { label, multiple, selectedIds, open, triggerRef, onToggle, onRemove, testId } = props;
	const { t } = useI18n();
	/** 触发按钮展示文案 */
	const triggerText = multiple
		? selectedIds.length > 0
			? t('settings.openclawModelPickerSelectedCount', { count: selectedIds.length })
			: t('settings.openclawModelPickerPlaceholderMultiple')
		: selectedIds[0] || t('settings.openclawModelPickerPlaceholderSingle');

	return (
		<>
			<span>{label}</span>
			<button
				ref={triggerRef}
				type="button"
				className={`ref-ocp-mp-trigger${open ? ' is-open' : ''}`}
				onClick={onToggle}
				aria-haspopup="listbox"
				aria-expanded={open}
				aria-label={label}
				data-testid={`${testId}-trigger`}
			>
				<span className={`ref-ocp-mp-value${selectedIds.length > 0 ? '' : ' is-placeholder'}`}>
					{triggerText}
				</span>
				<span className="ref-ocp-mp-caret" aria-hidden>
					<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
						<path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
					</svg>
				</span>
			</button>
			{multiple && selectedIds.length > 0 ? (
				<div className="ref-ocp-mp-chips">
					{selectedIds.map((modelId) => (
						<span key={modelId} className="ref-ocp-mp-chip">
							<span className="ref-ocp-mp-chip-text" title={modelId}>
								{modelId}
							</span>
							<button
								type="button"
								className="ref-ocp-mp-chip-remove"
								title={t('settings.openclawModelPickerRemove', { model: modelId })}
								aria-label={t('settings.openclawModelPickerRemove', { model: modelId })}
								onClick={() => onRemove(modelId)}
							>
								<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
									<path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
								</svg>
							</button>
						</span>
					))}
				</div>
			) : null}
		</>
	);
}

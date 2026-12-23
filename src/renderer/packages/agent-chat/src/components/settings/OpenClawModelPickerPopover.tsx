/**
 * 平台提供商模型搜索下拉浮层：搜索、单选/多选、自定义模型与刷新。
 */
import {
	useCallback,
	useMemo,
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	type RefObject,
} from 'react';
import { useI18n } from '../../i18n';
import { filterOpenClawModelOptions, type OpenClawModelOption } from '../../utils/openClawModelPickerCore';

/** 搜索图标 */
function SearchIcon() {
	return (
		<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="11" cy="11" r="7" />
			<path d="M20 20l-3.5-3.5" strokeLinecap="round" />
		</svg>
	);
}

/** 刷新图标 */
function RefreshIcon() {
	return (
		<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M20 11a8 8 0 10-2.34 6.34M20 4v7h-7" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 勾选图标 */
function CheckIcon() {
	return (
		<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
			<path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 下拉浮层入参 */
export interface OpenClawModelPickerPopoverProps {
	/** 是否多选 */
	multiple: boolean;
	/** 全部候选项（拉取结果 + 可选自定义项） */
	options: OpenClawModelOption[];
	/** 已选模型 id（保持选择顺序） */
	selectedIds: string[];
	/** 搜索关键字 */
	query: string;
	/** 搜索关键字变更 */
	onQueryChange: (query: string) => void;
	/** 选择 / 切换一个模型 */
	onSelect: (modelId: string) => void;
	/** 加入手动输入的模型名 */
	onAddCustom: (modelId: string) => void;
	/** 关闭下拉 */
	onClose: () => void;
	/** 强制重新拉取模型列表 */
	onRefresh: () => void;
	/** 是否正在拉取（刷新按钮 loading / 禁用） */
	loading: boolean;
	/** 状态行文案（已格式化） */
	statusText: string | null;
	/** 状态行语气 */
	statusTone: 'info' | 'warn' | 'error';
	/** 列表可访问名称 */
	selectionLabel: string;
	/** 浮层引用（外部点击判定用） */
	popoverRef: RefObject<HTMLDivElement | null>;
	/** 动态定位样式（仅坐标与最大高度） */
	style: CSSProperties;
}

/**
 * 模型搜索下拉浮层
 */
export function OpenClawModelPickerPopover(props: OpenClawModelPickerPopoverProps) {
	const {
		multiple,
		options,
		selectedIds,
		query,
		onQueryChange,
		onSelect,
		onAddCustom,
		onClose,
		onRefresh,
		loading,
		statusText,
		statusTone,
		selectionLabel,
		popoverRef,
		style,
	} = props;
	const { t } = useI18n();
	const trimmedQuery = query.trim();
	const filteredOptions = useMemo(() => filterOpenClawModelOptions(options, query), [options, query]);
	const hasExactMatch =
		trimmedQuery.length > 0 &&
		options.some((option) => option.id.toLowerCase() === trimmedQuery.toLowerCase());
	const canAddCustom = trimmedQuery.length > 0 && !hasExactMatch;

	/** 搜索框键盘：Esc 关闭；Enter 选中精确匹配项，否则按自定义模型加入 */
	const handleSearchKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLInputElement>) => {
			if (event.key === 'Escape') {
				event.stopPropagation();
				onClose();
				return;
			}
			if (event.key !== 'Enter') {
				return;
			}
			// info 输入法组合态回车交给输入法，不触发选模型
			if (event.nativeEvent.isComposing) {
				return;
			}
			event.preventDefault();
			if (!trimmedQuery) {
				return;
			}
			const exact = options.find((option) => option.id.toLowerCase() === trimmedQuery.toLowerCase());
			if (exact) {
				if (!(multiple && selectedIds.includes(exact.id))) {
					onSelect(exact.id);
				}
				return;
			}
			onAddCustom(trimmedQuery);
		},
		[multiple, onAddCustom, onClose, onSelect, options, selectedIds, trimmedQuery],
	);

	return (
		<div
			ref={popoverRef}
			className="ref-model-dd ref-ocp-mp-dd"
			style={style}
			data-testid="openclaw-model-picker-popover"
		>
			<div className="ref-ocp-mp-search">
				<SearchIcon />
				<input
					className="ref-ocp-mp-search-input"
					type="text"
					autoFocus
					value={query}
					onChange={(event) => onQueryChange(event.target.value)}
					onKeyDown={handleSearchKeyDown}
					placeholder={t('settings.openclawModelPickerSearchPh')}
					aria-label={t('settings.openclawModelPickerSearchPh')}
					autoComplete="off"
					spellCheck={false}
				/>
				<button
					type="button"
					className="ref-ocp-mp-refresh"
					title={t('settings.openclawModelPickerRefresh')}
					aria-label={t('settings.openclawModelPickerRefresh')}
					onClick={onRefresh}
					disabled={loading}
				>
					{loading ? <span className="ref-ocp-mp-spinner" aria-hidden /> : <RefreshIcon />}
				</button>
			</div>
			{statusText ? (
				<div className={`ref-ocp-mp-meta is-${statusTone}`}>
					<span>{statusText}</span>
				</div>
			) : null}
			<div
				className="ref-ocp-mp-list"
				role="listbox"
				aria-label={selectionLabel}
				aria-multiselectable={multiple || undefined}
				aria-busy={loading || undefined}
			>
				{filteredOptions.map((option) => {
					const selected = selectedIds.includes(option.id);
					return (
						<button
							key={option.id}
							type="button"
							role="option"
							aria-selected={selected}
							className={`ref-ocp-mp-option${selected ? ' is-selected' : ''}`}
							data-model-id={option.id}
							onClick={() => onSelect(option.id)}
						>
							<span
								className={`ref-ocp-mp-option-mark${multiple ? ' is-multiple' : ''}`}
								aria-hidden
							>
								{selected ? <CheckIcon /> : null}
							</span>
							<span className="ref-ocp-mp-option-main">
								<span className="ref-ocp-mp-option-id">{option.id}</span>
								{option.displayName && option.displayName !== option.id ? (
									<span className="ref-ocp-mp-option-name">{option.displayName}</span>
								) : null}
							</span>
							{option.custom ? (
								<span className="ref-ocp-mp-custom-badge">
									{t('settings.openclawModelPickerCustom')}
								</span>
							) : null}
						</button>
					);
				})}
				{filteredOptions.length === 0 ? (
					<div className="ref-ocp-mp-empty">
						{trimmedQuery
							? t('settings.openclawModelPickerNoMatch')
							: t('settings.openclawModelPickerEmpty')}
					</div>
				) : null}
			</div>
			{canAddCustom ? (
				<button
					type="button"
					className="ref-ocp-mp-add-custom"
					onClick={() => onAddCustom(trimmedQuery)}
				>
					{t('settings.openclawModelPickerAddCustom', { model: trimmedQuery })}
				</button>
			) : null}
		</div>
	);
}

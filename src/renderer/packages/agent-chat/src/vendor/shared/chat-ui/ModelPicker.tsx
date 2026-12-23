// 模型浮层：受控列表，点击或键盘选择后回调并关闭
import { useCallback, useEffect, useRef } from 'react';
import type { ChatUiModel, ChatUiT } from './types';

/** 模型浮层属性 */
export interface ModelPickerProps {
	/** 文案注入 */
	t: ChatUiT;
	/** 是否展开 */
	open: boolean;
	/** 可选模型列表 */
	models: ChatUiModel[];
	/** 当前选中模型 id */
	selectedId?: string;
	/** 选择模型回调 */
	onSelect: (model: ChatUiModel) => void;
	/** 关闭回调 */
	onClose: () => void;
	/** 空态提示（缺省取内置文案） */
	emptyHint?: string;
	/** 追加类名 */
	className?: string;
}

/** 模型浮层组件 */
export function ModelPicker({
	t,
	open,
	models,
	selectedId,
	onSelect,
	onClose,
	emptyHint,
	className,
}: ModelPickerProps) {
	// 浮层根节点引用：用于判断点击是否落在浮层外
	const rootRef = useRef<HTMLDivElement | null>(null);

	/** 选择模型并关闭浮层 */
	const handleSelect = useCallback(
		(model: ChatUiModel) => {
			onSelect(model);
			onClose();
		},
		[onSelect, onClose],
	);

	// 展开时监听浮层外点击与 Esc 关闭
	useEffect(() => {
		if (!open) {
			return undefined;
		}
		/** 浮层外点击关闭 */
		const handlePointerDown = (event: MouseEvent): void => {
			const target = event.target as Node;
			if (rootRef.current?.contains(target)) {
				return;
			}
			onClose();
		};
		/** Esc 关闭 */
		const handleKeyDown = (event: KeyboardEvent): void => {
			if (event.key === 'Escape') {
				onClose();
			}
		};
		document.addEventListener('mousedown', handlePointerDown);
		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handlePointerDown);
			document.removeEventListener('keydown', handleKeyDown);
		};
	}, [open, onClose]);

	// 收起时不渲染任何节点
	if (!open) {
		return null;
	}

	const rootClass = `ref-model-dd yuna-chat-model-picker${className ? ` ${className}` : ''}`;
	const resolvedEmptyHint = emptyHint ?? t('chatUi.modelPicker.empty', '暂无可用模型');
	return (
		<div
			ref={rootRef}
			className={rootClass}
			role="listbox"
			aria-label={t('chatUi.modelPicker.title', '选择模型')}
		>
			{models.length === 0 ? (
				<div className="ref-model-dd-empty">
					<span className="ref-model-dd-empty-text">{resolvedEmptyHint}</span>
				</div>
			) : (
				models.map((model) => {
					// 当前项是否为选中项
					const selected = model.id === selectedId;
					return (
						<div
							key={model.id}
							role="option"
							aria-selected={selected}
							tabIndex={0}
							className={`ref-model-dd-row${selected ? ' is-selected' : ''}`}
							onClick={() => handleSelect(model)}
							onKeyDown={(event) => {
								if (event.key === 'Enter' || event.key === ' ') {
									event.preventDefault();
									handleSelect(model);
								}
							}}
						>
							<span className="ref-model-dd-main">
								<span className="ref-model-dd-title-row">
									<span className="ref-model-dd-label">{model.label}</span>
								</span>
								{model.description ? (
									<span className="ref-model-dd-sub">{model.description}</span>
								) : null}
							</span>
							{selected ? (
								<span className="ref-model-dd-check" aria-hidden>
									✓
								</span>
							) : null}
						</div>
					);
				})
			)}
		</div>
	);
}

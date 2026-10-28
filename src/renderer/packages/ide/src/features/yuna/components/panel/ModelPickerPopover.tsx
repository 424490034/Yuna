import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { getYunaPopupContainer } from '../../utils/yunaPopupContainer';
import type { ModelPickerItem } from '../menus/ModelPickerDropdown';
import {
	computeModelPickerPanelLayout,
	type ModelPickerPanelLayout,
} from './modelPickerPopoverLayout';

// info 面板内模型选择浮层入参
export interface ModelPickerPopoverProps {
	// info 是否展开
	open: boolean;
	// info 模型胶囊锚点
	anchorRef: RefObject<HTMLElement | null>;
	// info 可选模型
	items: ModelPickerItem[];
	// info 当前选中模型
	selectedId: string;
	// info 空态文案：由宿主提供，不引导点击浮层内不存在的按钮
	emptyHint: string;
	// info 选择模型
	onSelectModel: (modelId: string) => void;
	// info 关闭浮层
	onClose: () => void;
	// info 模型保存中（嵌入面板传入）；期间禁用选择并展示 loading
	saving?: boolean;
}

// info 面板内模型选择浮层：挂载到 .yuna-scope，禁止 portal 到 body
export function ModelPickerPopover({
	open,
	anchorRef,
	items,
	selectedId,
	emptyHint,
	onSelectModel,
	onClose,
	saving = false,
}: ModelPickerPopoverProps) {
	const { t } = useI18n();
	const menuRef = useRef<HTMLDivElement | null>(null);
	// info 选项按钮引用：用于打开时聚焦与方向键导航
	const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
	// info 只在每次打开时聚焦首个选项，滚动重算位置不抢焦点
	const focusedOnceRef = useRef(false);
	const [container, setContainer] = useState<HTMLElement | null>(null);
	const [layout, setLayout] = useState<ModelPickerPanelLayout | null>(null);

	// info 打开时解析锚点所在的 yuna 作用域作为挂载容器
	useLayoutEffect(() => {
		if (!open) {
			setContainer(null);
			setLayout(null);
			return;
		}
		setContainer(getYunaPopupContainer(anchorRef.current));
	}, [open, anchorRef]);

	// info 重算浮层位置
	const updateLayout = useCallback(() => {
		const anchor = anchorRef.current;
		if (!anchor) {
			return;
		}
		setLayout(computeModelPickerPanelLayout(anchor));
	}, [anchorRef]);

	// info 打开期间跟随窗口尺寸与滚动重算位置
	useLayoutEffect(() => {
		if (!open || !container) {
			return;
		}
		updateLayout();
		const frame = requestAnimationFrame(updateLayout);
		window.addEventListener('resize', updateLayout);
		window.addEventListener('scroll', updateLayout, true);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener('resize', updateLayout);
			window.removeEventListener('scroll', updateLayout, true);
		};
	}, [open, container, updateLayout]);

	// info 点击浮层与锚点之外或按 Esc 关闭
	useEffect(() => {
		if (!open) {
			return;
		}
		const handlePointerDown = (event: MouseEvent) => {
			const target = event.target as Node;
			if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) {
				return;
			}
			onClose();
		};
		const handleKeyDown = (event: KeyboardEvent) => {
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
	}, [open, anchorRef, onClose]);

	// info 打开后聚焦首个选项；关闭时重置，下次打开重新聚焦
	useEffect(() => {
		if (!open) {
			focusedOnceRef.current = false;
			return;
		}
		if (focusedOnceRef.current || items.length === 0) {
			return;
		}
		const first = optionRefs.current[0];
		if (first) {
			first.focus();
			focusedOnceRef.current = true;
		}
	}, [open, items, container, layout]);

	// info 方向键循环切换选项，Enter 直接选择当前聚焦项
	const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		if (saving || items.length === 0) {
			return;
		}
		const focusedIndex = optionRefs.current.findIndex((el) => el === document.activeElement);
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			const nextIndex =
				focusedIndex < 0
					? step === 1
						? 0
						: items.length - 1
					: (focusedIndex + step + items.length) % items.length;
			optionRefs.current[nextIndex]?.focus();
			return;
		}
		if ((event.key === 'Enter' || event.key === ' ') && focusedIndex >= 0) {
			event.preventDefault();
			onSelectModel(items[focusedIndex]!.id);
		}
	};

	if (!open || !container || !layout) {
		return null;
	}

	// info 动态定位必须内联坐标；静态样式由 ref-model-dd 类承载
	const panelStyle: CSSProperties = {
		left: layout.left,
		width: layout.width,
		maxHeight: layout.maxHeight,
		overflowY: 'auto',
		top: layout.top ?? undefined,
		bottom: layout.bottom ?? undefined,
	};

	return createPortal(
		<div
			ref={menuRef}
			className={`ref-model-dd${layout.placement === 'above' ? ' ref-model-dd--above' : ''}`}
			style={panelStyle}
			role="listbox"
			aria-label={t('modelPicker.selectAria')}
			aria-busy={saving || undefined}
			data-testid="model-picker-popover"
			onKeyDown={handleMenuKeyDown}
		>
			{saving ? (
				<div className="ref-model-dd-saving" role="status">
					<span className="ref-inline-spinner" aria-hidden />
					<span>{t('modelPicker.saving')}</span>
				</div>
			) : null}
			{items.length === 0 ? (
				<div className="ref-model-dd-empty">
					<p className="ref-model-dd-empty-text">{emptyHint}</p>
				</div>
			) : (
				<div className="ref-model-dd-inner">
					{items.map((item, index) => {
						const selected = item.id === selectedId;
						return (
							<button
								key={item.id}
								ref={(el) => {
									optionRefs.current[index] = el;
								}}
								type="button"
								role="option"
								aria-selected={selected}
								className={`ref-model-dd-row${selected ? ' is-selected' : ''}`}
								data-model-id={item.id}
								disabled={saving}
								onClick={() => {
									if (saving) {
										return;
									}
									onSelectModel(item.id);
								}}
							>
								<span className="ref-model-dd-main">
									<span className="ref-model-dd-title-row">
										<span className="ref-model-dd-label" title={item.label}>
											{item.label}
										</span>
									</span>
									{item.providerLabel ? (
										<span className="ref-model-dd-provider-meta" title={item.providerLabel}>
											{item.providerLabel}
										</span>
									) : null}
									{item.description ? (
										<span className="ref-model-dd-sub">{item.description}</span>
									) : null}
								</span>
							</button>
						);
					})}
				</div>
			)}
		</div>,
		container
	);
}

import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { PLUGIN_RUNTIME_REFRESH_EVENT } from '../../utils/modelSelectorIndex';
import type { ModelPickerItem } from '../menus/ModelPickerDropdown';
import type { ThinkingLevel } from '../../types/ipcTypes';
import { ModelPickerList } from './ModelPickerList';
import { ModelPickerOptionsPanel } from './ModelPickerOptionsPanel';
import { useModelPickerPopoverLayout } from './useModelPickerPopoverLayout';

// info 模型编辑能力：宿主提供时浮层展示「编辑」入口与选项面板
export interface ModelPickerOptionsCapability {
	// info 读取思考档位
	getThinkingLevel: (modelId: string) => ThinkingLevel;
	// info 写入思考档位
	onThinkingLevelChange: (modelId: string, level: ThinkingLevel) => void;
	// info 读取更大上下文开关
	getMaxContext: (modelId: string) => boolean;
	// info 切换更大上下文
	onMaxContextChange: (modelId: string, on: boolean) => void;
	// info 读取多模态开关
	getMultimodal: (modelId: string) => boolean;
	// info 切换多模态
	onMultimodalChange: (modelId: string, on: boolean) => void;
}

// info 模型浮层入参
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
	// info 模型编辑能力（缺省时仅展示模型列表）
	modelOptions?: ModelPickerOptionsCapability;
}

// info 模型浮层：挂载到锚点所在 yuna 作用域，并按容器可见区域收敛
export function ModelPickerPopover({
	open,
	anchorRef,
	items,
	selectedId,
	emptyHint,
	onSelectModel,
	onClose,
	saving = false,
	modelOptions,
}: ModelPickerPopoverProps) {
	const { t } = useI18n();
	const menuRef = useRef<HTMLDivElement | null>(null);
	// info 选项节点引用：用于打开时聚焦与方向键导航
	const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
	// info 只在每次打开时聚焦首个选项，滚动重算位置不抢焦点
	const focusedOnceRef = useRef(false);
	// info 浮层挂载容器与定位结果（按容器可见区域收敛）
	const { container, layout } = useModelPickerPopoverLayout({ open, anchorRef });
	// info 当前处于编辑面板的模型 id（空=展示模型列表）
	const [editingId, setEditingId] = useState<string | null>(null);

	// info 编辑面板对应的模型条目
	const editingItem = useMemo(
		() => (editingId ? items.find((item) => item.id === editingId) ?? null : null),
		[editingId, items]
	);
	const editing = editingItem !== null;

	// info 关闭时重置编辑态，下次打开回到模型列表
	useEffect(() => {
		if (!open) {
			setEditingId(null);
			return;
		}
		// info 打开时请求刷新插件运行态：llm 目录变化不经过插件启停事件，按需拉取最新插件模型
		window.dispatchEvent(new Event(PLUGIN_RUNTIME_REFRESH_EVENT));
	}, [open]);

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
		if (focusedOnceRef.current || editing || items.length === 0) {
			return;
		}
		const first = optionRefs.current[0];
		if (first) {
			first.focus();
			focusedOnceRef.current = true;
		}
	}, [open, items, container, layout, editing]);

	// info 注册列表选项节点
	const registerOption = useCallback((index: number, el: HTMLDivElement | null) => {
		optionRefs.current[index] = el;
	}, []);

	// info 方向键循环切换选项，Enter 直接选择当前聚焦项（编辑面板内不拦截）
	const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		if (saving || editing || items.length === 0) {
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
		overflowY: editing ? 'hidden' : 'auto',
		top: layout.top ?? undefined,
		bottom: layout.bottom ?? undefined,
		...(editing ? { display: 'flex', flexDirection: 'column' } : null),
	};

	return createPortal(
		<div
			ref={menuRef}
			className={`ref-model-dd${layout.placement === 'above' ? ' ref-model-dd--above' : ''}${
				editing ? ' ref-model-dd--opts-open' : ''
			}`}
			style={panelStyle}
			role={editing ? 'presentation' : 'listbox'}
			aria-label={editing ? t('thinking.panelAria') : t('modelPicker.selectAria')}
			aria-busy={saving || undefined}
			data-testid="model-picker-popover"
			onKeyDown={handleMenuKeyDown}
		>
			{editing && editingItem ? (
				<aside
					className="ref-model-dd-col--opts"
					aria-label={t('thinking.panelAria')}
				>
					<ModelPickerOptionsPanel
						modelLabel={editingItem.label}
						modelDescription={editingItem.description}
						thinkingLevel={modelOptions?.getThinkingLevel(editingItem.id) ?? 'off'}
						maxContextOn={modelOptions?.getMaxContext(editingItem.id) ?? false}
						multimodalOn={modelOptions?.getMultimodal(editingItem.id) ?? false}
						onThinkingLevelChange={(level) =>
							modelOptions?.onThinkingLevelChange(editingItem.id, level)
						}
						onMaxContextChange={(on) => modelOptions?.onMaxContextChange(editingItem.id, on)}
						onMultimodalChange={(on) => modelOptions?.onMultimodalChange(editingItem.id, on)}
						onBack={() => setEditingId(null)}
					/>
				</aside>
			) : (
				<ModelPickerList
					items={items}
					selectedId={selectedId}
					saving={saving}
					emptyHint={emptyHint}
					onSelectModel={onSelectModel}
					onEditModel={modelOptions ? setEditingId : () => undefined}
					registerOption={registerOption}
				/>
			)}
		</div>,
		container
	);
}

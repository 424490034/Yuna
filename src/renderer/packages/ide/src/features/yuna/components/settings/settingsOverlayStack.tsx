/**
 * 设置页弹层栈：统一接管 Esc，只关闭最上层弹层。
 *
 * antd 的 Modal/Drawer/静态 confirm 自身会消费 Esc（stopPropagation），
 * 本栈延迟一拍检测事件是否已被消费，未消费时才关闭栈顶；自定义弹层经
 * useSettingsOverlayEscape 注册后参与同一栈，解决嵌套弹层一次 Esc 全关
 * 以及设置页先被关闭导致抽屉卡死的问题。
 */
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	type ReactNode,
} from 'react';

/** 栈内弹层 */
interface SettingsOverlayLayer {
	/** 唯一标识（注册顺序） */
	id: number;
	/** 关闭回调 */
	onClose: () => void;
	/** Esc 行为：close=关闭该层；ignore=吞掉 Esc 不关闭 */
	escape: 'close' | 'ignore';
}

/** 弹层注册选项 */
interface SettingsOverlayRegisterOptions {
	/** 基底弹层：始终位于栈底（设置页自身），后打开的弹层优先关闭 */
	base?: boolean;
	/** Esc 行为（缺省 close）：基底设置页可传 ignore，使 Esc 不关闭设置页 */
	escape?: 'close' | 'ignore';
}

/** 弹层栈上下文值 */
interface SettingsOverlayStackValue {
	/**
	 * 注册一个弹层。
	 * @param onClose 关闭回调
	 * @param options 注册选项（基底弹层固定排在最底层）
	 * @returns 注销函数
	 */
	register(onClose: () => void, options?: SettingsOverlayRegisterOptions): () => void;
}

/** 弹层栈上下文 */
const SettingsOverlayStackContext = createContext<SettingsOverlayStackValue | null>(null);

/**
 * 检测是否有已展开的 antd 下拉类浮层（Select / Dropdown / Picker / Cascader）。
 * antd 的 trigger 在按 Esc 时只关闭浮层、不 stopPropagation，若本栈不先让位，
 * 会连带关闭栈顶（抽屉或设置页），导致一次 Esc 关两层。
 */
function hasOpenAntdPopup(): boolean {
	if (typeof document === 'undefined') {
		return false;
	}
	const selector = [
		'.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
		'.ant-dropdown:not(.ant-dropdown-hidden)',
		'.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)',
		'.ant-cascader-dropdown:not(.ant-cascader-dropdown-hidden)',
	].join(',');
	return document.querySelector(selector) !== null;
}

/**
 * 设置页弹层栈 Provider（包裹设置页内容）。
 * @param props.children 设置页子树
 * @returns Provider 元素
 */
export function SettingsOverlayStackProvider({ children }: { children: ReactNode }) {
	/** 弹层栈（后进先出） */
	const layersRef = useRef<SettingsOverlayLayer[]>([]);
	/** 下一个弹层 id */
	const nextIdRef = useRef(0);

	/** 注册弹层并返回注销函数 */
	const register = useCallback(
		(onClose: () => void, options?: SettingsOverlayRegisterOptions): (() => void) => {
			const id = nextIdRef.current;
			nextIdRef.current += 1;
			// info 每层携带 Esc 行为（缺省关闭）；基底弹层（设置页）插入栈底，子弹层 effect 先注册也不会抢占栈顶
			const layer: SettingsOverlayLayer = { id, onClose, escape: options?.escape ?? 'close' };
			layersRef.current = options?.base === true
				? [layer, ...layersRef.current]
				: [...layersRef.current, layer];
			return () => {
				layersRef.current = layersRef.current.filter((layer) => layer.id !== id);
			};
		},
		[],
	);

	useEffect(() => {
		/** 延迟判定句柄（等待同轮其他监听器消费 Esc） */
		let timer: number | null = null;
		/**
		 * 捕获阶段快照：此刻 antd 下拉是否已展开。必须在 antd 的冒泡处理器关闭下拉前记录，
		 * 否则 setState(flushSync) 后 DOM 已隐藏、无法判断本次 Esc 是否已被下拉消费。
		 */
		let popupOpenAtKeydown = false;
		/** 捕获阶段监听：记录 Esc 按下瞬间是否有已展开的 antd 下拉 */
		const onKeyCapture = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.isComposing) return;
			popupOpenAtKeydown = hasOpenAntdPopup();
		};
		/**
		 * Esc 监听：延迟一拍后仅当事件未被消费时关闭栈顶。
		 * @param event 键盘事件
		 */
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.isComposing) return;
			/** 本次 Esc 命中前是否有 antd 下拉展开（捕获阶段记录） */
			const popupWasOpen = popupOpenAtKeydown;
			popupOpenAtKeydown = false;
			if (timer !== null) window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				timer = null;
				// info 下拉已展开：这一次 Esc 交给 antd 收起下拉，栈不动作
				if (popupWasOpen) return;
				// info antd/自定义弹层已 stopPropagation 或 preventDefault：交给它关闭
				if (event.defaultPrevented || event.cancelBubble) return;
				const top = layersRef.current[layersRef.current.length - 1];
				if (!top) return;
				// info 标记 ignore 的层（设置页自身）：吞掉 Esc 但不关闭
				if (top.escape === 'ignore') {
					event.preventDefault();
					return;
				}
				top.onClose();
			}, 0);
		};
		window.addEventListener('keydown', onKeyCapture, true);
		window.addEventListener('keydown', onKey);
		return () => {
			if (timer !== null) window.clearTimeout(timer);
			window.removeEventListener('keydown', onKeyCapture, true);
			window.removeEventListener('keydown', onKey);
		};
	}, []);

	const value = useMemo<SettingsOverlayStackValue>(() => ({ register }), [register]);
	return <SettingsOverlayStackContext.Provider value={value}>{children}</SettingsOverlayStackContext.Provider>;
}

/**
 * 把弹层接入设置页 Esc 栈。
 * @param open 弹层是否打开
 * @param onClose 关闭回调
 * @param options 注册选项（设置页自身传 base: true）
 */
export function useSettingsOverlayEscape(
	open: boolean,
	onClose: () => void,
	options?: SettingsOverlayRegisterOptions,
): void {
	const stack = useContext(SettingsOverlayStackContext);
	/** 关闭回调最新值（避免因回调变化反复注册） */
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;
	/** 基底标记（布尔值依赖，避免 options 对象每次渲染触发重注册） */
	const base = options?.base === true;
	/** Esc 行为（字符串依赖，避免 options 对象每次渲染触发重注册） */
	const escape = options?.escape ?? 'close';
	useEffect(() => {
		if (!open || !stack) return;
		return stack.register(() => onCloseRef.current(), { base, escape });
	}, [open, stack, base, escape]);
}

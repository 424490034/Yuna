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
}

/** 弹层注册选项 */
interface SettingsOverlayRegisterOptions {
	/** 基底弹层：始终位于栈底（设置页自身），后打开的弹层优先关闭 */
	base?: boolean;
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
			// info 基底弹层（设置页）插入栈底：子弹层 effect 先注册也不会抢占栈顶
			layersRef.current = options?.base === true
				? [{ id, onClose }, ...layersRef.current]
				: [...layersRef.current, { id, onClose }];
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
		 * Esc 监听：延迟一拍后仅当事件未被消费时关闭栈顶。
		 * @param event 键盘事件
		 */
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.isComposing) return;
			if (timer !== null) window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				timer = null;
				// info antd/自定义弹层已 stopPropagation 或 preventDefault：交给它关闭
				if (event.defaultPrevented || event.cancelBubble) return;
				const top = layersRef.current[layersRef.current.length - 1];
				if (top) top.onClose();
			}, 0);
		};
		window.addEventListener('keydown', onKey);
		return () => {
			if (timer !== null) window.clearTimeout(timer);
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
	useEffect(() => {
		if (!open || !stack) return;
		return stack.register(() => onCloseRef.current(), { base });
	}, [open, stack, base]);
}

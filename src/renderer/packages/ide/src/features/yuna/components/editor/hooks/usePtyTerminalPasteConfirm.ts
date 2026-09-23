import { useCallback, useRef, useState } from 'react';

// 粘贴确认 hook：多行粘贴驻留确认卡状态、resolver 桥接与决策回传
export function usePtyTerminalPasteConfirm(): {
	pasteConfirmPreview: string | null;
	confirmMultilinePasteRef: { current: (preview: string) => Promise<boolean> };
	resolvePasteConfirm: (ok: boolean) => void;
	cancelPendingPasteConfirm: () => void;
} {
	// 多行粘贴驻留确认卡预览文本（非空时驻留渲染，替代阻塞式 window.confirm）
	const [pasteConfirmPreview, setPasteConfirmPreview] = useState<string | null>(null);
	// 粘贴确认 Promise 的 resolver 桥接（由驻留卡片按钮回传用户决策）
	const pasteConfirmResolveRef = useRef<((ok: boolean) => void) | null>(null);
	// 确认回调最新引用：桥接 xterm 事件闭包 → 组件侧驻留确认卡
	const confirmMultilinePasteRef = useRef((_preview: string) => Promise.resolve(false));
	confirmMultilinePasteRef.current = (preview: string) =>
		new Promise<boolean>((resolve) => {
			// 覆盖 resolver 前先以取消结算上一轮未决确认，避免队列中第二次粘贴悬挂首张 Promise
			pasteConfirmResolveRef.current?.(false);
			pasteConfirmResolveRef.current = resolve;
			setPasteConfirmPreview(preview);
		});

	// 用户决策回传：resolve 挂起的粘贴 Promise 并关闭卡片
	const resolvePasteConfirm = useCallback((ok: boolean) => {
		setPasteConfirmPreview(null);
		pasteConfirmResolveRef.current?.(ok);
		pasteConfirmResolveRef.current = null;
	}, []);

	// 卸载结算：以取消结算未决确认并复位（不触碰卡片预览，组件即将销毁）
	const cancelPendingPasteConfirm = useCallback(() => {
		pasteConfirmResolveRef.current?.(false);
		pasteConfirmResolveRef.current = null;
	}, []);

	return { pasteConfirmPreview, confirmMultilinePasteRef, resolvePasteConfirm, cancelPendingPasteConfirm };
}

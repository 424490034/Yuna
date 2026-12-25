/**
 * 本地模型窗口顶栏拖动：CSS app-region 的原生拖动 + Pointer 事件兜底。
 *
 * 部分 Electron 运行环境中原生 app-region 拖动会失效；这里用 Pointer 事件兜底：
 * 只在按住非交互的拖动区域时，把光标屏幕坐标差换算成窗口位移交给窗口管理接口。
 */
import { useEffect } from 'react';
import { LOCAL_LLM_WINDOW_STATE_EVENT } from './useLocalLlmWindowActions';

/** 可拖动区域选择器 */
const DRAG_REGION_SELECTOR = '[data-local-llm-drag-region]';
/** 交互件不参与拖动 */
const NO_DRAG_SELECTOR =
	'button, a, input, textarea, select, label, [role="button"], [role="tab"], [role="menu"], [role="menuitem"], [data-no-drag]';

/** 本地模型窗口拖动 hook：挂一次文档级监听，卸载时回收 */
export function useLocalLlmWindowDrag(): void {
	useEffect(() => {
		if (typeof document === 'undefined') {
			return;
		}
		/** 是否处于拖动中 */
		let dragging = false;
		/** 本次拖动的 pointerId */
		let pointerId = -1;
		/** 上一个光标屏幕坐标 */
		let lastX = 0;
		let lastY = 0;
		/** 是否越过起拖死区 */
		let moved = false;
		/** 尚未发出的累计位移 */
		let pendingX = 0;
		let pendingY = 0;
		/** 是否已有位移请求在途 */
		let sending = false;

		/** 发送累计位移：同一时刻只保留一个在途请求，期间的增量合并到下一帧发送 */
		const flush = (): void => {
			const shell = window.yunaShell;
			if (sending || !shell) {
				return;
			}
			const dx = Math.round(pendingX);
			const dy = Math.round(pendingY);
			if (dx === 0 && dy === 0) {
				return;
			}
			pendingX -= dx;
			pendingY -= dy;
			sending = true;
			void shell
				.invoke('app:windowMoveBy', dx, dy)
				.catch(() => undefined)
				.finally(() => {
					sending = false;
					if (pendingX !== 0 || pendingY !== 0) {
						flush();
					}
				});
		};

		/** 松开 / 取消时收尾 */
		const finish = (event: PointerEvent): void => {
			if (!dragging || event.pointerId !== pointerId) {
				return;
			}
			dragging = false;
			pointerId = -1;
			pendingX = 0;
			pendingY = 0;
		};

		/** 在非交互的拖动区域按下左键时开始跟踪 */
		const onPointerDown = (event: PointerEvent): void => {
			if (!event.isPrimary || event.button !== 0) {
				return;
			}
			const target = event.target instanceof Element ? event.target : null;
			if (!target || !target.closest(DRAG_REGION_SELECTOR) || target.closest(NO_DRAG_SELECTOR)) {
				return;
			}
			dragging = true;
			moved = false;
			pointerId = event.pointerId;
			lastX = event.screenX;
			lastY = event.screenY;
		};

		/** 越过死区后按屏幕坐标增量平移窗口 */
		const onPointerMove = (event: PointerEvent): void => {
			if (!dragging || event.pointerId !== pointerId) {
				return;
			}
			const dx = event.screenX - lastX;
			const dy = event.screenY - lastY;
			if (!moved && Math.abs(dx) + Math.abs(dy) < 3) {
				return;
			}
			moved = true;
			lastX = event.screenX;
			lastY = event.screenY;
			pendingX += dx;
			pendingY += dy;
			flush();
		};

		/** 双击拖动区域切换最大化（原生拖动失效时的兜底） */
		const onDoubleClick = (event: MouseEvent): void => {
			const target = event.target instanceof Element ? event.target : null;
			if (!target || !target.closest(DRAG_REGION_SELECTOR) || target.closest(NO_DRAG_SELECTOR)) {
				return;
			}
			const shell = window.yunaShell;
			if (!shell) {
				return;
			}
			void shell
				.invoke('app:windowToggleMaximize')
				.then(() => {
					window.dispatchEvent(new window.Event(LOCAL_LLM_WINDOW_STATE_EVENT));
				})
				.catch(() => undefined);
		};

		document.addEventListener('pointerdown', onPointerDown, true);
		document.addEventListener('pointermove', onPointerMove, true);
		document.addEventListener('pointerup', finish, true);
		document.addEventListener('pointercancel', finish, true);
		document.addEventListener('dblclick', onDoubleClick, true);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown, true);
			document.removeEventListener('pointermove', onPointerMove, true);
			document.removeEventListener('pointerup', finish, true);
			document.removeEventListener('pointercancel', finish, true);
			document.removeEventListener('dblclick', onDoubleClick, true);
		};
	}, []);
}

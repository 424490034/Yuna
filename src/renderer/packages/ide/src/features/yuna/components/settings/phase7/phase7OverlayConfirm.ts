/**
 * 七期破坏性操作确认守卫。
 * 统一确认框依赖当前窗口挂载根；缺失挂载根（如独立渲染）时回退调用方的内联二次确认。
 */
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';

/** 是否可使用设置页统一确认框（挂载根可用时） */
export function canUseOverlayConfirm(): boolean {
	// 挂载根可用即可承载统一确认框
	try {
		getYunaRootPopupContainer();
		return true;
	} catch {
		return false;
	}
}

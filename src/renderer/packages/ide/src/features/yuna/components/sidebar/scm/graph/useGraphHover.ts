/**
 * useGraphHover — 提交图悬停卡生命周期：上报、延迟关闭与滚动即时关闭。
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** 悬停关闭延迟（ms）：给鼠标移入面板留桥接窗口 */
const HOVER_CLOSE_DELAY = 160;

/** 悬停状态（anchor = 行视口矩形） */
export interface GraphHoverState {
	/** 提交 hash */
	hash: string;
	/** 行视口矩形 */
	rect: DOMRect;
}

/** 悬停控制器 */
export interface GraphHoverController {
	/** 当前悬停状态 */
	hover: GraphHoverState | null;
	/** 行悬停上报 */
	show(hash: string, rect: DOMRect): void;
	/** 延迟关闭 */
	scheduleClose(): void;
	/** 取消关闭 */
	cancelClose(): void;
	/** 立即关闭 */
	close(): void;
}

/** 提交图悬停生命周期 hook */
export function useGraphHover(): GraphHoverController {
	// 当前悬停状态
	const [hover, setHover] = useState<GraphHoverState | null>(null);
	// 关闭计时器
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 取消挂起的关闭 */
	const cancelClose = useCallback(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current);
			timerRef.current = null;
		}
	}, []);

	/** 立即关闭 */
	const close = useCallback(() => {
		cancelClose();
		setHover(null);
	}, [cancelClose]);

	/** 延迟关闭（移入面板期间由 cancelClose 取消） */
	const scheduleClose = useCallback(() => {
		cancelClose();
		timerRef.current = setTimeout(() => {
			setHover(null);
			timerRef.current = null;
		}, HOVER_CLOSE_DELAY);
	}, [cancelClose]);

	/** 行悬停上报：切换 / 刷新锚点 */
	const show = useCallback(
		(hash: string, rect: DOMRect) => {
			cancelClose();
			setHover({ hash, rect });
		},
		[cancelClose],
	);

	// 卸载时清理计时器
	useEffect(
		() => () => {
			if (timerRef.current) {
				clearTimeout(timerRef.current);
			}
		},
		[],
	);

	return { hover, show, scheduleClose, cancelClose, close };
}

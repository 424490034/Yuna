/**
 * Harness 路由状态：会话内记忆当前一级页面与控制台页
 */
import { useCallback, useEffect, useState } from 'react';
import {
	CONSOLE_PAGES,
	persistRoute,
	readStoredRoute,
	type ConsolePage,
	type HarnessPage,
	type HarnessRoute,
} from '../pages/route';

/** 跨界面跳转意图（IDE → Harness 携带 threadId / taskId） */
export interface HarnessLaunchJumpIntent {
	/** 目标会话 id */
	threadId?: string;
	/** 目标工单 id */
	taskId?: string;
}

/** 路由 Hook 返回值 */
export interface HarnessRouteController {
	/** 当前路由 */
	route: HarnessRoute;
	/** 当前跳转意图（窗口复用推送时更新） */
	jumpIntent?: HarnessLaunchJumpIntent;
	/** 切到首页（对话 + 态势栏） */
	goHome: () => void;
	/** 切到控制台并定位页面 */
	goConsole: (page?: HarnessPage) => void;
	/** 控制台内切换诊断页 */
	selectPage: (page: HarnessPage) => void;
}

/** 诊断页面键集合（用于判断是否属于控制台诊断区） */
const CONSOLE_PAGE_SET = new Set<string>(CONSOLE_PAGES);

/** 判断页面键是否属于诊断区 */
export function isConsolePage(page: HarnessPage): page is ConsolePage {
	return CONSOLE_PAGE_SET.has(page);
}

/**
 * 归一化跳转意图（只接受 target=harness 的对象形态）。
 * @param value 原始载荷（URL 字符串解析结果或 IPC 推送对象）
 * @returns 归一化意图；无或非法时 undefined
 */
function normalizeJumpIntent(value: unknown): HarnessLaunchJumpIntent | undefined {
	if (!value || typeof value !== 'object') {
		return undefined;
	}
	const intent = value as { target?: unknown; threadId?: unknown; taskId?: unknown };
	// info 只有目标为 harness 时才在 Harness 侧消费
	if (intent.target !== 'harness') {
		return undefined;
	}
	const threadId = typeof intent.threadId === 'string' && intent.threadId ? intent.threadId : undefined;
	const taskId = typeof intent.taskId === 'string' && intent.taskId ? intent.taskId : undefined;
	if (!threadId && !taskId) {
		return undefined;
	}
	return {
		...(threadId ? { threadId } : {}),
		...(taskId ? { taskId } : {}),
	};
}

/**
 * 从首帧 URL 读取跨界面跳转意图（IDE → Harness 携带 threadId / taskId）。
 * @returns 跳转意图；无或非法时为 undefined
 */
export function readLaunchJumpIntent(): HarnessLaunchJumpIntent | undefined {
	try {
		const raw = new URLSearchParams(window.location.search).get('jump');
		if (!raw) {
			return undefined;
		}
		return normalizeJumpIntent(JSON.parse(raw));
	} catch {
		return undefined;
	}
}

/** 管理 Harness 路由状态 */
export function useHarnessRoute(): HarnessRouteController {
	/** 首帧跳转意图（只解析一次，供初始化与订阅共用） */
	const [jumpIntent, setJumpIntent] = useState<HarnessLaunchJumpIntent | undefined>(() =>
		readLaunchJumpIntent(),
	);

	/** 路由状态（初始化时读会话记忆；带跳转意图则直接落到对应诊断页） */
	const [route, setRoute] = useState<HarnessRoute>(() => {
		const stored = readStoredRoute();
		const jump = readLaunchJumpIntent();
		if (!jump) {
			return stored;
		}
		// info 有 taskId 直接看工单；只有 threadId 则看该 Thread 的触发去向
		return { view: 'console', page: jump.taskId ? 'execution' : 'trigger' };
	});

	// info 窗口复用时的跳转推送：URL 参数不生效，改由主进程走 IPC 送达
	useEffect(() => {
		const unsubscribe = window.electron?.ide.onOpenWindowParams?.((params) => {
			const intent = normalizeJumpIntent(params?.jump);
			if (!intent) {
				return;
			}
			setJumpIntent(intent);
			const next: HarnessRoute = {
				view: 'console',
				page: intent.taskId ? 'execution' : 'trigger',
			};
			setRoute(next);
			persistRoute(next);
		});
		return () => {
			unsubscribe?.();
		};
	}, []);

	/** 写入路由并持久化 */
	const commit = useCallback((next: HarnessRoute) => {
		setRoute(next);
		persistRoute(next);
	}, []);

	/** 切到首页：保留控制台所在页，便于返回 */
	const goHome = useCallback(() => {
		commit({ view: 'home', page: route.page });
	}, [commit, route.page]);

	/** 切到控制台：可指定落地页，缺省沿用上次所在页 */
	const goConsole = useCallback(
		(page?: HarnessPage) => {
			commit({ view: 'console', page: page ?? route.page });
		},
		[commit, route.page],
	);

	/** 控制台内切换页面（保持在控制台视图） */
	const selectPage = useCallback(
		(page: HarnessPage) => {
			commit({ view: 'console', page });
		},
		[commit],
	);

	return { route, jumpIntent, goHome, goConsole, selectPage };
}

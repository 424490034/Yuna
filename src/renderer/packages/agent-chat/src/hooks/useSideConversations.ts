// info 侧边对话 Tab 状态 hook：按主会话分组管理 tab（上限 5）、切换跟随、activeId 恢复、快捷键
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { createSideConversation } from '../apis/sideConversationApi';
import type {
	SideConversationContext,
	SideConversationTab,
	SideTabStateByParent,
} from '../types/threadTypes';
import {
	MAX_SIDE_TABS_PER_PARENT,
	loadSideTabs,
	saveSideTabs,
} from '../utils/sideConversationStorage';

/** hook 配置项 */
export interface UseSideConversationsOptions {
	/** 快捷键切换侧边对话面板（Host 层注入） */
	onToggleFocus?: () => void;
	/** 窗口 shell（订阅侧边上下文摘要完成事件；缺省不订阅） */
	shell?: NonNullable<Window['yunaShell']>;
}

/** hook 返回值 */
export interface UseSideConversationsState {
	/** 当前主会话的侧边 tab 列表 */
	tabs: SideConversationTab[];
	/** 当前激活 tab id */
	activeId: string | null;
	/** 当前激活 tab */
	activeTab: SideConversationTab | null;
	/** 上下文摘要仍在后台生成的侧边线程 id 集合 */
	contextPendingIds: ReadonlySet<string>;
	/** 是否还能继续新增 tab */
	canOpenMore: boolean;
	/** 创建侧边对话并新增 tab（超限或创建失败返回 false） */
	openSide: (input: {
		anchorMessageId?: string;
		initialContext?: SideConversationContext;
	}) => Promise<boolean>;
	/** 关闭指定 tab（激活态回切相邻） */
	closeSide: (threadId: string) => void;
	/** 切换激活 tab 并落库 */
	setActive: (threadId: string) => void;
}

/** 更新分组状态并同步落库（写前基于 ref 最新值，避免批量操作间读到旧态） */
function commitState(
	stateRef: React.RefObject<SideTabStateByParent>,
	updater: (prev: SideTabStateByParent) => SideTabStateByParent,
	setState: (next: SideTabStateByParent) => void,
): void {
	const next = updater(stateRef.current ?? { tabsByParent: {}, activeByParent: {} });
	stateRef.current = next;
	saveSideTabs(next);
	setState(next);
}

/**
 * 侧边对话 Tab 状态 hook（状态与持久化，不负责消息流）。
 * @param currentThreadId 当前主会话线程 id
 * @param options 配置项
 */
export function useSideConversations(
	currentThreadId: string,
	options: UseSideConversationsOptions = {},
): UseSideConversationsState {
	/** 全量分组状态（含其他主会话的 tab） */
	const [state, setState] = useState<SideTabStateByParent>(() => loadSideTabs());
	/** 上下文摘要仍在后台生成的侧边线程 id（不落库：摘要完成后由主进程事件清除） */
	const [contextPendingIds, setContextPendingIds] = useState<ReadonlySet<string>>(() => new Set());
	/** 状态镜像 ref（异步回调内取最新值） */
	const stateRef = useRef<SideTabStateByParent>(state);
	// info 初始化后同步镜像；后续变更统一经 commitState 双写
	useEffect(() => {
		stateRef.current = state;
	}, [state]);

	/** onToggleFocus 的 ref（keydown 监听只注册一次，回调经 ref 读取） */
	const toggleFocusRef = useRef<(() => void) | undefined>(undefined);
	useEffect(() => {
		toggleFocusRef.current = options.onToggleFocus;
	}, [options.onToggleFocus]);

	/** 快捷键 Ctrl/Cmd+Shift+Alt+S 触发面板切换 */
	useEffect(() => {
		const handler = (event: KeyboardEvent): void => {
			const mod = event.ctrlKey || event.metaKey;
			if (mod && event.shiftKey && event.altKey && event.key.toLowerCase() === 's') {
				event.preventDefault();
				toggleFocusRef.current?.();
			}
		};
		window.addEventListener('keydown', handler);
		return () => window.removeEventListener('keydown', handler);
	}, []);

	// info 订阅侧边上下文摘要完成事件：从生成态集合移除，面板状态条随之消失
	useEffect(() => {
		const subscribe = options.shell?.subscribeChat;
		if (!subscribe) {
			return undefined;
		}
		return subscribe((raw: unknown) => {
			const event = (raw ?? {}) as { type?: unknown; threadId?: unknown };
			if (event.type !== 'side_context' || typeof event.threadId !== 'string') {
				return;
			}
			const threadId = event.threadId;
			setContextPendingIds((prev) => {
				if (!prev.has(threadId)) {
					return prev;
				}
				const next = new Set(prev);
				next.delete(threadId);
				return next;
			});
		});
	}, [options.shell]);

	// info 当前主会话的 tab 列表（无绑定为空数组）
	const tabs = useMemo(() => state.tabsByParent[currentThreadId] ?? [], [state, currentThreadId]);

	// info 激活 tab：优先已保存 activeId，缺省指向最后一个 tab
	const activeId = useMemo(() => {
		const saved = state.activeByParent[currentThreadId] ?? null;
		if (saved && tabs.some((tab) => tab.threadId === saved)) {
			return saved;
		}
		return tabs.length > 0 ? tabs[tabs.length - 1].threadId : null;
	}, [state, currentThreadId, tabs]);

	/** 当前激活 tab 对象 */
	const activeTab = useMemo(
		() => tabs.find((tab) => tab.threadId === activeId) ?? null,
		[tabs, activeId],
	);

	/** 是否还能新增 tab */
	const canOpenMore = tabs.length < MAX_SIDE_TABS_PER_PARENT;

	/**
	 * 创建侧边对话并新增 tab。
	 * @param input 创建入参（锚点消息 + 初始上下文）
	 * @returns 是否成功
	 */
	const openSide = useCallback(
		async (input: { anchorMessageId?: string; initialContext?: SideConversationContext }) => {
			if (!currentThreadId) {
				return false;
			}
			const existing = stateRef.current.tabsByParent[currentThreadId] ?? [];
			if (existing.length >= MAX_SIDE_TABS_PER_PARENT) {
				return false;
			}
			let info: Awaited<ReturnType<typeof createSideConversation>>;
			try {
				info = await createSideConversation({
					parentThreadId: currentThreadId,
					...(input.initialContext ? { initialContext: input.initialContext } : {}),
				});
			} catch {
				return false;
			}
			// info 创建成功后再做一次上限校验（并发创建兜底）
			const tabsNow = stateRef.current.tabsByParent[currentThreadId] ?? [];
			if (tabsNow.length >= MAX_SIDE_TABS_PER_PARENT || tabsNow.some((t) => t.threadId === info.id)) {
				return false;
			}
			const tab: SideConversationTab = {
				threadId: info.id,
				title: info.title,
				createdAt: Date.now(),
				...(input.anchorMessageId ? { anchorMessageId: input.anchorMessageId } : {}),
				...(input.initialContext ? { initialContext: input.initialContext } : {}),
			};
			commitState(
				stateRef,
				(prev) => ({
					tabsByParent: {
						...prev.tabsByParent,
						[currentThreadId]: [...(prev.tabsByParent[currentThreadId] ?? []), tab],
					},
					activeByParent: { ...prev.activeByParent, [currentThreadId]: info.id },
				}),
				setState,
			);
			// info 摘要后台生成中：登记生成态，主进程 side_context 事件到达后清除
			if (info.contextPending) {
				setContextPendingIds((prev) => {
					const next = new Set(prev);
					next.add(info.id);
					return next;
				});
			}
			return true;
		},
		[currentThreadId],
	);

	/**
	 * 关闭指定 tab（激活态回切到剩余最后一个 tab）。
	 * @param threadId 要关闭的侧边线程 id
	 */
	const closeSide = useCallback(
		(threadId: string) => {
			commitState(
				stateRef,
				(prev) => {
					const remaining = (prev.tabsByParent[currentThreadId] ?? []).filter(
						(tab) => tab.threadId !== threadId,
					);
					const nextTabs = { ...prev.tabsByParent };
					if (remaining.length > 0) {
						nextTabs[currentThreadId] = remaining;
					} else {
						delete nextTabs[currentThreadId];
					}
					const nextActive = { ...prev.activeByParent };
					if (nextActive[currentThreadId] === threadId) {
						nextActive[currentThreadId] =
							remaining.length > 0 ? remaining[remaining.length - 1].threadId : null;
					}
					return { tabsByParent: nextTabs, activeByParent: nextActive };
				},
				setState,
			);
		},
		[currentThreadId],
	);

	/**
	 * 切换激活 tab 并落库。
	 * @param threadId 目标侧边线程 id
	 */
	const setActive = useCallback(
		(threadId: string) => {
			commitState(
				stateRef,
				(prev) => ({
					tabsByParent: prev.tabsByParent,
					activeByParent: { ...prev.activeByParent, [currentThreadId]: threadId },
				}),
				setState,
			);
		},
		[currentThreadId],
	);

	return { tabs, activeId, activeTab, contextPendingIds, canOpenMore, openSide, closeSide, setActive };
}

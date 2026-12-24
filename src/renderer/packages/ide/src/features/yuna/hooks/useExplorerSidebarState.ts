/** useExplorerSidebarState — 资源管理器侧栏局部状态（折叠/滚动/剪贴板/查找范围/定位目标） */

import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type Dispatch,
	type RefObject,
	type SetStateAction,
} from 'react';
import type { EditorSettings } from '../../../../../agent-chat/src/components/editor/EditorSettingsPanel';
import type { EditorTab } from '../../../../../agent-chat/src/components/editor/EditorTabBar';
import type { ShellLayoutMode } from '../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import type { ExplorerClipboardState, ExplorerFindScope } from '../../../../../agent-chat/src/explorer/types';
import {
	resolveExplorerRevealTarget,
	type ExplorerRevealTarget,
} from '../../../../../agent-chat/src/explorer/explorerRevealTarget';
import type { YunaFolder } from '../../../../../agent-chat/src/utils/workspaceFolders';

/** 侧栏局部状态入参 */
export type UseExplorerSidebarStateParams = {
	/** 当前布局模式 */
	layoutMode: ShellLayoutMode;
	/** 当前工作区路径 */
	workspace: string | null;
	/** 编辑器设置（自动定位开关与排除规则来源） */
	editorSettings?: EditorSettings;
	/** 已打开标签池 */
	openTabs: EditorTab[];
	/** 活动标签 id */
	activeTabId: string | null;
	/** 多根 folder 清单 */
	folders: YunaFolder[];
};

/** 侧栏局部状态返回值 */
export type ExplorerSidebarStateResult = {
	/** 资源管理器折叠状态 */
	editorExplorerCollapsed: boolean;
	/** 切换折叠并回到顶部 */
	toggleEditorExplorerCollapsed: () => void;
	/** 资源管理器滚动容器引用 */
	editorExplorerScrollRef: RefObject<HTMLDivElement | null>;
	/** 下发给侧栏的定位目标 */
	effectiveExplorerRevealTarget: ExplorerRevealTarget | null;
	/** 写入强制定位请求 */
	setExplorerRevealRequest: Dispatch<SetStateAction<ExplorerRevealTarget | null>>;
	/** 资源管理器剪贴板状态 */
	explorerClipboard: ExplorerClipboardState;
	/** 写入剪贴板状态 */
	setExplorerClipboard: Dispatch<SetStateAction<ExplorerClipboardState>>;
	/** 查找范围 */
	explorerFindScope: ExplorerFindScope;
	/** 写入查找范围 */
	setExplorerFindScope: Dispatch<SetStateAction<ExplorerFindScope>>;
};

/** 资源管理器侧栏局部状态（折叠/滚动/剪贴板/查找范围/定位目标） */
export function useExplorerSidebarState(p: UseExplorerSidebarStateParams): ExplorerSidebarStateResult {
	/** 折叠状态 */
	const [editorExplorerCollapsed, setEditorExplorerCollapsed] = useState(false);
	/** 滚动容器引用 */
	const editorExplorerScrollRef = useRef<HTMLDivElement>(null);
	/** 滚动容器到顶部 */
	const scrollEditorExplorerToTop = useCallback(() => {
		const node = editorExplorerScrollRef.current;
		if (!node) {
			return;
		}
		node.scrollTop = 0;
	}, []);
	/** 切换折叠并回到顶部 */
	const toggleEditorExplorerCollapsed = useCallback(() => {
		scrollEditorExplorerToTop();
		setEditorExplorerCollapsed((prev) => !prev);
		window.requestAnimationFrame(scrollEditorExplorerToTop);
	}, [scrollEditorExplorerToTop]);

	/** 资源管理器剪贴板状态（主树与参考树共享） */
	const [explorerClipboard, setExplorerClipboard] = useState<ExplorerClipboardState>(null);
	/** 查找范围（null 表示全工作区） */
	const [explorerFindScope, setExplorerFindScope] = useState<ExplorerFindScope>(null);

	/** 编辑器激活文件在资源管理器的联动定位目标 */
	const editorSidebarRevealTarget = useMemo(
		() =>
			resolveExplorerRevealTarget({
				autoReveal: p.editorSettings?.explorerAutoReveal ?? 'on',
				autoRevealExclude: p.editorSettings?.explorerAutoRevealExclude,
				activeTab: p.openTabs.find((tab) => tab.id === p.activeTabId),
				folders: p.folders,
			}),
		[
			p.editorSettings?.explorerAutoReveal,
			p.editorSettings?.explorerAutoRevealExclude,
			p.openTabs,
			p.activeTabId,
			p.folders,
		],
	);
	/** 命令触发的强制定位请求（短时消费后清除） */
	const [explorerRevealRequest, setExplorerRevealRequest] = useState<ExplorerRevealTarget | null>(null);
	/** 下发给侧栏的定位目标：强制请求优先于自动联动 */
	const effectiveExplorerRevealTarget = explorerRevealRequest ?? editorSidebarRevealTarget;

	/** 强制定位请求消费后自动清除 */
	useEffect(() => {
		if (!explorerRevealRequest) {
			return undefined;
		}
		const timer = window.setTimeout(() => setExplorerRevealRequest(null), 2500);
		return () => window.clearTimeout(timer);
	}, [explorerRevealRequest]);

	/** 工作区切换时重置折叠状态 */
	useLayoutEffect(() => {
		setEditorExplorerCollapsed(false);
	}, [p.workspace]);

	/** 折叠切换或工作区变化时回到列表顶部 */
	useEffect(() => {
		if (p.layoutMode !== 'editor' || editorExplorerCollapsed) {
			return undefined;
		}
		const id = window.requestAnimationFrame(scrollEditorExplorerToTop);
		return () => window.cancelAnimationFrame(id);
	}, [p.layoutMode, editorExplorerCollapsed, p.workspace, scrollEditorExplorerToTop]);

	return useMemo(
		() => ({
			editorExplorerCollapsed,
			toggleEditorExplorerCollapsed,
			editorExplorerScrollRef,
			effectiveExplorerRevealTarget,
			setExplorerRevealRequest,
			explorerClipboard,
			setExplorerClipboard,
			explorerFindScope,
			setExplorerFindScope,
		}),
		[
			editorExplorerCollapsed,
			toggleEditorExplorerCollapsed,
			effectiveExplorerRevealTarget,
			explorerClipboard,
			explorerFindScope,
		],
	);
}

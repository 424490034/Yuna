import { memo, useLayoutEffect, useMemo } from 'react';
import {
	ShellLeftRailGroup,
	ShellCenterRightGroup,
	type ShellLeftRailGroupProps,
	type ShellCenterRightGroupProps,
} from './ShellWorkspaceColumns';
import { AGENT_RESIZE_HANDLE_PX, RESIZE_HANDLE_PX, type ShellLayoutMode } from './shellLayoutStorage';

/**
 * 扩展宿主状态栏右侧让位量的 CSS 变量名。
 * 状态栏容器挂在 document.body 上（工作台级），不在 .ref-body 子树内，
 * 故变量必须写在 :root 才能被其继承。
 */
const STATUS_BAR_INSET_RIGHT_VAR = '--ref-statusbar-inset-right';

export type ShellWorkspaceGridProps = {
	layoutMode: ShellLayoutMode;
	leftSidebarOpen: boolean;
	agentRightSidebarOpen: boolean;
	railWidths: { left: number; right: number };
	leftRail: ShellLeftRailGroupProps;
	centerRight: ShellCenterRightGroupProps;
};

/**
 * 有工作区时的 ref-body 五列网格；与欢迎页分离，避免无工作区时仍随聊天流式 props 无效重渲。
 */
export const ShellWorkspaceGrid = memo(function ShellWorkspaceGrid({
	layoutMode,
	leftSidebarOpen,
	agentRightSidebarOpen,
	railWidths,
	leftRail,
	centerRight,
}: ShellWorkspaceGridProps) {
	const handlePx = layoutMode === 'agent' ? AGENT_RESIZE_HANDLE_PX : RESIZE_HANDLE_PX;

	// 编辑器布局下状态栏只覆盖左侧栏与中间编辑区，故需让出右侧对话栏与其分隔条的宽度
	const statusBarInsetRight = useMemo(
		() => (layoutMode === 'editor' ? railWidths.right + handlePx : 0),
		[layoutMode, railWidths.right, handlePx],
	);

	// 同步让位量到 :root：状态栏容器是 body 子元素，只能经 :root 继承该变量；
	// 用 layout effect 在绘制前写入，避免首帧从 0 过渡到目标值产生可见滑动
	useLayoutEffect(() => {
		const root = document.documentElement;
		root.style.setProperty(STATUS_BAR_INSET_RIGHT_VAR, `${statusBarInsetRight}px`);
		return () => {
			root.style.removeProperty(STATUS_BAR_INSET_RIGHT_VAR);
		};
	}, [statusBarInsetRight]);

		return (
		<div
			className={`ref-body ${
				layoutMode === 'editor' ? 'ref-body--editor ref-body--editor-shell' : 'ref-body--agent-shell'
			}`}
			style={{
				gridTemplateColumns:
					layoutMode === 'agent' && !agentRightSidebarOpen
						? `${leftSidebarOpen ? railWidths.left : 0}px ${leftSidebarOpen ? handlePx : 0}px minmax(0, 1fr) 0px 0px`
						: `${leftSidebarOpen ? railWidths.left : 0}px ${leftSidebarOpen ? handlePx : 0}px minmax(0, 1fr) ${handlePx}px ${railWidths.right}px`,
				// info 扩展状态栏停靠且真实有条目时底部让位（--ref-statusbar-inset-bottom 由 editor-layout.css 条件定义），
				// info 防止左栏/编辑器底部条目被固定状态栏遮挡（官方工作台同语义）；无条目时变量未定义回退 0px
				paddingBottom: 'var(--ref-statusbar-inset-bottom, 0px)',
			}}
		>
			<ShellLeftRailGroup {...leftRail} />
			<ShellCenterRightGroup {...centerRight} />
		</div>
	);
});

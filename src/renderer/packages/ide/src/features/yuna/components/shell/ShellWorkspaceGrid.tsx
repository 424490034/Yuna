import { memo, useLayoutEffect, useMemo, type ReactNode } from 'react';
import {
	ShellLeftRailGroup,
	ShellCenterRightGroup,
	type ShellLeftRailGroupProps,
	type ShellCenterRightGroupProps,
} from './ShellWorkspaceColumns';
import { AGENT_RESIZE_HANDLE_PX, RESIZE_HANDLE_PX, type ShellLayoutMode } from '../../../../../../agent-chat/src/components/shell/shellLayoutStorage';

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
	/** 辅助侧栏（编辑器布局右缘；挂载后追加一列 auto，隐藏时组件返回 null 列宽归零） */
	auxBar?: ReactNode;
	/** editor 布局侧边对话覆盖层（绝对定位停靠，覆盖左栏与中间编辑区，主对话栏保持可见） */
	sideOverlay?: ReactNode;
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
	auxBar,
	sideOverlay,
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
			}${sideOverlay != null ? ' ref-body--side-dock' : ''}`}
			style={{
				gridTemplateColumns:
					layoutMode === 'agent' && !agentRightSidebarOpen
						? `${leftSidebarOpen ? railWidths.left : 0}px ${leftSidebarOpen ? handlePx : 0}px minmax(0, 1fr) 0px 0px${auxBar !== undefined ? ' auto' : ''}`
						: `${leftSidebarOpen ? railWidths.left : 0}px ${leftSidebarOpen ? handlePx : 0}px minmax(0, 1fr) ${handlePx}px ${railWidths.right}px${auxBar !== undefined ? ' auto' : ''}`,
				// info 底部让位不再作用于整块五列网格：改由 editor-layout.css 按「状态栏实际覆盖列」
				// info 仅施加到左栏与中间编辑区，右侧对话栏不在覆盖范围、保持到底（避免其底部残留空白）
			}}
		>
			<ShellLeftRailGroup {...leftRail} />
			<ShellCenterRightGroup {...centerRight} />
			{/* editor 侧边对话覆盖层：绝对定位停靠，覆盖资源管理器与编辑器/终端区域，右侧主对话栏保持可见 */}
			{sideOverlay != null ? (
				<div
					className="ref-side-conversation-dock"
					style={{
						position: 'absolute',
						top: 0,
						bottom: 0,
						left: 0,
						right: statusBarInsetRight,
					}}
				>
					{sideOverlay}
				</div>
			) : null}
			{/* 辅助侧栏：新增末列，不改动既有五列布局 */}
			{auxBar}
		</div>
	);
});

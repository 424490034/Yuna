/**
 * GridView：Grid 视图树的 React 递归渲染（分支容器 + 拖拽分隔条 + 叶挂载点）。
 * 尺寸严格受控（size 份额 → flex 值），渲染路径不做布局计算。
 */

import { memo, useCallback, useRef, type ReactNode } from 'react';
import type { GridBranch, GridLeaf, GridNode } from '../../../../../../../agent-chat/src/components/editor/grid/gridModel';

export type GridViewProps = {
	/** 视图树根 */
	root: GridBranch;
	/** 最大化叶 id（null=未最大化） */
	maximizedId: string | null;
	/** 叶渲染回调（编辑器组容器由上层注入） */
	renderLeaf: (leaf: GridLeaf) => ReactNode;
	/** 分隔条拖拽回调（branchPath=分支路径，index=左子索引，deltaRatio=本次增量比例，contentPx=分支内容尺寸像素） */
	onResize: (branchPath: number[], index: number, deltaRatio: number, contentPx: number) => void;
};

/** 递归渲染分支/叶节点 */
function renderNode(
	node: GridNode,
	path: number[],
	maximizedId: string | null,
	renderLeaf: GridViewProps['renderLeaf'],
	onSashDown: (e: React.MouseEvent, branchPath: number[], index: number, orientation: string, el: HTMLElement) => void,
	isMaximizedSibling: boolean
): ReactNode {
	if (node.type === 'leaf') {
		// 最大化时非目标叶隐藏，目标叶独占
		const hidden = maximizedId !== null && maximizedId !== node.id;
		return (
			<div
				key={node.id}
				className="ref-editor-grid-leaf"
				style={{
					flex: `${node.size} 1 0%`,
					...(hidden ? { display: 'none' } : {}),
				}}
				data-leaf-id={node.id}
			>
				{renderLeaf(node)}
			</div>
		);
	}
	const isMaximizedTarget = maximizedId !== null && findLeafPathContains(node, maximizedId);
	const children: ReactNode[] = [];
	node.children.forEach((child, i) => {
		if (i > 0) {
			const prev = node.children[i - 1];
			children.push(
				<div
					key={`sash-${i}`}
					className={`ref-editor-grid-sash ${node.orientation === 'vertical' ? 'is-vertical' : 'is-horizontal'}`}
					role="separator"
					aria-orientation={node.orientation === 'vertical' ? 'horizontal' : 'vertical'}
					data-branch-path={JSON.stringify(path)}
					data-sash-index={i - 1}
					onMouseDown={(e) => onSashDown(e, path, i - 1, node.orientation, e.currentTarget)}
					onDoubleClick={undefined}
					style={isMaximizedSibling && !isMaximizedTarget ? { display: 'none' } : undefined}
				>
					<span className="ref-editor-grid-sash-hit" aria-hidden />
				</div>
			);
			void prev;
		}
		children.push(renderNode(child, [...path, i], maximizedId, renderLeaf, onSashDown, isMaximizedSibling && !isMaximizedTarget));
	});
	return (
		<div
			key={path.join('-') || 'root'}
			className="ref-editor-grid-branch"
			style={{
				flexDirection: node.orientation === 'vertical' ? 'column' : 'row',
				flex: `${node.size} 1 0%`,
			}}
			data-branch-path={JSON.stringify(path)}
		>
			{children}
		</div>
	);
}

/** 判断子树是否包含目标叶（最大化目标沿路径保留显示） */
function findLeafPathContains(branch: GridBranch, leafId: string): boolean {
	const walk = (n: GridNode): boolean => {
		if (n.type === 'leaf') return n.id === leafId;
		return n.children.some(walk);
	};
	return walk(branch);
}

/** Grid 视图组件：递归渲染分支/叶 + 拖拽分隔条 */
export const GridView = memo(function GridView({ root, maximizedId, renderLeaf, onResize }: GridViewProps) {
	// 拖拽上下文：分支元素引用 + 起点信息（mousemove 期间按增量计算比例并钳制）
	const dragCtxRef = useRef<{
		branchEl: HTMLElement;
		branchPath: number[];
		index: number;
		horizontal: boolean;
		lastPos: number;
		startRect: { width: number; height: number };
	} | null>(null);

	/** 分隔条按下：记录拖拽上下文并挂全局监听 */
	const onSashDown = useCallback(
		(
			e: React.MouseEvent,
			branchPath: number[],
			index: number,
			orientation: string,
			el: HTMLElement
		) => {
			if (e.button !== 0) return;
			e.preventDefault();
			const branchEl = el.parentElement as HTMLElement;
			const rect = branchEl.getBoundingClientRect();
			dragCtxRef.current = {
				branchEl,
				branchPath,
				index,
				horizontal: orientation !== 'vertical',
				lastPos: orientation !== 'vertical' ? e.clientX : e.clientY,
				startRect: { width: rect.width, height: rect.height },
			};
			document.body.classList.add('ref-editor-grid-resizing');

			const onMove = (ev: MouseEvent): void => {
				const ctx = dragCtxRef.current;
				if (!ctx) return;
				const pos = ctx.horizontal ? ev.clientX : ev.clientY;
				// 增量位移（非累计）：resizeChildren 按增量应用，累计位移会平方级放大拖拽
				const deltaPx = pos - ctx.lastPos;
				ctx.lastPos = pos;
				const content = ctx.horizontal ? ctx.startRect.width : ctx.startRect.height;
				const raw = content > 0 ? deltaPx / content : 0;
				onResize(ctx.branchPath, ctx.index, raw, content);
			};
			const onUp = (): void => {
				dragCtxRef.current = null;
				document.body.classList.remove('ref-editor-grid-resizing');
				window.removeEventListener('mousemove', onMove);
				window.removeEventListener('mouseup', onUp);
			};
			window.addEventListener('mousemove', onMove);
			window.addEventListener('mouseup', onUp);
		},
		[onResize]
	);

	return (
		<div className="ref-editor-grid">
			{renderNode(root, [], maximizedId, renderLeaf, onSashDown, maximizedId !== null)}
		</div>
	);
});

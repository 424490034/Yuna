/**
 * EditorDropOverlay：编辑器组拖拽投放方位高亮层。
 * 按命中区块渲染半区/全区半透明高亮 + dashed outline；视觉取 --void-* 主题令牌（明暗双板各配）。
 */

import { memo } from 'react';
import type { GroupDropRegion } from '../../../utils/editorGroupDragZones';

/** overlay 区块 → CSS 定位样式（半区 50% / center 全区，取官方 overlay 几何） */
function overlayStyleFor(region: GroupDropRegion): React.CSSProperties {
	switch (region) {
		case 'up':
			return { top: '0', left: '0', width: '100%', height: '50%' };
		case 'down':
			return { top: '50%', left: '0', width: '100%', height: '50%' };
		case 'left':
			return { top: '0', left: '0', width: '50%', height: '100%' };
		case 'right':
			return { top: '0', left: '50%', width: '50%', height: '100%' };
		default:
			return { top: '0', left: '0', width: '100%', height: '100%' };
	}
}

/** 组件入参 */
export interface EditorDropOverlayProps {
	/** 当前命中区块（null=不渲染） */
	region: GroupDropRegion | null;
	/** center 语义（整组并入/移动，全区无 split 方向） */
	mergeOnly?: boolean;
	/** 容器顶部偏移（px，有 tabs 时 overlay 不覆盖标签条） */
	offsetTop?: number;
}

/** 编辑器组拖拽投放方位高亮层（pointer-events 全关，不拦截投放事件） */
export const EditorDropOverlay = memo(function EditorDropOverlay({
	region,
	mergeOnly = false,
	offsetTop = 0,
}: EditorDropOverlayProps) {
	if (!region) {
		return null;
	}
	// center 且未禁拆分时全区也走相同高亮（官方 overlay center=全区 + 提示并入）
	const style = overlayStyleFor(region);
	return (
		<div className="ref-editor-drop-overlay-root" style={offsetTop > 0 ? { top: offsetTop } : undefined} aria-hidden>
			<div
				className={`ref-editor-drop-overlay${mergeOnly ? ' is-merge' : ''}`}
				style={style}
				data-region={region}
			/>
		</div>
	);
});

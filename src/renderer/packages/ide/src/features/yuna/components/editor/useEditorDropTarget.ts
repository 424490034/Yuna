/**
 * useEditorDropTarget：标签跨组拖拽的命中分区纯逻辑。
 * 决策矩阵：边缘命中区=主方向 1/3、正交方向 1/10；中部=并入组；
 * Alt 修饰键切换拆分方向（Ctrl 复制由 dragend 侧决定，与本函数无关）。
 */

/** 命中分区（对应拆分方向或并入组） */
export type DropZone = 'left' | 'right' | 'up' | 'down' | 'center';

/** 命中点坐标（相对容器） */
interface DropPoint {
	x: number;
	y: number;
}

/** 容器尺寸 */
interface DropRect {
	width: number;
	height: number;
}

/** 主方向取边（openSideBySideDirection） */
type SideBySideDirection = 'right' | 'down';

/** 计算命中分区 */
export function computeDropZone(
	point: DropPoint,
	rect: DropRect,
	sideBySide: SideBySideDirection,
	altKey: boolean
): DropZone {
	// 主方向边缘阈值 1/3，正交方向 1/10
	const mainEdge = sideBySide === 'right' ? rect.width / 3 : rect.height / 3;
	const crossEdge = sideBySide === 'right' ? rect.height / 10 : rect.width / 10;
	const fromRight = rect.width - point.x;

	let zone: DropZone;
	if (sideBySide === 'right') {
		if (point.x >= rect.width - mainEdge) zone = 'right';
		else if (point.y >= rect.height - crossEdge) zone = 'down';
		else if (point.y <= crossEdge) zone = 'up';
		else if (point.x <= crossEdge) zone = 'left';
		else zone = 'center';
	} else {
		if (point.y >= rect.height - mainEdge) zone = 'down';
		else if (fromRight <= crossEdge) zone = 'right';
		else if (point.y <= crossEdge) zone = 'up';
		else if (point.x <= crossEdge) zone = 'left';
		else zone = 'center';
	}

	// Alt 切换主方向拆分语义：right ↔ down（正交/中心命中不受影响）
	if (altKey) {
		if (zone === 'right') zone = 'down';
		else if (zone === 'down') zone = 'right';
	}
	return zone;
}

/** dataTransfer 拖拽数据类型（EditorTabItem dragstart 写入） */
export const DROP_MIME = 'application/x-yuna-editor-tab';

/** 构造拖拽数据载荷（源组 + tab id） */
export function encodeDropPayload(groupId: string, tabId: string): string {
	return JSON.stringify({ groupId, tabId });
}

/** 解析拖拽数据载荷；非法返回 null */
export function parseDropPayload(raw: string): { groupId: string; tabId: string } | null {
	try {
		const parsed = JSON.parse(raw) as { groupId?: unknown; tabId?: unknown };
		if (typeof parsed.groupId === 'string' && typeof parsed.tabId === 'string') {
			return { groupId: parsed.groupId, tabId: parsed.tabId };
		}
		return null;
	} catch {
		return null;
	}
}

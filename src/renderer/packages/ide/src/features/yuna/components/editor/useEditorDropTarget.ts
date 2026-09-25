/**
 * useEditorDropTarget：标签跨组拖拽的命中分区纯逻辑。
 * 命中语义见 delta spec（specs/ide-editor-groups/spec.md 拖拽场景）：
 * 中心 10% 内缩矩形=并入组；外围按主轴三分线拆分（主方向侧优先 1/3）；
 * Alt 修饰键=反转「拖拽拆分」偏好，强制并入组（Ctrl 复制由 drop 侧决定）。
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
	// Alt 反转拖拽拆分偏好：强制并入组
	if (altKey) {
		return 'center';
	}
	const { x, y } = point;
	const { width, height } = rect;
	// 中心并入区：x/y 均在 10%..90% 内缩矩形
	const inCenterBandX = x > width * 0.1 && x < width * 0.9;
	const inCenterBandY = y > height * 0.1 && y < height * 0.9;
	if (inCenterBandX && inCenterBandY) {
		return 'center';
	}
	// 外围拆分：主轴三分线优先（主方向侧取 1/3），交叉带按中线对半
	if (sideBySide === 'right') {
		if (x < width / 3) return 'left';
		if (x > (width * 2) / 3) return 'right';
		return y < height / 2 ? 'up' : 'down';
	}
	if (y < height / 3) return 'up';
	if (y > (height * 2) / 3) return 'down';
	return x < width / 2 ? 'left' : 'right';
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

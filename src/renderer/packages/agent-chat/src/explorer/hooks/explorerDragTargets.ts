/**
 * explorerDragTargets — 拖拽落点解析纯函数：
 * 父目录推导、行/压缩链段落点目录、事件目标段索引。
 */

import type { DragEvent } from 'react';
import { dropDirForEntry } from '../../utils/explorerDropImport';
import type { ExplorerRow } from '../flattenRows';
import { parentRelOf } from '../pathUtils';

/** 父目录推导复用公共路径工具，保留原导出名避免调用方连锁改动 */
export { parentRelOf };

/**
 * 投放落点目录：目录行=自身；文件行=所在目录；空白区=仓根；压缩链段=该段目录。
 * @param row 目标行（null=空白区）
 * @param segmentIndex 压缩链段索引（未命中按整体行语义）
 */
export function destDirForRow(row: ExplorerRow | null, segmentIndex?: number): string {
	if (!row) {
		return '';
	}
	// info 拖到压缩链某段：以该段目录为目标（最后一段按常规目录/父目录语义）
	if (segmentIndex !== undefined && segmentIndex >= 0 && segmentIndex < row.trail.length) {
		const segment = row.trail[segmentIndex];
		if (segment.kind === 'dir') {
			return segment.rel;
		}
	}
	return dropDirForEntry({ rel: row.node.rel, isDirectory: row.node.kind === 'dir' }, parentRelOf);
}

/**
 * 由拖拽事件目标解析压缩链段索引（未命中返回 undefined）。
 * @param e 拖拽事件
 */
export function segmentIndexFromEvent(e: DragEvent): number | undefined {
	const el = (e.target as HTMLElement | null)?.closest?.('[data-segment-index]');
	if (!el) {
		return undefined;
	}
	const raw = el.getAttribute('data-segment-index');
	const index = raw === null ? Number.NaN : Number(raw);
	return Number.isInteger(index) && index >= 0 ? index : undefined;
}

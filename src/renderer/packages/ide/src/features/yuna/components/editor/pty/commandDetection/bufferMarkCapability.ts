/**
 * bufferMarkCapability：缓冲区标记能力（上游 BufferMarkCapability 1:1）。
 * 管理 OSC 633;SetMark / OSC 1337;SetMark 写入的命名/匿名标记，随缓冲区滚动保持追踪。
 */

import type { IMarker, Terminal } from '@xterm/xterm';
import { Emitter } from './localEmitter';

/** 标记属性 */
export interface IMarkProperties {
	/** 命名标记 id（可选） */
	id?: string;
	/** 复用已有标记（可选） */
	marker?: IMarker;
	/** 是否隐藏（不可见但可引用） */
	hidden?: boolean;
	/** 悬停提示文案 */
	hoverMessage?: string;
}

/** 标记添加事件负载 */
export interface IMarkEvent extends IMarkProperties {
	/** 实际标记 */
	marker: IMarker;
}

/** 缓冲区标记能力 */
export class BufferMarkCapability {
	/** 命名标记表 */
	private _idToMarkerMap: Map<string, IMarker> = new Map();

	/** 匿名标记表（按 marker.id） */
	private _anonymousMarkers: Map<number, IMarker> = new Map();

	/** 标记添加事件 */
	private readonly _onMarkAdded = new Emitter<IMarkEvent>();

	/** 标记添加事件（对外只读） */
	readonly onMarkAdded = this._onMarkAdded.event;

	constructor(private readonly _terminal: Terminal) {}

	/** 迭代全部标记（命名在前） */
	*markers(): IterableIterator<IMarker> {
		for (const m of this._idToMarkerMap.values()) {
			yield m;
		}
		for (const m of this._anonymousMarkers.values()) {
			yield m;
		}
	}

	/** 添加标记：有 id 走命名表，否则走匿名表；标记销毁时自动移除 */
	addMark(properties?: IMarkProperties): void {
		const marker = properties?.marker || this._terminal.registerMarker();
		const id = properties?.id;
		if (!marker) {
			return;
		}
		if (id) {
			this._idToMarkerMap.set(id, marker);
			marker.onDispose(() => this._idToMarkerMap.delete(id));
		} else {
			this._anonymousMarkers.set(marker.id, marker);
			marker.onDispose(() => this._anonymousMarkers.delete(marker.id));
		}
		this._onMarkAdded.fire({ marker, id, hidden: properties?.hidden, hoverMessage: properties?.hoverMessage });
	}

	/** 按命名 id 取标记 */
	getMark(id: string): IMarker | undefined {
		return this._idToMarkerMap.get(id);
	}

	/** 释放事件 */
	dispose(): void {
		this._onMarkAdded.dispose();
	}
}

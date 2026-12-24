/**
 * 智能体设置面板共享基础件：图标、徽标、拖拽重排与通用判定。
 */

import { useState } from 'react';
import type { AgentItemOrigin } from '../../types/agentSettingsTypes';

/** 新建条目 id（优先 UUID） */
export function newId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** 说明图标 */
export function IconInfo({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="12" r="10" />
			<path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
		</svg>
	);
}

/** 拖拽把手图标 */
export function IconDrag({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="9" cy="6" r="1.5" fill="currentColor" stroke="none" />
			<circle cx="15" cy="6" r="1.5" fill="currentColor" stroke="none" />
			<circle cx="9" cy="12" r="1.5" fill="currentColor" stroke="none" />
			<circle cx="15" cy="12" r="1.5" fill="currentColor" stroke="none" />
			<circle cx="9" cy="18" r="1.5" fill="currentColor" stroke="none" />
			<circle cx="15" cy="18" r="1.5" fill="currentColor" stroke="none" />
		</svg>
	);
}

/** 折叠箭头图标 */
export function IconChevDown({ className }: { className?: string }) {
	return (
		<svg className={className} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M6 9l6 6 6-6" strokeLinecap="round" />
		</svg>
	);
}

/** 删除图标 */
export function IconTrash({ className }: { className?: string }) {
	return (
		<svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 6h18M8 6V4h8v2M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M10 11v6M14 11v6" strokeLinecap="round" />
		</svg>
	);
}

/** 徽标文本 */
export function BadgeLike({ text }: { text: string }) {
	return <span className="ref-settings-plugins-badge">{text}</span>;
}

/** 拖拽重排返回契约 */
export interface DragReorderState {
	/** 当前拖拽项 id */
	dragId: string | null;
	/** 开始拖拽 */
	onDragStart: (event: React.DragEvent, id: string) => void;
	/** 经过目标项 */
	onDragOver: (event: React.DragEvent) => void;
	/** 放置到目标项 */
	onDrop: (event: React.DragEvent, targetId: string) => void;
	/** 结束拖拽 */
	onDragEnd: () => void;
}

/**
 * 通用拖拽重排
 *
 * @param items 当前条目
 * @param onReorder 重排回调
 * @returns 拖拽状态与事件处理器
 */
export function useDragReorder<T extends { id: string }>(items: T[], onReorder: (next: T[]) => void): DragReorderState {
	const [dragId, setDragId] = useState<string | null>(null);

	const onDragStart = (event: React.DragEvent, id: string) => {
		setDragId(id);
		event.dataTransfer.effectAllowed = 'move';
		event.dataTransfer.setData('text/plain', id);
	};

	const onDragOver = (event: React.DragEvent) => {
		event.preventDefault();
		event.dataTransfer.dropEffect = 'move';
	};

	const onDrop = (event: React.DragEvent, targetId: string) => {
		event.preventDefault();
		if (!dragId || dragId === targetId) {
			setDragId(null);
			return;
		}
		const fromIdx = items.findIndex((x) => x.id === dragId);
		const toIdx = items.findIndex((x) => x.id === targetId);
		if (fromIdx < 0 || toIdx < 0) {
			setDragId(null);
			return;
		}
		const next = [...items];
		const [moved] = next.splice(fromIdx, 1);
		next.splice(toIdx, 0, moved!);
		onReorder(next);
		setDragId(null);
	};

	const onDragEnd = () => setDragId(null);

	return { dragId, onDragStart, onDragOver, onDrop, onDragEnd };
}

/** 库来源筛选 */
export type AgentLibraryFilter = 'all' | 'user' | 'project';

/**
 * 判断条目是否命中来源筛选
 *
 * @param item 带 origin 的条目
 * @param filter 筛选值
 * @returns 是否展示
 */
export function itemMatchesLibraryFilter(item: { origin?: AgentItemOrigin }, filter: AgentLibraryFilter): boolean {
	const origin = item.origin ?? 'user';
	if (filter === 'all') return true;
	if (filter === 'user') return origin === 'user';
	return origin === 'project';
}

/** 命令帮助折叠阈值 */
export const SLASH_HELP_COLLAPSED_ITEMS = 8;

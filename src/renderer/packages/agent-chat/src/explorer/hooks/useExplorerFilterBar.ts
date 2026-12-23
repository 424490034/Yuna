/**
 * useExplorerFilterBar — 资源管理器过滤查找输入状态（即时 draft + 防抖 query + Ctrl+F/Esc 接线）。
 * 树组件只负责渲染过滤条与把 openFilter 传给键盘分派。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** 过滤输入防抖时长 */
const FILTER_DEBOUNCE_MS = 200;

/** hook 参数 */
export type UseExplorerFilterBarParams = {
	/** 树滚动容器（Ctrl+F 监听宿主与 Esc 焦点回落目标） */
	containerRef: RefObject<HTMLDivElement | null>;
	/** 失联切换（容器节点换挂时需重挂监听） */
	folderMissing?: boolean;
};

/** hook 产出 */
export type ExplorerFilterBar = {
	/** 过滤输入框即时值（受控） */
	filterDraft: string;
	/** 生效过滤查询（防抖后落地） */
	filterQuery: string;
	/** 查找框是否打开 */
	filterOpen: boolean;
	/** 过滤输入框引用 */
	filterInputRef: RefObject<HTMLInputElement | null>;
	/** 过滤输入转发（即时 draft + 防抖 query） */
	handleFilterChange: (value: string) => void;
	/** Esc 清空过滤并还焦点到树容器 */
	handleFilterEscape: () => void;
	/** 打开查找框并聚焦输入 */
	openFilter: () => void;
};

/**
 * 创建过滤查找输入状态。
 * @param p 容器与失联切换
 */
export function useExplorerFilterBar(p: UseExplorerFilterBarParams): ExplorerFilterBar {
	/** 过滤输入框即时值（受控） */
	const [filterDraft, setFilterDraft] = useState('');
	/** 生效过滤查询（防抖后落地） */
	const [filterQuery, setFilterQuery] = useState('');
	/** 查找框是否打开（Ctrl+F 打开、Esc 关闭，默认隐藏） */
	const [filterOpen, setFilterOpen] = useState(false);
	/** 过滤输入框引用（Ctrl+F 聚焦 / Esc 后焦点回树用） */
	const filterInputRef = useRef<HTMLInputElement | null>(null);
	/** 过滤防抖计时器 */
	const filterDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 过滤输入转发：即时更新 draft 并 200ms 防抖落地 query */
	const handleFilterChange = useCallback((v: string) => {
		setFilterDraft(v);
		if (filterDebounceRef.current) {
			clearTimeout(filterDebounceRef.current);
		}
		filterDebounceRef.current = setTimeout(() => setFilterQuery(v), FILTER_DEBOUNCE_MS);
	}, []);

	/** Esc 清空过滤：还原 draft/query 并还焦点到树容器 */
	const handleFilterEscape = useCallback(() => {
		if (filterDebounceRef.current) {
			clearTimeout(filterDebounceRef.current);
			filterDebounceRef.current = null;
		}
		setFilterDraft('');
		setFilterQuery('');
		setFilterOpen(false);
		p.containerRef.current?.focus();
	}, [p.containerRef]);

	/** 打开查找框并聚焦输入（Ctrl+F / F3 / Ctrl+Alt+F 共用） */
	const openFilter = useCallback(() => {
		setFilterOpen(true);
		filterInputRef.current?.focus();
		filterInputRef.current?.select();
	}, []);

	// 卸载清理防抖计时器
	useEffect(() => {
		return () => {
			if (filterDebounceRef.current) {
				clearTimeout(filterDebounceRef.current);
			}
		};
	}, []);

	// Ctrl+F（树容器持有焦点时）聚焦过滤框；编辑器聚焦不受影响（本监听仅挂树容器，不抢全局）
	// info 依赖 folderMissing：失联/恢复切换会整体换挂 TreeScroll 节点，空依赖会让监听挂在已卸载节点上失挂
	useEffect(() => {
		const el = p.containerRef.current;
		if (!el) {
			return undefined;
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
				e.preventDefault();
				e.stopPropagation();
				openFilter();
			}
		};
		el.addEventListener('keydown', onKeyDown);
		return () => el.removeEventListener('keydown', onKeyDown);
	}, [p.folderMissing, p.containerRef, openFilter]);

	// 查找框打开后聚焦（Ctrl+F 时输入框尚未挂载，需等渲染完成）
	useEffect(() => {
		if (filterOpen) {
			filterInputRef.current?.focus();
			filterInputRef.current?.select();
		}
	}, [filterOpen]);

	return { filterDraft, filterQuery, filterOpen, filterInputRef, handleFilterChange, handleFilterEscape, openFilter };
}

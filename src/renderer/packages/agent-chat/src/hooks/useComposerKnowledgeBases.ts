// info Composer 知识库选择状态（列表拉取 + 已选 id 集合 + 切换）
// info 数据源为 nodeServer 知识库列表接口；选择结果随 chat:send / queue:enqueue 透传，
// info 由主进程注入 system 上下文，模型据此直接按ID 调 kb__search。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useKnowledgeBaseList, type KnowledgeBaseSummary } from '../apis/knowledgeBase';

/** 菜单项形状（id + 名称 + 描述，供 ComposerPlusMenu 渲染） */
export type ComposerKnowledgeBaseItem = {
	id: number;
	name: string;
	description?: string;
};

export type UseComposerKnowledgeBasesResult = {
	/** 全部可选知识库（按名称排序，空列表时子菜单展示空态） */
	bases: ComposerKnowledgeBaseItem[];
	/** 当前已选知识库 id 集合 */
	selectedIds: number[];
	/** 已选知识库名称（用于 chip 展示；顺序跟随选择顺序） */
	selectedNames: string[];
	/** 切换选中状态 */
	toggle: (id: number) => void;
	/** 幂等添加（@ 菜单选中整库时使用） */
	add: (id: number) => void;
	/** 幂等移除（删除内联 chip 时同步） */
	remove: (id: number) => void;
	/** 菜单展开时刷新列表（懒加载，避免常驻请求） */
	refresh: () => Promise<void>;
	/** 列表请求进行中（菜单展示加载态，避免误报空列表） */
	loading: boolean;
	/** 列表请求失败（菜单展示错误态，避免误报空列表） */
	error: boolean;
};

/**
 * Composer 知识库多选状态 Hook
 *
 * @param plusMenuOpen + 菜单展开态（展开即拉一次列表，关闭不清空已选）
 */
export function useComposerKnowledgeBases(plusMenuOpen: boolean): UseComposerKnowledgeBasesResult {
	const [list, setList] = useState<KnowledgeBaseSummary[]>([]);
	const [selectedIds, setSelectedIds] = useState<number[]>([]);
	const [{ data, loading, error }, fetchList] = useKnowledgeBaseList();

	// info 列表结果按引用缓存转换，避免每次渲染产出新数组触发下游重渲染
	const bases = useMemo<ComposerKnowledgeBaseItem[]>(
		() =>
			list
				.map((base) => ({
					id: base.id,
					name: base.name,
					description: base.description ?? undefined,
				}))
				.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
		[list],
	);

	const refresh = useCallback(async () => {
		await fetchList();
	}, [fetchList]);

	// info 请求在途时落地结果；菜单反复开合不重复覆盖用户已有选择
	// info 响应为分页对象本体（{ total, list }），列表位于 data.list
	useEffect(() => {
		if (!loading && data?.list) {
			setList(data.list);
		}
	}, [loading, data]);

	/** 幂等添加（@ 菜单选中整库时使用；已存在不重复） */
	const add = useCallback((id: number) => {
		setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
	}, []);

	/** 幂等移除（删除内联 chip 时同步） */
	const remove = useCallback((id: number) => {
		setSelectedIds((prev) => prev.filter((item) => item !== id));
	}, []);

	const toggle = useCallback((id: number) => {
		setSelectedIds((prev) =>
			prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
		);
	}, []);

	const nameById = useMemo(
		() => new Map(bases.map((base) => [base.id, base.name])),
		[bases],
	);
	const selectedNames = useMemo(
		() =>
			selectedIds
				.map((id) => nameById.get(id))
				.filter((name): name is string => typeof name === 'string'),
		[selectedIds, nameById],
	);

	useEffect(() => {
		if (plusMenuOpen) {
			void refresh();
		}
	}, [plusMenuOpen, refresh]);

	return {
		bases,
		selectedIds,
		selectedNames,
		toggle,
		add,
		remove,
		refresh,
		loading: loading === true,
		error: error != null,
	};
}
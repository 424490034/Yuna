/**
 * ScmGraphToolbar — Graph 工具栏：刷新、抓取全部、引用过滤与上游开关。
 */

import { memo, useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../../i18n';
import { ScmContextMenu, type ScmMenuItem } from '../../ScmContextMenu';
import type { GraphRef } from './types';

type Props = {
	/** 已加载引用集合 */
	refs: readonly GraphRef[];
	/** 当前引用过滤（空 = 当前 HEAD） */
	refFilter: string;
	/** 是否展示待拉取提交 */
	showIncoming: boolean;
	/** 是否标记待推送提交 */
	showOutgoing: boolean;
	/** 首页加载中 */
	loading: boolean;
	/** 刷新回调 */
	onRefresh(): void;
	/** 抓取全部回调 */
	onFetchAll(): void;
	/** 选择引用过滤 */
	onSelectRef(ref: string): void;
	/** 切换待拉取 */
	onToggleIncoming(): void;
	/** 切换待推送 */
	onToggleOutgoing(): void;
};

/** Graph 工具栏 */
export const ScmGraphToolbar = memo(function ScmGraphToolbar({
	refs,
	refFilter,
	showIncoming,
	showOutgoing,
	loading,
	onRefresh,
	onFetchAll,
	onSelectRef,
	onToggleIncoming,
	onToggleOutgoing,
}: Props) {
	const { t } = useI18n();
	// 引用过滤菜单位置
	const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

	/** 打开引用过滤菜单（以按钮位置定位） */
	const openFilter = useCallback((e: ReactMouseEvent<HTMLButtonElement>) => {
		const rect = e.currentTarget.getBoundingClientRect();
		setMenu({ x: rect.left, y: rect.bottom + 2 });
	}, []);

	/** 关闭引用过滤菜单 */
	const closeFilter = useCallback(() => setMenu(null), []);

	// 引用过滤菜单项（全部引用 + 已加载引用）
	const filterItems = useMemo<ScmMenuItem[]>(() => {
		const items: ScmMenuItem[] = [
			{ key: 'all', label: t('scm.graph.allRefs'), checked: !refFilter, onClick: () => onSelectRef('') },
		];
		for (const ref of refs) {
			items.push({
				key: `${ref.kind}:${ref.name}`,
				label: ref.name,
				checked: refFilter === ref.name,
				onClick: () => onSelectRef(ref.name),
			});
		}
		return items;
	}, [refs, refFilter, t, onSelectRef]);

	return (
		<div className="ref-scm-gv-toolbar">
			<button
				type="button"
				className="ref-scm-gv-tool"
				title={t('scm.action.refresh')}
				aria-label={t('scm.action.refresh')}
				disabled={loading}
				onClick={onRefresh}
			>
				⟳
			</button>
			<button type="button" className="ref-scm-gv-tool" title={t('scm.graph.fetchAll')} onClick={onFetchAll}>
				{t('scm.graph.fetchAll')}
			</button>
			<button
				type="button"
				className="ref-scm-gv-tool"
				aria-haspopup="menu"
				title={t('scm.graph.refFilter')}
				onClick={openFilter}
			>
				{refFilter || t('scm.graph.allRefs')}
			</button>
			{/* 引用过滤启用时上游差异不参与图行，隐藏两个开关 */}
			{!refFilter ? (
				<>
					<button
						type="button"
						className={`ref-scm-gv-tool ${showIncoming ? 'is-active' : ''}`}
						aria-pressed={showIncoming}
						onClick={onToggleIncoming}
					>
						{t('scm.graph.showIncoming')}
					</button>
					<button
						type="button"
						className={`ref-scm-gv-tool ${showOutgoing ? 'is-active' : ''}`}
						aria-pressed={showOutgoing}
						onClick={onToggleOutgoing}
					>
						{t('scm.graph.showOutgoing')}
					</button>
				</>
			) : null}
			{menu ? <ScmContextMenu x={menu.x} y={menu.y} items={filterItems} onClose={closeFilter} /> : null}
		</div>
	);
});

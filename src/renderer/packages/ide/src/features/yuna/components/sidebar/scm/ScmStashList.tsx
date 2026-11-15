/**
 * SCM 储藏列表：仓库组内展开的 stash 条目与查看/弹出/删除操作。
 */

import { useI18n } from '../../../i18n';

/** 储藏条目 */
export interface ScmStashItem {
	/** 序号（pop/drop 目标） */
	index: number;
	/** 储藏消息 */
	message: string;
}

/** 储藏列表属性 */
export interface ScmStashListProps {
	/** 条目集合 */
	items: readonly ScmStashItem[];
	/** 查看进行中的储藏序号（行级 loading） */
	viewingIndex?: number | null;
	/** 查看储藏内容 */
	onView?(index: number, message: string): void;
	/** 弹出储藏 */
	onPop(index: number): void;
	/** 删除储藏（危险操作由上层确认） */
	onDrop(index: number, message: string): void;
}

/** 储藏列表 */
export function ScmStashList({ items, viewingIndex, onView, onPop, onDrop }: ScmStashListProps) {
	const { t } = useI18n();
	return (
		<div className="ref-scm-branch-list">
			{items.length === 0 ? (
				<div className="ref-scm-branch-item is-empty">{t('scm.stashEmpty')}</div>
			) : (
				items.map((item) => (
					<div key={item.index} className="ref-scm-branch-item">
						<span className="ref-scm-stash-msg" title={item.message}>
							{item.message}
						</span>
						{onView ? (
							<button
								type="button"
								className="ref-scm-inline-btn"
								title={t('scm.stashView')}
								disabled={viewingIndex != null && viewingIndex !== item.index}
								onClick={() => onView(item.index, item.message)}
							>
								{viewingIndex === item.index ? <span className="ref-scmv-spin" /> : '⌕'}
							</button>
						) : null}
						<button type="button" className="ref-scm-inline-btn" title={t('scm.stashPop')} onClick={() => onPop(item.index)}>
							↧
						</button>
						<button
							type="button"
							className="ref-scm-inline-btn ref-scm-inline-btn--danger"
							title={t('scm.stashDrop')}
							onClick={() => onDrop(item.index, item.message)}
						>
							×
						</button>
					</div>
				))
			)}
		</div>
	);
}

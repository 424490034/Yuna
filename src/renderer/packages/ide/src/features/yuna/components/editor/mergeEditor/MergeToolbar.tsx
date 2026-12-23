import type { TFunction } from '../../../../../../../agent-chat/src/i18n';

/** 合并编辑器工具栏入参 */
interface MergeToolbarProps {
	/** 冲突文件相对路径 */
	relPath: string;
	/** 当前操作名称 */
	operation: string;
	/** 三方来源标签 */
	refs: { base: string; ours: string; theirs: string };
	/** 残留冲突标记数 */
	remainingMarkers: number;
	/** 错误文本 */
	error: string;
	/** 是否加载中 */
	loading: boolean;
	/** 是否保存中 */
	saving: boolean;
	/** 是否标记已解决中 */
	resolving: boolean;
	/** 传入阶段是否可用 */
	canAcceptTheirs: boolean;
	/** 翻译函数 */
	t: TFunction;
	/** 接受当前侧 */
	onAcceptCurrent: () => void;
	/** 接受传入侧 */
	onAcceptIncoming: () => void;
	/** 接受双方 */
	onAcceptBoth: () => void;
	/** 重置结果 */
	onReset: () => void;
	/** 保存结果 */
	onSave: () => void;
	/** 标记已解决 */
	onResolve: () => void;
	/** 关闭编辑器 */
	onClose: () => void;
}

/** 合并编辑器顶部工具栏：来源、状态与文件级操作 */
export const MergeToolbar: React.FC<MergeToolbarProps> = ({
	relPath,
	operation,
	refs,
	remainingMarkers,
	error,
	loading,
	saving,
	resolving,
	canAcceptTheirs,
	t,
	onAcceptCurrent,
	onAcceptIncoming,
	onAcceptBoth,
	onReset,
	onSave,
	onResolve,
	onClose,
}) => (
	<div className="ref-scm-merge__bar">
		<span className="ref-scm-merge__title" title={relPath}>
			{t('scm.mergeEditorTitle', { path: relPath })}
		</span>
		{operation ? <span className="ref-scm-merge__op">{operation}</span> : null}
		<span className="ref-scm-merge__refs">
			{refs.base || 'BASE'} · {refs.ours || 'HEAD'} · {refs.theirs || '—'}
		</span>
		{remainingMarkers > 0 ? (
			<span className="ref-scm-merge__warn">{t('scm.mergeRemainingMarkers', { count: remainingMarkers })}</span>
		) : null}
		{error ? <span className="ref-scm-merge__err">{error}</span> : null}
		<div className="ref-scm-merge__actions">
			<button type="button" className="ref-scm-merge__btn" disabled={loading} onClick={onAcceptCurrent}>
				{t('scm.mergeAcceptCurrent')}
			</button>
			<button
				type="button"
				className="ref-scm-merge__btn"
				disabled={loading || !canAcceptTheirs}
				onClick={onAcceptIncoming}
			>
				{t('scm.mergeAcceptIncoming')}
			</button>
			<button
				type="button"
				className="ref-scm-merge__btn"
				disabled={loading || !canAcceptTheirs}
				onClick={onAcceptBoth}
			>
				{t('scm.mergeAcceptBoth')}
			</button>
			<button type="button" className="ref-scm-merge__btn" disabled={loading} onClick={onReset}>
				{t('scm.mergeResetResult')}
			</button>
			<button type="button" className="ref-scm-merge__btn" disabled={saving || loading} onClick={onSave}>
				{saving ? t('scm.mergeSaving') : t('scm.mergeSave')}
			</button>
			<button
				type="button"
				className="ref-scm-merge__btn ref-scm-merge__btn--primary"
				disabled={resolving || saving || loading || remainingMarkers > 0}
				onClick={onResolve}
				data-testid="scm-merge-resolve"
			>
				{resolving ? t('scm.mergeResolving') : t('scm.mergeResolve')}
			</button>
			<button type="button" className="ref-scm-merge__btn" onClick={onClose}>
				{t('common.close')}
			</button>
		</div>
	</div>
);

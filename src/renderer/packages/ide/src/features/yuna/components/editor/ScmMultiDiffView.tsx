/**
 * SCM 聚合多文件差异视图：工作区浮层（覆盖工作区，与合并编辑器同层），左侧文件列表 + 右侧选中文件的 unified diff。
 *
 * diff 内容经 git:diffPreviews 一次拉取全部目标路径后按文件切分呈现；选中单文件时提供
 * 行级操作（按块暂存/暂存所选行/整文件取消暂存/还原），复用 sidebar diff 的 Shiki 逐行着色 helper。
 */
import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { FileTypeIcon } from '../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { commitStatusBadgeClass } from '../sidebar/scmShared';
import type { GitPathStatusMap } from '../../../../../../agent-chat/src/explorer/types';
import { MultiDiffFileDiff } from './ScmMultiDiffFileDiff';
import { useScmLineStage } from './scmMultiDiff/useScmLineStage';
import { ScmLineStageDiff } from './scmMultiDiff/ScmLineStageDiff';

type Shell = NonNullable<Window['yunaShell']>;

/** 单文件 diff 预览（与 git:diffPreviews 返回契约一致） */
type DiffPreview = { diff: string; isBinary: boolean; additions: number; deletions: number };

/** 多文件差异视图入参 */
export interface ScmMultiDiffViewProps {
	/** 渲染进程 shell 桥 */
	shell: Shell | undefined;
	/** 目标仓库根键（main 或参考根） */
	rootKey: string;
	/** 待对比的工作区相对路径集合 */
	rels: readonly string[];
	/** 路径状态表（文件列表状态徽标数据源；缺省不展示徽标） */
	pathStatus?: GitPathStatusMap;
	/** 关闭视图 */
	onClose: () => void;
}

/** SCM 聚合多文件差异视图组件：左文件列表 + 右 unified diff（只读） */
export const ScmMultiDiffView = memo(function ScmMultiDiffView({ shell, rootKey, rels, pathStatus, onClose }: ScmMultiDiffViewProps) {
	const { t } = useI18n();
	// 浮层容器 ref（挂载后聚焦以接收键盘导航）
	const containerRef = useRef<HTMLDivElement | null>(null);
	// 聚合 diff 拉取中
	const [loading, setLoading] = useState(false);
	// 拉取错误文本
	const [error, setError] = useState('');
	// 路径 → 单文件 diff 预览
	const [previews, setPreviews] = useState<Record<string, DiffPreview>>({});
	// 当前选中文件（右侧 diff 数据源）
	const [selectedRel, setSelectedRel] = useState<string>(rels[0] ?? '');
	/** 写操作代次：每次行级写成功后自增，驱动聚合 diff 重拉 */
	const [mutateEpoch, setMutateEpoch] = useState(0);

	// info 目标路径集合变化时复位选中项；仍在集合内则保留
	useEffect(() => {
		setSelectedRel((cur) => (cur && rels.includes(cur) ? cur : rels[0] ?? ''));
	}, [rels]);

	// info 一次拉取全部目标路径的聚合 diff；根或路径变化时重取
	useEffect(() => {
		if (!shell || rels.length === 0) {
			setPreviews({});
			return;
		}
		let disposed = false;
		setLoading(true);
		setError('');
		void (async () => {
			try {
				const r = (await shell.invoke('git:diffPreviews', [...rels], rootKey)) as {
					ok?: boolean;
					error?: string;
					previews?: Record<string, DiffPreview>;
				};
				if (disposed) {
					return;
				}
				if (!r?.ok) {
					setError(r?.error || t('app.commitGenericError'));
					setPreviews({});
				} else {
					setPreviews(r.previews ?? {});
				}
			} catch (e) {
				if (!disposed) {
					setError(e instanceof Error ? e.message : String(e));
					setPreviews({});
				}
			} finally {
				if (!disposed) {
					setLoading(false);
				}
			}
		})();
		return () => {
			disposed = true;
		};
	}, [shell, rootKey, rels, t, mutateEpoch]);

	// info 写操作成功回调：广播仓库变更事件 + 触发本视图 diff 重拉
	const onMutated = useCallback(() => {
		window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed', { detail: { rootKey } }));
		setMutateEpoch((n) => n + 1);
	}, [rootKey]);

	// info 行级暂存 API（选中单文件时激活；diff 为空时不拉原稿）
	const lineStage = useScmLineStage({
		shell,
		rootKey,
		rel: selectedRel,
		diff: previews[selectedRel]?.diff ?? '',
		onMutated,
	});

	// info 挂载后聚焦浮层，使 ↑/↓ 文件导览与 Esc 关闭立即可用
	useEffect(() => {
		containerRef.current?.focus();
	}, []);

	/** 键盘导览：↑/↓ 切换选中文件，Escape 关闭视图 */
	const onKeyDown = useCallback(
		(e: ReactKeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				onClose();
				return;
			}
			if (rels.length === 0) {
				return;
			}
			const idx = rels.indexOf(selectedRel);
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				setSelectedRel(rels[Math.min(rels.length - 1, idx + 1)] ?? selectedRel);
			} else if (e.key === 'ArrowUp') {
				e.preventDefault();
				setSelectedRel(rels[idx < 0 ? rels.length - 1 : Math.max(0, idx - 1)] ?? selectedRel);
			}
		},
		[rels, selectedRel, onClose],
	);

	// 当前选中文件的预览（loading / binary / 空预览据此分支）
	const current = previews[selectedRel];

	return (
		<div className="ref-scm-multidiff" data-testid="scm-multidiff-view" ref={containerRef} tabIndex={-1} onKeyDown={onKeyDown}>
			<div className="ref-scm-multidiff__bar">
				<span className="ref-scm-multidiff__title">{t('scm.multiDiffTitle')}</span>
				<span className="ref-scm-multidiff__count">{rels.length}</span>
				{error ? <span className="ref-scm-multidiff__err">{error}</span> : null}
				<button type="button" className="ref-scm-multidiff__btn" onClick={onClose}>
					{t('common.close')}
				</button>
			</div>
			<div className="ref-scm-multidiff__body">
				{rels.length === 0 ? (
					<div className="ref-scm-multidiff__empty">{t('scm.multiDiffEmpty')}</div>
				) : (
					<>
						<div className="ref-scm-multidiff-files" role="listbox" aria-label={t('scm.multiDiffTitle')}>
							{rels.map((rel) => {
								const st = pathStatus?.[rel];
								const label = st?.label ?? '';
								const normalizedRel = rel.replace(/\\/g, '/');
								const fileName = normalizedRel.split('/').pop() ?? normalizedRel;
								const dir = normalizedRel.split('/').slice(0, -1).join('/');
								return (
									<button
										key={rel}
										type="button"
										role="option"
										aria-selected={rel === selectedRel}
										className={`ref-scm-multidiff-file ${rel === selectedRel ? 'is-selected' : ''}`}
										onClick={() => setSelectedRel(rel)}
										title={rel}
									>
										<span className="ref-scm-multidiff-file-icon" aria-hidden>
											<FileTypeIcon fileName={fileName} isDirectory={false} />
										</span>
										<span className="ref-scm-multidiff-file-main">
											<span className="ref-scm-multidiff-file-name">{fileName}</span>
											<span className="ref-scm-multidiff-file-dir">{dir}</span>
										</span>
										{label ? <span className={`ref-scm-badge ${commitStatusBadgeClass(label)}`}>{label}</span> : null}
									</button>
								);
							})}
						</div>
						<div className="ref-scm-multidiff-diff-pane">
							{loading && !current ? <div className="ref-scm-multidiff-hint">{t('common.loading')}</div> : null}
							{current?.isBinary ? <div className="ref-scm-multidiff-hint">{t('app.gitBinary')}</div> : null}
							{current && !current.isBinary && current.diff && lineStage.hunks.length > 0 ? (
								<>
									<div className="ref-scm-multidiff-filebar">
										<button
											type="button"
											className="ref-scm-multidiff-hunk-btn"
											disabled={lineStage.busy}
											onClick={() => void lineStage.unstageFile()}
										>
											{lineStage.busy ? t('common.loading') : t('scm.multiDiffUnstageFile')}
										</button>
										<button
											type="button"
											className="ref-scm-multidiff-hunk-btn is-danger"
											disabled={lineStage.busy}
											onClick={() => {
												if (window.confirm(t('scm.multiDiffRevertConfirm'))) {
													void lineStage.revertFile();
												}
											}}
										>
											{lineStage.busy ? t('common.loading') : t('scm.multiDiffRevertFile')}
										</button>
									</div>
									<ScmLineStageDiff stage={lineStage} relPath={selectedRel} />
								</>
							) : null}
							{current && !current.isBinary && current.diff && lineStage.hunks.length === 0 ? (
								<MultiDiffFileDiff diff={current.diff} relPath={selectedRel} />
							) : null}
							{current && !current.isBinary && !current.diff ? (
								<div className="ref-scm-multidiff-hint">{t('app.gitNoPreview')}</div>
							) : null}
							{!loading && !current ? <div className="ref-scm-multidiff-hint">{t('app.gitNoPreview')}</div> : null}
						</div>
					</>
				)}
			</div>
		</div>
	);
});

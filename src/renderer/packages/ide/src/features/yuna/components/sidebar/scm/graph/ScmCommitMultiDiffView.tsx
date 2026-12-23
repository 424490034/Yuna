/**
 * ScmCommitMultiDiffView — 提交级多文件差异浮层：左侧变更文件列表，右侧只读 unified diff。
 *
 * 文件列表经 git:showCommit 拉取，选中文件经 git:commitDiff 按需拉取；
 * 视图只读，键盘 ↑/↓ 切换文件，Esc 关闭。
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useI18n } from '../../../../../../../../agent-chat/src/i18n';
import { MultiDiffFileDiff } from '../../../editor/ScmMultiDiffFileDiff';
import { ScmCommitDiffFileList } from './ScmCommitDiffFileList';
import type { GraphFileChange, GraphShell } from '../../../../../../../../agent-chat/src/components/sidebar/scm/graph/types';
import './scmCommitDiff.css';

/** git:showCommit 响应（仅取本视图所需字段） */
interface CommitDetailResponse {
	/** 是否成功 */
	ok?: boolean;
	/** 错误文本 */
	error?: string;
	/** 提交概要 */
	commit?: { subject?: string };
	/** 变更文件列表 */
	files?: GraphFileChange[];
}

/** git:commitDiff 响应 */
interface CommitDiffResponse {
	/** 是否成功 */
	ok?: boolean;
	/** 错误文本 */
	error?: string;
	/** unified diff 文本 */
	diff?: string;
	/** 是否二进制文件 */
	isBinary?: boolean;
}

/** 当前文件 diff 结果 */
interface DiffState {
	/** 所属文件路径 */
	rel: string;
	/** unified diff 文本 */
	diff: string;
	/** 是否二进制文件 */
	isBinary: boolean;
}

/** 提交级多文件差异浮层属性 */
export interface ScmCommitMultiDiffViewProps {
	/** shell 调用入口 */
	shell: GraphShell | undefined;
	/** 目标根（main / 参考根 rootKey） */
	rootKey: string;
	/** 提交 hash */
	hash: string;
	/** 关闭视图 */
	onClose(): void;
}

/** 提交级多文件差异浮层 */
export function ScmCommitMultiDiffView({ shell, rootKey, hash, onClose }: ScmCommitMultiDiffViewProps) {
	const { t } = useI18n();
	// 浮层容器（挂载后聚焦以接收键盘导航）
	const containerRef = useRef<HTMLDivElement | null>(null);
	// 变更文件列表
	const [files, setFiles] = useState<GraphFileChange[]>([]);
	// 提交概要
	const [subject, setSubject] = useState('');
	// 文件列表加载中
	const [listLoading, setListLoading] = useState(false);
	// 文件列表错误
	const [listError, setListError] = useState('');
	// 当前选中文件
	const [selectedRel, setSelectedRel] = useState('');
	// 当前文件 diff
	const [diffState, setDiffState] = useState<DiffState | null>(null);
	// 当前文件 diff 加载中
	const [diffLoading, setDiffLoading] = useState(false);
	// 当前文件 diff 错误
	const [diffError, setDiffError] = useState('');

	// 拉取提交变更文件列表，并维持选中文件有效
	useEffect(() => {
		if (!shell) {
			setFiles([]);
			setSubject('');
			setListError('');
			setSelectedRel('');
			setListLoading(false);
			return;
		}
		let disposed = false;
		setListLoading(true);
		setListError('');
		void (async () => {
			try {
				const r = (await shell.invoke('git:showCommit', hash, rootKey)) as CommitDetailResponse | null;
				if (disposed) {
					return;
				}
				if (r?.ok === false) {
					setFiles([]);
					setSelectedRel('');
					setListError(r.error || t('scm.errAction'));
					return;
				}
				const list = Array.isArray(r?.files) ? r.files : [];
				setSubject(r?.commit?.subject ?? '');
				setFiles(list);
				setSelectedRel((prev) => (list.some((file) => file.rel === prev) ? prev : list[0]?.rel ?? ''));
			} catch (e) {
				if (disposed) {
					return;
				}
				setFiles([]);
				setSelectedRel('');
				setListError(e instanceof Error ? e.message : String(e));
			} finally {
				if (!disposed) {
					setListLoading(false);
				}
			}
		})();
		return () => {
			disposed = true;
		};
	}, [shell, rootKey, hash, t]);

	// 拉取选中文件 diff（迟到响应丢弃）
	useEffect(() => {
		if (!shell || !selectedRel) {
			setDiffState(null);
			setDiffError('');
			setDiffLoading(false);
			return;
		}
		let disposed = false;
		setDiffState(null);
		setDiffError('');
		setDiffLoading(true);
		void (async () => {
			try {
				const r = (await shell.invoke('git:commitDiff', hash, selectedRel, rootKey)) as CommitDiffResponse | null;
				if (disposed) {
					return;
				}
				if (r?.ok !== true) {
					setDiffError(r?.error || t('scm.errAction'));
					return;
				}
				setDiffState({ rel: selectedRel, diff: r.diff ?? '', isBinary: Boolean(r.isBinary) });
			} catch (e) {
				if (!disposed) {
					setDiffError(e instanceof Error ? e.message : String(e));
				}
			} finally {
				if (!disposed) {
					setDiffLoading(false);
				}
			}
		})();
		return () => {
			disposed = true;
		};
	}, [shell, rootKey, hash, selectedRel, t]);

	// 挂载后聚焦浮层，使文件导览与关闭立即可用
	useEffect(() => {
		containerRef.current?.focus();
	}, []);

	// 键盘导航：↑/↓ 切换文件，Escape 关闭
	const onKeyDown = useCallback(
		(e: ReactKeyboardEvent<HTMLDivElement>) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				onClose();
				return;
			}
			if (files.length === 0) {
				return;
			}
			const index = files.findIndex((file) => file.rel === selectedRel);
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				const next = files[Math.min(files.length - 1, index + 1)];
				if (next) {
					setSelectedRel(next.rel);
				}
			} else if (e.key === 'ArrowUp') {
				e.preventDefault();
				const next = files[index <= 0 ? files.length - 1 : index - 1];
				if (next) {
					setSelectedRel(next.rel);
				}
			}
		},
		[files, selectedRel, onClose],
	);

	// 仅展示与当前选中文件匹配的 diff（避免切换瞬间残留上一个文件）
	const current = diffState && diffState.rel === selectedRel ? diffState : null;
	// 当前 diff 内容是否可渲染
	const showDiff = !diffLoading && !diffError && current !== null && !current.isBinary && Boolean(current.diff);

	return (
		<div
			className="ref-scm-multidiff ref-scm-commitdiff"
			data-testid="scm-commit-multidiff-view"
			ref={containerRef}
			tabIndex={-1}
			onKeyDown={onKeyDown}
		>
			<div className="ref-scm-multidiff__bar">
				<span className="ref-scm-multidiff__title">{t('scm.multiDiffTitle')}</span>
				<span className="ref-scm-commitdiff__hash">{hash.slice(0, 7)}</span>
				{subject ? <span className="ref-scm-commitdiff__subject">{subject}</span> : null}
				<button type="button" className="ref-scm-multidiff__btn" onClick={onClose}>
					{t('common.close')}
				</button>
			</div>
			<div className="ref-scm-multidiff__body">
				{listLoading && files.length === 0 ? (
					<div className="ref-scm-multidiff__empty">{t('common.loading')}</div>
				) : null}
				{!listLoading && listError ? <div className="ref-scm-multidiff__empty">{listError}</div> : null}
				{!listLoading && !listError && files.length === 0 ? (
					<div className="ref-scm-multidiff__empty">{t('scm.noFiles')}</div>
				) : null}
				{files.length > 0 ? (
					<>
						<ScmCommitDiffFileList files={files} selectedRel={selectedRel} onSelect={setSelectedRel} />
						<div className="ref-scm-multidiff-diff-pane">
							{diffLoading ? <div className="ref-scm-multidiff-hint">{t('common.loading')}</div> : null}
							{diffError ? <div className="ref-scm-multidiff-hint">{diffError}</div> : null}
							{!diffLoading && !diffError && current?.isBinary ? (
								<div className="ref-scm-multidiff-hint">{t('app.gitBinary')}</div>
							) : null}
							{showDiff && current ? <MultiDiffFileDiff diff={current.diff} relPath={selectedRel} /> : null}
							{!diffLoading && !diffError && current && !current.isBinary && !current.diff ? (
								<div className="ref-scm-multidiff-hint">{t('app.gitNoPreview')}</div>
							) : null}
						</div>
					</>
				) : null}
			</div>
		</div>
	);
}

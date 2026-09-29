/**
 * SCM 合并编辑器（冲突解决）：三栏隔离模型承载共同祖先 / 当前 / 传入三方内容。
 *
 * 与普通双栏 diff 的差异：三方各自使用独立内存模型（不进入编辑器 tab 池、不共享
 * 共享模型缓冲），因此在本编辑器内的编辑不会回写到任何已打开的同名文件 tab；
 * 落盘只经「保存」显式走 fs:writeFile，解决冲突后经 git:stageFile 标记已解决。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
import type { TFunction } from '../../i18n';

type Shell = NonNullable<Window['yunaShell']>;

/** 合并编辑器入参 */
export interface ScmMergeEditorProps {
	shell: Shell | undefined;
	/** 目标仓库根键 */
	rootKey: string;
	/** 冲突文件的工作区相对路径 */
	relPath: string;
	/** 传入 ref（分支名/提交）；缺省取合并中的 MERGE_HEAD */
	theirs?: string;
	t: TFunction;
	/** 关闭编辑器 */
	onClose: () => void;
	/** 保存并标记已解决成功后回调（父层刷新 Git 状态） */
	onResolved?: () => void;
}

/** 单栏模型唯一 URI（合并过程内唯一，避免与任何 tab 共享模型） */
const makeUri = (role: string, relPath: string): monaco.Uri =>
	monaco.Uri.parse(`git-merge:///${role}/${relPath}`);

/** 冲突标记占位计数（用于提示残留未清理的冲突块） */
function countMarkers(text: string): number {
	return (text.match(/^(<{7}|={7}|>{7})/gm) ?? []).length;
}

/** SCM 合并编辑器组件 */
export const ScmMergeEditor: React.FC<ScmMergeEditorProps> = ({
	shell,
	rootKey,
	relPath,
	theirs,
	t,
	onClose,
	onResolved,
}) => {
	const baseRefEl = useRef<HTMLDivElement | null>(null);
	const oursRefEl = useRef<HTMLDivElement | null>(null);
	const theirsRefEl = useRef<HTMLDivElement | null>(null);
	const modelsRef = useRef<monaco.editor.ITextModel[]>([]);
	const oursEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
	// 中间栏（当前侧）内容：保存与残留冲突检查的数据源
	const [oursText, setOursText] = useState('');
	const [loading, setLoading] = useState(true);
	const [loadError, setLoadError] = useState('');
	const [saving, setSaving] = useState(false);
	const [resolving, setResolving] = useState(false);
	// 合并双方 ref（保存时用于提示/日志，仅展示）
	const [refs, setRefs] = useState<{ baseRef: string; oursRef: string; theirsRef: string }>({
		baseRef: '',
		oursRef: '',
		theirsRef: '',
	});

	/** 拉取三方内容并建三栏编辑器（模型为合并过程私有不入 tab 池） */
	useEffect(() => {
		let disposed = false;
		if (!shell) {
			return;
		}
		setLoading(true);
		setLoadError('');
		void (async () => {
			try {
				const r = (await shell.invoke('git:mergeInfo', { relPath, theirs, rootKey })) as {
					ok?: boolean;
					error?: string;
					baseRef?: string;
					oursRef?: string;
					theirsRef?: string;
					baseContent?: string;
					oursContent?: string;
					theirsContent?: string;
				};
				if (disposed) {
					return;
				}
				if (!r?.ok) {
					setLoadError(r?.error || t('app.commitGenericError'));
					setLoading(false);
					return;
				}
				setRefs({
					baseRef: r.baseRef ?? '',
					oursRef: r.oursRef ?? '',
					theirsRef: r.theirsRef ?? '',
				});
				const language = relPath.endsWith('.ts')
					? 'typescript'
					: relPath.endsWith('.tsx')
						? 'typescriptreact'
						: relPath.endsWith('.js')
							? 'javascript'
							: relPath.endsWith('.json')
								? 'json'
								: 'plaintext';
				const baseModel = monaco.editor.createModel(
					r.baseContent ?? '',
					language,
					makeUri('base', relPath)
				);
				const oursModel = monaco.editor.createModel(r.oursContent ?? '', language, makeUri('ours', relPath));
				const theirsModel = monaco.editor.createModel(
					r.theirsContent ?? '',
					language,
					makeUri('theirs', relPath)
				);
				modelsRef.current = [baseModel, oursModel, theirsModel];
				setOursText(oursModel.getValue());
				if (baseRefEl.current) {
					monaco.editor.create(baseRefEl.current, {
						model: baseModel,
						readOnly: true,
						theme: 'vs-dark',
						automaticLayout: true,
					});
				}
				if (theirsRefEl.current) {
					monaco.editor.create(theirsRefEl.current, {
						model: theirsModel,
						readOnly: true,
						theme: 'vs-dark',
						automaticLayout: true,
					});
				}
				if (oursRefEl.current) {
					const editor = monaco.editor.create(oursRefEl.current, {
						model: oursModel,
						theme: 'vs-dark',
						automaticLayout: true,
					});
					oursEditorRef.current = editor;
					editor.onDidChangeModelContent(() => setOursText(editor.getValue()));
				}
				setLoading(false);
			} catch (e) {
				if (!disposed) {
					setLoadError(e instanceof Error ? e.message : String(e));
					setLoading(false);
				}
			}
		})();
		return () => {
			disposed = true;
			oursEditorRef.current = null;
			// info 合并过程私有模型：随组件卸载一并销毁，不进入 tab 池也不落盘
			for (const m of modelsRef.current) {
				m.dispose();
			}
			modelsRef.current = [];
		};
	}, [shell, rootKey, relPath, theirs, t]);

	/** 残留冲突标记数（>0 时阻断标记已解决） */
	const remainingMarkers = useMemo(() => countMarkers(oursText), [oursText]);

	/** 保存中间栏内容到工作区文件（显式落盘，不回写其他 tab） */
	const handleSave = useCallback(async () => {
		if (!shell || saving) {
			return;
		}
		setSaving(true);
		try {
			// info fs:writeFile 为位置参数契约（路径、内容、编码、options），rootKey 走 options
			const r = (await shell.invoke('fs:writeFile', relPath, oursText, '', { rootKey })) as {
				ok?: boolean;
				error?: string;
			};
			if (!r?.ok) {
				setLoadError(r?.error || t('app.commitGenericError'));
			}
		} finally {
			setSaving(false);
		}
	}, [shell, rootKey, relPath, oursText, saving, t]);

	/** 标记为已解决：先落盘再暂存该文件（暂存即视为已解决） */
	const handleResolve = useCallback(async () => {
		if (!shell || resolving || remainingMarkers > 0) {
			return;
		}
		setResolving(true);
		try {
			// info fs:writeFile 为位置参数契约（路径、内容、编码、options），rootKey 走 options
			const write = (await shell.invoke('fs:writeFile', relPath, oursText, '', { rootKey })) as {
				ok?: boolean;
				error?: string;
			};
			if (!write?.ok) {
				setLoadError(write?.error || t('app.commitGenericError'));
				return;
			}
			const stage = (await shell.invoke('git:stageFile', relPath, rootKey)) as { ok?: boolean; error?: string };
			if (!stage?.ok) {
				setLoadError(stage?.error || t('app.commitGenericError'));
				return;
			}
			onResolved?.();
			onClose();
		} finally {
			setResolving(false);
		}
	}, [shell, rootKey, relPath, oursText, resolving, remainingMarkers, onResolved, onClose, t]);

	return (
		<div className="ref-scm-merge" data-testid="scm-merge-editor">
			<div className="ref-scm-merge__bar">
				<span className="ref-scm-merge__title" title={relPath}>
					{t('scm.mergeEditorTitle', { path: relPath })}
				</span>
				<span className="ref-scm-merge__refs">
					{refs.baseRef ? `base ${refs.baseRef.slice(0, 8)}` : 'base —'} · {refs.oursRef.slice(0, 8)} ·{' '}
					{refs.theirsRef ? refs.theirsRef.slice(0, 8) : 'theirs —'}
				</span>
				{remainingMarkers > 0 ? (
					<span className="ref-scm-merge__warn">{t('scm.mergeRemainingMarkers', { count: remainingMarkers })}</span>
				) : null}
				{loadError ? <span className="ref-scm-merge__err">{loadError}</span> : null}
				<button
					type="button"
					className="ref-scm-merge__btn"
					disabled={saving || loading}
					onClick={() => void handleSave()}
				>
					{saving ? t('scm.mergeSaving') : t('scm.mergeSave')}
				</button>
				<button
					type="button"
					className="ref-scm-merge__btn ref-scm-merge__btn--primary"
					disabled={resolving || saving || loading || remainingMarkers > 0}
					onClick={() => void handleResolve()}
					data-testid="scm-merge-resolve"
				>
					{resolving ? t('scm.mergeResolving') : t('scm.mergeResolve')}
				</button>
				<button type="button" className="ref-scm-merge__btn" onClick={onClose}>
					{t('common.close')}
				</button>
			</div>
			<div className="ref-scm-merge__body">
				<div className="ref-scm-merge__pane">
					<div className="ref-scm-merge__paneTitle">{t('scm.mergeBaseTitle')}</div>
					<div className="ref-scm-merge__editor" ref={baseRefEl} />
				</div>
				<div className="ref-scm-merge__pane">
					<div className="ref-scm-merge__paneTitle">{t('scm.mergeOursTitle')}</div>
					<div className="ref-scm-merge__editor" ref={oursRefEl} />
				</div>
				<div className="ref-scm-merge__pane">
					<div className="ref-scm-merge__paneTitle">{t('scm.mergeTheirsTitle')}</div>
					<div className="ref-scm-merge__editor" ref={theirsRefEl} />
				</div>
			</div>
		</div>
	);
};

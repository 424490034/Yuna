/**
 * SCM 合并编辑器（冲突解决）：Base / Current / Incoming 三栏只读输入上方，
 * 可编辑 Result 栏下方承载最终内容；接受操作按三方冲突区块生成结果。
 *
 * 三方各自使用独立内存模型（不进入编辑器 tab 池），编辑只回写到 Result 模型；
 * 落盘只经「保存」显式走 fs:writeFile，解决冲突后经 git:markResolved 标记已解决。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import { mergeBoth } from './mergeEditor/conflictHunks';
import { countMergeMarkers, languageForPath, makeMergeUri } from './mergeEditor/editorHelpers';
import { operationLabel } from './mergeEditor/mergeLabels';
import { MergePanes } from './mergeEditor/MergePanes';
import { MergeToolbar } from './mergeEditor/MergeToolbar';
import { useMergeStages } from './mergeEditor/useMergeStages';
import type { MergePaneLabels, Shell } from './mergeEditor/types';
import './mergeEditor/mergeEditor.css';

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
	const resultRefEl = useRef<HTMLDivElement | null>(null);
	const resultEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
	const editorsRef = useRef<monaco.editor.IStandaloneCodeEditor[]>([]);
	const modelsRef = useRef<monaco.editor.ITextModel[]>([]);
	const { session, loading, error, setError } = useMergeStages({ shell, rootKey, relPath, theirs, t });
	const [resultText, setResultText] = useState('');
	const [saving, setSaving] = useState(false);
	const [resolving, setResolving] = useState(false);
	// info 官方服务图终态标记：未落定前不创建模型与编辑器
	const [serviceGraphReady, setServiceGraphReady] = useState(false);

	// info 会话就绪后创建四份进程内模型与编辑器；卸载或重载时统一销毁
	useEffect(() => {
		if (!session || !serviceGraphReady) {
			return;
		}
		const language = languageForPath(relPath);
		const baseModel = monaco.editor.createModel(session.base, language, makeMergeUri('base', relPath));
		const oursModel = monaco.editor.createModel(session.ours, language, makeMergeUri('ours', relPath));
		const theirsModel = monaco.editor.createModel(session.theirs, language, makeMergeUri('theirs', relPath));
		const resultModel = monaco.editor.createModel(session.ours, language, makeMergeUri('result', relPath));
		modelsRef.current = [baseModel, oursModel, theirsModel, resultModel];
		setResultText(session.ours);
		const createEditor = (
			element: HTMLDivElement | null,
			model: monaco.editor.ITextModel,
			readOnly: boolean,
		): monaco.editor.IStandaloneCodeEditor | null =>
			element
				? monaco.editor.create(element, { model, readOnly, theme: 'vs-dark', automaticLayout: true })
				: null;
		const baseEditor = createEditor(baseRefEl.current, baseModel, true);
		const oursEditor = createEditor(oursRefEl.current, oursModel, true);
		const theirsEditor = createEditor(theirsRefEl.current, theirsModel, true);
		const resultEditor = createEditor(resultRefEl.current, resultModel, false);
		editorsRef.current = [baseEditor, oursEditor, theirsEditor, resultEditor].filter(
			(editor): editor is monaco.editor.IStandaloneCodeEditor => editor !== null,
		);
		resultEditorRef.current = resultEditor;
		const changeSub = resultEditor?.onDidChangeModelContent(() => setResultText(resultEditor.getValue()));
		return () => {
			changeSub?.dispose();
			resultEditorRef.current = null;
			for (const editor of editorsRef.current) {
				editor.dispose();
			}
			editorsRef.current = [];
			for (const model of modelsRef.current) {
				model.dispose();
			}
			modelsRef.current = [];
		};
	}, [session, relPath, serviceGraphReady]);

	// info 等官方 initialize 终态后再创建编辑器；订阅语义保证 failed 迟到落定后仍会放行
	useEffect(() => {
		let unsubscribe: (() => void) | null = null;
		let disposed = false;
		void import('../../extensions/monacoServiceGraphReady').then((mod) => {
			if (disposed) {
				return;
			}
			unsubscribe = mod.subscribeMonacoServiceGraphReady((ok) => setServiceGraphReady(ok));
		});
		return () => {
			disposed = true;
			unsubscribe?.();
		};
	}, []);
	/** 用整段替换写入结果模型（保留撤销栈） */
	const applyResult = useCallback((text: string) => {
		const model = resultEditorRef.current?.getModel();
		if (!model) {
			setResultText(text);
			return;
		}
		model.pushEditOperations([], [{ range: model.getFullModelRange(), text }], () => null);
		setResultText(model.getValue());
	}, []);
	const base = session?.base ?? '';
	const ours = session?.ours ?? '';
	const theirsContent = session?.theirs ?? '';
	const hasTheirs = session?.hasTheirs === true;
	/** 结果栏当前内容（编辑器优先，避免状态尚未同步） */
	const readResult = useCallback(
		() => resultEditorRef.current?.getValue() ?? resultText,
		[resultText],
	);

	/** 残留冲突标记数（>0 时阻断标记已解决） */
	const remainingMarkers = useMemo(() => countMergeMarkers(resultText), [resultText]);
	/** 各栏标题（含来源符号） */
	const labels = useMemo<MergePaneLabels>(
		() => ({
			base: `${t('scm.mergeBaseTitle')} · ${session?.baseLabel || 'BASE'}`,
			ours: `${t('scm.mergeOursTitle')} · ${session?.oursLabel || 'HEAD'}`,
			theirs: `${t('scm.mergeTheirsTitle')} · ${session?.theirsLabel || '—'}`,
			result: t('scm.mergeResultTitle'),
		}),
		[session, t],
	);

	/** 接受当前侧：结果恢复为当前阶段内容 */
	const handleAcceptCurrent = useCallback(() => applyResult(ours), [applyResult, ours]);

	/** 接受传入侧：结果整体替换为传入阶段内容 */
	const handleAcceptIncoming = useCallback(() => {
		if (hasTheirs) {
			applyResult(theirsContent);
		}
	}, [applyResult, hasTheirs, theirsContent]);

	/** 接受双方：冲突区块按当前在前、传入在后拼接 */
	const handleAcceptBoth = useCallback(() => {
		if (hasTheirs) {
			applyResult(mergeBoth(base, ours, theirsContent));
		}
	}, [applyResult, base, ours, hasTheirs, theirsContent]);

	/** 重置结果：回到加载时的当前阶段内容 */
	const handleReset = useCallback(() => applyResult(ours), [applyResult, ours]);
	/** 保存结果到工作区文件（显式落盘，不回写其他 tab） */
	const handleSave = useCallback(async () => {
		if (!shell || saving) {
			return;
		}
		setSaving(true);
		try {
			// info fs:writeFile 为位置参数契约（路径、内容、编码、options），rootKey 走 options
			const resp = (await shell.invoke('fs:writeFile', relPath, readResult(), '', { rootKey })) as {
				ok?: boolean;
				error?: string;
			};
			if (!resp?.ok) {
				setError(resp?.error || t('app.commitGenericError'));
			}
		} finally {
			setSaving(false);
		}
	}, [shell, rootKey, relPath, readResult, saving, setError, t]);

	/** 标记为已解决：先落盘再暂存该文件（暂存即视为已解决） */
	const handleResolve = useCallback(async () => {
		if (!shell || resolving || remainingMarkers > 0) {
			return;
		}
		setResolving(true);
		try {
			const content = readResult();
			// info fs:writeFile 为位置参数契约（路径、内容、编码、options），rootKey 走 options
			const write = (await shell.invoke('fs:writeFile', relPath, content, '', { rootKey })) as {
				ok?: boolean;
				error?: string;
			};
			if (!write?.ok) {
				setError(write?.error || t('app.commitGenericError'));
				return;
			}
			const mark = (await shell.invoke('git:markResolved', { rel: relPath }, rootKey)) as {
				ok?: boolean;
				error?: string;
			};
			if (!mark?.ok) {
				const unknownAction = String(mark?.error ?? '').includes('unknown-ide-git-action');
				if (!unknownAction) {
					setError(mark?.error || t('app.commitGenericError'));
					return;
				}
				const stage = (await shell.invoke('git:stageFile', relPath, rootKey)) as { ok?: boolean; error?: string };
				if (!stage?.ok) {
					setError(stage?.error || t('app.commitGenericError'));
					return;
				}
			}
			onResolved?.();
			onClose();
		} finally {
			setResolving(false);
		}
	}, [shell, rootKey, relPath, readResult, resolving, remainingMarkers, onResolved, onClose, setError, t]);

	return (
		<div className="ref-scm-merge" data-testid="scm-merge-editor">
			<MergeToolbar
				relPath={relPath}
				operation={operationLabel(session?.operation ?? '', t)}
				refs={{
					base: session?.baseLabel || 'BASE',
					ours: session?.oursLabel || 'HEAD',
					theirs: session?.theirsLabel || '',
				}}
				remainingMarkers={remainingMarkers}
				error={error}
				loading={loading}
				saving={saving}
				resolving={resolving}
				canAcceptTheirs={hasTheirs}
				t={t}
				onAcceptCurrent={handleAcceptCurrent}
				onAcceptIncoming={handleAcceptIncoming}
				onAcceptBoth={handleAcceptBoth}
				onReset={handleReset}
				onSave={() => void handleSave()}
				onResolve={() => void handleResolve()}
				onClose={onClose}
			/>
			{session ? (
				<MergePanes
					baseRef={baseRefEl}
					oursRef={oursRefEl}
					theirsRef={theirsRefEl}
					resultRef={resultRefEl}
					labels={labels}
				/>
			) : (
				<div className="ref-scm-merge__empty">{loading ? t('common.loading') : ''}</div>
			)}
		</div>
	);
};

import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import { useI18n } from '../../i18n';
import type { ContentSearchFileGroup } from '../../hooks/useContentSearch';
import { buildTextReplacer, type TextReplaceOptions } from '../../utils/contentReplaceUtils';

type Shell = NonNullable<Window['yunaShell']>;

type Props = {
	shell: Shell | undefined;
	/** 参与预览的文件分组（替换范围） */
	files: ContentSearchFileGroup[];
	/** 替换选项（query/replacement/开关） */
	replaceOptions: TextReplaceOptions;
	/** 确认执行（父层负责全部替换执行与收尾） */
	onConfirm: () => void | Promise<void>;
	/** 取消预览 */
	onCancel: () => void;
};

/** 单文件预览载荷 */
interface PreviewEntry {
	group: ContentSearchFileGroup;
	original: string;
	modified: string;
	count: number;
	/** 读取失败/二进制/无命中等不可替换原因 */
	skipReason: string | null;
}

/** 语言推断（与编辑器 languageFromFilePath 同语义的轻量版，预览着色用） */
function languageOf(rel: string): string | undefined {
	const ext = rel.split('.').pop()?.toLowerCase() ?? '';
	switch (ext) {
		case 'ts':
			return 'typescript';
		case 'tsx':
			return 'typescript';
		case 'js':
		case 'mjs':
		case 'cjs':
			return 'javascript';
		case 'jsx':
			return 'javascript';
		case 'json':
			return 'json';
		case 'css':
			return 'css';
		case 'html':
			return 'html';
		case 'md':
			return 'markdown';
		case 'py':
			return 'python';
		case 'rs':
			return 'rust';
		case 'go':
			return 'go';
		case 'yml':
		case 'yaml':
			return 'yaml';
		default:
			return undefined;
	}
}

/**
 * 替换预览弹层：逐文件 Monaco DiffEditor（original=磁盘原文、modified=替换后文本），
 * 支持上一个/下一个翻阅；确认后由父层执行混合替换。
 */
export const SearchReplacePreview = memo(function SearchReplacePreview({
	shell,
	files,
	replaceOptions,
	onConfirm,
	onCancel,
}: Props) {
	const { t } = useI18n();
	const [entries, setEntries] = useState<PreviewEntry[]>([]);
	const [loading, setLoading] = useState(true);
	const [index, setIndex] = useState(0);
	const [confirming, setConfirming] = useState(false);

	/** 首次挂载：逐文件读盘并计算替换后文本 */
	useEffect(() => {
		let cancelled = false;
		void (async () => {
			const replacer = buildTextReplacer(replaceOptions);
			const list: PreviewEntry[] = [];
			for (const group of files) {
				let original = '';
				let skipReason: string | null = null;
				try {
					const r = (await shell?.invoke('fs:readFile', group.rel, { rootKey: group.rootKey })) as {
						ok?: boolean;
						content?: string;
						error?: string;
					};
					if (!r?.ok || typeof r.content !== 'string') {
						skipReason = r?.error ?? 'read-failed';
					} else {
						original = r.content;
					}
				} catch {
					skipReason = 'read-failed';
				}
				if (skipReason) {
					list.push({ group, original: '', modified: '', count: 0, skipReason });
					continue;
				}
				const { text, count } = replacer(original);
				list.push({ group, original, modified: text, count, skipReason: null });
			}
			if (cancelled) {
				return;
			}
			setEntries(list);
			setLoading(false);
			// 默认定位到首个有命中的文件
			const firstHit = list.findIndex((e) => e.count > 0);
			if (firstHit > 0) {
				setIndex(firstHit);
			}
		})();
		return () => {
			cancelled = true;
		};
		// info 替换选项或文件范围变化时重新读盘预览（与打开快照语义一致）
	}, [shell, files, replaceOptions]);

	/** 当前预览文件 */
	const current = entries[index] ?? null;
	/** 可替换文件总数（count>0） */
	const replaceable = useMemo(() => entries.filter((e) => e.count > 0), [entries]);

	/** 翻页：dir = +1/-1 */
	const step = useCallback((dir: number) => {
		setIndex((prev) => Math.min(entries.length - 1, Math.max(0, prev + dir)));
	}, [entries.length]);

	/** 确认执行（loading 门控期间不可重复提交） */
	const handleConfirm = useCallback(async () => {
		if (confirming) {
			return;
		}
		setConfirming(true);
		try {
			await onConfirm();
		} finally {
			setConfirming(false);
		}
	}, [confirming, onConfirm]);

	return (
		<div className="ref-search-preview-mask" onClick={onCancel}>
			<div className="ref-search-preview" onClick={(e) => e.stopPropagation()}>
				<div className="ref-search-preview-head">
					<span className="ref-search-preview-title">{t('search.previewTitle')}</span>
					<span className="ref-search-preview-meta">
						{t('search.previewSummary', {
							files: String(replaceable.length),
							count: String(replaceable.reduce((acc, e) => acc + e.count, 0)),
						})}
					</span>
					<div className="ref-search-preview-actions">
						<button type="button" disabled={entries.length === 0} onClick={() => step(-1)} title={t('search.prevFile')}>←</button>
						<span className="ref-search-preview-pos">{entries.length === 0 ? '0/0' : `${index + 1}/${entries.length}`}</span>
						<button type="button" disabled={entries.length === 0} onClick={() => step(1)} title={t('search.nextFile')}>→</button>
						<button type="button" className="ref-search-preview-confirm" disabled={loading || confirming || replaceable.length === 0} onClick={() => void handleConfirm()}>
							{confirming ? t('common.loading') : t('search.replaceConfirm')}
						</button>
						<button type="button" disabled={confirming} onClick={onCancel}>{t('common.cancel')}</button>
					</div>
				</div>
				{loading ? (
					<div className="ref-search-preview-body is-loading">{t('common.loading')}</div>
				) : current ? (
					<>
						{current.count > 0 ? (
							<DiffEditor
								key={`${current.group.rootKey}:${current.group.rel}`}
								height="100%"
								original={current.original}
								modified={current.modified}
								language={languageOf(current.group.rel)}
								theme="vs-dark"
								options={{
									readOnly: true,
									renderSideBySide: false,
									originalEditable: false,
									minimap: { enabled: false },
									scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
								}}
							/>
						) : (
							<div className="ref-search-preview-body is-loading">
								{current.skipReason ? t('search.previewSkip', { reason: current.skipReason }) : t('search.previewNoMatch')}
							</div>
						)}
					</>
				) : (
					<div className="ref-search-preview-body is-loading">{t('search.previewEmpty')}</div>
				)}
			</div>
		</div>
	);
});

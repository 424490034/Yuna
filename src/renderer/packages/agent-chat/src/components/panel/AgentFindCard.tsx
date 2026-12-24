/**
 * find 语义检索专用结果卡：按分数排序列出命中文件与段落，展示 τ/tokens/耗时/费用。
 *
 * 数据完全来自工具 details，缺失字段隐藏；details 不可解析时由调用方回退通用卡。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import {
	formatFindCost,
	formatFindElapsed,
	formatFindPassageRange,
	formatFindScore,
	formatFindThreshold,
	formatFindTokens,
	parseFindDetails,
	selectVisibleFindPassages,
	type FindHitView,
} from '../../utils/findResultDetails';
import { FileTypeIcon } from '../common/fileTypeIcons';

/** 组件参数 */
interface Props {
	/** find 工具真实 details（未知结构，由纯函数解析） */
	details: unknown;
	/** 点击命中文件打开编辑器并定位首个段落起始行 */
	onOpenFile?: (relPath: string, revealLine?: number) => void;
}

/** 取路径末段作为展示文件名 */
function fileBasename(path: string): string {
	const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
	return index >= 0 ? path.slice(index + 1) : path;
}

/** find 语义检索结果卡 */
export function AgentFindCard({ details, onOpenFile }: Props) {
	const { t } = useI18n();
	/** 解析后的详情视图：不可解析返回 null */
	const view = useMemo(() => parseFindDetails(details), [details]);
	/** 单个命中的段落展开态（按命中索引记录） */
	const [expandedHits, setExpandedHits] = useState<ReadonlySet<number>>(() => new Set<number>());

	/** 切换单个命中的段落展开态 */
	const toggleHit = useCallback((index: number) => {
		setExpandedHits((previous) => {
			const next = new Set(previous);
			if (next.has(index)) {
				next.delete(index);
			} else {
				next.add(index);
			}
			return next;
		});
	}, []);

	if (!view) {
		return null;
	}

	/** 头部件：仅在真实字段存在时生成 */
	const metaItems = [
		view.threshold !== undefined ? formatFindThreshold(view.threshold) : '',
		view.tokens !== undefined
			? t('agent.result.find.tokens', { count: formatFindTokens(view.tokens) })
			: '',
		view.elapsedMs !== undefined
			? t('agent.result.find.elapsed', { value: formatFindElapsed(view.elapsedMs) })
			: '',
		view.cost !== undefined
			? t('agent.result.find.cost', { value: formatFindCost(view.cost) })
			: '',
	].filter((item) => item !== '');

	/** 渲染单个命中文件与段落 */
	const renderHit = (hit: FindHitView, index: number) => {
		/** 当前命中是否展开全部段落 */
		const expanded = expandedHits.has(index);
		/** 可见段落与折叠数量 */
		const passageView = selectVisibleFindPassages(hit.passages, expanded);
		/** 首个段落起始行，供点击文件定位 */
		const firstLine = hit.passages.find((passage) => passage.start !== undefined)?.start;
		/** 展示文件名 */
		const name = hit.path ? fileBasename(hit.path) : t('agent.result.find.unknownFile');
		/** 文件相关度文本 */
		const scoreText = formatFindScore(hit.score);

		return (
			<div className="ref-find-hit" key={`${hit.path}:${index}`}>
				<div className="ref-result-card-line ref-find-hit-head">
					<span className="ref-result-card-file-ico" aria-hidden>
						<FileTypeIcon
							fileName={name}
							isDirectory={false}
							className="ref-result-card-ico-svg"
						/>
					</span>
					{onOpenFile && hit.path ? (
						<button
							type="button"
							className="ref-result-card-file-link ref-find-hit-path"
							title={hit.path}
							onClick={() => onOpenFile(hit.path, firstLine)}
						>
							{name}
						</button>
					) : (
						<span className="ref-result-card-fname ref-find-hit-path" title={hit.path}>
							{name}
						</span>
					)}
					{scoreText ? <span className="ref-find-meta ref-find-score">{scoreText}</span> : null}
				</div>
				{passageView.visible.map((passage, passageIndex) => {
					/** 段落行号范围 */
					const range = formatFindPassageRange(passage.start, passage.end);
					/** 段落相关度文本 */
					const passageScore = formatFindScore(passage.score);
					return (
						<div
							className="ref-result-card-line ref-find-passage"
							key={`${index}:${passageIndex}:${passage.start ?? ''}`}
						>
							{range ? (
								<span className="ref-result-card-lineno ref-find-passage-range">{range}</span>
							) : null}
							{passageScore ? (
								<span className="ref-find-passage-score">{passageScore}</span>
							) : null}
							{passage.snippet ? (
								<span className="ref-result-card-match">{passage.snippet}</span>
							) : null}
						</div>
					);
				})}
				{passageView.hiddenCount > 0 || expanded ? (
					<button
						type="button"
						className="ref-grep-more"
						aria-expanded={expanded}
						title={
							expanded
								? t('agent.result.find.collapsePassages')
								: t('agent.result.find.morePassages', { count: passageView.hiddenCount })
						}
						onClick={() => toggleHit(index)}
					>
						{expanded
							? t('agent.result.find.collapsePassages')
							: t('agent.result.find.morePassages', { count: passageView.hiddenCount })}
					</button>
				) : null}
			</div>
		);
	};

	return (
		<div className="ref-result-card ref-find-card" data-testid="agent-find-card">
			<div className="ref-result-card-line ref-find-head">
				<span className="ref-find-title">{t('agent.result.find.title')}</span>
				{view.query ? (
					<span className="ref-find-query" title={view.query}>
						{view.query}
					</span>
				) : null}
				{metaItems.map((item, index) => (
					<span className="ref-find-meta" key={`${index}:${item}`}>
						{item}
					</span>
				))}
			</div>
			{view.hits.length === 0 ? (
				<span className="ref-grep-empty">{t('agent.result.find.empty')}</span>
			) : (
				<div className="ref-find-hits">{view.hits.map(renderHit)}</div>
			)}
		</div>
	);
}

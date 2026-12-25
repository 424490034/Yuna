/**
 * Cursor 风格的 "Explored N files" 折叠分组（三态显示）。
 *
 * - `preview`：默认。head 下方留一段最小高度的滚动预览，活动行可粘底。
 * - `expanded`：用户主动展开，正文不限高，完全融入聊天流。
 * - `collapsed`：完全只剩 head 单行 summary。
 *
 * 自动行为：
 * - 同一回合内一旦下方出现 file_edit / 命令 / diff / 收尾 markdown 等
 *   （followingToolLikeWork=true）→ 自动切到 collapsed，把注意力让给工具卡片。
 * - liveTurn 由 true→false（回合结束）时：若仍非 collapsed，延迟自动 collapsed。
 * - 用户手动点击 toggle 后：不再自动覆盖，尊重用户选择。
 */
import {
	lazy,
	memo,
	Suspense,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent,
} from 'react';
import { defaultT, useI18nOptional } from '../../i18n';
import {
	truncateActivityResultLines,
	type ActivityGroupSegment,
	type ActivitySegment,
} from '../../utils/agentChatSegments';
import { resolveReadResultView } from '../../utils/readResultViewCore';
import { AnimatedHeightReveal } from '../common/AnimatedHeightReveal';
import { AgentMediaAttachments } from './media/AgentMediaAttachments';
// info 工具结果卡懒加载（与 ChatMarkdown 同因）：静态导入会把 agentResultMonaco →
// info extHostBoot → monaco 重包闭包带进轻量窗口的动态导入预取表
const AgentResultCard = lazy(() =>
	import('./AgentResultCard').then((mod) => ({ default: mod.AgentResultCard })),
);
// info 模块级预热：与 ChatMarkdown 同理，避免流式期间 Suspense 边界长时间挂起
void import('./AgentResultCard');

/** 活动结果卡默认可见行数，超出部分折叠到展开入口 */
const ACTIVITY_RESULT_MAX_VISIBLE_LINES = 8;

type DisplayState = 'collapsed' | 'preview' | 'expanded';

type Props = {
	group: ActivityGroupSegment;
	onOpenFile?: (relPath: string, revealLine?: number, revealEndLine?: number) => void;
	/** Agent 回合是否仍在进行中（awaitingReply && isLastMessage） */
	liveTurn?: boolean;
	/** 与 liveTurn 一致：仅实时生成时允许 AgentResultCard 逐行揭示 */
	animateLineReveal?: boolean;
	/**
	 * 本分组之后是否已渲染工具类片段（file_edit、命令围栏、diff 等）。
	 * 为 true 时自动切到 collapsed 单行 summary。
	 */
	followingToolLikeWork?: boolean;
	/**
	 * 本分组渲染在 AgentPreflightShell 内部。preflight 整体已经会在回合结束自动收起，
	 * 内部不需要再独立做「回合结束自动 collapse」/「followingToolLikeWork 自动 collapse」，
	 * 否则会产生「过程中展开 → 结束瞬间卷成单行」的视觉跳变。
	 */
	insideShell?: boolean;
};

export const AgentActivityGroup = memo(function AgentActivityGroup({
	group,
	onOpenFile,
	liveTurn = false,
	animateLineReveal = false,
	followingToolLikeWork = false,
	insideShell = false,
}: Props) {
	const [displayState, setDisplayState] = useState<DisplayState>(() => {
		if (!insideShell && followingToolLikeWork) {
			return 'collapsed';
		}
		return 'preview';
	});
	const userToggledRef = useRef(false);
	const prevLiveTurnRef = useRef(liveTurn);

	// 后续已出现工具块时：自动切到 collapsed（除非用户手动操作过）。preflight 内禁用此规则。
	useEffect(() => {
		if (insideShell) {
			return;
		}
		if (!followingToolLikeWork) {
			return;
		}
		if (userToggledRef.current) {
			return;
		}
		setDisplayState('collapsed');
	}, [followingToolLikeWork, insideShell]);

	// 整个 Agent 回合结束时若仍非 collapsed → 延迟收成 collapsed。preflight 内禁用此规则
	// （preflight 自身会自动收起，内部 group 不需要再单独折叠，避免视觉跳变）。
	useEffect(() => {
		const wasLive = prevLiveTurnRef.current;
		prevLiveTurnRef.current = liveTurn;

		if (insideShell) {
			return;
		}
		if (wasLive && !liveTurn && !userToggledRef.current) {
			const id = setTimeout(() => setDisplayState('collapsed'), 600);
			return () => clearTimeout(id);
		}
	}, [liveTurn, insideShell]);

	const bodyRef = useRef<HTMLDivElement>(null);
	const pinnedToBottomRef = useRef(true);

	// 监听滚动：如果用户往上滚（距底部 > 40px），暂停粘底；滚回底部则恢复
	const onBodyScroll = useCallback(() => {
		const el = bodyRef.current;
		if (!el) return;
		const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
		pinnedToBottomRef.current = distFromBottom < 40;
	}, []);

	// 内容变化时，若粘底且非 collapsed 则自动滚到最新
	useLayoutEffect(() => {
		if (displayState === 'collapsed' || !pinnedToBottomRef.current) return;
		const el = bodyRef.current;
		if (el) el.scrollTop = el.scrollHeight;
	}, [group.items, displayState]);

	// 切换显示态时重置粘底
	useEffect(() => {
		if (displayState !== 'collapsed') {
			pinnedToBottomRef.current = true;
			const el = bodyRef.current;
			if (el) el.scrollTop = el.scrollHeight;
		}
	}, [displayState]);

	/** 三态切换：preview → expanded → collapsed → expanded */
	const onToggle = useCallback(() => {
		userToggledRef.current = true;
		setDisplayState((s) => (s === 'expanded' ? 'collapsed' : 'expanded'));
	}, []);

	const isOpen = displayState !== 'collapsed';

	return (
		<div
			className={`ref-activity-group ${group.pending ? 'is-pending' : 'is-done'}`}
			data-state={displayState}
		>
			<button
				type="button"
				className="ref-activity-group-header"
				aria-expanded={isOpen}
				onClick={onToggle}
			>
				<span className="ref-activity-group-icon" aria-hidden>
					{group.pending ? <SpinnerIcon /> : <ExploreIcon />}
				</span>
				<span className="ref-activity-group-summary">{group.summary}</span>
				<span className="ref-activity-group-chevron" aria-hidden>
					<ChevronDown />
				</span>
			</button>

			<div className={`ref-activity-group-collapse ${isOpen ? 'is-open' : ''}`}>
				<div
					ref={bodyRef}
					className={`ref-activity-group-body ${group.pending || liveTurn ? 'ref-activity-group-body--live' : ''}`}
					onScroll={onBodyScroll}
				>
					{group.items.map((item, i) => (
						<ActivityRow
							key={i}
							item={item}
							onOpenFile={onOpenFile}
							animateLineReveal={animateLineReveal}
						/>
					))}
				</div>
			</div>
		</div>
	);
});

function ActivityRow({
	item,
	onOpenFile,
	animateLineReveal,
}: {
	item: ActivitySegment;
	onOpenFile?: (relPath: string, revealLine?: number, revealEndLine?: number) => void;
	animateLineReveal: boolean;
}) {
	const t = useI18nOptional()?.t ?? defaultT;
	const readLink = item.agentReadLink;
	/** read 结果分流视图：图片交给媒体附件，Markdown 不截断 */
	const readView = useMemo(
		() =>
			item.resultKind === 'read'
				? resolveReadResultView({
						...(item.agentReadLink?.path ? { path: item.agentReadLink.path } : {}),
						...(item.readContentType !== undefined
							? { contentType: item.readContentType }
							: {}),
						lines: item.resultLines ?? [],
						...(item.mediaPath !== undefined ? { mediaPath: item.mediaPath } : {}),
						...(item.displayTargets !== undefined
							? { displayTargets: item.displayTargets }
							: {}),
						...(item.mediaWidth !== undefined ? { width: item.mediaWidth } : {}),
						...(item.mediaHeight !== undefined ? { height: item.mediaHeight } : {}),
					})
				: null,
		[
			item.resultKind,
			item.agentReadLink?.path,
			item.readContentType,
			item.resultLines,
			item.mediaPath,
			item.displayTargets,
			item.mediaWidth,
			item.mediaHeight,
		],
	);
	/** read 图片元信息：仅在图片分流命中时提供给媒体附件 */
	const readImage = readView?.kind === 'image' ? readView.image : null;
	const hasResultCard = Boolean(
		item.resultLines &&
			item.resultKind &&
			(item.resultLines.length > 0 ||
				item.resultKind === 'search' ||
				readView?.kind === 'markdown') &&
			readView?.kind !== 'image',
	);
	/** 网页搜索详情：存在时展开体内渲染来源专用卡 */
	const hasWebSearch = Boolean(item.webSearch);
	const hasExpandableBody = Boolean(item.detail || hasResultCard || hasWebSearch);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const resultLines = item.resultLines ?? [];
	const resultKind = item.resultKind ?? 'plain';
	/** grep 结果由结果卡自行按文件/行折叠，活动组不再预截断 */
	const isGrepSearch = resultKind === 'search';
	/** read markdown 需要完整正文，不做行数截断 */
	const isReadMarkdown = readView?.kind === 'markdown';
	/** 结果行溢出预览：非 grep/markdown 默认只保留前 8 行 */
	const resultOverflow = useMemo(
		() =>
			isGrepSearch || isReadMarkdown
				? { visibleLines: resultLines, hiddenLineCount: 0, totalLineCount: resultLines.length }
				: truncateActivityResultLines(resultLines, ACTIVITY_RESULT_MAX_VISIBLE_LINES),
		[resultLines, isGrepSearch, isReadMarkdown],
	);
	/** 结果行展开状态：独立于行详情展开，避免与结果卡内置展开重复 */
	const [resultExpanded, setResultExpanded] = useState(false);
	const [expandedBody, setExpandedBody] = useState(false);
	const onToggleResultOverflow = useCallback(() => {
		setResultExpanded((v) => !v);
	}, []);
	const onToggleBody = useCallback(() => {
		setExpandedBody((v) => !v);
	}, []);
	const onToggleKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			onToggleBody();
		}
	}, [onToggleBody]);
	/** 结果卡实际渲染行：溢出展开时显示全部，否则仅显示前 8 行 */
	const visibleResultLines = resultExpanded ? resultLines : resultOverflow.visibleLines;
	/** 存在隐藏行或已展开时才展示溢出提示 */
	const shouldShowResultOverflow = resultOverflow.hiddenLineCount > 0 || resultExpanded;
	/** 溢出提示文案：折叠时显示剩余行数，展开时显示总行数 */
	const resultOverflowText = resultExpanded
		? t('agent.activity.resultTotalLines', { count: resultOverflow.totalLineCount })
		: t('agent.activity.resultHiddenLines', { count: resultOverflow.hiddenLineCount });
	/** 溢出展开按钮文案 */
	const resultOverflowToggleLabel = resultExpanded
		? t('agent.activity.resultCollapse')
		: t('agent.activity.resultExpand', { count: resultOverflow.hiddenLineCount });
	return (
		<div className={`ref-activity-group-row ref-activity-group-row--${item.status}`}>
			<div
				className={`ref-activity-group-row-top${hasExpandableBody ? ' ref-activity-group-row-top--toggle' : ''}`}
				role={hasExpandableBody ? 'button' : undefined}
				tabIndex={hasExpandableBody ? 0 : undefined}
				aria-expanded={hasExpandableBody ? expandedBody : undefined}
				aria-label={hasExpandableBody ? (expandedBody ? '收起详情' : '展开详情') : undefined}
				onClick={hasExpandableBody ? onToggleBody : undefined}
				onKeyDown={hasExpandableBody ? onToggleKeyDown : undefined}
			>
				<span className="ref-activity-group-row-dot-wrap" aria-hidden>
					<span className="ref-activity-group-row-dot" />
				</span>
				<div
					className={`ref-activity-group-row-main${hasExpandableBody ? ' ref-activity-group-row-main--toggle-head' : ''}`}
				>
					{hasExpandableBody ? (
						<span className="ref-activity-group-row-inline">
							{readLink && onOpenFile ? (
								<button
									type="button"
									className="ref-agent-activity-ref-link"
									onClick={(e) => {
										e.stopPropagation();
										onOpenFile(readLink.path, readLink.startLine, readLink.endLine);
									}}
								>
									{item.text}
								</button>
							) : (
								<span>{item.text}</span>
							)}
							<span
								className={`ref-activity-inline-chevron${expandedBody ? ' is-open' : ''}`}
								aria-hidden
							>
								<InlineChevron open={expandedBody} />
							</span>
							{item.summary ? (
								<span className="ref-agent-activity-summary">{item.summary}</span>
							) : null}
						</span>
					) : (
						<>
							<span className="ref-activity-group-row-text-cluster">
								{readLink && onOpenFile ? (
								<button
									type="button"
									className="ref-agent-activity-ref-link"
									onClick={(e) => {
										e.stopPropagation();
										onOpenFile(readLink.path, readLink.startLine, readLink.endLine);
									}}
								>
									{item.text}
								</button>
								) : (
									<span>{item.text}</span>
								)}
							</span>
							{item.summary ? (
								<span className="ref-agent-activity-summary">{item.summary}</span>
							) : null}
						</>
					)}
				</div>
			</div>
			{/* info 媒体产物（图片读取等）：字段存在时展示，缺失时不渲染 */}
			<AgentMediaAttachments
				mediaPath={item.mediaPath}
				displayTargets={item.displayTargets}
				{...(readImage && readImage.width !== undefined ? { width: readImage.width } : {})}
				{...(readImage && readImage.height !== undefined ? { height: readImage.height } : {})}
				onOpenFile={onOpenFile ? (path) => onOpenFile(path) : undefined}
			/>
			{hasExpandableBody ? (
				<AnimatedHeightReveal open={expandedBody}>
					<div className="ref-activity-group-row-rest">
						{item.detail ? (
						<pre className="ref-agent-activity-detail">{item.detail}</pre>
					) : null}
						{hasResultCard || hasWebSearch ? (
						<>
							<Suspense fallback={null}>
								<AgentResultCard
									lines={visibleResultLines}
									kind={resultKind}
									readSourcePath={item.agentReadLink?.path}
									readContentType={item.readContentType}
									enableReadContentSplit
									onOpenFile={onOpenFile}
									diagnostics={item.diagnostics}
									readDetails={item.readDetails}
									webSearch={item.webSearch}
									animateLineReveal={animateLineReveal}
									forceExpanded
									hideToggleChrome
								/>
							</Suspense>
							{hasResultCard && shouldShowResultOverflow ? (
								<div className="ref-activity-result-overflow">
									<span className="ref-activity-result-overflow-text">{resultOverflowText}</span>
									<button
										type="button"
										className="ref-activity-result-overflow-toggle"
										aria-expanded={resultExpanded}
										aria-label={resultOverflowToggleLabel}
										title={resultOverflowToggleLabel}
										onClick={onToggleResultOverflow}
									>
										<InlineChevron open={resultExpanded} />
									</button>
								</div>
							) : null}
						</>
					) : null}
					</div>
				</AnimatedHeightReveal>
			) : null}
		</div>
	);
}

function ExploreIcon() {
	return (
		<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
			<circle cx="11" cy="11" r="8" />
			<path d="M21 21l-4.35-4.35" />
		</svg>
	);
}

function SpinnerIcon() {
	return (
		<svg className="ref-activity-group-spinner" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
			<path d="M12 2a10 10 0 0 1 10 10" />
		</svg>
	);
}

function ChevronDown() {
	return (
		<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
			<path d="M6 9l6 6 6-6" />
		</svg>
	);
}

function InlineChevron({ open }: { open: boolean }) {
	return (
		<svg
			className={`ref-activity-inline-chevron-svg${open ? ' is-open' : ''}`}
			width="11"
			height="11"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.3"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<path d="M9 6l6 6-6 6" />
		</svg>
	);
}

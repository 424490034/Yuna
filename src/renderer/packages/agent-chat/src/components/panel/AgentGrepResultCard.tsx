/**
 * grep 结果按文件分组展示：文件头 + `*N│` 匹配 + 上下文行，支持文件级与行级折叠。
 *
 * 数据完全来自真实结果行，经纯函数分组；匹配内容按文件语言调用 Monaco 着色。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { ActivityResultLine } from '../../utils/agentChatSegments';
import { colorizeSearchMatchLines } from '../../utils/agentResultMonaco';
import {
	GREP_FILE_COLLAPSE_LIMIT,
	groupGrepResultLines,
	selectVisibleGrepGroups,
	selectVisibleGrepLines,
	type GrepFileGroup,
} from '../../utils/grepResultGrouping';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { AgentGrepChevron } from './AgentGrepChevron';
import { AgentGrepLineRow } from './AgentGrepLineRow';

/** 组件参数 */
interface Props {
	/** grep 原始结果行 */
	lines: readonly ActivityResultLine[];
	/** 点击文件或行号打开编辑器并定位行 */
	onOpenFile?: (relPath: string, revealLine?: number) => void;
}

/** 折叠切换节流窗口（毫秒），防止同一动作被重复触发 */
const TOGGLE_THROTTLE_MS = 120;

/** grep 结果卡片 */
export function AgentGrepResultCard({ lines, onOpenFile }: Props) {
	const { t } = useI18n();
	/** 文件分组视图模型 */
	const groups = useMemo(() => groupGrepResultLines(lines), [lines]);
	/** 文件级展开态 */
	const [filesExpanded, setFilesExpanded] = useState(false);
	/** 单个文件的行级展开态（按路径记录） */
	const [expandedPaths, setExpandedPaths] = useState<ReadonlySet<string>>(() => new Set<string>());
	/** 匹配行着色结果（按全局匹配序号对应） */
	const [highlighted, setHighlighted] = useState<readonly (string | null)[] | null>(null);
	/** 上一次切换时间戳（节流用） */
	const lastToggleRef = useRef(0);
	/** 卡片根元素，用于观察是否进入视口 */
	const containerRef = useRef<HTMLDivElement>(null);
	/** 是否已进入视口或接近视口 */
	const [inView, setInView] = useState(
		() => typeof window === 'undefined' || typeof IntersectionObserver === 'undefined',
	);

	// info 卡片在会话长列表中可能远离视口，进入视口后才启动 Monaco 着色
	useEffect(() => {
		const root = containerRef.current;
		if (!root || typeof IntersectionObserver === 'undefined') {
			setInView(true);
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				setInView(entries.some((entry) => entry.isIntersecting));
			},
			{ root: null, rootMargin: '280px 0px', threshold: 0.01 },
		);
		observer.observe(root);
		return () => observer.disconnect();
	}, []);

	/** 需着色的匹配行快照 */
	const matchTargets = useMemo(
		() =>
			groups.flatMap((group) =>
				group.lines
					.filter((line) => line.kind === 'match')
					.map((line) => ({ matchText: line.text, filePath: group.path })),
			),
		[groups],
	);

	// info 匹配行按文件语言着色：失败时保留纯文本，不影响结果展示
	useEffect(() => {
		let cancelled = false;
		if (!inView) {
			return () => {
				cancelled = true;
			};
		}
		setHighlighted(null);
		if (matchTargets.length === 0) {
			return () => {
				cancelled = true;
			};
		}
		void (async () => {
			const output = await colorizeSearchMatchLines(matchTargets);
			if (!cancelled) {
				setHighlighted(output);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [matchTargets, inView]);

	/** 折叠切换节流：极短时间内重复点击直接忽略 */
	const guardToggle = useCallback((action: () => void) => {
		const now = Date.now();
		if (now - lastToggleRef.current < TOGGLE_THROTTLE_MS) return;
		lastToggleRef.current = now;
		action();
	}, []);

	/** 切换单个文件的行级展开态 */
	const toggleFile = useCallback(
		(path: string) => {
			guardToggle(() => {
				setExpandedPaths((previous) => {
					const next = new Set(previous);
					if (next.has(path)) next.delete(path);
					else next.add(path);
					return next;
				});
			});
		},
		[guardToggle],
	);

	/** 展开全部文件 */
	const expandAllFiles = useCallback(() => {
		guardToggle(() => setFilesExpanded(true));
	}, [guardToggle]);

	/** 收起全部文件与行 */
	const collapseAllFiles = useCallback(() => {
		guardToggle(() => {
			setFilesExpanded(false);
			setExpandedPaths(new Set<string>());
		});
	}, [guardToggle]);

	/** 文件可见性（折叠时仅前 2 个文件） */
	const groupView = useMemo(
		() => selectVisibleGrepGroups(groups, filesExpanded),
		[groups, filesExpanded],
	);

	/** 渲染单个文件分组（文件头可选，单文件时不强行分组） */
	const renderGroup = (group: GrepFileGroup, showHeader: boolean) => {
		/** 当前文件是否展开全部行 */
		const expanded = expandedPaths.has(group.path);
		/** 文件内可见行与折叠统计 */
		const lineView = selectVisibleGrepLines(group, expanded);
		/** 是否存在被折叠的匹配或行 */
		const hasOverflow = lineView.hiddenMatchCount > 0 || lineView.hiddenLineCount > 0;
		/** 第一个匹配行号，供点击文件定位 */
		const firstMatchLine = group.lines.find((line) => line.kind === 'match')?.lineNo;
		/** 文件折叠按钮文案 */
		const toggleLabel = expanded
			? t('agent.result.grep.collapseFile', { path: group.displayName })
			: t('agent.result.grep.expandFile', { path: group.displayName });
		/** 折叠余量文案：优先匹配数，无匹配时回落到行数 */
		const overflowText =
			lineView.hiddenMatchCount > 0
				? t('agent.result.grep.moreMatches', { count: lineView.hiddenMatchCount })
				: t('agent.activity.resultHiddenLines', { count: lineView.hiddenLineCount });
		return (
			<div className="ref-grep-group" key={group.path || '__single__'}>
				{showHeader ? (
					<div className="ref-result-card-line ref-result-card-line--search ref-grep-file-head">
						<span className="ref-result-card-file-ico" aria-hidden>
							<FileTypeIcon
								fileName={group.displayName}
								isDirectory={false}
								className="ref-result-card-ico-svg"
							/>
						</span>
						{onOpenFile ? (
							<button
								type="button"
								className="ref-result-card-file-link ref-grep-file-link"
								title={group.path}
								onClick={() => onOpenFile!(group.path, firstMatchLine)}
							>
								{group.displayName}
							</button>
						) : (
							<span className="ref-result-card-fname" title={group.path}>
								{group.displayName}
							</span>
						)}
						<span className="ref-grep-file-count">
							{t('agent.result.grep.matchCount', { count: group.matchCount })}
						</span>
						{hasOverflow ? (
							<button
								type="button"
								className="ref-grep-file-toggle"
								aria-expanded={expanded}
								aria-label={toggleLabel}
								title={toggleLabel}
								onClick={() => toggleFile(group.path)}
							>
								<AgentGrepChevron up={expanded} />
							</button>
						) : null}
					</div>
				) : null}
				<div className="ref-grep-lines">
					{lineView.visibleLines.map((line, index) => (
						<AgentGrepLineRow
							key={`${group.path}:${index}`}
							filePath={group.path}
							line={line}
							highlightedHtml={line.matchIndex >= 0 ? highlighted?.[line.matchIndex] : null}
							onOpenFile={onOpenFile}
						/>
					))}
				</div>
				{hasOverflow || (!showHeader && expanded) ? (
					<button
						type="button"
						className="ref-grep-more"
						title={hasOverflow ? overflowText : t('agent.result.grep.collapseAll')}
						onClick={() => toggleFile(group.path)}
					>
						{hasOverflow ? overflowText : t('agent.result.grep.collapseAll')}
					</button>
				) : null}
			</div>
		);
	};

	// info 空结果：给出明确文案，避免空白区域
	if (groups.length === 0) {
		return (
			<div ref={containerRef} className="ref-result-card ref-grep-card ref-grep-card--empty">
				<span className="ref-grep-empty">{t('agent.result.grep.empty')}</span>
			</div>
		);
	}

	return (
		<div ref={containerRef} className="ref-result-card ref-grep-card" data-testid="agent-grep-result">
			{groupView.visibleGroups.map((group) => renderGroup(group, groups.length > 1))}
			{groupView.hiddenFileCount > 0 ? (
				<button
					type="button"
					className="ref-grep-more ref-grep-more--files"
					onClick={expandAllFiles}
				>
					{t('agent.result.grep.moreMatches', { count: groupView.hiddenMatchCount })}
				</button>
			) : null}
			{filesExpanded && groups.length > GREP_FILE_COLLAPSE_LIMIT ? (
				<button
					type="button"
					className="ref-grep-more ref-grep-more--files"
					onClick={collapseAllFiles}
				>
					{t('agent.result.grep.collapseAll')}
				</button>
			) : null}
		</div>
	);
}

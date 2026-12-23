import { memo, useLayoutEffect, useMemo, useRef, useState, useEffect } from 'react';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { buildFileEditPreviewDiff, type FileEditSegment } from '../../utils/agentChatSegments';
import { classifyUnifiedDiffLines } from '../../utils/unifiedDiffLines';
import { useI18n } from '../../i18n';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { sliceAgentEditPreviewLines } from '../../utils/pretextLayout';
import { useTypewriter } from '../../hooks/useTypewriter';
import { DiagnosticsSection } from './DiagnosticsSection';

type Props = {
	edit: FileEditSegment;
	isReverted?: boolean;
	allowReviewActions?: boolean;
	onOpenFile?: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
};

function basename(p: string): string {
	const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
	return i >= 0 ? p.slice(i + 1) : p;
}

type PreviewLine = {
	kind: 'add' | 'del';
	text: string;
};

const EDIT_PREVIEW_MAX_BODY_PX = 220;
/** 流式预览：固定尾部行数，避免 pretext 按像素折算时行数忽多忽少导致高度抖动 */
const STREAMING_PREVIEW_MAX_LINES = 22;

function buildPreviewLines(edit: FileEditSegment): PreviewLine[] {
	const lines: PreviewLine[] = [];
	// info 真实 diff 优先：edit 回执携带 unified diff 时按配额感知分类渲染（hunk 内 ---/+++ 内容行不误判）
	if (edit.diff?.trim()) {
		const diffLines = edit.diff.split('\n');
		const kinds = classifyUnifiedDiffLines(diffLines);
		diffLines.forEach((line, idx) => {
			const kind = kinds[idx];
			if (kind === 'add') {
				lines.push({ kind: 'add', text: line.slice(1) });
			} else if (kind === 'del') {
				lines.push({ kind: 'del', text: line.slice(1) });
			}
		});
		if (lines.length > 0) {
			return lines;
		}
	}
	if (edit.oldStr) {
		for (const line of edit.oldStr.split('\n')) {
			lines.push({ kind: 'del', text: line });
		}
	}
	if (edit.newStr) {
		for (const line of edit.newStr.split('\n')) {
			lines.push({ kind: 'add', text: line });
		}
	}
	return lines;
}

export const AgentEditCard = memo(function AgentEditCard({ edit, isReverted = false, allowReviewActions = false, onOpenFile }: Props) {
	const { t } = useI18n();
	const displayPath = edit.path.trim();
	const name = basename(displayPath) || t('agent.review.unknownPath');
	const displayedOldStr = useTypewriter(edit.oldStr ?? '', Boolean(edit.isStreaming && edit.oldStr), {
		initialDisplayedText: '',
	});
	const displayedNewStr = useTypewriter(edit.newStr ?? '', Boolean(edit.isStreaming && edit.newStr), {
		initialDisplayedText: '',
	});
	const previewEdit = useMemo(
		() =>
			edit.isStreaming
				? { ...edit, oldStr: displayedOldStr, newStr: displayedNewStr }
				: edit,
		[displayedNewStr, displayedOldStr, edit]
	);
	const rawPreviewLines = useMemo(() => buildPreviewLines(edit), [edit]);
	const previewLines = useMemo(() => buildPreviewLines(previewEdit), [previewEdit]);
	const [expanded, setExpanded] = useState(false);
	const previewMeasureRef = useRef<HTMLDivElement>(null);
	/** 流式时预览区内部滚动，避免整块高度顶动外层消息列表（保持布局稳定） */
	const previewScrollWrapRef = useRef<HTMLDivElement>(null);
	const [previewInnerWidth, setPreviewInnerWidth] = useState(320);
	const streamingRef = useRef(false);
	streamingRef.current = Boolean(edit.isStreaming);

	useLayoutEffect(() => {
		if (!edit.isStreaming) {
			return;
		}
		const wrap = previewScrollWrapRef.current;
		if (!wrap) {
			return;
		}
		wrap.scrollTop = wrap.scrollHeight;
	}, [edit.isStreaming, previewLines]);

	useLayoutEffect(() => {
		const el = previewMeasureRef.current;
		if (!el) {
			return;
		}
		const apply = (w: number) => {
			if (w > 0) {
				setPreviewInnerWidth(w);
			}
		};
		apply(el.getBoundingClientRect().width);
		const ro = new ResizeObserver((entries) => {
			if (streamingRef.current) {
				return;
			}
			const w = entries[0]?.contentRect.width ?? 0;
			apply(w);
		});
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	/** 流式结束后再用真实宽度刷新一次折叠态，避免完成瞬间宽度仍为过时的 320 */
	useEffect(() => {
		if (edit.isStreaming) {
			return;
		}
		const el = previewMeasureRef.current;
		if (!el) {
			return;
		}
		const w = el.getBoundingClientRect().width;
		if (w > 0) {
			setPreviewInnerWidth(w);
		}
	}, [edit.isStreaming]);

	const collapsedHead = useMemo(
		() => sliceAgentEditPreviewLines(previewLines, previewInnerWidth, EDIT_PREVIEW_MAX_BODY_PX, 'head'),
		[previewLines, previewInnerWidth]
	);

	const canExpand = !edit.isStreaming && previewLines.length > collapsedHead.length;
	// 流式：固定行数尾部，不用 pretext 像素裁切，避免高度忽高忽低；完成后：折叠态头部 / 展开全文。
	const previewShouldAnimateHeight = canExpand && !edit.isStreaming;
	const visibleLines = edit.isStreaming
		? previewLines.slice(-STREAMING_PREVIEW_MAX_LINES)
		: previewShouldAnimateHeight || expanded
			? previewLines
			: collapsedHead;
	/** JSON 尚未解析出 old/new 时预览区为空，仍要占位避免「整块空白像卡住」 */
	const showStreamingEmptyHint = edit.isStreaming && visibleLines.length === 0 && rawPreviewLines.length === 0;
	const canOpenFile = displayPath.length > 0 && !isReverted;
	const expandRemainingLines = Math.max(0, previewLines.length - collapsedHead.length);
	// info 真实 diff 优先（edit 回执携带）；缺失时按 old/new 片段合成预览 diff
	const previewDiff = useMemo(() => edit.diff?.trim() || buildFileEditPreviewDiff(edit), [edit]);

	return (
		<>
		<div className={`ref-edit-card ${edit.isStreaming ? 'ref-edit-card--streaming' : ''} ${isReverted ? 'ref-edit-card--reverted' : ''}`}>
			<button
				type="button"
				className="ref-edit-card-file"
				title={isReverted ? t('agent.edit.reverted') : displayPath || name}
				onClick={() => {
					if (canOpenFile) {
						onOpenFile?.(displayPath, edit.startLine, undefined, {
							diff: previewDiff || null,
							allowReviewActions,
						});
					}
				}}
				disabled={!canOpenFile}
			>
				<FileTypeIcon
					fileName={name}
					isDirectory={false}
					className="ref-edit-card-icon"
				/>
				<span className="ref-edit-card-name">{name}</span>
				{edit.isStreaming ? (
					<span
						className="ref-edit-card-streaming-pulse"
						title={edit.isNew ? t('agent.activity.writing', { path: name }) : t('agent.activity.editing', { path: name })}
					/>
				) : (
					<span className="ref-edit-card-stats">
						{isReverted ? (
							<span className="ref-edit-card-status ref-edit-card-status--reverted">
								{t('agent.edit.reverted')}
							</span>
						) : null}
						{edit.additions > 0 && (
							<span className="ref-fc-add">+{edit.additions}</span>
						)}
						{edit.deletions > 0 && (
							<span className="ref-fc-del">-{edit.deletions}</span>
						)}
					</span>
				)}
			</button>
			{previewLines.length > 0 || rawPreviewLines.length > 0 || edit.isStreaming ? (
				<div
					ref={previewScrollWrapRef}
					className={`ref-edit-card-preview-wrap ${edit.isStreaming ? 'ref-edit-card-preview-wrap--streaming-scroll' : ''}`}
				>
					<div
						ref={previewMeasureRef}
						className={[
							'ref-edit-card-preview',
							previewShouldAnimateHeight && 'ref-edit-card-preview--animated-height',
							previewShouldAnimateHeight && expanded && 'ref-edit-card-preview--expanded',
						]
							.filter(Boolean)
							.join(' ')}
					>
						{showStreamingEmptyHint ? (
							<div className="ref-edit-card-streaming-placeholder" role="status">
								{t('agent.edit.streamingPlaceholder')}
							</div>
						) : null}
						{visibleLines.map((line, idx) => (
							<div
								key={`${line.kind}-${idx}`}
								className={`ref-edit-card-preview-line ref-edit-card-preview-line--${line.kind}`}
							>
								<span className="ref-edit-card-preview-sign" aria-hidden>
									{line.kind === 'add' ? '+' : '-'}
								</span>
								<code className="ref-edit-card-preview-code">{line.text || ' '}</code>
							</div>
						))}
					</div>
					{canExpand ? (
						<button
							type="button"
							className="ref-edit-card-toggle"
							onClick={() => setExpanded((v) => !v)}
							aria-expanded={expanded}
						>
							<svg
								className={`ref-fc-chevron ${expanded ? 'ref-fc-chevron--open' : ''}`}
								width="12"
								height="12"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="2.5"
								strokeLinecap="round"
								strokeLinejoin="round"
							>
								<path d="M6 9l6 6 6-6" />
							</svg>
							<span>
								{expanded
									? t('agent.edit.collapse')
									: t('agent.edit.expand', { lines: expandRemainingLines })}
							</span>
						</button>
					) : null}
				</div>
			) : null}
		</div>
		<DiagnosticsSection diagnostics={edit.diagnostics} onOpenFile={onOpenFile} />
		{/* info 官方 deliverables.file.actions 槽（第四轮 P1）：文件交付卡插件扩展操作面（list；按文件认领由插件 elect 实现） */}
		<PluginSlotOutlet
			slotId="deliverables.file.actions"
			context={{
				threadId: null,
				workspaceRoot: null,
				activeWorkflowId: null,
				t,
				toolName: 'edit',
				toolArgs: { path: displayPath || name },
			}}
		/>
		</>
	);
});

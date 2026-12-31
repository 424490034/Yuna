import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ToolCallSegment } from '../../utils/agentChatSegments';
import { summarizeTerminalArgs } from '../../utils/terminalToolSummary';
import { resolveToolMediaPath } from '../../utils/toolMediaPreviewCore';
import { isReadToolName, resolveReadResultView } from '../../utils/readResultViewCore';
import { useI18n } from '../../i18n/I18nContext';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { pluginSlotRegistry } from '../../extensions/pluginSlotsCore';
import { buildToolCallViewProps } from './toolCallView';
import { AskToolResult } from './AskToolResult';
import { AgentMediaAttachments } from './media/AgentMediaAttachments';
import { AgentFindCard } from './AgentFindCard';
import { AgentToolCardFooter } from './AgentToolCardFooter';
// info 自动审批盾牌：审查记录驱动的风险徽标（context 下发数据）
import { AutoReviewBadge } from './AutoReviewBadge';
import { AgentWebSearchCard } from './AgentWebSearchCard';
import { AgentWriteCard } from './AgentWriteCard';
import { DiagnosticsSection } from './DiagnosticsSection';
import { ReadMarkdownUnit } from './ReadMarkdownUnit';
import { ReadNoteList } from './ReadNoteList';
import { buildReadNoteLines } from '../../utils/readResultNotes';
import { isWebSearchToolName, parseWebSearchToolResult } from '../../utils/webSearchDetails';
import { ToolCategoryIcon } from './toolCategoryIcons';
import { isFindResultTool, parseFindDetails } from '../../utils/findResultDetails';
import { isShellCommandTool } from '../../utils/toolCardFooter';
import { resolveToolCategory } from '../../utils/toolCategory';
import {
	resolveToolCardStatus,
	toolCardStatusLabelKey,
	toolCardStatusModifier,
} from '../../utils/toolCardStatus';

/** 工具参数摘要：按工具名提取关键字段做单行预览（展开后可见完整参数） */
function summarizeArgs(name: string, args: Record<string, unknown>): string {
	switch (name) {
		case 'Read':
		case 'read_file':
			return String(args.file_path ?? args.path ?? args.relPath ?? '');
		case 'Write':
		case 'write_to_file':
			return String(args.file_path ?? args.path ?? args.relPath ?? '');
		case 'Edit':
		case 'str_replace':
			return String(args.file_path ?? args.path ?? args.relPath ?? '');
		case 'Glob':
			return String(args.pattern ?? '');
		case 'list_dir':
			return String(args.path ?? args.relPath ?? '') || '.';
		case 'Grep':
		case 'search_files':
			return String(args.pattern ?? '');
		case 'LSP': {
			const op = String(args.operation ?? '');
			const fp = String(args.filePath ?? args.path ?? args.relPath ?? '');
			return op && fp ? `${op} ${fp}` : op || fp || '';
		}
		case 'get_diagnostics':
			return String(args.relPath ?? args.path ?? args.file_path ?? '');
		case 'Bash':
		case 'execute_command':
		case 'run_command':
			return String(args.command ?? '');
		case 'terminal':
			return summarizeTerminalArgs(args);
		case 'ListMcpResourcesTool':
			return String(args.server ?? '') || '(all servers)';
		case 'ReadMcpResourceTool':
			return `${String(args.server ?? '')} ${String(args.uri ?? '')}`.trim();
		case 'ToolSearch':
		case 'tool_search':
			return String(args.query ?? args.pattern ?? args.term ?? '') || '(all deferred tools)';
		case 'web__search':
		case 'web_search':
		case 'webSearch':
		case 'WebSearch':
			return String(args.query ?? '');
		case 'Agent':
		case 'delegate_task':
		case 'Task':
		case 'TaskCreate':
			return String(args.prompt ?? args.task ?? '').slice(0, 100);
		case 'ask': {
			const html = String(args.html ?? '');
			const controls = (html.match(/<(input|select|textarea)\b/gi) ?? []).length;
			return `${controls} field${controls === 1 ? '' : 's'}`;
		}
		case 'TodoWrite': {
			const todos = args.todos;
			if (Array.isArray(todos)) {
				const done = todos.filter(
					(td: unknown) =>
						typeof td === 'object' &&
						td !== null &&
						(td as { status?: unknown }).status === 'completed',
				).length;
				return `${done}/${todos.length} tasks`;
			}
			return '';
		}
		case 'workpool': {
			const op = String(args.op ?? '');
			const name = String(args.name ?? '').trim();
			const items = Array.isArray(args.items) ? args.items.length : 0;
			return [op, name ? `"${name}"` : '', items ? `${items} item(s)` : '']
				.filter(Boolean)
				.join(' ');
		}
		default:
			return JSON.stringify(args, createSummaryReplacer()).slice(0, 80);
	}
}

/** 摘要只保留足够填满单行预览的参数字段，避免为 80 字摘要遍历整个大数组 */
function createSummaryReplacer(): (key: string, value: unknown) => unknown {
	const bounded = new WeakSet<object>();
	return (_key: string, value: unknown): unknown => {
		if (typeof value === 'string') {
			return value.length > 160 ? `${value.slice(0, 160)}…` : value;
		}
		if (Array.isArray(value) && value.length > 8 && !bounded.has(value)) {
			bounded.add(value);
			const preview: unknown[] = [...value.slice(0, 8), `… ${value.length - 8} more`];
			bounded.add(preview);
			return preview;
		}
		if (value && typeof value === 'object' && !bounded.has(value)) {
			const record = value as Record<string, unknown>;
			const keys = Object.keys(record);
			if (keys.length > 12) {
				bounded.add(value);
				const preview: Record<string, unknown> = {};
				for (const key of keys.slice(0, 12)) {
					preview[key] = record[key];
				}
				preview['...'] = `${keys.length - 12} more`;
				bounded.add(preview);
				return preview;
			}
		}
		return value;
	};
}

/** 写文件工具名集合（模型原始下发名） */
const WRITE_TOOL_NAMES = new Set(['Write', 'write_to_file', 'write_file', 'write']);

/** 是否为写文件工具 */
function isWriteToolName(name: string): boolean {
	return WRITE_TOOL_NAMES.has(name);
}

/** 读取写工具内容参数：缺失返回 undefined，避免与空内容混淆 */
function readWriteContent(args: Record<string, unknown>): string | undefined {
	return typeof args.content === 'string' ? args.content : undefined;
}

/** 工具结果预览字符预算：超长截断防渲染卡顿，展开按钮可见全文 */
const RESULT_PREVIEW_CHARS = 2000;

/** 结果文本格式化：默认截断预览，expandedAll 时全量直出 */
function formatResult(result: string, expandedAll: boolean): string {
	if (expandedAll || result.length <= RESULT_PREVIEW_CHARS) {
		return result;
	}
	return `${result.slice(0, RESULT_PREVIEW_CHARS)}\n... (${result.length - RESULT_PREVIEW_CHARS} chars truncated)`;
}

type Props = {
	segment: ToolCallSegment;
	/** 点击媒体产物/诊断打开文件（缺省不可点；诊断行号存在时透传） */
	onOpenFile?: (path: string, revealLine?: number) => void;
};

/** 工具调用结果卡片：单行摘要 + 可展开参数/结果详情，含 pending/成功/失败三态 */
export const AgentToolCard = memo(function AgentToolCard({ segment, onOpenFile }: Props) {
	const { t } = useI18n();
	// info 订阅槽位注册表版本：插件异步激活后工具视图自动接管
	const slotVersion = useSyncExternalStore(
		pluginSlotRegistry.subscribe,
		pluginSlotRegistry.getVersion,
		pluginSlotRegistry.getVersion,
	);
	// info 是否存在接管该工具名的 keyed 工具视图（官方 tool.call.toolview）
	const hasKeyedToolView = useMemo(() => {
		void slotVersion;
		return pluginSlotRegistry.listKeyed('tool.call.toolview', segment.name) !== undefined;
	}, [slotVersion, segment.name]);
	// info 工具视图 owner props（仅 keyed 命中时构造）
	const keyedToolViewProps = useMemo(
		() => (hasKeyedToolView ? buildToolCallViewProps(segment, onOpenFile) : null),
		[hasKeyedToolView, segment, onOpenFile],
	);
	// info 工具调用槽位上下文（工具名/参数/结果供视图与子槽消费）
	const toolSlotContext = useMemo(
		() => ({
			threadId: null,
			workspaceRoot: null,
			activeWorkflowId: null,
			t,
			toolName: segment.name,
			toolArgs: segment.args,
			toolResult: typeof segment.result === 'string' ? segment.result : '',
		}),
		[t, segment.name, segment.args, segment.result],
	);
	/** 结果文本（非字符串结果不参与展示） */
	const resultText = typeof segment.result === 'string' ? segment.result : '';
	/** 是否已有结果（pending 仅显示加载指示） */
	const hasResult = segment.result !== undefined;
	/** 是否成功（pending 缺省 success 时按成功占位） */
	const isSuccess = segment.success !== false;
	/** 是否失败结果：失败默认展开结果区，让错误无需点击即可见 */
	const isFailure = hasResult && segment.success === false;
	/** 展开态（参数与结果详情可见性）：失败结果默认展开 */
	// info ask 结果直接展开，避免用户展开后才看到表单问答
	const [expanded, setExpanded] = useState(isFailure || segment.name === 'ask');
	/** 结果全文展开态（超长结果默认截断预览，点击展开全部） */
	const [resultExpanded, setResultExpanded] = useState(false);
	/** 上一次失败态：工具从 pending/成功落定为失败时自动展开 */
	const previousFailureRef = useRef(isFailure);

	// info 失败落定即展开：实时流式工具先 pending 后失败，仅初始化默认值不足以覆盖
	useEffect(() => {
		if (isFailure && !previousFailureRef.current) {
			setExpanded(true);
		}
		previousFailureRef.current = isFailure;
	}, [isFailure]);

	// info ask 从等待态变为结果态时自动展开一次
	const previousHasResultRef = useRef(hasResult);
	useEffect(() => {
		if (segment.name === 'ask' && hasResult && !previousHasResultRef.current) {
			setExpanded(true);
		}
		previousHasResultRef.current = hasResult;
	}, [hasResult, segment.name]);

	// info 类别图标：未知工具统一回退默认类别
	const category = resolveToolCategory(segment.name);
	// info 状态点：超时/退出码/失败/成功四类输入归一，无结果且未超时为等待中
	const statusKind = resolveToolCardStatus({
		hasResult,
		...(segment.success !== undefined ? { success: segment.success } : {}),
		...(segment.exitCode !== undefined ? { exitCode: segment.exitCode } : {}),
		...(segment.timedOut !== undefined ? { timedOut: segment.timedOut } : {}),
	});
	// info 状态点文案：随状态切换成功/失败/超时
	const statusLabel = statusKind ? t(toolCardStatusLabelKey(statusKind)) : '';
	const toolKey = `agent.tool.${segment.name}`;
	const translated = t(toolKey);
	const label = translated !== toolKey ? translated : segment.name;
	// info 摘要随入参引用缓存；keyed 工具视图由专属组件渲染，不构造通用摘要
	const summary = useMemo(
		() => (hasKeyedToolView ? '' : summarizeArgs(segment.name, segment.args)),
		[hasKeyedToolView, segment.name, segment.args],
	);
	/** read 目标路径：用于按扩展名分流 Markdown / 图片 */
	const readPath = String(
		segment.args.file_path ?? segment.args.path ?? segment.args.relPath ?? ''
	);
	/** 写文件内容：仅在工具名与 content 参数均真实存在时提供 */
	const writeContent = isWriteToolName(segment.name)
		? readWriteContent(segment.args)
		: undefined;
	/** 写文件路径 */
	const writePath = String(
		segment.args.file_path ?? segment.args.path ?? segment.args.relPath ?? ''
	);
	const resultTruncated = resultText.length > RESULT_PREVIEW_CHARS;
	// info 音视频预览路径：显式 mediaPath 优先，其次音视频入参，最后 speak.filePath
	const derivedMediaPath = useMemo(
		() =>
			hasKeyedToolView
				? undefined
				: resolveToolMediaPath({
						...(segment.mediaPath ? { mediaPath: segment.mediaPath } : {}),
						name: segment.name,
						args: segment.args,
						...(segment.result !== undefined ? { result: resultText } : {}),
					}),
		[hasKeyedToolView, segment.mediaPath, segment.name, segment.args, segment.result, resultText],
	);
	// info 完整参数格式化只发生在通用卡展开态
	const formattedArgs = useMemo(
		() => (expanded && !hasKeyedToolView ? formatArgs(segment.name, segment.args) : ''),
		[expanded, hasKeyedToolView, segment.name, segment.args],
	);
	// info 结果格式化只在展开态执行，切换结果展开时复用缓存
	const formattedResult = useMemo(
		() => (expanded && hasResult && !hasKeyedToolView ? formatResult(resultText, resultExpanded) : ''),
		[expanded, hasResult, hasKeyedToolView, resultText, resultExpanded],
	);

	// info find 专用卡视图：仅 find 类工具且有可解析 details 时启用，否则回退通用卡
	const findView = useMemo(
		() => {
			if (!expanded || hasKeyedToolView || !isFindResultTool(segment.name)) {
				return null;
			}
			return parseFindDetails(segment.findDetails);
		},
		[expanded, hasKeyedToolView, segment.name, segment.findDetails],
	);

	/** 错误预览：失败结果首行单行展示，完整错误仍在结果区 */
	const errorPreview = useMemo(() => {
		if (hasKeyedToolView || !isFailure || !resultText) {
			return '';
		}
		const firstLine = resultText
			.split(/\r?\n/)
			.map((line) => line.trim())
			.find((line) => line.length > 0);
		if (!firstLine) {
			return '';
		}
		return firstLine.length > RESULT_PREVIEW_CHARS
			? `${firstLine.slice(0, RESULT_PREVIEW_CHARS - 1)}…`
			: firstLine;
	}, [hasKeyedToolView, isFailure, resultText]);

	/** read 警告行：仅真实 details 存在时产出，失败态不渲染 */
	const readNotes = useMemo(
		() => (hasKeyedToolView ? [] : buildReadNoteLines(segment.readDetails, t)),
		[hasKeyedToolView, segment.readDetails, t],
	);

	/** 网页搜索详情：仅成功结果可解析时提供，缺失回退通用结果区 */
	const webSearchDetails = useMemo(() => {
		if (!expanded || hasKeyedToolView || !isWebSearchToolName(segment.name) || segment.success === false) {
			return null;
		}
		return parseWebSearchToolResult(resultText);
	}, [expanded, hasKeyedToolView, segment.name, segment.success, resultText]);

	/** read 结果分流视图：仅 read 工具成功结果启用，其余沿用通用结果区 */
	const readView = useMemo(() => {
		if (!expanded || hasKeyedToolView || !hasResult || !isReadToolName(segment.name) || segment.success === false) {
			return null;
		}
		return resolveReadResultView({
			...(readPath ? { path: readPath } : {}),
			...(segment.readContentType !== undefined
				? { contentType: segment.readContentType }
				: {}),
			rawResult: resultText,
			...(derivedMediaPath !== undefined ? { mediaPath: derivedMediaPath } : {}),
			...(segment.displayTargets !== undefined
				? { displayTargets: segment.displayTargets }
				: {}),
			...(segment.mediaWidth !== undefined ? { width: segment.mediaWidth } : {}),
			...(segment.mediaHeight !== undefined ? { height: segment.mediaHeight } : {}),
		});
	}, [
		expanded,
		hasKeyedToolView,
		hasResult,
		segment.name,
		segment.success,
		segment.readContentType,
		segment.displayTargets,
		segment.mediaWidth,
		segment.mediaHeight,
		readPath,
		resultText,
		derivedMediaPath,
	]);

	/** read 图片元信息：仅在图片分流命中时提供给媒体附件 */
	const readImage = readView?.kind === 'image' ? readView.image : null;
	/** read Markdown 正文：非 Markdown 分流时为空串 */
	const readMarkdownText = readView?.kind === 'markdown' ? (readView.markdownText ?? '') : '';

	// info keyed 工具视图接管：插件注册了该工具名的专属视图时替换通用卡片
	if (hasKeyedToolView && keyedToolViewProps) {
		return (
			<PluginSlotOutlet
				slotId="tool.call.toolview"
				entryKey={segment.name}
				context={toolSlotContext}
				ownerProps={keyedToolViewProps as unknown as Record<string, unknown>}
			/>
		);
	}

	return (
		<>
		<PluginSlotOutlet slotId="tool.view.cordis" context={toolSlotContext} />
		<div className={`ref-tool-card ${hasResult ? (isSuccess ? 'ref-tool-card--ok' : 'ref-tool-card--err') : 'ref-tool-card--pending'}`}>
			<button
				type="button"
				className="ref-tool-card-header"
				onClick={() => setExpanded((e) => !e)}
				aria-expanded={expanded}
			>
				<ToolCategoryIcon category={category} />
				<span className="ref-tool-card-label">{label}</span>
				<span className="ref-tool-card-summary" title={summary}>{summary}</span>
				{/* info 自动审批盾牌：审查记录存在时按裁决着色（免审/放行/拒绝/停止/失败） */}
				<AutoReviewBadge callId={segment.callId} />
				{statusKind ? (
					<span
						className={`ref-tool-card-status-dot ref-tool-card-status-dot--${toolCardStatusModifier(statusKind)}`}
						role="img"
						aria-label={statusLabel}
						title={statusLabel}
					/>
				) : (
					<span className="ref-tool-card-spinner" />
				)}
				<svg
					className={`ref-tool-card-chevron ${expanded ? 'ref-tool-card-chevron--open' : ''}`}
					width="14" height="14" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" strokeWidth="2"
					strokeLinecap="round" strokeLinejoin="round"
				>
					<path d="M6 9l6 6 6-6" />
				</svg>
			</button>
			{/* info read 警告头部行：失败态保持原有错误预览，不叠加警告 */}
			{!isFailure ? <ReadNoteList notes={readNotes} placement="head" /> : null}
			{/* info 媒体产物（图片/视频/文件）：字段存在时展示，缺失时不渲染 */}
			<AgentMediaAttachments
				mediaPath={derivedMediaPath}
				displayTargets={segment.displayTargets}
				{...(readImage && readImage.width !== undefined ? { width: readImage.width } : {})}
				{...(readImage && readImage.height !== undefined ? { height: readImage.height } : {})}
				onOpenFile={onOpenFile}
			/>
			{/* info 官方 tool.call.images 槽（第四轮 P1）：工具调用媒体区插件扩展面（list；context 带 toolName/toolArgs） */}
			<PluginSlotOutlet
				slotId="tool.call.images"
				context={{
					threadId: null,
					workspaceRoot: null,
					activeWorkflowId: null,
					t,
					toolName: segment.name,
					toolArgs: segment.args,
					toolResult: resultText,
				}}
			/>
			{/* 失败错误预览：常驻标题行下方，折叠时也能看到错误开头 */}
			{isFailure && errorPreview ? (
				<div className="ref-tool-card-error-preview" title={errorPreview} aria-label={t('agent.toolCard.errorPreview')}>
					{errorPreview}
				</div>
			) : null}
			{expanded && (
				<div className="ref-tool-card-body">
					{segment.name === 'ask' ? (
						<AskToolResult
							result={resultText}
							pending={!hasResult}
							html={typeof segment.args.html === 'string' ? segment.args.html : undefined}
						/>
					) : writeContent !== undefined ? (
						<AgentWriteCard
							path={writePath}
							content={writeContent}
							result={hasResult ? resultText : undefined}
							success={segment.success}
							onOpenFile={onOpenFile}
						/>
					) : readView?.kind === 'markdown' ? (
						<div className="ref-tool-card-section">
							<div className="ref-tool-card-section-title">{t('agent.toolCard.result')}</div>
							{readMarkdownText.trim() ? (
								<ReadMarkdownUnit content={readMarkdownText} />
							) : (
								<div className="ref-tool-card-empty">{t('agent.read.markdownEmpty')}</div>
							)}
						</div>
					) : readView?.kind === 'image' ? (
						<div className="ref-tool-card-section">
							<div className="ref-tool-card-section-title">{t('agent.toolCard.result')}</div>
							<div className="ref-tool-card-media-note">{t('agent.read.imageShownInMedia')}</div>
						</div>
					) : webSearchDetails ? (
						<AgentWebSearchCard details={webSearchDetails} />
					) : (
						<>
							<div className="ref-tool-card-section">
								<div className="ref-tool-card-section-title">{t('agent.toolCard.args')}</div>
								<pre className="ref-tool-card-pre">{formattedArgs}</pre>
							</div>
							{findView ? (
								<AgentFindCard details={segment.findDetails} onOpenFile={onOpenFile} />
							) : hasResult ? (
								<div className="ref-tool-card-section">
									<div className="ref-tool-card-section-title">{t('agent.toolCard.result')}</div>
									<pre className="ref-tool-card-pre">{formattedResult}</pre>
									{resultTruncated && (
										<button
											type="button"
											className="ref-tool-card-expand"
											onClick={() => setResultExpanded((v) => !v)}
										>
											{resultExpanded ? t('agent.toolCard.resultCollapse') : t('agent.toolCard.resultExpandAll')}
										</button>
									)}
								</div>
							) : null}
						</>
					)}
				</div>
			)}
			{/* info read 警告尾部行：失败态不叠加警告，保持现有错误展示 */}
			{!isFailure ? <ReadNoteList notes={readNotes} placement="tail" /> : null}
			{/* info bash/shell 执行结果 footer：退出码/耗时/超时字段存在时渲染 */}
			{isShellCommandTool(segment.name) ? (
				<AgentToolCardFooter
					exitCode={segment.exitCode}
					durationMs={segment.durationMs}
					timedOut={segment.timedOut}
				/>
			) : null}
		</div>
		<DiagnosticsSection diagnostics={segment.diagnostics} onOpenFile={onOpenFile} />
		</>
	);
});

/** 完整参数格式化：写类工具友好展开（大内容截断预览），其余 JSON 缩进输出 */
function formatArgs(name: string, args: Record<string, unknown>): string {
	const fp = args.file_path ?? args.path ?? args.relPath;
	if (name === 'str_replace' || name === 'Edit') {
		const lines: string[] = [];
		lines.push(`file_path: ${fp}`);
		lines.push(`old_string:\n${args.old_string ?? args.old_str}`);
		lines.push(`new_string:\n${args.new_string ?? args.new_str}`);
		if (args.replace_all != null) lines.push(`replace_all: ${args.replace_all}`);
		return lines.join('\n');
	}
	if (name === 'write_to_file' || name === 'Write') {
		const content = String(args.content ?? '');
		const preview = content.length > 500 ? `${content.slice(0, 500)}\n...` : content;
		return `file_path: ${fp}\ncontent:\n${preview}`;
	}
	return JSON.stringify(args, null, 2);
}

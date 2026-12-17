import { defaultT, type TFunction } from '../i18n';
import {
	agentSegmentDebugEnabled,
	agentSegmentDebugLog,
	segmentTypeHistogram,
} from '../utils/agentSegmentDebug';
import {
	isStructuredAssistantMessage,
	parseAgentAssistantPayload,
	parseAgentAssistantPayloadRepaired,
	structuredToLegacyAgentXml,
} from '../utils/agentStructuredMessage';
import {
	assistantDisplayStripQuestionBlock,
	stripPlanDocumentForChatDisplay,
} from '../utils/planParser';
import { classifyUnifiedDiffLines } from './unifiedDiffLines';
import { DYNAMIC_UI_FENCE_LANGUAGE } from '../components/panel/widgetBlockUtils';
import { summarizeTerminalArgs } from './terminalToolSummary';
import { readMediaAttachmentSource, type MediaAttachmentSource } from './mediaAttachmentCore';
import { parseNumberedReadLines } from './readResultParseCore';
import { parseWebSearchToolResult, type WebSearchDetails } from './webSearchDetails';
import {
	readToolRenderDetails,
	stripToolRenderDetailsMarker,
	type ToolAccessLevel,
	type ToolReadDetails,
	type ToolRenderChange,
	type ToolRenderDetails,
} from '../../../../../../../shared/ide/toolRenderDetails';
import type { ToolDiagnostic } from '../../../../../../../shared/ide/toolDiagnostics';
import { extractEditInputPath } from '../../../../../../../shared/ide/editInputPathCore';

/**
 * 将助手消息拆成 Markdown / 活动行 / 内联文件编辑卡片（Cursor 风格）。
 *
 * 每次写操作（str_replace / write_to_file）→ 内联 file_edit 卡片（显示文件名+增删行）
 * 读操作 / 搜索 / 命令 → 灰色活动行
 */

export type FileChangeSummary = {
	path: string;
	additions: number;
	deletions: number;
	startLine?: number;
	diff?: string;
};

export type FileEditSegment = {
	type: 'file_edit';
	path: string;
	additions: number;
	deletions: number;
	startLine?: number;
	oldStr?: string;
	newStr?: string;
	/** 主进程注入的真实 unified diff（edit 回执提取；缺失时卡片按 old/new 片段合成预览） */
	diff?: string;
	isNew?: boolean;
	isStreaming?: boolean;
	/** read/write/edit 结果诊断（details 存在时挂载） */
	diagnostics?: ToolDiagnostic[];
};

export type ActivityStatus = 'info' | 'pending' | 'success' | 'error';

/** read_file 活动行：点击后在编辑器中打开并高亮行范围 */
export type AgentReadFileLink = {
	path: string;
	startLine: number;
	endLine: number;
};

/** search_files / read_file / list_dir 成功后可折叠展示的结果行 */
export type ActivityResultLine = {
	/** 原始文本行 */
	text: string;
	/** 可选：文件路径（search_files 每行格式 path:line:content） */
	filePath?: string;
	/** 可选：行号（search_files） */
	lineNo?: number;
	/** 可选：匹配内容（search_files） */
	matchText?: string;
};

/** 活动结果行截断结果：可见行、隐藏行数与总行数 */
export type ActivityResultOverflow = {
	/** 截断后需要渲染的可见行 */
	visibleLines: ActivityResultLine[];
	/** 被折叠隐藏的行数 */
	hiddenLineCount: number;
	/** 原始总行数（含空行） */
	totalLineCount: number;
};

/**
 * 按最大可见行数截断活动结果行，保留空行语义（空行同样计入行数与截断位置）。
 * @param lines 原始结果行
 * @param maxVisible 最大可见行数，默认 8
 * @returns 可见行、隐藏行数与总行数
 */
export function truncateActivityResultLines(
	lines: readonly ActivityResultLine[],
	maxVisible = 8,
): ActivityResultOverflow {
	const totalLineCount = lines.length;
	const limit = Number.isFinite(maxVisible) ? Math.max(0, Math.floor(maxVisible)) : 0;
	if (totalLineCount <= limit) {
		return { visibleLines: lines.slice(), hiddenLineCount: 0, totalLineCount };
	}
	return {
		visibleLines: lines.slice(0, limit),
		hiddenLineCount: totalLineCount - limit,
		totalLineCount,
	};
}

export type ActivitySegment = {
	type: 'activity';
	text: string;
	status: ActivityStatus;
	/**
	 * 需要用户在 UI 作答的澄清工具（如 ask_plan_question / ask）。
	 * 供 preflight/outcome 切分：这些内容必须出在 assistant 区，而不可留在可收起的壳内。
	 */
	purpose?: 'user_clarification';
	/** 嵌套子 Agent 工具活动：归属父 tool_call id */
	nestParent?: string;
	nestDepth?: number;
	detail?: string;
	summary?: string;
	/** 仅 read_file：可点击跳转 Monaco 并高亮 */
	agentReadLink?: AgentReadFileLink;
	/** search_files / read_file / list_dir 成功结果行，用于可折叠内联展示 */
	resultLines?: ActivityResultLine[];
	/** resultLines 对应的工具名，用于选择渲染样式 */
	resultKind?: 'search' | 'read' | 'dir' | 'plain';
	/** 图片实际来源文件绝对路径（工具结果字段存在时透传，供媒体展示） */
	mediaPath?: string;
	/** 结果对应的展示目标列表（工具结果字段存在时透传，供媒体展示） */
	displayTargets?: string[];
	/** read 结果真实 contentType（存在时优先于扩展名分流） */
	readContentType?: string;
	/** 图片显示宽（结果字段存在时透传） */
	mediaWidth?: number;
	/** 图片显示高（结果字段存在时透传） */
	mediaHeight?: number;
	/** read 结果诊断（details 存在时挂载） */
	diagnostics?: ToolDiagnostic[];
	/** read 结果警告细节（details 真实字段，缺失时不渲染警告行） */
	readDetails?: ToolReadDetails;
	/** 网页搜索结果详情（工具结果可解析时挂载） */
	webSearch?: WebSearchDetails;
};

export type ToolCallSegment = {
	type: 'tool_call';
	name: string;
	args: Record<string, unknown>;
	/** 调用标识（流式工具事件携带时透传，供工具视图身份使用） */
	callId?: string;
	result?: string;
	success?: boolean;
	/** 图片实际来源文件绝对路径（工具结果字段存在时透传，供媒体展示） */
	mediaPath?: string;
	/** 结果对应的展示目标列表（工具结果字段存在时透传，供媒体展示） */
	displayTargets?: string[];
	/** read 结果真实 contentType（存在时优先于扩展名分流） */
	readContentType?: string;
	/** 图片显示宽（结果字段存在时透传） */
	mediaWidth?: number;
	/** 图片显示高（结果字段存在时透传） */
	mediaHeight?: number;
	/** bash 执行退出码（0 为合法成功值，缺失即不展示） */
	exitCode?: number;
	/** bash 执行耗时（毫秒，缺失即不展示） */
	durationMs?: number;
	/** bash 是否超时（仅 true 时透传） */
	timedOut?: boolean;
	/** 工具结果诊断（details 存在时挂载） */
	diagnostics?: ToolDiagnostic[];
	/** find 语义检索原始细节（details 存在时透传，缺失回退通用卡） */
	findDetails?: unknown;
	/** read 结果警告细节（details 真实字段，缺失时不渲染警告行） */
	readDetails?: ToolReadDetails;
};

/** 从渲染细节提取工具卡执行结果 footer 字段（缺失即不产出，避免空 footer） */
export function pickToolFooterFields(
	details: ToolRenderDetails | null | undefined,
): Pick<ToolCallSegment, 'exitCode' | 'durationMs' | 'timedOut'> {
	if (!details) {
		return {};
	}
	return {
		...(details.exitCode !== undefined ? { exitCode: details.exitCode } : {}),
		...(details.durationMs !== undefined ? { durationMs: details.durationMs } : {}),
		...(details.timedOut === true ? { timedOut: true } : {}),
	};
}

/** bash 影响等级回落文案（i18n 缺失时使用） */
const ACCESS_LEVEL_FALLBACK: Record<ToolAccessLevel, string> = {
	read: '只读',
	write: '写入',
	execute: '执行',
};

/** 读取影响等级展示文案（优先 i18n，缺失回落中文） */
function renderAccessLabel(t: TFunction, access: ToolAccessLevel): string {
	const key = `agent.activity.bashAccess.${access}`;
	const translated = t(key);
	return translated === key ? ACCESS_LEVEL_FALLBACK[access] : translated;
}

/** 渲染细节中的提示行 → info 活动段（不参与探索组折叠） */
function buildNoticeActivitySegment(text: string): ActivitySegment {
	return { type: 'activity', text, status: 'info' };
}

/** 渲染细节中的改动描述 → 文件修改卡段（复用 edit/write 卡） */
function buildChangeFileEditSegments(changes: readonly ToolRenderChange[]): FileEditSegment[] {
	return changes.map((change) => ({
		type: 'file_edit',
		path: change.path,
		additions: change.additions,
		deletions: change.deletions,
		...(change.startLine !== undefined ? { startLine: change.startLine } : {}),
		...(change.diff !== undefined ? { diff: change.diff } : {}),
		...(change.newStr !== undefined ? { newStr: change.newStr } : {}),
		...(change.isNew === true ? { isNew: true } : {}),
	}));
}

/**
 * 把工具结果渲染细节展开为对话段。
 * 仅在字段存在时产出：缺失即内核未提供该能力，不补造。
 * @param details 渲染细节
 * @param t 翻译函数
 * @returns 提示行与文件修改卡段
 */
export function buildRenderDetailSegments(
	details: ToolRenderDetails,
	t: TFunction,
): AssistantSegment[] {
	const out: AssistantSegment[] = [];
	if (details.checkoutNotice) {
		out.push(buildNoticeActivitySegment(details.checkoutNotice));
	}
	if (details.notice) {
		out.push(buildNoticeActivitySegment(details.notice));
	}
	if (details.access) {
		const prefixKey = 'agent.activity.bashAccess';
		const prefixTranslated = t(prefixKey);
		const prefix = prefixTranslated === prefixKey ? '影响范围' : prefixTranslated;
		out.push(
			buildNoticeActivitySegment(`${prefix}：${renderAccessLabel(t, details.access)}`),
		);
	}
	if (details.changes && details.changes.length > 0) {
		out.push(...buildChangeFileEditSegments(details.changes));
	}
	return out;
}

/** 把诊断挂到工具产出的最后一条可承载卡片段（activity/tool_call/file_edit） */
function attachDiagnosticsToTail(
	segments: AssistantSegment[],
	diagnostics: readonly ToolDiagnostic[] | undefined,
): void {
	if (!diagnostics || diagnostics.length === 0) {
		return;
	}
	for (let index = segments.length - 1; index >= 0; index -= 1) {
		const segment = segments[index];
		if (
			segment?.type === 'activity' ||
			segment?.type === 'tool_call' ||
			segment?.type === 'file_edit'
		) {
			segments[index] = {
				...segment,
				diagnostics: [...diagnostics],
			} as AssistantSegment;
			return;
		}
		// info 已折叠的活动组：挂到组内最后一条活动行
		if (segment?.type === 'activity_group' && segment.items.length > 0) {
			const items = segment.items.slice();
			items[items.length - 1] = {
				...items[items.length - 1]!,
				diagnostics: [...diagnostics],
			};
			segments[index] = { ...segment, items } as AssistantSegment;
			return;
		}
	}
}

/**
 * 追加工具渲染细节段：先把诊断挂到本工具产出的最后一卡片段，再追加提示/改动段。
 * @param segments 目标段数组（原地追加）
 * @param details 渲染细节
 * @param t 翻译函数
 */
export function appendRenderDetailSegments(
	segments: AssistantSegment[],
	details: ToolRenderDetails,
	t: TFunction,
): void {
	attachDiagnosticsToTail(segments, details.diagnostics);
	segments.push(...buildRenderDetailSegments(details, t));
}

/** 内部 URL 模式（scheme://；xd:// / skill:// / local:// 等协议设备调用判定） */
const INTERNAL_URL_RE = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * 判定是否为经 read/write 承载的内部 URL 设备调用（args.path 为 scheme://）。
 * 命中时渲染层投影为设备卡片，禁止按文件写裸渲染 JSON args。
 * @param name 工具名
 * @param args 工具参数
 * @returns 命中返回 true
 */
export function isInternalUrlToolCall(name: string, args: unknown): boolean {
	const lower = name.toLowerCase();
	if (lower !== 'read' && lower !== 'write') return false;
	const pathValue = (args as { path?: unknown } | undefined)?.path;
	return typeof pathValue === 'string' && INTERNAL_URL_RE.test(pathValue.trim());
}

/** xd:// 前缀（流式路径前缀成长判定用） */
const XD_URL_PREFIX = 'xd://';

/**
 * 流式路径前缀是否仍可能成长为 xd:// URL。
 * 命中时调用方应抑制该前缀的文件卡投影（协议读/写落定后再按设备卡呈现）。
 * @param partialPath 流式中的部分路径
 * @returns 可能成为 xd:// 时 true
 */
export function couldBecomeXdUrl(partialPath: string): boolean {
	if (partialPath.length <= XD_URL_PREFIX.length) {
		return XD_URL_PREFIX.startsWith(partialPath.toLowerCase());
	}
	return partialPath.toLowerCase().startsWith(XD_URL_PREFIX);
}

/** reply 档 URL 写（out:// 等）的成功回执文案：主进程已将回复正文注入转录为 assistant 文本 */
const USELESS_URL_WRITE_RECEIPT = 'Shown to the user.';

/**
 * 判定是否为「无价值」URL 写工具调用（useless）：reply 档写（out:// 等）。
 * 命中时渲染层抑制工具卡——回复正文已作为 assistant 文本注入转录，再出卡即重复。
 * 判定依据（useless/reply 标记不在 chatRpc 载荷上，渲染层仅见 args 与 result）：
 * - path 非 out:// 恒不命中（渲染层可见的 reply 档 scheme 仅 out://）；
 * - result 未落定（流式/执行中）：按 scheme 静态命中，抑制流式期闪现；
 * - result 已落定：成功回执命中即抑制；错误结果保留工具卡（失败需可见）。
 * @param name 工具名
 * @param args 工具参数
 * @param result 工具结果文本（流式未落定时为 undefined）
 * @returns 命中返回 true
 */
export function isUselessUrlWriteToolCall(name: string, args: unknown, result: string | undefined): boolean {
	if (name.toLowerCase() !== 'write') return false;
	if (!isInternalUrlToolCall(name, args)) return false;
	const pathValue = String((args as { path?: unknown } | undefined)?.path ?? '').trim().toLowerCase();
	if (!pathValue.startsWith('out://')) return false;
	if (result === undefined) return true;
	return result.trim() === USELESS_URL_WRITE_RECEIPT;
}

export type PlanTodoSegment = {
	type: 'plan_todo';
	todos: Array<{
		id: string;
		content: string;
		status: 'pending' | 'in_progress' | 'completed';
		activeForm?: string;
	}>;
};

export type StreamingToolPreview = {
	name: string;
	partialJson: string;
	index: number;
};

/** 连续 activity 行合并后的分组（对应 Cursor "Explored N files" 折叠块） */
export type ActivityGroupSegment = {
	type: 'activity_group';
	/** 组内所有 activity（含 resultLines） */
	items: ActivitySegment[];
	/** 整组是否仍在进行中（最后一项 pending） */
	pending: boolean;
	/** 摘要标签，如 "Explored 3 files, 2 searches" */
	summary: string;
};

export type AssistantSegment =
	| { type: 'markdown'; text: string }
	| { type: 'thinking'; id: string; text: string; startedAt?: number; endedAt?: number }
	| { type: 'diff'; diff: string }
	| { type: 'command'; lang: string; body: string }
	/** 围栏已开、闭合 ``` 未到达（流式），独立成段以便立即渲染代码卡片壳 */
	| { type: 'streaming_code'; lang: string; body: string }
	/** dynamic-ui 可视化组件围栏（闭合），独立成段以便按上下文分派占位卡或完整组件 */
	| { type: 'dynamic_ui'; content: string }
	| ActivitySegment
	| ActivityGroupSegment
	| { type: 'file_changes'; files: FileChangeSummary[] }
	| FileEditSegment
	| ToolCallSegment
	| PlanTodoSegment
	/** LLM 调用 begin_outcome 工具的不可见标记：preflight ↔ outcome 切分点 */
	| { type: 'outcome_marker' }
	| { type: 'sub_agent_markdown'; parentToolCallId: string; depth: number; text: string; variant: 'text' | 'thinking' };

const ACTIVITY_PARAGRAPH =
	/^(Explored\b|Ran\b|Verified\b|Verify\b|Linting\b|Linted\b|Searched\b|Checked\b|Reading\b|Editing\b|Searching\b|Wrote\b|Updated\b|Applied\b|Running\b)[\s\S]{0,500}$/i;

function splitUnifiedDiffFiles(raw: string): string[] {
	const t = raw.trim();
	if (!t) return [];
	if (!/^diff --git /m.test(t)) return [t];
	const lines = t.split('\n');
	const chunks: string[][] = [];
	let cur: string[] = [];
	for (const line of lines) {
		if (line.startsWith('diff --git ') && cur.length > 0) {
			chunks.push(cur);
			cur = [line];
		} else {
			cur.push(line);
		}
	}
	if (cur.length) chunks.push(cur);
	return chunks.map((c) => c.join('\n'));
}

function segmentParagraphsForActivity(text: string): AssistantSegment[] {
	const parts = text.split(/\n{2,}/);
	const out: AssistantSegment[] = [];
	for (const p of parts) {
		const trimmed = p.trim();
		if (!trimmed) continue;
		const lines = trimmed.split('\n');
		if (lines.length === 1 && ACTIVITY_PARAGRAPH.test(trimmed)) {
			out.push({ type: 'activity', text: trimmed, status: 'info' });
		} else {
			out.push({ type: 'markdown', text: p });
		}
	}
	return out;
}

function isUnifiedDiffBody(body: string): boolean {
	return /^\s*diff --git /m.test(body);
}

function isShortCommandFence(lang: string, body: string): boolean {
	const L = lang.toLowerCase();
	if (!['bash', 'shell', 'sh', 'zsh', 'powershell', 'pwsh', 'cmd'].includes(L)) return false;
	const lines = body.split('\n').filter((l) => l.trim().length > 0);
	return lines.length <= 4 && body.length <= 400;
}

/**
 * 在任意文本切片内解析 fenced code（含未闭合围栏）与活动段落。
 * 该函数不解析 tool 协议，仅用于 tool 标记之外的纯文本区域。
 */
/** 防止畸形输入或逻辑错误导致 while 死循环；正常文档远低于此值 */
const MAX_FENCE_SCAN_ITERATIONS = 16_000;

function segmentTextWithFenceSupport(text: string): AssistantSegment[] {
	const out: AssistantSegment[] = [];
	let i = 0;
	const n = text.length;
	let scanIters = 0;

	const pushText = (slice: string) => {
		if (!slice) return;
		out.push(...segmentParagraphsForActivity(slice));
	};

	while (i < n) {
		if (++scanIters > MAX_FENCE_SCAN_ITERATIONS) {
			// eslint-disable-next-line no-console
			console.warn('[agentSegments] segmentTextWithFenceSupport: iteration cap hit, see ASYNC_DEBUG_AGENT_SEGMENTS', {
				textLen: n,
				cursor: i,
				segmentsSoFar: out.length,
			});
			agentSegmentDebugLog('segmentTextWithFenceSupport: iteration cap, flushing tail as markdown', {
				textLen: n,
				cursor: i,
				segmentsSoFar: out.length,
			});
			out.push({ type: 'markdown', text: text.slice(i) });
			break;
		}
		const fence = text.indexOf('```', i);
		if (fence === -1) {
			pushText(text.slice(i));
			break;
		}
		pushText(text.slice(i, fence));
		const langEnd = text.indexOf('\n', fence + 3);
		if (langEnd === -1) {
			const afterFence = text.slice(fence + 3);
			// 仍在同一行补全语言标记（无换行）：尽早出卡片壳，避免裸露 ``` 文本
			if (/^[\w+#.+-]*$/.test(afterFence)) {
				out.push({ type: 'streaming_code', lang: afterFence, body: '' });
			} else {
				out.push({ type: 'markdown', text: text.slice(fence) });
			}
			break;
		}
		const lang = text.slice(fence + 3, langEnd).trim();
		const close = text.indexOf('```', langEnd + 1);
		if (close === -1) {
			out.push({
				type: 'streaming_code',
				lang,
				body: text.slice(langEnd + 1),
			});
			break;
		}
		const body = text.slice(langEnd + 1, close);
		if (lang === DYNAMIC_UI_FENCE_LANGUAGE) {
			// info 可视化组件围栏：独立成段，避免落入 markdown 后在分析期直接渲染 iframe
			out.push({ type: 'dynamic_ui', content: body });
		} else if (lang === 'diff' || isUnifiedDiffBody(body)) {
			for (const piece of splitUnifiedDiffFiles(body)) {
				if (piece.trim()) out.push({ type: 'diff', diff: piece.trimEnd() });
			}
		} else if (isShortCommandFence(lang, body)) {
			out.push({ type: 'command', lang, body: body.trimEnd() });
		} else {
			out.push({ type: 'markdown', text: text.slice(fence, close + 3) });
		}
		const nextI = close + 3;
		if (nextI <= i) {
			// eslint-disable-next-line no-console
			console.warn('[agentSegments] segmentTextWithFenceSupport: non-advancing cursor', {
				i,
				close,
				nextI,
				fence,
			});
			agentSegmentDebugLog('segmentTextWithFenceSupport: non-advancing cursor, breaking', {
				i,
				close,
				nextI,
				fence,
			});
			break;
		}
		i = nextI;
	}

	return mergeAdjacentMarkdown(out);
}

// ─── Tool marker parsing ────────────────────────────────────────────────

/** 与主进程写入一致：避免 tool 输出里含字面量 `</tool_result>` 时提前截断。 */
const TOOL_RESULT_CLOSE_ESC = '</tool\u200c_result>';

const WRITE_TOOLS = new Set(['Edit', 'str_replace', 'Write', 'write_to_file', 'write_file', 'edit_file', 'str_replace_editor']);

const TOOL_CALL_OPEN = '<tool_call tool="';
const PLAN_OPEN_1 = '<plan>';
const PLAN_OPEN_2 = '<todo>';

function unescapeJsonFragment(s: string): string {
	let out = '';
	let i = 0;
	while (i < s.length) {
		const c = s[i]!;
		if (c === '\\' && i + 1 < s.length) {
			const n = s[i + 1]!;
			if (n === 'n') out += '\n';
			else if (n === 't') out += '\t';
			else if (n === 'r') out += '\r';
			else if (n === '"') out += '"';
			else if (n === '\\') out += '\\';
			else out += n;
			i += 2;
			continue;
		}
		if (c === '"') break;
		out += c;
		i++;
	}
	return out;
}

function tailAfterKey(partialJson: string, key: string): string | null {
	const re = new RegExp(`"${key}"\\s*:\\s*"`, 'm');
	const m = partialJson.match(re);
	if (m == null || m.index === undefined) return null;
	const start = m.index + m[0].length;
	return unescapeJsonFragment(partialJson.slice(start));
}

const FILE_PATH_ARG_KEYS = [
	'file_path',
	'path',
	'relPath',
	'rel_path',
	'filePath',
	'filepath',
	'filename',
	'target_file',
	'targetFile',
	'target_path',
	'targetPath',
] as const;

const OLD_STRING_ARG_KEYS = ['old_string', 'old_str', 'oldString', 'oldStr'] as const;
const NEW_STRING_ARG_KEYS = ['new_string', 'new_str', 'newString', 'newStr'] as const;

function firstStringArg(args: Record<string, unknown>, keys: readonly string[]): string {
	for (const key of keys) {
		const value = args[key];
		if (typeof value === 'string' && value.trim()) {
			return value.trim();
		}
	}
	return '';
}

function tailAfterAnyKey(partialJson: string | undefined, keys: readonly string[]): string | null {
	if (!partialJson) {
		return null;
	}
	let emptyValue: string | null = null;
	for (const key of keys) {
		const value = tailAfterKey(partialJson, key);
		if (value == null) {
			continue;
		}
		if (value.trim()) {
			return value.trim();
		}
		emptyValue ??= value;
	}
	return emptyValue;
}

function stringArgOrStreamingTail(
	args: Record<string, unknown>,
	rawJson: string | undefined,
	keys: readonly string[]
): string {
	return firstStringArg(args, keys) || tailAfterAnyKey(rawJson, keys) || '';
}

/** hashline 形态 edit 的路径嵌在 input 首行快照头 [path#tag] */
const EDIT_INPUT_PATH_PATTERN = /^\s*\[([^\][\n#]+)#[^\][\n]+\]/;

function filePathFromToolArgs(args: Record<string, unknown>, rawJson?: string): string {
	const direct = stringArgOrStreamingTail(args, rawJson, FILE_PATH_ARG_KEYS);
	if (direct) {
		return direct;
	}
	// info 无独立 path 字段时（input patch 文本形态）：统一解析 sloppy/apply_patch/hashline/magic 段头
	const input = firstStringArg(args, ['input']) || tailAfterAnyKey(rawJson, ['input']) || '';
	return extractEditInputPath(input);
}

/**
 * IDE 原生 edit（hashline 补丁形态）的修改内容预览提取。
 * 载荷格式：`[path#TAG]` 段头 + `PUT N.=M:` / `CUT N*` 等操作头 + `+TEXT` 补丁体行。
 * 渲染层不感知文件原文，无法还原被删文本：提取补丁体为 newStr（增行），
 * CUT/PUT 区间原文缺失时 oldStr 为空（卡片仅展示新增行，与 write 新建卡一致）。
 * 已知近似（真实 diff 存在时被优先覆盖，不影响最终展示）：
 * - `CUT N*` / `PUT N*` 块操作按删 1 行计（块行数不可知，系统性低估）；
 * - 寄存器粘贴（`PUT <N @name` / `PUT N.=M @name`）的粘贴体不在 input 中，新增数缺失；
 * - 跨文件多段 input 的增删汇总进一张卡，路径取首段段头。
 */
function extractHashlineEditPreview(input: string): { newStr: string; additions: number; deletions: number } {
	const lines = input.split('\n');
	const addedLines: string[] = [];
	let deletions = 0;
	for (const line of lines) {
		const trimmed = line.trim();
		// 段头 [path#tag] 与跨文件段分隔：跳过
		if (!trimmed || EDIT_INPUT_PATH_PATTERN.test(line)) {
			continue;
		}
		// REM：删除文件（非内容编辑，跳过后续补丁体收集）
		if (trimmed.startsWith('REM')) {
			break;
		}
		// MV：重命名（无内容变化）
		if (trimmed.startsWith('MV ')) {
			continue;
		}
		// CUT：删除区间/块（记删除行数；@name 寄存器捕获无补丁体）
		if (trimmed.startsWith('CUT')) {
			const rangeMatch = /^CUT\s+(\d+)\.=\s*(\d+)/.exec(trimmed);
			if (rangeMatch) {
				const start = parseInt(rangeMatch[1]!, 10);
				const end = parseInt(rangeMatch[2]!, 10);
				if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
					deletions += end - start + 1;
				}
			} else {
				deletions += 1;
			}
			continue;
		}
		// PUT 操作头：新操作开始（PUT N.=M: 记闭区间删除行数）
		if (/^PUT\b/.test(trimmed)) {
			const rangeMatch = /^PUT\s+(\d+)\.=\s*(\d+)/.exec(trimmed);
			if (rangeMatch) {
				const start = parseInt(rangeMatch[1]!, 10);
				const end = parseInt(rangeMatch[2]!, 10);
				if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
					deletions += end - start + 1;
				}
			}
			continue;
		}
		// 补丁体行：`+TEXT`（`+-`/`++` 为字面 `-`/`+` 开头的正文，剥一层前缀）
		if (trimmed.startsWith('+-') || trimmed.startsWith('++')) {
			addedLines.push(trimmed.slice(1));
			continue;
		}
		if (trimmed.startsWith('+')) {
			addedLines.push(trimmed.slice(1));
			continue;
		}
		// 非 `+` 前缀的内容行（行锚 `N:` 形态等）：非本卡片预览范畴，忽略
	}
	const additions = addedLines.length;
	return { newStr: addedLines.join('\n'), additions, deletions };
}

/** edit 工具结果回执中的真实 unified diff 围栏标记（主进程注入，渲染层优先消费） */
export const EDIT_RESULT_DIFF_FENCE_OPEN = '```yuna-edit-diff';

/**
 * 从 edit 工具结果回执提取主进程注入的真实 unified diff。
 * 回执格式：` ```yuna-edit-diff\n<diff>\n``` `；无标记或 diff 为空返回 null。
 * 闭合围栏缺失视为截断（历史回放 3000 字符截断），返回 null 回退 hashline 补丁体预览，
 * 防止半截 hunk 污染增删统计与 changeKey（与实时路径对同一次编辑产出不同键值）。
 */
function extractEditResultDiff(result: string): string | null {
	if (!result) {
		return null;
	}
	const openIdx = result.indexOf(EDIT_RESULT_DIFF_FENCE_OPEN);
	if (openIdx < 0) {
		return null;
	}
	const bodyStart = result.indexOf('\n', openIdx);
	if (bodyStart < 0) {
		return null;
	}
	const closeIdx = result.indexOf('\n```', bodyStart);
	if (closeIdx < 0) {
		// info 围栏未闭合：diff 被截断，弃用（回退 hashline 补丁体预览）
		return null;
	}
	const raw = result.slice(bodyStart + 1, closeIdx);
	const trimmed = raw.trim();
	return trimmed ? trimmed : null;
}

/** Git 引号转义字符映射（八进制字节另行解码为 UTF-8） */
const GIT_QUOTE_ESCAPES: Record<string, string> = {
	a: '\u0007',
	b: '\b',
	f: '\f',
	n: '\n',
	r: '\r',
	t: '\t',
	v: '\v',
	'\\': '\\',
	'"': '"',
};

/** 解码 Git C 风格引号路径（支持八进制字节与常见转义） */
function decodeGitQuotedPath(value: string): string {
	let encoded = '';
	for (let i = 0; i < value.length; i += 1) {
		const ch = value[i]!;
		if (ch !== '\\') {
			encoded += encodeURIComponent(ch);
			continue;
		}
		const octal = /^[0-7]{1,3}/.exec(value.slice(i + 1))?.[0];
		if (octal) {
			encoded += `%${Number.parseInt(octal, 8).toString(16).padStart(2, '0')}`;
			i += octal.length;
			continue;
		}
		const next = value[i + 1] ?? '';
		encoded += encodeURIComponent(GIT_QUOTE_ESCAPES[next] ?? next);
		i += 1;
	}
	try {
		return decodeURIComponent(encoded);
	} catch {
		return value;
	}
}

/** 归一化 unified diff 头中的路径文本（解码引号、剥 a/ b/ 前缀与时间戳，/dev/null 视为空） */
function normalizeDiffHeaderPath(raw: string): string {
	let value = raw.trim();
	if (value.startsWith('"')) {
		const quoted = /^"((?:\\.|[^"\\])*)"/.exec(value);
		value = quoted ? decodeGitQuotedPath(quoted[1] ?? '') : value.split('\t')[0]?.trim() ?? '';
	} else {
		value = value.split('\t')[0]?.trim() ?? '';
	}
	if (value.startsWith('a/') || value.startsWith('b/')) {
		value = value.slice(2);
	}
	if (value === '/dev/null') return '';
	return value;
}

/**
 * 从 edit 回执注入的真实 unified diff 兜底提取首个目标路径。
 * 输入载荷路径缺失/无法识别时仍能让修改卡展示真实文件名。
 */
function extractPathFromEditResult(result: string): string {
	const diff = extractEditResultDiff(result);
	if (!diff) return '';
	const plusHeader = /^\+\+\+ ([^\r\n]+)$/m.exec(diff);
	const plusPath = plusHeader ? normalizeDiffHeaderPath(plusHeader[1] ?? '') : '';
	if (plusPath) return plusPath;
	const gitHeader = /^diff --git (?:"(?:\\.|[^"\\])*"|\S+) ([^\r\n]+)$/m.exec(diff);
	return gitHeader ? normalizeDiffHeaderPath(gitHeader[1] ?? '') : '';
}

type ParsedMarker = {
	start: number;
	end: number;
	name: string;
	args: Record<string, unknown>;
	result?: string;
	success?: boolean;
	isStreaming?: boolean;
	rawJson?: string;
	isPlan?: boolean;
	subParent?: string;
	subDepth?: number;
};

type ToolResultBlock = {
	index: number;
	name: string;
	success: boolean;
	body: string;
	fullEnd: number;
};

/**
 * 解析 `<tool_call tool="NAME" [sub_parent="…"] [sub_depth="…"]>{json}</tool_call>` 的开头。
 */
function parseToolCallOpen(
	content: string,
	absStart: number
): { name: string; jsonStart: number; subParent?: string; subDepth?: number } | null {
	if (!content.startsWith(TOOL_CALL_OPEN, absStart)) {
		return null;
	}
	const nameStart = absStart + TOOL_CALL_OPEN.length;
	const nameQuote = content.indexOf('"', nameStart);
	if (nameQuote === -1) {
		return null;
	}
	const name = content.slice(nameStart, nameQuote);
	let pos = nameQuote + 1;
	let subParent: string | undefined;
	let subDepth: number | undefined;
	while (pos < content.length && /\s/.test(content[pos]!)) {
		pos++;
	}
	while (pos < content.length && content[pos] !== '>') {
		if (content.startsWith('sub_parent="', pos)) {
			pos += 'sub_parent="'.length;
			const eq = content.indexOf('"', pos);
			if (eq === -1) {
				return null;
			}
			subParent = content.slice(pos, eq);
			pos = eq + 1;
			while (pos < content.length && /\s/.test(content[pos]!)) {
				pos++;
			}
			continue;
		}
		if (content.startsWith('sub_depth="', pos)) {
			pos += 'sub_depth="'.length;
			const eq = content.indexOf('"', pos);
			if (eq === -1) {
				return null;
			}
			subDepth = parseInt(content.slice(pos, eq), 10) || 1;
			pos = eq + 1;
			while (pos < content.length && /\s/.test(content[pos]!)) {
				pos++;
			}
			continue;
		}
		return null;
	}
	if (pos >= content.length || content[pos] !== '>') {
		return null;
	}
	return { name, jsonStart: pos + 1, subParent, subDepth };
}

function withNestActivity(seg: ActivitySegment, mk: ParsedMarker): ActivitySegment {
	if (!mk.subParent) {
		return seg;
	}
	return { ...seg, nestParent: mk.subParent, nestDepth: mk.subDepth ?? 1 };
}

function skipJsonObject(s: string, i: number): number {
	if (s[i] !== '{') {
		return -1;
	}
	let depth = 0;
	let state: 'normal' | 'string' | 'escape' = 'normal';
	for (let p = i; p < s.length; p++) {
		const ch = s[p]!;
		if (state === 'escape') {
			state = 'string';
			continue;
		}
		if (state === 'string') {
			if (ch === '\\') {
				state = 'escape';
			} else if (ch === '"') {
				state = 'normal';
			}
			continue;
		}
		if (ch === '"') {
			state = 'string';
			continue;
		}
		if (ch === '{') {
			depth++;
		} else if (ch === '}') {
			depth--;
			if (depth === 0) {
				return p + 1;
			}
		}
	}
	return -1;
}

function findResultBlockContaining(resultBlocks: ToolResultBlock[], index: number): ToolResultBlock | null {
	for (const block of resultBlocks) {
		if (index < block.index) {
			return null;
		}
		if (index >= block.index && index < block.fullEnd) {
			return block;
		}
	}
	return null;
}

function findAllToolCallMarkers(content: string, resultBlocks: ToolResultBlock[]): ParsedMarker[] {
	const markers: ParsedMarker[] = [];
	let from = 0;
	while (from < content.length) {
		const start = content.indexOf(TOOL_CALL_OPEN, from);
		if (start === -1) {
			break;
		}
		const containingResult = findResultBlockContaining(resultBlocks, start);
		if (containingResult) {
			from = containingResult.fullEnd;
			continue;
		}
		const openParsed = parseToolCallOpen(content, start);
		if (!openParsed) {
			break;
		}
		const { name, jsonStart, subParent, subDepth } = openParsed;
		const jsonEnd = skipJsonObject(content, jsonStart);
		const close = '</tool_call>';

		let args: Record<string, unknown> = {};
		let isStreaming = false;
		let rawJson = '';
		let fullEnd = start;

		if (jsonEnd === -1) {
			isStreaming = true;
			rawJson = content.slice(jsonStart);
			fullEnd = content.length;
		} else {
			const closeIdx = content.indexOf(close, jsonEnd);
			if (closeIdx === -1) {
				isStreaming = true;
				rawJson = content.slice(jsonStart, jsonEnd);
				fullEnd = content.length;
				try {
					const parsed: unknown = JSON.parse(rawJson);
					if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
						args = parsed as Record<string, unknown>;
					}
				} catch {
					// ignore
				}
			} else {
				rawJson = content.slice(jsonStart, jsonEnd);
				fullEnd = closeIdx + close.length;
				try {
					const parsed: unknown = JSON.parse(rawJson);
					if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
						args = parsed as Record<string, unknown>;
					}
				} catch {
					args = {};
				}
			}
		}

		markers.push({
			start,
			end: fullEnd,
			name,
			args,
			isStreaming,
			rawJson,
			subParent,
			subDepth,
		});

		if (isStreaming) {
			break;
		}

		from = fullEnd;
	}

	const planRe = /<(plan|todo)>([\s\S]*?)(?:<\/\1>|$)/gi;
	let mPlan;
	while ((mPlan = planRe.exec(content)) !== null) {
		if (findResultBlockContaining(resultBlocks, mPlan.index) != null) {
			continue;
		}
		markers.push({
			start: mPlan.index,
			end: mPlan.index + mPlan[0].length,
			name: mPlan[1]!.toLowerCase(),
			args: {},
			isPlan: true,
			rawJson: mPlan[2],
		});
	}

	return markers;
}

function unescapeToolResultBody(body: string): string {
	return body.split(TOOL_RESULT_CLOSE_ESC).join('</tool_result>');
}

/**
 * 流式追加时，此前缀之后的正文尚未形成完整 tool 协议闭合，分段结果可能仍变化。
 * 用于解析缓存等场景判断「稳定边界」（与 findAllToolResultBlocks / findAllToolCallMarkers 语义一致）。
 */
export function computeStableAgentToolProtocolPrefixLen(content: string): number {
	const resultBlocks = findAllToolResultBlocks(content);
	const lastRb = resultBlocks[resultBlocks.length - 1];
	if (lastRb && lastRb.fullEnd === content.length) {
		const fromOpen = content.slice(lastRb.index);
		if (!fromOpen.includes('</tool_result>')) {
			return lastRb.index;
		}
	}
	const markers = findAllToolCallMarkers(content, resultBlocks);
	for (let i = markers.length - 1; i >= 0; i--) {
		const mk = markers[i]!;
		if (mk.isStreaming) {
			return mk.start;
		}
	}
	return content.length;
}

function findAllToolResultBlocks(
	content: string
): ToolResultBlock[] {
	const out: ToolResultBlock[] = [];
	const open = '<tool_result tool="';
	const successMid = '" success="';
	let from = 0;
	while (from < content.length) {
		const start = content.indexOf(open, from);
		if (start === -1) {
			break;
		}
		const nameStart = start + open.length;
		const nameEnd = content.indexOf(successMid, nameStart);
		if (nameEnd === -1) {
			// 流式：头部还没完整，把整个尾部标记为"进行中"块，避免泄漏
			out.push({
				index: start,
				name: '',
				success: true,
				body: '',
				fullEnd: content.length,
			});
			break;
		}
		const successStart = nameEnd + successMid.length;
		const successEnd = content.indexOf('">', successStart);
		if (successEnd === -1) {
			// 流式：success 属性还没完整
			out.push({
				index: start,
				name: content.slice(nameStart, nameEnd),
				success: true,
				body: '',
				fullEnd: content.length,
			});
			break;
		}
		const successRaw = content.slice(successStart, successEnd);
		if (successRaw !== 'true' && successRaw !== 'false') {
			from = successEnd + 2;
			continue;
		}
		const bodyStart = successEnd + 2;
		const closeTag = '</tool_result>';
		const closeIdx = content.indexOf(closeTag, bodyStart);
		if (closeIdx === -1) {
			// 流式：body 还没完整，把到目前为止的内容作为 body
			const partialBody = unescapeToolResultBody(content.slice(bodyStart));
			out.push({
				index: start,
				name: content.slice(nameStart, nameEnd),
				success: successRaw === 'true',
				body: partialBody,
				fullEnd: content.length,
			});
			break;
		}
		const body = unescapeToolResultBody(content.slice(bodyStart, closeIdx));
		out.push({
			index: start,
			name: content.slice(nameStart, nameEnd),
			success: successRaw === 'true',
			body,
			fullEnd: closeIdx + closeTag.length,
		});
		from = closeIdx + closeTag.length;
	}
	return out;
}

/** 助手气泡是否含本应用序列化的 Agent 工具协议（用于从历史记录恢复时仍渲染工具卡片）。 */
export function assistantMessageUsesAgentToolProtocol(content: string): boolean {
	return (
		isStructuredAssistantMessage(content) ||
		content.includes(TOOL_CALL_OPEN) ||
		content.includes('<tool_result tool="') ||
		content.includes(PLAN_OPEN_1) ||
		content.includes(PLAN_OPEN_2)
	);
}

function tryParseToolArgs(rawJson: string): Record<string, unknown> {
	try {
		const parsed: unknown = JSON.parse(rawJson);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
	} catch {
		// Keep partial-json fallback behavior.
	}
	return {};
}

/** 从 read_file 返回的正文（6 位行号|内容）解析实际读取区间 */
function parseNumberedResultLineRange(result: string): { start: number; end: number } | null {
	const numbered = parseNumberedReadLines(result).filter(
		(line) => line.lineNo !== undefined,
	);
	if (numbered.length === 0) {
		return null;
	}
	let min = Infinity;
	let max = 0;
	for (const line of numbered) {
		const n = line.lineNo!;
		min = Math.min(min, n);
		max = Math.max(max, n);
	}
	return { start: min, end: Math.max(max, min) };
}

function computeReadFileAgentLink(mk: ParsedMarker, path: string, inProgress: boolean): AgentReadFileLink | undefined {
	if (!path.trim() || mk.success === false) {
		return undefined;
	}
	const p = path.trim();

	if (mk.result !== undefined && mk.result.trim()) {
		const head = mk.result.slice(0, 160);
		if (/^(File not found|Error:|Skipped binary)/i.test(head)) {
			return undefined;
		}
		const parsed = parseNumberedResultLineRange(mk.result);
		if (parsed) {
			return { path: p, startLine: parsed.start, endLine: parsed.end };
		}
	}

	const off = Number(mk.args.offset);
	const lim = Number(mk.args.limit);
	if (Number.isFinite(off) && off > 0) {
		const o = Math.floor(off);
		if (Number.isFinite(lim) && lim > 0) {
			const l = Math.floor(lim);
			return { path: p, startLine: o, endLine: Math.max(o, o + l - 1) };
		}
		return { path: p, startLine: o, endLine: o };
	}
	const sl = Number(mk.args.start_line);
	const el = Number(mk.args.end_line);
	const hasS = Number.isFinite(sl) && sl > 0;
	const hasE = Number.isFinite(el) && el > 0;
	if (hasS && hasE) {
		const a = Math.floor(sl);
		const b = Math.floor(el);
		return { path: p, startLine: Math.min(a, b), endLine: Math.max(a, b) };
	}
	if (hasS) {
		const a = Math.floor(sl);
		return { path: p, startLine: a, endLine: a };
	}

	if (inProgress) {
		return { path: p, startLine: 1, endLine: 1 };
	}
	return undefined;
}

function readFileActivityLabel(
	t: TFunction,
	path: string,
	link: AgentReadFileLink | undefined,
	inProgress: boolean,
	failed: boolean
): string {
	if (failed) {
		return t('agent.activity.read', { path });
	}
	if (!link) {
		return inProgress ? t('agent.activity.reading', { path }) : t('agent.activity.read', { path });
	}
	const { startLine: s, endLine: e } = link;
	if (inProgress) {
		if (s === 1 && e === 1) {
			return t('agent.activity.reading', { path });
		}
		if (s === e) {
			return t('agent.activity.readingAtLine', { path, line: s });
		}
		return t('agent.activity.readingWithRange', { path, start: s, end: e });
	}
	if (s === e) {
		return t('agent.activity.readAtLine', { path, line: s });
	}
	return t('agent.activity.readWithRange', { path, start: s, end: e });
}

function extractResultSummary(name: string, result: string | undefined, t: TFunction): string | undefined {
	if (!result) return undefined;
	switch (name) {
		case 'Read':
		case 'read_file': {
			const lines = result.split('\n');
			const count = lines.filter((l) => /^\s*\d+\|/.test(l)).length || lines.length;
			return t('agent.summary.readLines', { count });
		}
		case 'Glob': {
			if (result === 'No files found') return t('agent.summary.noMatches');
			const lines = result.split('\n').filter((l) => l.trim() && !/^Found\s/i.test(l));
			return t('agent.summary.dirEntries', { count: lines.length });
		}
		case 'list_dir': {
			const entries = result.split('\n').filter((l) => l.trim()).length;
			if (result === '(empty directory)') return t('agent.summary.emptyDir');
			return t('agent.summary.dirEntries', { count: entries });
		}
		case 'search_files':
		case 'Grep': {
			if (
				result === 'No matches found.' ||
				result === 'No files found' ||
				result.startsWith('No matches found')
			) {
				return t('agent.summary.noMatches');
			}
			const lines = result.split('\n').filter((l) => l.trim());
			return t('agent.summary.searchMatches', { count: lines.length });
		}
		case 'Bash':
		case 'execute_command': {
			const lines = result.split('\n').filter((l) => l.trim());
			if (lines.length === 1 && result.includes('(command completed with no output)')) return t('agent.summary.cmdNoOutput');
			return t('agent.summary.cmdOutput', { lines: lines.length });
		}
		case 'Write':
		case 'write_to_file':
		case 'Edit':
		case 'str_replace':
			return undefined;
		default:
			return undefined;
	}
}

/** 解析 Grep content / 旧 search_files 结果行：格式为 "path:lineNo:content" */
function parseSearchResultLines(result: string): ActivityResultLine[] {
	if (!result || result === 'No matches found.') return [];
	return result
		.split('\n')
		.filter((l) => l.trim())
		.map((line) => {
			// rg 输出格式：path:lineNo:content（路径可能含冒号，lineNo 是纯数字）
			const m = line.match(/^(.+?):(\d+):(.*)$/);
			if (m) {
				return {
					text: line,
					filePath: m[1],
					lineNo: parseInt(m[2]!, 10),
					matchText: m[3],
				};
			}
			return { text: line };
		});
}

/** 解析 read_file 结果行：格式为 "  123|content" */
function parseReadFileResultLines(result: string): ActivityResultLine[] {
	return parseNumberedReadLines(result);
}

/** 解析 list_dir 结果行 */
function parseDirResultLines(result: string): ActivityResultLine[] {
	if (!result || result === '(empty directory)') return [];
	return result
		.split('\n')
		.filter((l) => l.trim())
		.map((line) => ({ text: line }));
}

/** 解析 Bash / execute_command 标准输出（保留空行，与终端一致） */
function parseCommandResultLines(result: string): ActivityResultLine[] {
	if (!result || result.includes('(command completed with no output)')) return [];
	return result.split('\n').map((line) => ({ text: line }));
}

/**
 * 工具名规范化：把模型实际下发的工具名映射到 summarizeToolActivity 既有 case 能识别的规范名。
 *
 * 背景：分段器早期按「首字母大写的 Claude 风格工具名 + 少量小写别名」建 case，
 * 但生产会话里模型会下发小写或带命名空间前缀的名字（grep / web__search / web__fetch / run_command 等），
 * 全部落入 default 分支只渲染裸工具名，过程区出现无语义的活动行。
 * 规范化只改「显示归类」，原始名字仍保留在 default 兜底与工具卡片中。
 */
function canonicalToolName(name: string): string {
	switch (name) {
		case 'grep':
		case 'search_files':
			return 'Grep';
		case 'glob':
			return 'Glob';
		case 'web__search':
		case 'web_search':
		case 'websearch':
			return 'WebSearch';
		case 'web__fetch':
		case 'web_fetch':
			return 'Fetch';
		case 'run_command':
		case 'execute_command':
		case 'bash':
			return 'Bash';
		case 'read_file':
		case 'read':
			return 'Read';
		case 'write_file':
		case 'write':
			return 'Write';
		case 'edit_file':
		case 'edit':
		case 'str_replace_editor':
			return 'Edit';
		case 'list_dir':
		case 'list_files':
			return 'list_dir';
		case 'browser':
		case 'browser_control':
			return 'Browser';
		case 'computer':
			return 'Computer';
		default:
			return name;
	}
}

function summarizeToolActivity(mk: ParsedMarker, t: TFunction): ActivitySegment {
	const inProgress = mk.result === undefined;
	const failed = mk.success === false;
	const detail = failed ? compactActivityDetail(mk.result, t) : undefined;
	const canonicalName = canonicalToolName(mk.name);
	const summary = !inProgress && !failed ? extractResultSummary(canonicalName, mk.result, t) : undefined;

	const getPath = (argName = 'path') => {
		if (mk.args[argName]) return String(mk.args[argName]);
		// 工作区工具（list_dir 等）路径参数名为 relPath：path 字段缺失时按变体兜底
		const relFallback = argName === 'path' ? (mk.args.relPath ?? mk.args.rel_path) : undefined;
		if (relFallback) return String(relFallback);
		if (mk.isStreaming && mk.rawJson) {
			return (
				tailAfterKey(mk.rawJson, argName) ??
				(argName === 'path' ? tailAfterKey(mk.rawJson, 'relPath') : null) ??
				''
			);
		}
		return '';
	};

	const filePathFromArgs = () => {
		const direct = filePathFromToolArgs(mk.args, mk.isStreaming ? mk.rawJson : undefined);
		if (direct) return direct;
		return canonicalName === 'Edit' ? extractPathFromEditResult(mk.result ?? '') : '';
	};

	switch (canonicalName) {
		case 'Read':
		case 'read_file': {
			const p = filePathFromArgs();
			const agentReadLink = computeReadFileAgentLink(mk, p, inProgress);
			const resultLines =
				!inProgress && !failed && mk.result
					? parseReadFileResultLines(mk.result)
					: undefined;
			return withNestActivity(
				{
					type: 'activity',
					text: readFileActivityLabel(t, p, agentReadLink, inProgress, failed),
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
					summary,
					agentReadLink,
					resultLines,
					resultKind: resultLines ? 'read' : undefined,
				},
				mk
			);
		}
		case 'Write':
		case 'write_to_file': {
			const p = filePathFromArgs();
			let text = t('agent.activity.wrote', { path: p });
			if (typeof mk.result === 'string') {
				if (mk.result.startsWith('Created ')) text = t('agent.activity.created', { path: p });
				else if (mk.result.startsWith('Updated ')) text = t('agent.activity.updated', { path: p });
			}
			return withNestActivity(
				{
					type: 'activity',
					text: failed
						? t('agent.activity.writeFailed', { path: p })
						: inProgress
							? t('agent.activity.writing', { path: p })
							: text,
					status: failed ? 'error' : inProgress ? 'pending' : 'success',
					detail,
				},
				mk
			);
		}
		case 'Edit':
		case 'str_replace': {
			const p = filePathFromArgs();
			return withNestActivity(
				{
					type: 'activity',
					text: failed
						? t('agent.activity.editFailed', { path: p })
						: inProgress
							? t('agent.activity.editing', { path: p })
							: t('agent.activity.edited', { path: p }),
					status: failed ? 'error' : inProgress ? 'pending' : 'success',
					detail,
				},
				mk
			);
		}
		case 'Glob': {
			const pat = getPath('pattern') || '*';
			const body =
				mk.result?.replace(/^Found[^\n]*\n?/m, '').trim() ?? '';
			const resultLines =
				!inProgress && !failed && body && mk.result !== 'No files found'
					? parseDirResultLines(body)
					: undefined;
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress
						? t('agent.activity.searching', { pattern: pat })
						: t('agent.activity.searched', { pattern: pat }),
					status: inProgress ? 'pending' : 'success',
					detail,
					summary,
					resultLines,
					resultKind: resultLines ? 'dir' : undefined,
				},
				mk
			);
		}
		case 'list_dir': {
			const p = getPath() || '.';
			const resultLines =
				!inProgress && !failed && mk.result
					? parseDirResultLines(mk.result)
					: undefined;
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress ? t('agent.activity.listing', { path: p }) : t('agent.activity.listed', { path: p }),
					status: inProgress ? 'pending' : 'success',
					detail,
					summary,
					resultLines,
					resultKind: resultLines ? 'dir' : undefined,
				},
				mk
			);
		}
		case 'search_files':
		case 'Grep': {
			const pat = getPath('pattern');
			const res = mk.result;
			const canParseLines =
				!inProgress &&
				!failed &&
				res &&
				res !== 'No matches found.' &&
				res !== 'No files found' &&
				!res.startsWith('Found ') &&
				!res.includes('total occurrence');
			// info 明确无命中时也保留 search 结果卡，用于展示空结果文案
			const noMatches =
				typeof res === 'string' &&
				(res === 'No matches found.' || res.startsWith('No matches found'));
			const resultLines = canParseLines
				? parseSearchResultLines(res)
				: !inProgress && !failed && noMatches
					? []
					: undefined;
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress
						? t('agent.activity.searching', { pattern: pat })
						: t('agent.activity.searched', { pattern: pat }),
					status: inProgress ? 'pending' : 'success',
					detail,
					summary,
					resultLines,
					resultKind: resultLines !== undefined ? 'search' : undefined,
				},
				mk
			);
		}
		case 'WebSearch': {
			const query = String(mk.args.query ?? '').trim();
			// info 结果可解析出真实搜索详情时挂到活动行，供来源专用卡渲染
			const webSearch =
				!inProgress && !failed && typeof mk.result === 'string'
					? parseWebSearchToolResult(mk.result)
					: null;
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress
						? t('agent.activity.webSearching', { query: query || '…' })
						: t('agent.activity.webSearched', { query: query || '…' }),
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
					summary,
					...(webSearch ? { webSearch } : {}),
				},
				mk
			);
		}
		case 'Fetch': {
			const fetchUrl = String(mk.args.url ?? '').trim();
			const fetchMethod = String(mk.args.method ?? 'GET').toUpperCase();
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress
						? t('agent.activity.fetching', { method: fetchMethod, url: fetchUrl || '…' })
						: t('agent.activity.fetched', { method: fetchMethod, url: fetchUrl || '…' }),
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
					summary,
				},
				mk
			);
		}
		case 'ask_plan_question': {
			return withNestActivity(
				{
					type: 'activity',
					purpose: 'user_clarification',
					text: inProgress
						? t('plan.q.toolActivityPending')
						: failed
							? t('plan.q.toolActivityFailed')
							: t('plan.q.toolActivityDone'),
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
				},
				mk
			);
		}
		case 'ask': {
			return withNestActivity(
				{
					type: 'activity',
					purpose: 'user_clarification',
					text: inProgress
						? t('agent.userInput.toolActivityPending')
						: failed
							? t('agent.userInput.toolActivityFailed')
							: t('agent.userInput.toolActivityDone'),
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
				},
				mk
			);
		}
		case 'plan_submit_draft': {
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress
						? t('plan.draft.toolActivityPending')
						: failed
							? t('plan.draft.toolActivityFailed')
							: t('plan.draft.toolActivityDone'),
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
				},
				mk
			);
		}
		case 'Bash':
		case 'execute_command': {
			const cmd = getPath('command').slice(0, 60);
			const resultLines =
				!inProgress && !failed && mk.result
					? parseCommandResultLines(mk.result)
					: undefined;
			return withNestActivity(
				{
					type: 'activity',
					text: failed
						? t('agent.activity.cmdFailed', { cmd })
						: inProgress
							? t('agent.activity.running', { cmd })
							: t('agent.activity.ran', { cmd }),
					status: failed ? 'error' : inProgress ? 'pending' : 'success',
					detail,
					summary,
					resultLines: resultLines?.length ? resultLines : undefined,
					resultKind: resultLines?.length ? 'plain' : undefined,
				},
				mk
			);
		}
		case 'Agent':
		case 'delegate_task':
		case 'Task': {
			const hint = String(mk.args.prompt ?? mk.args.task ?? '').trim().slice(0, 72);
			const subT = String(mk.args.subagent_type ?? '').trim();
			const label =
				subT && hint
					? `${mk.name} (${subT}): ${hint}${hint.length >= 72 ? '…' : ''}`
					: hint
						? `${mk.name}: ${hint}${hint.length >= 72 ? '…' : ''}`
						: mk.name;
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress ? t('agent.toolPending', { name: label }) : label,
					status: inProgress ? 'pending' : failed ? 'error' : 'info',
					detail,
				},
				mk
			);
		}
		case 'terminal': {
			// info 终端命令正文可能位于 command（run/exec）或 data（write）；摘要必须带出正文，避免只剩工具名
			const action = String(mk.args.action ?? '').trim();
			const commandText = String(mk.args.command ?? mk.args.data ?? '')
				.replace(/\s+/g, ' ')
				.trim()
				.slice(0, 60);
			const commandAction = action === 'write' || action === 'run' || action === 'exec';
			if (commandAction && commandText) {
				const resultLines =
					!inProgress && !failed && mk.result ? parseCommandResultLines(mk.result) : undefined;
				return withNestActivity(
					{
						type: 'activity',
						text: failed
							? t('agent.activity.cmdFailed', { cmd: commandText })
							: inProgress
								? t('agent.activity.running', { cmd: commandText })
								: t('agent.activity.ran', { cmd: commandText }),
						status: failed ? 'error' : inProgress ? 'pending' : 'success',
						detail,
						summary,
						resultLines: resultLines?.length ? resultLines : undefined,
						resultKind: resultLines?.length ? 'plain' : undefined,
					},
					mk
				);
			}
			const terminalSummary = summarizeTerminalArgs(mk.args) || 'terminal';
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress
						? t('agent.toolPending', { name: terminalSummary })
						: terminalSummary,
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
				},
				mk
			);
		}
		case 'TodoWrite': {
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress
						? t('agent.toolPending', { name: 'TodoWrite' })
						: failed
							? t('agent.activity.cmdFailed', { cmd: 'TodoWrite' })
							: t('agent.todoWrite.updated'),
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
				},
				mk
			);
		}
		// info 子任务族工具：优先使用既有 i18n 文案，缺失时回退原始工具名
		case 'TaskCreate':
		case 'TaskList':
		case 'TaskGet':
		case 'TaskOutput':
		case 'TaskStop': {
			// info 按实测键名前缀拼接文案键（agent.tool.<工具名>）
			const key = `agent.tool.${mk.name}`;
			// info 翻译文案（t() 缺失 key 时返回键名本身，据此回退）
			const label = t(key);
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress ? t('agent.toolPending', { name: label }) : label === key ? mk.name : label,
					status: inProgress ? 'pending' : failed ? 'error' : 'success',
					detail,
				},
				mk
			);
		}
		default:
			return withNestActivity(
				{
					type: 'activity',
					text: inProgress ? t('agent.toolPending', { name: mk.name }) : mk.name,
					status: inProgress ? 'pending' : failed ? 'error' : 'info',
					detail,
				},
				mk
			);
	}
}

function compactActivityDetail(detail: string | undefined, t: TFunction): string | undefined {
	if (!detail) return undefined;
	const cleaned = detail.trim();
	if (!cleaned) return undefined;
	return cleaned.length > 1200 ? `${cleaned.slice(0, 1200)}${t('common.truncatedSuffix')}` : cleaned;
}

function clipPreviewText(text: string, maxChars = 8000): string | undefined {
	if (!text) return undefined;
	return text.length > maxChars ? text.slice(0, maxChars) : text;
}

function buildStreamingFileEditSegment(mk: ParsedMarker): FileEditSegment | null {
	if (!mk.rawJson || !WRITE_TOOLS.has(canonicalToolName(mk.name))) {
		return null;
	}

	const pathGuess = filePathFromToolArgs(mk.args, mk.rawJson);
	if (!pathGuess) {
		return null;
	}
	// info 流式前缀正成长为 xd:// 形态：抑制文件卡投影（防协议 URL 落定前闪现错误文件渲染）
	if (couldBecomeXdUrl(pathGuess)) {
		return null;
	}
	// info 显示归类用规范化名：小写工具名（edit/write_file 等）与既有 case 保持一致；
	// info str_replace 无规范化映射（保持原名），Edit 分支条件需显式含它（历史行为）
	const canonicalStreamingName = canonicalToolName(mk.name);
	if (canonicalStreamingName === 'Edit' || mk.name === 'str_replace') {
		const oldStr = stringArgOrStreamingTail(mk.args, mk.rawJson, OLD_STRING_ARG_KEYS);
		const newStr = stringArgOrStreamingTail(mk.args, mk.rawJson, NEW_STRING_ARG_KEYS);
		if (oldStr || newStr) {
			return {
				type: 'file_edit',
				path: pathGuess,
				additions: countLines(newStr),
				deletions: countLines(oldStr),
				oldStr: clipPreviewText(oldStr),
				newStr: clipPreviewText(newStr),
				isStreaming: true,
			};
		}
		// info IDE 原生 edit（hashline 补丁形态）：old/new 字段缺失，从 input 载荷提取补丁体预览
		const input =
			firstStringArg(mk.args, ['input']) || tailAfterAnyKey(mk.rawJson, ['input']) || '';
		if (input) {
			const preview = extractHashlineEditPreview(input);
			return {
				type: 'file_edit',
				path: pathGuess,
				additions: preview.additions,
				deletions: preview.deletions,
				newStr: clipPreviewText(preview.newStr),
				isStreaming: true,
			};
		}
		return {
			type: 'file_edit',
			path: pathGuess,
			additions: 0,
			deletions: 0,
			isStreaming: true,
		};
	}

	const content = tailAfterKey(mk.rawJson, 'content') ?? String(mk.args.content ?? '');
	return {
		type: 'file_edit',
		path: pathGuess,
		additions: countLines(content),
		deletions: 0,
		newStr: clipPreviewText(content),
		isNew: true,
		isStreaming: true,
	};
}

export function buildStreamingToolSegments(
	preview: StreamingToolPreview | null | undefined,
	options?: SegmentAssistantOptions
): AssistantSegment[] {
	if (!preview) {
		return [];
	}
	const t = options?.t ?? defaultT;
	const mk: ParsedMarker = {
		start: 0,
		end: 0,
		name: preview.name,
		args: tryParseToolArgs(preview.partialJson),
		isStreaming: true,
		rawJson: preview.partialJson,
	};
	const activity = summarizeToolActivity(mk, t);
	// info 内部 URL 设备调用（read/write + scheme:// path）：投影为 tool_call 卡片，禁止裸渲染 JSON args
	if (isInternalUrlToolCall(preview.name, mk.args)) {
		// info reply 档写（out:// 等）：回复正文走 assistant 文本注入，流式期即抑制工具卡防闪现重复
		if (isUselessUrlWriteToolCall(preview.name, mk.args, undefined)) {
			return [];
		}
		return [activity, { type: 'tool_call', name: preview.name, args: mk.args }];
	}
	if (!WRITE_TOOLS.has(canonicalToolName(preview.name))) {
		return [activity];
	}
	const edit = buildStreamingFileEditSegment(mk);
	return edit ? [activity, edit] : [activity];
}

function markerHasSubstantiveTail(content: string, mk: ParsedMarker): boolean {
	if (mk.isStreaming || mk.result !== undefined) {
		return false;
	}
	return content.slice(mk.end).trim().length > 0;
}

function extractToolSegments(content: string, t: TFunction): { segments: AssistantSegment[]; hasTools: boolean } {
	const dbg = agentSegmentDebugEnabled();
	const resultBlocks = findAllToolResultBlocks(content);
	const markers = findAllToolCallMarkers(content, resultBlocks);
	if (markers.length === 0 && resultBlocks.length === 0) {
		return { segments: [], hasTools: false };
	}
	if (dbg) {
		agentSegmentDebugLog('extractToolSegments:start', {
			contentLen: content.length,
			toolResultBlocks: resultBlocks.length,
			markers: markers.length,
		});
	}
	// 有 tool_result 块但没有对应 tool_call 标记时（如流式时序差异），
	// 为每个孤立的 tool_result 块合成虚拟 marker，避免原始 XML 泄漏到渲染层
	if (markers.length === 0 && resultBlocks.length > 0) {
		const syntheticSegments: AssistantSegment[] = [];
		let cursor = 0;
		for (const r of resultBlocks) {
			if (r.index > cursor) {
				const text = content.slice(cursor, r.index).trim();
				if (text) syntheticSegments.push(...segmentTextWithFenceSupport(text));
			}
			// 判断是否为流式未闭合块：fullEnd 等于 content.length 且 body 为空或未完整
			const isStreaming = r.fullEnd === content.length && !content.endsWith('</tool_result>');
			// info 孤立结果块同样支持可渲染细节：解码后从展示文本去除尾注
			const renderDetails = isStreaming ? null : readToolRenderDetails(r.body);
			const synMk: ParsedMarker = {
				start: r.index,
				end: r.fullEnd,
				name: r.name || 'tool',
				args: {},
				// 流式未闭合时不设置 result，让 summarizeToolActivity 认为它是进行中的
				result: isStreaming
					? undefined
					: renderDetails
						? stripToolRenderDetailsMarker(r.body)
						: r.body,
				success: r.success,
				isStreaming,
			};
			syntheticSegments.push(summarizeToolActivity(synMk, t));
			if (renderDetails) {
				appendRenderDetailSegments(syntheticSegments, renderDetails, t);
			}
			cursor = r.fullEnd;
		}
		if (cursor < content.length) {
			const text = content.slice(cursor).trim();
			if (text) syntheticSegments.push(...segmentTextWithFenceSupport(text));
		}
		const merged = groupActivities(mergeAdjacentMarkdown(syntheticSegments));
		if (dbg) {
			agentSegmentDebugLog('extractToolSegments:synthetic', {
				segmentCount: merged.length,
				histogram: segmentTypeHistogram(merged),
			});
		}
		return { segments: merged, hasTools: true };
	}
	for (const r of resultBlocks) {
		const prev = markers.find(
			(mk) => mk.name === r.name && mk.end <= r.index && mk.result === undefined
		);
		if (prev) {
			prev.result = r.body;
			prev.success = r.success;
			prev.end = r.fullEnd;
		} else {
			// 孤立的 tool_result：没有对应 tool_call，合成虚拟 marker 避免原始 XML 泄漏
			const isStreaming = r.fullEnd === content.length && !content.endsWith('</tool_result>');
			markers.push({
				start: r.index,
				end: r.fullEnd,
				name: r.name || 'tool',
				args: {},
				result: isStreaming ? undefined : r.body,
				success: r.success,
				isStreaming,
			});
		}
	}

	markers.sort((a, b) => a.start - b.start);

	const segments: AssistantSegment[] = [];
	let cursor = 0;

	for (const mk of markers) {
		if (mk.start > cursor) {
			const text = content.slice(cursor, mk.start).trim();
			if (text) segments.push(...segmentTextWithFenceSupport(text));
		}

		// info 先解码可渲染细节并去除尾注：后续文本处理与卡片展示不再看到标记
		const renderDetails = mk.result !== undefined ? readToolRenderDetails(mk.result) : null;
		if (renderDetails && mk.result !== undefined) {
			mk.result = stripToolRenderDetailsMarker(mk.result);
		}

		if (mk.isPlan) {
			const lines = (mk.rawJson || '').split('\n');
			const todos: Array<{ id: string; content: string; status: 'pending' | 'completed' }> = [];
			let stepNum = 0;
			for (const line of lines) {
				const m = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
				if (m) {
					stepNum++;
					todos.push({
						id: `todo-${mk.start}-${stepNum}`,
						content: m[2]!.trim(),
						status: m[1]!.trim().toLowerCase() === 'x' ? 'completed' : 'pending',
					});
				}
			}
			if (todos.length > 0) {
				segments.push({ type: 'plan_todo', todos });
			}
			cursor = mk.end;
			continue;
		}

		if (mk.name === 'begin_outcome') {
			segments.push({ type: 'outcome_marker' });
			cursor = mk.end;
			continue;
		}

		const normalizedMk =
			markerHasSubstantiveTail(content, mk)
				? { ...mk, result: '', success: true as const }
				: mk;
		// 显示归类用规范化名：小写/带命名空间的工具名与既有 case / WRITE_TOOLS 保持一致
		const canonicalName = canonicalToolName(mk.name);
		const activityBase = summarizeToolActivity(normalizedMk, t);
		// info read 警告细节挂到读取活动行（details 缺失时保持原样）
		const activity =
			renderDetails?.read && isReadToolName(mk.name)
				? { ...activityBase, readDetails: renderDetails.read }
				: activityBase;

		// info 内部 URL 设备调用（read/write + scheme:// path）：投影为 tool_call 卡片，
		// info read 呈设备语义、write 不裸渲染 JSON args（与实时流一致）
		if (isInternalUrlToolCall(mk.name, mk.args)) {
			// info reply 档写（out:// 等）成功回执：回复正文已注入 assistant 文本，抑制工具卡防重复
			if (!isUselessUrlWriteToolCall(mk.name, mk.args, mk.result)) {
				segments.push({ type: 'tool_call', name: mk.name, args: mk.args, result: mk.result, success: mk.success });
			}
			cursor = mk.end;
			continue;
		}

		if (WRITE_TOOLS.has(canonicalName)) {
			if (normalizedMk.success) {
				segments.push(activity);
				const filePath =
					filePathFromToolArgs(mk.args, mk.rawJson) || extractPathFromEditResult(mk.result ?? '');
				if (canonicalName === 'Edit') {
					const oldStr = firstStringArg(mk.args, OLD_STRING_ARG_KEYS);
					const newStr = firstStringArg(mk.args, NEW_STRING_ARG_KEYS);
					const lineMatch =
						mk.result?.match(/at line (\d+)/) ?? mk.result?.match(/first at line (\d+)/);
					if (oldStr || newStr) {
						segments.push({
							type: 'file_edit',
							path: filePath,
							additions: countLines(newStr),
							deletions: countLines(oldStr),
							startLine: lineMatch ? parseInt(lineMatch[1]!, 10) : undefined,
							oldStr: clipPreviewText(oldStr),
							newStr: clipPreviewText(newStr),
						});
					} else {
						// info IDE 原生 edit（hashline 补丁形态）：优先回执内真实 diff，缺失时从 input 载荷提取补丁体
						const resultDiff = extractEditResultDiff(mk.result ?? '');
						if (resultDiff) {
							const stats = countDiffAddDel(resultDiff);
							segments.push({
								type: 'file_edit',
								path: filePath,
								additions: stats.additions,
								deletions: stats.deletions,
								startLine: lineMatch ? parseInt(lineMatch[1]!, 10) : firstHunkNewStartLine(resultDiff) ?? undefined,
								diff: resultDiff,
							});
						} else {
							const input =
								firstStringArg(mk.args, ['input']) ||
								tailAfterAnyKey(mk.rawJson, ['input']) ||
								'';
							const preview = extractHashlineEditPreview(input);
							if (preview.additions > 0 || preview.deletions > 0) {
								segments.push({
									type: 'file_edit',
									path: filePath,
									additions: preview.additions,
									deletions: preview.deletions,
									startLine: lineMatch ? parseInt(lineMatch[1]!, 10) : undefined,
									newStr: clipPreviewText(preview.newStr),
								});
							}
						}
					}
				} else {
					const c = String(mk.args.content ?? '');
					segments.push({
						type: 'file_edit',
						path: filePath,
						additions: countLines(c),
						deletions: 0,
						newStr: clipPreviewText(c),
						isNew: true,
					});
				}
			} else if (mk.isStreaming && mk.rawJson) {
				segments.push(activity);
				const streamingEdit = buildStreamingFileEditSegment(mk);
				if (streamingEdit) {
					segments.push(streamingEdit);
				}
			} else if (mk.result === undefined && mk.rawJson && !markerHasSubstantiveTail(content, mk)) {
				segments.push(activity);
				const pendingEdit = buildStreamingFileEditSegment(mk);
				if (pendingEdit) {
					segments.push(pendingEdit);
				}
			} else {
				segments.push(activity);
			}
		} else if (mk.isStreaming && mk.rawJson) {
			segments.push(activity);
			const streamingEdit = buildStreamingFileEditSegment(mk);
			if (streamingEdit) {
				segments.push(streamingEdit);
			}
		} else if (mk.result === undefined && mk.rawJson && !markerHasSubstantiveTail(content, mk)) {
			segments.push(activity);
			const pendingEdit = buildStreamingFileEditSegment(mk);
			if (pendingEdit) {
				segments.push(pendingEdit);
			}
		} else {
			// TodoWrite: render as plan_todo segment instead of generic activity
			if (mk.name === 'TodoWrite') {
				const todosRaw = Array.isArray(mk.args.todos) ? mk.args.todos : [];
				const todos = todosRaw.map((t: Record<string, unknown>, idx: number) => ({
					id: `todo-${mk.start}-${idx}`,
					content: String(t.content ?? ''),
					status: (['pending', 'in_progress', 'completed'].includes(String(t.status))
						? String(t.status)
						: 'pending') as 'pending' | 'in_progress' | 'completed',
					activeForm: typeof t.activeForm === 'string' ? t.activeForm : undefined,
				}));
				if (todos.length > 0) {
					segments.push({ type: 'plan_todo', todos });
				} else {
					segments.push(activity);
				}
			} else {
				segments.push(activity);
			}
		}

		// info 字段存在才展开提示行/文件卡；19.4.0 无该细节时不产生任何段
		if (renderDetails) {
			appendRenderDetailSegments(segments, renderDetails, t);
		}

		cursor = mk.end;
	}

	if (cursor < content.length) {
		const text = content.slice(cursor).trim();
		if (text) segments.push(...segmentTextWithFenceSupport(text));
	}

	const done = groupActivities(mergeAdjacentMarkdown(segments));
	if (dbg) {
		agentSegmentDebugLog('extractToolSegments:done', {
			segmentCount: done.length,
			histogram: segmentTypeHistogram(done),
		});
	}
	return { segments: done, hasTools: true };
}

/** 仅 tool_call、尚无 tool_result：用于「工具执行中」活动行（pending） */
export function segmentsFromPendingToolCall(name: string, argsJson: string, t: TFunction): AssistantSegment[] {
	const wire = `\n<tool_call tool="${name}">${argsJson}</tool_call>\n`;
	return extractToolSegments(wire, t).segments;
}

/** 单轮已闭合 tool_call + tool_result，与整段协议解析结果一致 */
export function segmentsFromClosedToolRound(
	name: string,
	argsJson: string,
	result: string,
	success: boolean,
	t: TFunction
): AssistantSegment[] {
	const safe = result.split('</tool_result>').join('</tool\u200c_result>');
	const wire = `\n<tool_call tool="${name}">${argsJson}</tool_call>\n<tool_result tool="${name}" success="${success ? 'true' : 'false'}">${safe}</tool_result>\n`;
	return extractToolSegments(wire, t).segments;
}

/** 合并相邻 markdown 并折叠 activity_group，供 live blocks 与解析结果共用 */
export function finalizeAssistantSegmentsForRender(segments: AssistantSegment[]): AssistantSegment[] {
	const deduped = deduplicatePlanTodos(mergeAdjacentMarkdown(segments));
	return groupActivities(deduped);
}

/**
 * 去重 plan_todo 段：同一条消息中可能有多个 TodoWrite 调用，
 * 每次调用都是完整列表替换，因此只保留最后一个并移到末尾。
 */
function deduplicatePlanTodos(segments: AssistantSegment[]): AssistantSegment[] {
	let lastPlanTodo: AssistantSegment | null = null;
	const out: AssistantSegment[] = [];
	for (const seg of segments) {
		if (seg.type === 'plan_todo') {
			lastPlanTodo = seg;
		} else {
			out.push(seg);
		}
	}
	if (lastPlanTodo) {
		out.push(lastPlanTodo);
	}
	return out;
}

function countLines(s: string): number {
	if (!s) return 0;
	return s.split('\n').length;
}

function normalizeSnippetLines(text: string | undefined): string[] {
	const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
	if (!normalized) {
		return [];
	}
	return normalized.split('\n');
}

function normalizeChangeKeyInput(text: string): string {
	return text.replace(/\r\n?/g, '\n').trim();
}

function hashChangeKeySource(text: string): string {
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return `${(h >>> 0).toString(16)}:${text.length}`;
}

export function agentChangeKeyFromDiff(diff: string | null | undefined): string | null {
	const normalized = normalizeChangeKeyInput(String(diff ?? ''));
	if (!normalized) {
		return null;
	}
	return `diff:${hashChangeKeySource(normalized)}`;
}

export function buildFileEditPreviewDiff(edit: {
	path: string;
	startLine?: number;
	oldStr?: string;
	newStr?: string;
	isNew?: boolean;
}): string {
	const path = String(edit.path ?? '').trim().replace(/\\/g, '/');
	const oldLines = normalizeSnippetLines(edit.oldStr);
	const newLines = normalizeSnippetLines(edit.newStr);
	if (!path || (oldLines.length === 0 && newLines.length === 0)) {
		return '';
	}
	if (edit.isNew && oldLines.length === 0) {
		const body = newLines.map((line) => `+${line}`).join('\n');
		return [
			`diff --git a/${path} b/${path}`,
			'new file mode 100644',
			'--- /dev/null',
			`+++ b/${path}`,
			`@@ -0,0 +1,${newLines.length} @@`,
			body,
		].join('\n');
	}
	const startLine =
		typeof edit.startLine === 'number' && Number.isFinite(edit.startLine) && edit.startLine > 0
			? Math.floor(edit.startLine)
			: 1;
	const oldCount = oldLines.length;
	const newCount = newLines.length;
	const body = [
		...oldLines.map((line) => `-${line}`),
		...newLines.map((line) => `+${line}`),
	].join('\n');
	return [
		`diff --git a/${path} b/${path}`,
		`--- a/${path}`,
		`+++ b/${path}`,
		`@@ -${startLine},${oldCount} +${startLine},${newCount} @@`,
		body,
	].join('\n');
}

/** Extract cumulative file changes from all segments (for the sticky bottom panel) */
export function collectFileChanges(segments: AssistantSegment[]): FileChangeSummary[] {
	const map = new Map<string, FileChangeSummary>();
	for (const seg of segments) {
		if (seg.type === 'file_edit') {
			const existing = map.get(seg.path) ?? { path: seg.path, additions: 0, deletions: 0 };
			existing.additions += seg.additions;
			existing.deletions += seg.deletions;
			if (seg.startLine && !existing.startLine) existing.startLine = seg.startLine;
			if (!existing.diff) {
				// info 真实 diff 优先（edit 回执携带）；缺失时按 old/new 片段合成预览 diff
				const diff = seg.diff?.trim() ? seg.diff : buildFileEditPreviewDiff(seg);
				if (diff) {
					existing.diff = diff;
				}
			}
			map.set(seg.path, existing);
		}
	}
	return Array.from(map.values());
}

export function fileEditChangeKey(edit: Pick<FileEditSegment, 'path' | 'startLine' | 'oldStr' | 'newStr' | 'isNew' | 'diff'>): string | null {
	// info 真实 diff 优先（与回执展示一致；同一编辑在撤销判定/高亮链路上键值稳定）
	const diff = edit.diff?.trim() ? edit.diff : buildFileEditPreviewDiff(edit);
	return agentChangeKeyFromDiff(diff);
}

// ─── Main entry ─────────────────────────────────────────────────────────

export type SegmentAssistantOptions = {
	t?: TFunction;
	planUi?: boolean;
};

function expandSubAgentsInSegments(segs: AssistantSegment[]): AssistantSegment[] {
	const out: AssistantSegment[] = [];
	const re =
		/<sub_agent_delta parent="([^"]*)" depth="(\d+)">([\s\S]*?)<\/sub_agent_delta>|<sub_agent_thinking parent="([^"]*)" depth="(\d+)">([\s\S]*?)<\/sub_agent_thinking>/g;
	for (const s of segs) {
		if (s.type !== 'markdown') {
			out.push(s);
			continue;
		}
		const text = s.text;
		let last = 0;
		let matched = false;
		let m: RegExpExecArray | null;
		re.lastIndex = 0;
		while ((m = re.exec(text)) !== null) {
			matched = true;
			if (m.index > last) {
				const chunk = text.slice(last, m.index).trim();
				if (chunk) out.push(...segmentParagraphsForActivity(chunk));
			}
			// Historical streams may contain nested sub-agent XML markers in the main
			// assistant text. Sub-agent details now live in the Agent session sidebar,
			// so these markers are intentionally dropped from chat rendering.
			last = m.index + m[0].length;
		}
		if (matched) {
			if (last < text.length) {
				const chunk = text.slice(last).trim();
				if (chunk) out.push(...segmentParagraphsForActivity(chunk));
			}
		} else {
			out.push(s);
		}
	}
	return out;
}

function segmentAssistantContentCore(
	content: string,
	t: TFunction,
	planUi = false
): AssistantSegment[] {
	const dbg = agentSegmentDebugEnabled();
	const t0 = dbg ? performance.now() : 0;
	const questionDisplay = planUi
		? assistantDisplayStripQuestionBlock(content)
		: { text: content, questionState: 'none' as const };
	const displayText = planUi
		? stripPlanDocumentForChatDisplay(questionDisplay.text)
		: questionDisplay.text;
	const planQuestionActivity =
		questionDisplay.questionState === 'none'
			? null
			: ({
					type: 'activity',
					text:
						questionDisplay.questionState === 'pending'
							? t('plan.q.chatActivityPending')
							: t('plan.q.chatActivity'),
					status: questionDisplay.questionState === 'pending' ? 'pending' : 'info',
				} satisfies ActivitySegment);

	const { segments: toolSegments, hasTools } = extractToolSegments(displayText, t);
	if (hasTools) {
		const out = planQuestionActivity ? [...toolSegments, planQuestionActivity] : toolSegments;
		if (dbg) {
			agentSegmentDebugLog('segmentAssistantContentCore:tools', {
				ms: Number((performance.now() - t0).toFixed(2)),
				contentLen: content.length,
				segmentCount: out.length,
				histogram: segmentTypeHistogram(out),
			});
		}
		return out;
	}
	const plain = segmentTextWithFenceSupport(displayText);
	const out = planQuestionActivity ? [...plain, planQuestionActivity] : plain;
	if (dbg) {
		agentSegmentDebugLog('segmentAssistantContentCore:plain', {
			ms: Number((performance.now() - t0).toFixed(2)),
			contentLen: content.length,
			segmentCount: out.length,
			histogram: segmentTypeHistogram(out),
		});
	}
	return out;
}

export function segmentAssistantContent(content: string, options?: SegmentAssistantOptions): AssistantSegment[] {
	const t = options?.t ?? defaultT;
	return expandSubAgentsInSegments(segmentAssistantContentCore(content, t, options?.planUi));
}

/**
 * 助手正文：优先解析结构化 JSON（Agent 落盘格式），否则走内嵌 XML 协议解析。
 * 渲染结果与旧版 XML 路径一致，保持 UI 观感不变。
 */
/** 探索类工具名：历史回放保持 activity 折叠观感（读/搜/列目录/网页只读），其余工具渲染结果卡片 */
const EXPLORE_ACTIVITY_TOOL_NAMES = new Set([
	'read_file',
	'read',
	'glob',
	'grep',
	'list_dir',
	'ls',
	'search_files',
	'tool_search',
	'memory_read',
	'web__search',
	'web__fetch',
	'list_mcp_resources',
	'read_mcp_resource',
	'view_image',
]);
/**
 * 工具在对话区的呈现归类（持久化结构化路径与实时块路径共用同一套判定）：
 * - hidden：无价值 URL 写（out:// 回复档），回复正文已注入文本，不展示工具；
 * - outcome_marker：begin_outcome 不可见切分标记，供 preflight/outcome 分段消费；
 * - tool_call：内部 URL 设备调用与其余结果型工具（命令/子代理/MCP 等）→ 工具卡；
 * - activity：探索类只读工具（读/搜/列目录/网页只读）→ 折叠活动行；
 * - file_edit：写类工具 → 活动行 + 文件修改卡。
 */
export type ToolRenderClass = 'hidden' | 'outcome_marker' | 'tool_call' | 'activity' | 'file_edit';

/**
 * 按工具名与参数判定渲染归类。
 * @param name 工具名（模型原始下发名）
 * @param args 工具参数
 * @param result 工具结果（实时未落定传 undefined；仅 hidden 判定消费）
 * @returns 渲染归类
 */
export function classifyToolRenderClass(
	name: string,
	args: Record<string, unknown>,
	result?: string
): ToolRenderClass {
	if (name === 'begin_outcome') {
		return 'outcome_marker';
	}
	if (isUselessUrlWriteToolCall(name, args, result)) {
		return 'hidden';
	}
	if (isInternalUrlToolCall(name, args)) {
		return 'tool_call';
	}
	if (EXPLORE_ACTIVITY_TOOL_NAMES.has(name)) {
		return 'activity';
	}
	if (WRITE_TOOLS.has(canonicalToolName(name))) {
		return 'file_edit';
	}
	return 'tool_call';
}

/** 媒体字段到段字段的映射（只搬运真实存在的字段） */
type MediaSegmentFields = Pick<
	ActivitySegment,
	'mediaPath' | 'displayTargets' | 'readContentType' | 'mediaWidth' | 'mediaHeight'
>;

/** 媒体来源转段字段：缺失字段不写入，避免产生空键 */
function mediaToSegmentFields(media: MediaAttachmentSource | undefined): MediaSegmentFields {
	if (!media) {
		return {};
	}
	return {
		...(media.mediaPath !== undefined ? { mediaPath: media.mediaPath } : {}),
		...(media.displayTargets !== undefined ? { displayTargets: media.displayTargets } : {}),
		...(media.contentType !== undefined ? { readContentType: media.contentType } : {}),
		...(media.width !== undefined ? { mediaWidth: media.width } : {}),
		...(media.height !== undefined ? { mediaHeight: media.height } : {}),
	};
}

/** 把媒体字段附加到工具产出的活动行上（无字段原样返回，不引入空块） */
function attachMediaToActivitySegments(
	segments: AssistantSegment[],
	media: MediaAttachmentSource | undefined,
): AssistantSegment[] {
	if (!media) {
		return segments;
	}
	const fields = mediaToSegmentFields(media);
	return segments.map((seg) => (seg.type === 'activity' ? { ...seg, ...fields } : seg));
}

/** 是否为读取类工具名（含大小写/下划线变体） */
export function isReadToolName(name: string): boolean {
	return name === 'read' || name === 'read_file';
}

/** 把 read 警告细节附加到读取活动行（仅命中 read 结果才挂载） */
export function attachReadDetailsToActivitySegments(
	segments: AssistantSegment[],
	readDetails: ToolReadDetails | undefined,
): AssistantSegment[] {
	if (!readDetails) {
		return segments;
	}
	return segments.map((seg) =>
		seg.type === 'activity' && (seg.resultKind === 'read' || seg.agentReadLink !== undefined)
			? { ...seg, readDetails }
			: seg,
	);
}

export function segmentAssistantContentUnified(content: string, options?: SegmentAssistantOptions): AssistantSegment[] {
	const t = options?.t ?? defaultT;
	const dbg = agentSegmentDebugEnabled();
	const t0 = dbg ? performance.now() : 0;
	// info 修复性解析兜底：历史脏数据（合法包络 + 尾部裸文本）严格 parse 失败时按最长可解析前缀恢复，
	// 防止协议 JSON 原文直接展示给用户（写端单一恒合法，此兜底为历史数据兼容）
	const p = parseAgentAssistantPayload(content) ?? parseAgentAssistantPayloadRepaired(content);
	let out: AssistantSegment[];
	if (p) {
		const merged: AssistantSegment[] = [];
		for (const part of p.parts) {
			if (part.type === 'text') {
				if (part.text) merged.push(...segmentAssistantContentCore(part.text, t, options?.planUi));
				continue;
			}
			const renderClass = classifyToolRenderClass(part.name, part.args, part.result);
			if (renderClass === 'hidden') {
				// info reply 档写（out:// 等）回执：回复正文已在 text part 注入，抑制工具卡防重复
				continue;
			}
			if (renderClass === 'outcome_marker') {
				// info 显式分段标记：不可见，供 preflight/outcome 切分
				merged.push({ type: 'outcome_marker' });
				continue;
			}
			// info 可渲染细节优先取结构化字段（新消息）；缺失时回退旧尾注解码（历史兼容）
			const renderDetails = part.renderDetails ?? readToolRenderDetails(part.result);
			const renderPart =
				renderDetails === null
					? part
					: { ...part, result: stripToolRenderDetailsMarker(part.result) };
			if (renderClass === 'activity') {
				// info 探索类工具保留 legacy activity 行（groupActivities 折叠为「探索组」，与上游一致观感）
				const mini = structuredToLegacyAgentXml({ _asyncAssistant: 1, v: 1, parts: [renderPart] });
				const activitySegments = extractToolSegments(mini, t).segments;
				// info 媒体字段（图片读取等产物）与 read 警告附加到活动行，供渲染层展示
				merged.push(
					...attachReadDetailsToActivitySegments(
						attachMediaToActivitySegments(activitySegments, readMediaAttachmentSource(part)),
						renderDetails?.read,
					),
				);
				if (renderDetails) {
					appendRenderDetailSegments(merged, renderDetails, t);
				}
				continue;
			}
			if (renderClass === 'file_edit') {
				// info 文件写/编辑工具走 legacy 分段：产出独立文件修改卡片（含 hashline 补丁预览与真实 diff 消费），
				// info 不落入通用 tool_call 卡（通用卡只展示参数摘要，无修改内容预览）
				const mini = structuredToLegacyAgentXml({ _asyncAssistant: 1, v: 1, parts: [renderPart] });
				merged.push(...extractToolSegments(mini, t).segments);
				if (renderDetails) {
					appendRenderDetailSegments(merged, renderDetails, t);
				}
				continue;
			}
			// info 结果型工具直接产出 tool_call 卡片段（AgentToolCard 渲染：参数摘要+状态徽标，可展开详情）
			const media = readMediaAttachmentSource(part);
			merged.push({
				type: 'tool_call',
				name: part.name,
				args: part.args,
				result: renderPart.result,
				success: part.success,
				...pickToolFooterFields(renderDetails),
				...(renderDetails?.find !== undefined ? { findDetails: renderDetails.find } : {}),
				...mediaToSegmentFields(media),
				...(renderDetails?.read !== undefined ? { readDetails: renderDetails.read } : {}),
			});
			if (renderDetails) {
				appendRenderDetailSegments(merged, renderDetails, t);
			}
		}
		/** `parts: []` 或仅有空 text 时落盘 JSON 无可见内容，避免把原始协议串显示给用户 */
		if (merged.length === 0) {
			merged.push({ type: 'markdown', text: t('agent.emptyStructuredReply') });
		}
		out = expandSubAgentsInSegments(groupActivities(mergeAdjacentMarkdown(merged)));
	} else {
		out = segmentAssistantContent(content, options);
	}
	if (dbg) {
		agentSegmentDebugLog('segmentAssistantContentUnified:summary', {
			ms: Number((performance.now() - t0).toFixed(2)),
			contentLen: content.length,
			structured: Boolean(p),
			parts: p?.parts.length,
			segmentCount: out.length,
			histogram: segmentTypeHistogram(out),
		});
	}
	return out;
}

function mergeAdjacentMarkdown(segs: AssistantSegment[]): AssistantSegment[] {
	const m: AssistantSegment[] = [];
	const last = (): AssistantSegment | undefined => m[m.length - 1];
	for (const s of segs) {
		const prev = last();
		if (s.type === 'markdown' && prev?.type === 'markdown') {
			// info 不可变合并：不修改入参段对象，避免共享引用（缓存段/上游数组）被污染
			m[m.length - 1] = { type: 'markdown', text: `${prev.text}\n\n${s.text}` };
		} else {
			m.push(s);
		}
	}
	return m;
}

function isExplorationActivity(seg: ActivitySegment): boolean {
	return seg.resultKind === 'search' || seg.resultKind === 'read' || seg.resultKind === 'dir';
}

/** 为一组 activity 生成摘要标签（仿 Cursor "Explored N files, M searches"） */
function buildGroupSummary(items: ActivitySegment[]): string {
	let reads = 0, searches = 0, dirs = 0, cmds = 0, writes = 0, others = 0;
	for (const it of items) {
		const t = it.text.toLowerCase();
		if (it.resultKind === 'read' || /read|reading/.test(t)) reads++;
		else if (it.resultKind === 'search' || /search|searched|searching|grepped/.test(t)) searches++;
		else if (it.resultKind === 'dir' || /list|listed|listing/.test(t)) dirs++;
		else if (/ran|running|run|executed|command/.test(t)) cmds++;
		else if (/wrote|write|created|updated|edited|edit/.test(t)) writes++;
		else others++;
	}
	const parts: string[] = [];
	const total = reads + searches + dirs + cmds + writes + others;
	if (reads > 0) parts.push(`${reads} file${reads > 1 ? 's' : ''}`);
	if (searches > 0) parts.push(`${searches} search${searches > 1 ? 'es' : ''}`);
	if (dirs > 0) parts.push(`${dirs} dir${dirs > 1 ? 's' : ''}`);
	if (cmds > 0) parts.push(`${cmds} command${cmds > 1 ? 's' : ''}`);
	if (writes > 0) parts.push(`${writes} edit${writes > 1 ? 's' : ''}`);
	if (others > 0 && parts.length === 0) parts.push(`${others} step${others > 1 ? 's' : ''}`);
	if (parts.length === 0) return `${total} step${total > 1 ? 's' : ''}`;
	return `Explored ${parts.join(', ')}`;
}

/**
 * 把连续的 activity 行（以及紧跟其后的 file_edit）合并成 activity_group。
 * file_edit 不进入 group，保持独立渲染（diff 卡片）。
 * 单个 pending activity 不合并（仍单独显示，避免"进行中"状态被折叠）。
 */
function groupActivities(segs: AssistantSegment[]): AssistantSegment[] {
	const out: AssistantSegment[] = [];
	let i = 0;
	while (i < segs.length) {
		const s = segs[i]!;
		if (s.type !== 'activity') {
			out.push(s);
			i++;
			continue;
		}
		const firstActivity = s as ActivitySegment;
		if (!isExplorationActivity(firstActivity)) {
			out.push(s);
			i++;
			continue;
		}
		// 仅收集连续的“探索类” activity（允许中间夹 file_edit，file_edit 不进 group）
		const groupItems: ActivitySegment[] = [];
		let j = i;
		const firstNest = firstActivity.nestParent ?? '';
		while (j < segs.length && (segs[j]!.type === 'activity' || segs[j]!.type === 'file_edit')) {
			if (segs[j]!.type === 'activity') {
				const aj = segs[j] as ActivitySegment;
				if ((aj.nestParent ?? '') !== firstNest) {
					break;
				}
				if (!isExplorationActivity(aj)) {
					break;
				}
				groupItems.push(aj);
			}
			j++;
		}
		// 单行 pending 不折叠（保持原来的进行中指示器）
		if (groupItems.length <= 1) {
			out.push(s);
			i++;
			continue;
		}
		const pending = groupItems[groupItems.length - 1]!.status === 'pending';
		const summary = buildGroupSummary(groupItems);
		out.push({ type: 'activity_group', items: groupItems, pending, summary });
		// file_edit 仍独立输出（在 group 之后）
		for (let k = i; k < j; k++) {
			if (segs[k]!.type === 'file_edit') out.push(segs[k]!);
		}
		i = j;
	}
	return out;
}

// ─── Utility exports ────────────────────────────────────────────────────

/**
 * 归一化 TodoWrite args 为消费方 todos 形状（字段缺失/非法状态回落，空列表返回 null）。
 * 结构化 JSON 的 part.args 与旧 XML 标记的 JSON.parse 结果共用此归一化。
 */
function normalizeExtractedTodoArgs(
	args: unknown
): Array<{ id: string; content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string }> | null {
	if (!args || typeof args !== 'object') return null;
	const todosRaw = (args as Record<string, unknown>).todos;
	if (!Array.isArray(todosRaw) || todosRaw.length === 0) return null;
	return todosRaw.map((t, idx) => {
		const rec = (t ?? {}) as Record<string, unknown>;
		return {
			id: `ext-todo-${idx}`,
			content: String(rec.content ?? ''),
			status: (['pending', 'in_progress', 'completed'].includes(String(rec.status))
				? String(rec.status)
				: 'pending') as 'pending' | 'in_progress' | 'completed',
			activeForm: typeof rec.activeForm === 'string' ? rec.activeForm : undefined,
		};
	});
}

/**
 * Extract the last TodoWrite todos from raw assistant message content.
 *
 * Legacy TodoWrite-only — Task* (TaskCreate / TaskList / TaskGet / TaskOutput /
 * TaskUpdate / TaskStop) tools manage live sub-agent jobs, not a todo list,
 * so they are intentionally NOT folded into this view.
 */
export function extractLastTodosFromContent(
	content: string
): Array<{ id: string; content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string }> | null {
	// info 结构化 JSON 消息（新协议落盘）优先：倒序找最后一个 TodoWrite 工具块，从其 args 提取
	// info（修复性解析兜底：历史脏数据按最长可解析前缀恢复）
	const payload = parseAgentAssistantPayload(content) ?? parseAgentAssistantPayloadRepaired(content);
	if (payload) {
		for (let i = payload.parts.length - 1; i >= 0; i--) {
			const part = payload.parts[i];
			if (part && part.type === 'tool' && part.name === 'TodoWrite') {
				return normalizeExtractedTodoArgs(part.args);
			}
		}
		return null;
	}
	// info 旧协议回退：XML tool_call 标记正则，取最后一个 TodoWrite 块
	const pattern = /<tool_call\s+tool="TodoWrite"[^>]*>([\s\S]*?)<\/tool_call>/g;
	let lastMatch: string | null = null;
	let m: RegExpExecArray | null;
	while ((m = pattern.exec(content)) !== null) {
		lastMatch = m[1];
	}
	if (!lastMatch) return null;
	try {
		return normalizeExtractedTodoArgs(JSON.parse(lastMatch) as unknown);
	} catch {
		return null;
	}
}

export function extractDiffDisplayPath(diff: string): string {
	const m = diff.match(/^diff --git a\/(.+?) b\/(.+?)$/m);
	if (m) return m[2] ?? m[1] ?? 'file';
	const p = diff.match(/^\+\+\+ b\/(.+)$/m);
	if (p) return p[1] ?? 'file';
	return 'patch';
}

export function countDiffAddDel(diff: string): { additions: number; deletions: number } {
	// hunk 感知分类：hunk 内以 ---/+++ 开头的内容行（SQL 注释、Markdown 分隔线）按增删计入
	const kinds = classifyUnifiedDiffLines(diff.split('\n'));
	let additions = 0;
	let deletions = 0;
	for (const kind of kinds) {
		if (kind === 'add') additions++;
		else if (kind === 'del') deletions++;
	}
	return { additions, deletions };
}

export function firstHunkNewStartLine(diff: string): number | null {
	const m = diff.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/m);
	if (!m) return null;
	const n = parseInt(m[1]!, 10);
	return Number.isFinite(n) && n > 0 ? n : null;
}

export function diffPathToWorkspaceRel(displayPath: string, workspaceRoot: string | null | undefined): string {
	const d = displayPath.replace(/\\/g, '/').trim();
	if (!d) return '';
	if (!workspaceRoot) return d;
	const root = workspaceRoot.replace(/\\/g, '/').replace(/\/$/, '');
	const dl = d.toLowerCase();
	const rl = root.toLowerCase();
	if (dl === rl || dl === `${rl}/`) return '';
	if (dl.startsWith(`${rl}/`)) return d.slice(root.length + 1);
	return d;
}

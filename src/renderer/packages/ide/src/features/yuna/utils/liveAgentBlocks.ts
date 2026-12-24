/**
 * Agent 实时回合的块级状态：避免依赖整条 streaming 字符串反复 segmentAssistantContentUnified。
 */
import type { TFunction } from '../i18n';
import {
	appendRenderDetailSegments,
	attachReadDetailsToActivitySegments,
	buildStreamingToolSegments,
	classifyToolRenderClass,
	finalizeAssistantSegmentsForRender,
	pickToolFooterFields,
	segmentsFromClosedToolRound,
	segmentsFromPendingToolCall,
	type AssistantSegment,
	type StreamingToolPreview,
} from '../utils/agentChatSegments';
import type { ToolRenderDetails } from '../../../../../../../shared/ide/toolRenderDetails';

let blockSeq = 0;
function nextId(prefix: string): string {
	blockSeq += 1;
	return `${prefix}-${blockSeq}`;
}

export type LiveToolPhase = 'streaming_args' | 'running' | 'done';

export type LiveToolBlock = {
	id: string;
	type: 'tool';
	/** OpenAI/Anthropic tool_use id；流式参数阶段可能为空串 */
	toolUseId: string;
	streamIndex: number;
	name: string;
	partialJson: string;
	argsJson: string;
	phase: LiveToolPhase;
	success?: boolean;
	resultText?: string;
	/** 媒体源文件绝对路径（工具结果显式提供时透传展示） */
	mediaPath?: string;
	/** 媒体应展示的目标列表（工具结果显式提供时透传展示） */
	displayTargets?: string[];
	/** 工具渲染细节（独立事件按 toolCallId 关联） */
	renderDetails?: ToolRenderDetails;
};

export type LiveAgentBlock =
	| { id: string; type: 'text'; text: string }
	| { id: string; type: 'thinking'; text: string; sealed?: boolean; startedAt: number; endedAt?: number }
	| LiveToolBlock
	| { id: string; type: 'tool_progress'; toolName: string; phase: string; detail?: string };

export type LiveAgentBlocksState = {
	blocks: LiveAgentBlock[];
	/** 本帧发生变化的块下标集（应用 payload 后的数组下标；空集 = 无变化） */
	changed?: ReadonlySet<number>;
};

export function createEmptyLiveAgentBlocks(): LiveAgentBlocksState {
	return { blocks: [] };
}

/** 复用的空变化集（payload 未命中任何变更分支时返回，避免每次新建） */
const EMPTY_CHANGED: ReadonlySet<number> = new Set();

/** 按新旧块数组引用对比出变化下标（不可变更新 ⇒ 新对象引用 = 变化块） */
function diffChangedIndices(prev: LiveAgentBlock[], next: LiveAgentBlock[]): ReadonlySet<number> {
	const changed = new Set<number>();
	const max = Math.max(prev.length, next.length);
	for (let i = 0; i < max; i++) {
		if (prev[i] !== next[i]) {
			changed.add(i);
		}
	}
	return changed;
}

/** 块列表中 afterIndex 之后是否仅有根级 thinking（无工具/子 Agent 等），用于正文与思考交错流式时合并到同一段正文。 */
function onlyThinkingSuffixAfter(blocks: LiveAgentBlock[], afterIndex: number): boolean {
	for (let k = afterIndex + 1; k < blocks.length; k++) {
		if (blocks[k]!.type !== 'thinking') {
			return false;
		}
	}
	return true;
}

function appendRootText(blocks: LiveAgentBlock[], piece: string): LiveAgentBlock[] {
	if (!piece) return blocks;
	const last = blocks[blocks.length - 1];
	if (last?.type === 'text') {
		const copy = blocks.slice(0, -1);
		copy.push({ ...last, text: last.text + piece });
		return copy;
	}
	/**
	 * 思考与正文 IPC 交错时，若仅在「某段正文」与当前末尾之间插入了 thinking 块，
	 * 原先会把后续 delta 落成新的 text 块。每个 text 对应独立 ReactMarkdown + flex 子项，
	 * 在「平滑流式」逐字揭示时会出现一字一行。此处把新正文合并回仍被尾部 thinking「挡住」的上一段 text。
	 *
	 * 只需定位最后一个 text 块并检查其后是否全为 thinking：
	 * 若其后存在非 thinking 块，任何更早的 text 块后缀同样包含该块，均不满足合并条件。
	 */
	let lastTextIndex = -1;
	for (let i = blocks.length - 1; i >= 0; i--) {
		if (blocks[i]!.type === 'text') {
			lastTextIndex = i;
			break;
		}
	}
	if (lastTextIndex >= 0 && onlyThinkingSuffixAfter(blocks, lastTextIndex)) {
		const previous = blocks[lastTextIndex] as Extract<LiveAgentBlock, { type: 'text' }>;
		const copy = blocks.slice();
		copy[lastTextIndex] = { ...previous, text: previous.text + piece };
		return copy;
	}
	return [...blocks, { id: nextId('txt'), type: 'text', text: piece }];
}

const THINKING_SOFT_CHUNK = 180;
const THINKING_HARD_CHUNK = 260;
/** 空白字符判定（与 String.prototype.trim 的空白集合一致） */
const THINKING_WHITESPACE = /\s/;
/** 句末标点判定 */
const THINKING_SENTENCE_END = /[。！？.!?]/;
/** 软切分边界字符判定 */
const THINKING_SEAL_BOUNDARY = /[\s)]/;

/** 思考块文本扫描游标：记录封口判定所需的尾态，追加字符时 O(1) 更新 */
type ThinkingChunkCursor = {
	length: number; // 当前文本总长度
	trimmedLength: number; // 去除尾部空白后的长度
	lastChar: string; // 末字符
	prevChar: string; // 倒数第二字符
	lastNonWsChar: string; // 最后一个非空白字符
};

/** 从已有文本初始化扫描游标（只扫描尾部空白，避免逐字符重建） */
function createThinkingCursor(text: string): ThinkingChunkCursor {
	let trimmedLength = text.length;
	while (trimmedLength > 0 && THINKING_WHITESPACE.test(text[trimmedLength - 1]!)) {
		trimmedLength -= 1;
	}
	return {
		length: text.length,
		trimmedLength,
		lastChar: text[text.length - 1] ?? '',
		prevChar: text[text.length - 2] ?? '',
		lastNonWsChar: trimmedLength > 0 ? text[trimmedLength - 1]! : '',
	};
}

/** 追加一个字符并更新游标（O(1)） */
function advanceThinkingCursor(cursor: ThinkingChunkCursor, char: string): void {
	cursor.length += 1;
	cursor.prevChar = cursor.lastChar;
	cursor.lastChar = char;
	if (!THINKING_WHITESPACE.test(char)) {
		cursor.trimmedLength = cursor.length;
		cursor.lastNonWsChar = char;
	}
}

/** 基于游标判定当前思考块是否应封口（语义与全量文本判定等价） */
function shouldSealThinkingCursor(cursor: ThinkingChunkCursor): boolean {
	if (cursor.trimmedLength === 0) {
		return false;
	}
	if (cursor.lastChar === '\n' && cursor.prevChar === '\n') {
		return true;
	}
	if (cursor.trimmedLength < THINKING_SOFT_CHUNK) {
		return false;
	}
	if (THINKING_SENTENCE_END.test(cursor.lastNonWsChar)) {
		return true;
	}
	if (cursor.lastChar === '\n') {
		return true;
	}
	return cursor.length >= THINKING_HARD_CHUNK && THINKING_SEAL_BOUNDARY.test(cursor.lastChar);
}

function appendRootThinking(blocks: LiveAgentBlock[], piece: string): LiveAgentBlock[] {
	if (!piece) return blocks;
	const base = blocks.slice();
	const stamp = Date.now();
	const lastBlock = base[base.length - 1];
	let current =
		lastBlock?.type === 'thinking' && !lastBlock.sealed
			? ({ ...lastBlock } as Extract<LiveAgentBlock, { type: 'thinking' }>)
			: null;
	if (current) {
		base[base.length - 1] = current;
	}
	// 当前块尚未拼接的字符片段：封口或结束时一次性拼接，避免逐字符复制长串
	let pendingParts: string[] = [];
	// 当前块文本扫描游标（current 为空时无意义）
	let cursor = current ? createThinkingCursor(current.text) : null;
	/** 将待拼接片段一次性写入当前思考块 */
	const flushPending = (): void => {
		if (!current || pendingParts.length === 0) return;
		current.text += pendingParts.join('');
		pendingParts = [];
	};

	for (const char of piece) {
		if (!current) {
			current = {
				id: nextId('think'),
				type: 'thinking',
				text: '',
				sealed: false,
				startedAt: stamp,
			};
			base.push(current);
			cursor = createThinkingCursor('');
		}
		pendingParts.push(char);
		advanceThinkingCursor(cursor!, char);
		if (shouldSealThinkingCursor(cursor!)) {
			flushPending();
			current.sealed = true;
			current.endedAt = stamp;
			current = null;
			cursor = null;
		}
	}
	flushPending();

	return base;
}

function closeTrailingRootThinking(blocks: LiveAgentBlock[], endedAt = Date.now()): LiveAgentBlock[] {
	let changed = false;
	const copy = blocks.slice();
	for (let i = copy.length - 1; i >= 0; i -= 1) {
		const block = copy[i];
		if (block?.type !== 'thinking') {
			break;
		}
		if (block.sealed && block.endedAt != null) {
			continue;
		}
		copy[i] = {
			...block,
			sealed: true,
			endedAt: block.endedAt ?? endedAt,
		};
		changed = true;
	}
	return changed ? copy : blocks;
}

function upsertToolStreaming(blocks: LiveAgentBlock[], index: number, name: string, partialJson: string): LiveAgentBlock[] {
	const i = blocks.findIndex(
		(b): b is LiveToolBlock => b.type === 'tool' && b.streamIndex === index && b.phase === 'streaming_args'
	);
	if (i >= 0) {
		const copy = blocks.slice();
		const cur = copy[i] as LiveToolBlock;
		copy[i] = { ...cur, name, partialJson };
		return copy;
	}
	return [
		...blocks,
		{
			id: nextId('tool'),
			type: 'tool',
			toolUseId: '',
			streamIndex: index,
			name,
			partialJson,
			argsJson: '',
			phase: 'streaming_args' as const,
		},
	];
}

function findToolBlockIndexByUseId(blocks: LiveAgentBlock[], toolUseId: string): number {
	if (!toolUseId) {
		return -1;
	}
	return blocks.findIndex((b): b is LiveToolBlock => b.type === 'tool' && b.toolUseId === toolUseId);
}

function applyToolCallRoot(
	blocks: LiveAgentBlock[],
	name: string,
	argsJson: string,
	toolUseId: string
): LiveAgentBlock[] {
	const existingIdx = findToolBlockIndexByUseId(blocks, toolUseId);
	if (existingIdx >= 0) {
		const copy = blocks.slice();
		const cur = copy[existingIdx] as LiveToolBlock;
		copy[existingIdx] = {
			...cur,
			name,
			argsJson,
			partialJson: argsJson,
			toolUseId: toolUseId || cur.toolUseId,
			phase: cur.phase === 'done' ? 'done' : 'running',
		};
		return copy;
	}

	let idx = -1;
	for (let j = blocks.length - 1; j >= 0; j--) {
		const b = blocks[j];
		if (b?.type === 'tool' && b.phase === 'streaming_args') {
			idx = j;
			break;
		}
	}
	if (idx >= 0) {
		const cur = blocks[idx] as LiveToolBlock;
		const copy = blocks.slice();
		copy[idx] = {
			...cur,
			name,
			argsJson,
			partialJson: argsJson,
			phase: 'running',
			toolUseId: toolUseId || cur.toolUseId,
		};
		return copy;
	}
	return [
		...blocks,
		{
			id: nextId('tool'),
			type: 'tool',
			toolUseId,
			streamIndex: -1,
			name,
			partialJson: argsJson,
			argsJson,
			phase: 'running' as const,
		},
	];
}

function applyToolResultRoot(
	blocks: LiveAgentBlock[],
	toolUseId: string,
	name: string,
	result: string,
	success: boolean,
	media?: { mediaPath?: string; displayTargets?: string[] }
): LiveAgentBlock[] {
	const copy = blocks.slice();
	let j = findToolBlockIndexByUseId(copy, toolUseId);
	if (j < 0) {
		j = copy.findIndex(
			(b): b is LiveToolBlock => b.type === 'tool' && b.phase === 'running' && b.name === name
		);
	}
	if (j < 0) {
		j = copy.findIndex((b): b is LiveToolBlock => b.type === 'tool' && b.phase === 'running');
	}
	if (j >= 0) {
		const cur = copy[j] as LiveToolBlock;
		copy[j] = {
			...cur,
			name: cur.name || name,
			phase: 'done',
			success,
			resultText: result,
			toolUseId: toolUseId || cur.toolUseId,
			...(media?.mediaPath ? { mediaPath: media.mediaPath } : {}),
			...(media?.displayTargets ? { displayTargets: media.displayTargets } : {}),
		};
		return copy;
	}
	return [
		...copy,
		{
			id: nextId('tool'),
			type: 'tool',
			toolUseId: toolUseId || nextId('orphan'),
			streamIndex: -2,
			name,
			partialJson: '',
			argsJson: '{}',
			phase: 'done',
			success,
			resultText: result,
			...(media?.mediaPath ? { mediaPath: media.mediaPath } : {}),
			...(media?.displayTargets ? { displayTargets: media.displayTargets } : {}),
		},
	];
}

/** 把独立事件带来的渲染细节挂到对应工具块（事件可先于/晚于 tool_result 到达） */
function applyToolRenderDetailsRoot(
	blocks: LiveAgentBlock[],
	toolUseId: string,
	name: string | undefined,
	details: ToolRenderDetails
): LiveAgentBlock[] {
	let index = findToolBlockIndexByUseId(blocks, toolUseId);
	if (index < 0 && name) {
		for (let i = blocks.length - 1; i >= 0; i -= 1) {
			const block = blocks[i];
			if (block?.type === 'tool' && block.name === name) {
				index = i;
				break;
			}
		}
	}
	if (index < 0) {
		return blocks;
	}
	const copy = blocks.slice();
	copy[index] = { ...(copy[index] as LiveToolBlock), renderDetails: details };
	return copy;
}

export type LiveAgentChatPayload =
	| { type: 'delta'; text: string; parentToolCallId?: string; nestingDepth?: number }
	| { type: 'thinking_delta'; text: string; parentToolCallId?: string; nestingDepth?: number }
	| { type: 'tool_input_delta'; name: string; partialJson: string; index: number; parentToolCallId?: string }
	| { type: 'tool_call'; name: string; args: string; toolCallId: string; parentToolCallId?: string }
	| {
			type: 'tool_result';
			name: string;
			result: string;
			success: boolean;
			toolCallId: string;
			parentToolCallId?: string;
			mediaPath?: string;
			displayTargets?: string[];
	  }
	| {
			type: 'tool_render_details';
			toolCallId: string;
			name?: string;
			details: ToolRenderDetails;
			parentToolCallId?: string;
	  }
	| { type: 'tool_progress'; name: string; phase: string; detail?: string; parentToolCallId?: string };

/** 将 IPC 流事件折叠进块列表；子 Agent 流由 Agent session 侧栏承载，不写入主聊天块。 */
export function applyLiveAgentChatPayload(
	state: LiveAgentBlocksState,
	payload: LiveAgentChatPayload
): LiveAgentBlocksState {
	/** 按新旧块数组引用对比出变化下标（不可变更新 ⇒ 新对象引用 = 变化块） */
	const diffChanged = (next: LiveAgentBlock[]): LiveAgentBlocksState => ({
		blocks: next,
		changed: diffChangedIndices(state.blocks, next),
	});
	/** 本帧无变化：保留原 blocks 引用并给空变化集 */
	const unchanged = (): LiveAgentBlocksState => ({ ...state, changed: EMPTY_CHANGED });
	let { blocks } = state;
	if (payload.type !== 'thinking_delta' || payload.parentToolCallId) {
		blocks = closeTrailingRootThinking(blocks);
	}

	if (payload.type === 'delta') {
		if (payload.parentToolCallId) {
			return unchanged();
		}
		blocks = appendRootText(blocks, payload.text);
		return diffChanged(blocks);
	}

	if (payload.type === 'thinking_delta') {
		if (!payload.parentToolCallId) {
			blocks = appendRootThinking(blocks, payload.text);
			return diffChanged(blocks);
		}
		return unchanged();
	}

	if (payload.type === 'tool_input_delta') {
		if (payload.parentToolCallId) return state;
		blocks = upsertToolStreaming(blocks, payload.index, payload.name, payload.partialJson);
		return diffChanged(blocks);
	}

	if (payload.type === 'tool_call') {
		if (payload.parentToolCallId) return unchanged();
		blocks = applyToolCallRoot(blocks, payload.name, payload.args, payload.toolCallId);
		return diffChanged(blocks);
	}

	if (payload.type === 'tool_result') {
		if (payload.parentToolCallId) return unchanged();
		blocks = applyToolResultRoot(blocks, payload.toolCallId, payload.name, payload.result, payload.success, { ...(payload.mediaPath ? { mediaPath: payload.mediaPath } : {}), ...(payload.displayTargets ? { displayTargets: payload.displayTargets } : {}) });
		return diffChanged(blocks);
	}

	if (payload.type === 'tool_render_details') {
		if (payload.parentToolCallId) return unchanged();
		blocks = applyToolRenderDetailsRoot(blocks, payload.toolCallId, payload.name, payload.details);
		return diffChanged(blocks);
	}

	if (payload.type === 'tool_progress') {
		if (payload.parentToolCallId) return unchanged();
		blocks = [
			...blocks,
			{
				id: nextId('prog'),
				type: 'tool_progress',
				toolName: payload.name,
				phase: payload.phase,
				detail: payload.detail,
			},
		];
		return diffChanged(blocks);
	}

	return unchanged();
}

export function getActiveStreamingToolPreviewFromBlocks(blocks: LiveAgentBlock[]): StreamingToolPreview | null {
	for (let i = blocks.length - 1; i >= 0; i--) {
		const b = blocks[i];
		if (b?.type === 'tool' && b.phase === 'streaming_args' && b.partialJson) {
			return { name: b.name, partialJson: b.partialJson, index: b.streamIndex };
		}
	}
	return null;
}

/**
 * Extract the latest TodoWrite todos from live agent blocks.
 *
 * Legacy TodoWrite-only — Task* tools are sub-agent management, not todos,
 * so they are intentionally NOT folded in.
 */
/** TodoWrite 工具块解析缓存：按块引用缓存归一化 todos，未变化的块不重复 JSON.parse */
const todoWriteBlockCache = new WeakMap<
	LiveToolBlock,
	Array<{ id: string; content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string }> | null
>();

/** 解析 TodoWrite 工具块参数为 todos（按块引用缓存） */
function parseTodoWriteBlockTodos(
	b: LiveToolBlock
): Array<{ id: string; content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string }> | null {
	if (todoWriteBlockCache.has(b)) {
		return todoWriteBlockCache.get(b) ?? null;
	}
	let parsedArgs: Record<string, unknown> = {};
	try {
		parsedArgs = JSON.parse(b.argsJson || b.partialJson || '{}');
	} catch {
		/* ignore */
	}
	const todosRaw = Array.isArray(parsedArgs.todos) ? parsedArgs.todos : [];
	const todos =
		todosRaw.length > 0
			? todosRaw.map((item: Record<string, unknown>, idx: number) => ({
					id: `live-todo-${idx}`,
					content: String(item.content ?? ''),
					status: (['pending', 'in_progress', 'completed'].includes(String(item.status))
						? String(item.status)
						: 'pending') as 'pending' | 'in_progress' | 'completed',
					activeForm: typeof item.activeForm === 'string' ? item.activeForm : undefined,
			  }))
			: null;
	todoWriteBlockCache.set(b, todos);
	return todos;
}

export function extractTodosFromLiveBlocks(
	blocks: LiveAgentBlock[]
): Array<{ id: string; content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string }> | null {
	let lastTodos: Array<{ id: string; content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string }> | null = null;
	for (const b of blocks) {
		if (b.type !== 'tool' || b.name !== 'TodoWrite') continue;
		// streaming_args 阶段的 partialJson 常会间歇性 parse 成功但语义错误（误显示已完成等）；只信 tool_call 落盘后的完整 args。
		if (b.phase === 'streaming_args') continue;
		const todos = parseTodoWriteBlockTodos(b);
		if (todos) {
			lastTodos = todos;
		}
	}
	return lastTodos;
}

/** 解析工具参数 JSON（流式部分参数可能不合法，回落空对象） */
function parseToolArgsObject(raw: string): Record<string, unknown> {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
	} catch {
		// 流式参数未闭合：回落空对象
	}
	return {};
}

/** 工具块段转换缓存：按块对象引用缓存，未变化的历史工具块不重复解析 JSON 与构造段 */
const toolBlockSegmentCache = new WeakMap<
	LiveToolBlock,
	{ t: TFunction; segments: AssistantSegment[] }
>();

/** 单个工具块 → 渲染段（纯转换，无副作用；结果按块引用缓存复用） */
function toolBlockToAssistantSegments(b: LiveToolBlock, t: TFunction): AssistantSegment[] {
	const cached = toolBlockSegmentCache.get(b);
	if (cached && cached.t === t) {
		return cached.segments;
	}
	// 当前工具块产出的段列表
	const out: AssistantSegment[] = [];
	if (b.name === 'TodoWrite') {
		if (b.phase === 'streaming_args') {
			out.push({
				type: 'activity',
				text: t('agent.toolPending', { name: t('agent.tool.TodoWrite') }),
				status: 'pending',
			});
		} else {
			const todos = parseTodoWriteBlockTodos(b) ?? [];
			if (todos.length > 0) {
				out.push({ type: 'plan_todo', todos });
			} else {
				out.push({
					type: 'activity',
					text:
						b.phase === 'running'
							? t('agent.toolPending', { name: t('agent.tool.TodoWrite') })
							: t('agent.todoWrite.updated'),
					status: b.phase === 'running' ? 'pending' : 'success',
				});
			}
		}
		toolBlockSegmentCache.set(b, { t, segments: out });
		return out;
	}
	const rawArgsJson =
		b.phase === 'streaming_args' ? b.partialJson : b.argsJson || b.partialJson || '{}';
	const parsedArgs = parseToolArgsObject(rawArgsJson);
	const renderClass = classifyToolRenderClass(
		b.name,
		parsedArgs,
		b.phase === 'done' ? (b.resultText ?? '') : undefined
	);
	if (renderClass === 'outcome_marker') {
		// info 显式分段标记：参数流阶段不入段，落定后产出不可见切分点
		if (b.phase !== 'streaming_args') {
			out.push({ type: 'outcome_marker' });
		}
		toolBlockSegmentCache.set(b, { t, segments: out });
		return out;
	}
	if (renderClass === 'hidden') {
		toolBlockSegmentCache.set(b, { t, segments: out });
		return out;
	}
	if (renderClass === 'tool_call') {
		out.push({
			type: 'tool_call',
			name: b.name,
			args: parsedArgs,
			...(b.toolUseId ? { callId: b.toolUseId } : {}),
			result: b.phase === 'done' ? b.resultText : undefined,
			success: b.phase === 'done' ? b.success !== false : undefined,
			...(b.phase === 'done' ? pickToolFooterFields(b.renderDetails) : {}),
			...(b.phase === 'done' && b.renderDetails?.find !== undefined
				? { findDetails: b.renderDetails.find }
				: {}),
			...(b.phase === 'done' && b.renderDetails?.read !== undefined
				? { readDetails: b.renderDetails.read }
				: {}),
			...(b.mediaPath ? { mediaPath: b.mediaPath } : {}),
			...(b.displayTargets ? { displayTargets: b.displayTargets } : {}),
		});
		if (b.phase === 'done' && b.renderDetails) {
			appendRenderDetailSegments(out, b.renderDetails, t);
		}
		toolBlockSegmentCache.set(b, { t, segments: out });
		return out;
	}
	if (b.phase === 'streaming_args') {
		out.push(
			...buildStreamingToolSegments(
				{ name: b.name, partialJson: b.partialJson, index: b.streamIndex },
				{ t }
			)
		);
	} else if (b.phase === 'running') {
		out.push(...segmentsFromPendingToolCall(b.name, b.argsJson || b.partialJson || '{}', t));
	} else if (b.phase === 'done') {
		// info read 警告细节附加到活动行（其它工具无 read 字段时不改动）
		out.push(
			...attachReadDetailsToActivitySegments(
				segmentsFromClosedToolRound(
					b.name,
					b.argsJson || '{}',
					b.resultText ?? '',
					b.success !== false,
					t
				),
				b.renderDetails?.read
			)
		);
		if (b.renderDetails) {
			appendRenderDetailSegments(out, b.renderDetails, t);
		}
	}
	toolBlockSegmentCache.set(b, { t, segments: out });
	return out;
}

/** 非工具块段转换缓存：未变化的思考/正文块复用同一段对象，稳定子组件 memo 比较 */
const thinkingBlockSegmentCache = new WeakMap<
	Extract<LiveAgentBlock, { type: 'thinking' }>,
	Extract<AssistantSegment, { type: 'thinking' }>
>();
const textBlockSegmentCache = new WeakMap<
	Extract<LiveAgentBlock, { type: 'text' }>,
	Extract<AssistantSegment, { type: 'markdown' }>
>();

/** 单块 → AssistantSegment[]（块级 WeakMap 缓存命中复用段对象；不经 finalize） */
export function liveBlockToAssistantSegments(b: LiveAgentBlock, t: TFunction): AssistantSegment[] {
	if (b.type === 'text' && b.text.trim()) {
		let segment = textBlockSegmentCache.get(b);
		if (!segment) {
			segment = { type: 'markdown', text: b.text };
			textBlockSegmentCache.set(b, segment);
		}
		return [segment];
	}
	if (b.type === 'thinking') {
		let segment = thinkingBlockSegmentCache.get(b);
		if (!segment) {
			segment = {
				type: 'thinking',
				id: b.id,
				text: b.text,
				startedAt: b.startedAt,
				endedAt: b.endedAt,
			};
			thinkingBlockSegmentCache.set(b, segment);
		}
		return [segment];
	}
	if (b.type === 'tool') {
		return toolBlockToAssistantSegments(b, t);
	}
	return [];
}

/** 块列表 → 与 ChatMarkdown 一致的 AssistantSegment[]（不经由整段 content 解析） */
export function liveBlocksToAssistantSegments(blocks: LiveAgentBlock[], t: TFunction): AssistantSegment[] {
	const out: AssistantSegment[] = [];

	for (const b of blocks) {
		const segs = liveBlockToAssistantSegments(b, t);
		for (const segment of segs) {
			out.push(segment);
		}
	}

	return finalizeAssistantSegmentsForRender(out);
}

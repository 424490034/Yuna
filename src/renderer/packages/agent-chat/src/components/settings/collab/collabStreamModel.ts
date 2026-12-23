/**
 * 共享会话流模型：按 seq 去重、乱序缓冲、快照重建与消息块投影。
 * 纯函数实现，便于组件与单元测试共用同一套语义。
 */
import { defaultT, type TFunction } from '../../../i18n';
import type {
	CollabFollowUpFrame,
	CollabFrameScope,
	CollabHostFrame,
	CollabInputKind,
	CollabMessageBlock,
	CollabMessageEntry,
	CollabOpFrame,
} from '../../../types/collabTypes';
import { sha256Hex } from './digestCore';

/** 流状态 */
export interface CollabStreamState {
	/** 房间标识 */
	roomId: string;
	/** 会话标识 */
	sessionId: string;
	/** guest 显示名 */
	displayName: string;
	/** 是否只读 */
	readOnly: boolean;
	/** 共享范围 */
	scope: CollabFrameScope;
	/** 参与者数量 */
	participants: number;
	/** 已重建条目 */
	entries: CollabMessageEntry[];
	/** 已应用最大操作序号 */
	lastSeq: number;
	/** 乱序缓冲 */
	pending: Map<number, CollabOpFrame>;
	/** 快照块缓冲 */
	chunks: Map<number, { entries: CollabMessageEntry[]; chunkCount: number; chunkIndex: number; digest: string }>;
	/** 快照块总数 */
	chunkCount: number | null;
	/** 期望的整体摘要 */
	expectedDigest: string | null;
	/** 是否处于重同步等待 */
	resync: boolean;
	/** 是否等待快照块组装（期间增量先入缓冲，避免被快照覆盖） */
	snapshotPending: boolean;
	/** 结束原因 */
	endedReason: string | null;
	/** 最近错误 */
	error: { code: string; message: string } | null;
	/** 是否已收到 v3 写权限确认（不保存令牌本身） */
	writeAccessGranted: boolean;
	/** guest 协商出的协议版本（0 表示尚未收到协商结果） */
	protocolVersion: number;
	/** 宿主是否要求 guest 出示写令牌 */
	writeTokenRequired: boolean;
	/** 已收到的 v3 追问（按到达顺序，不含令牌） */
	followUps: CollabFollowUpFrame[];
	/** 宿主是否存在等待作答的挂起请求 */
	inputRequired: boolean;
	/** 宿主最紧迫的等待类型（无挂起时为 null） */
	inputKind: CollabInputKind | null;
	/** 等待请求的简短标题（无挂起时为空串） */
	waitingTitle: string;
}

/** 追问缓存上限，超出后丢弃最早项 */
const MAX_FOLLOW_UP_CACHE = 128;

/** 消息展示分段 */
export type CollabMessageSegment =
	| { type: 'text'; text: string }
	| { type: 'code'; language: string; code: string }
	| { type: 'meta'; label: string; detail: string };

/** 消息视图 */
export interface CollabMessageView {
	/** 稳定 key */
	key: string;
	/** 角色 */
	role: string;
	/** 角色文案 */
	roleLabel: string;
	/** 时间戳 */
	timestamp?: number;
	/** 展示分段 */
	segments: CollabMessageSegment[];
}

/** 代码块正则（```lang 换行 内容 ```） */
const FENCE_PATTERN = /```([A-Za-z0-9_+-]*)\r?\n([\s\S]*?)```/g;

/** 创建空流状态 */
export function createCollabStreamState(): CollabStreamState {
	return {
		roomId: '',
		sessionId: '',
		displayName: '',
		readOnly: true,
		scope: 'session',
		participants: 0,
		entries: [],
		lastSeq: 0,
		pending: new Map(),
		chunks: new Map(),
		chunkCount: null,
		expectedDigest: null,
		resync: false,
		snapshotPending: false,
		endedReason: null,
		error: null,
		writeAccessGranted: false,
		protocolVersion: 0,
		writeTokenRequired: false,
		followUps: [],
		inputRequired: false,
		inputKind: null,
		waitingTitle: '',
	};
}

/** 复制状态并保留可写缓冲容器 */
function cloneState(state: CollabStreamState): CollabStreamState {
	return {
		...state,
		entries: [...state.entries],
		pending: new Map(state.pending),
		chunks: new Map(state.chunks),
		followUps: [...state.followUps],
	};
}

/** 条目去重键 */
function entryKey(entry: CollabMessageEntry, index: number): string {
	return typeof entry.id === 'string' && entry.id ? entry.id : `entry-${index + 1}`;
}

/** 去重并按位置重建条目 */
function mergeEntries(entries: CollabMessageEntry[]): CollabMessageEntry[] {
	const seen = new Set<string>();
	const result: CollabMessageEntry[] = [];
	entries.forEach((entry, index) => {
		const key = entryKey(entry, index);
		if (seen.has(key)) {
			return;
		}
		seen.add(key);
		result.push(entry);
	});
	return result;
}

/** 重置为等待快照 */
function resetForResync(state: CollabStreamState): void {
	state.entries = [];
	state.lastSeq = 0;
	state.pending = new Map();
	state.chunks = new Map();
	state.chunkCount = null;
	state.expectedDigest = null;
	state.resync = true;
	state.snapshotPending = false;
}

/** 裁剪已包含在快照点内的缓冲操作，保留快照点之后的增量 */
function trimPendingUpTo(state: CollabStreamState, seq: number): void {
	for (const pendingSeq of [...state.pending.keys()]) {
		if (pendingSeq <= seq) {
			state.pending.delete(pendingSeq);
		}
	}
}

/** 应用单条操作 */
function applyOp(state: CollabStreamState, op: CollabOpFrame): void {
	if (op.kind === 'scope-update' && op.scope) {
		state.scope = op.scope;
		return;
	}
	if (op.kind !== 'entry-append' || !op.entry) {
		return;
	}
	const key = op.entryId ?? (typeof op.entry.id === 'string' ? op.entry.id : `entry-${op.seq}`);
	const existing = state.entries.findIndex((entry, index) => entryKey(entry, index) === key);
	if (existing >= 0) {
		state.entries[existing] = op.entry;
		return;
	}
	state.entries.push(op.entry);
}

/** 连续应用缓冲操作 */
function drainPending(state: CollabStreamState): void {
	for (;;) {
		const next = state.pending.get(state.lastSeq + 1);
		if (!next) {
			return;
		}
		state.pending.delete(state.lastSeq + 1);
		state.lastSeq = next.seq;
		applyOp(state, next);
	}
}

/** 标记快照不可信：清空内容并提示重新同步 */
function invalidateSnapshot(state: CollabStreamState, message: string): void {
	state.entries = [];
	state.chunks.clear();
	state.chunkCount = null;
	state.resync = true;
	state.snapshotPending = false;
	state.error = { code: 'digest-mismatch', message };
}

/** 收齐快照块后重建条目（先校验块摘要与整体摘要） */
function applySnapshotChunk(state: CollabStreamState, frame: Extract<CollabHostFrame, { t: 'snapshot-chunk' }>): void {
	const chunkDigest = sha256Hex(JSON.stringify(frame.entries));
	if (chunkDigest !== frame.digest) {
		invalidateSnapshot(state, defaultT('settings.collab.stream.digestMismatch'));
		return;
	}
	if (state.chunkCount !== null && state.chunkCount !== frame.chunkCount) {
		state.chunks.clear();
	}
	state.chunkCount = frame.chunkCount;
	state.chunks.set(frame.chunkIndex, {
		chunkIndex: frame.chunkIndex,
		chunkCount: frame.chunkCount,
		entries: frame.entries,
		digest: frame.digest,
	});
	if (state.chunks.size < frame.chunkCount) {
		return;
	}
	const assembled: CollabMessageEntry[] = [];
	for (let index = 0; index < frame.chunkCount; index += 1) {
		const part = state.chunks.get(index);
		if (!part) {
			return;
		}
		assembled.push(...part.entries);
	}
	const overallDigest = sha256Hex(JSON.stringify(assembled));
	if (state.expectedDigest !== null && overallDigest !== state.expectedDigest) {
		invalidateSnapshot(state, defaultT('settings.collab.stream.digestMismatch'));
		return;
	}
	state.entries = mergeEntries(assembled);
	state.chunks.clear();
	state.chunkCount = null;
	state.resync = false;
	state.snapshotPending = false;
	drainPending(state);
}

/** 记录一条 v3 追问：按标识去重并保持到达顺序 */
function recordFollowUp(state: CollabStreamState, frame: CollabFollowUpFrame): void {
	if (state.followUps.some(item => item.followUpId === frame.followUpId)) {
		return;
	}
	state.followUps.push(frame);
	if (state.followUps.length > MAX_FOLLOW_UP_CACHE) {
		state.followUps.shift();
	}
}

/** 应用一帧并返回新状态 */
export function applyCollabFrame(current: CollabStreamState, frame: CollabHostFrame): CollabStreamState {
	const state = cloneState(current);
	// info v3 写令牌只标记写权限，绝不把令牌写入流状态
	if (frame.t === 'write-token') {
		state.writeAccessGranted = true;
		return state;
	}
	// info v3 追问单独缓存，避免被当作未知帧静默丢弃
	if (frame.t === 'follow-up') {
		recordFollowUp(state, frame);
		return state;
	}
	if (frame.t === 'welcome') {
		state.roomId = frame.roomId;
		state.sessionId = frame.sessionId;
		state.displayName = frame.displayName;
		state.readOnly = frame.readOnly;
		state.lastSeq = frame.seq;
		state.entries = [];
		trimPendingUpTo(state, frame.seq);
		state.chunks = new Map();
		state.chunkCount = null;
		state.expectedDigest = frame.snapshotDigest;
		state.resync = false;
		state.snapshotPending = true;
		state.endedReason = null;
		state.error = null;
		state.protocolVersion = typeof frame.protocolVersion === 'number' ? frame.protocolVersion : 0;
		state.writeTokenRequired = frame.writeTokenRequired === true;
		return state;
	}
	if (frame.t === 'snapshot-chunk') {
		applySnapshotChunk(state, frame);
		return state;
	}
	if (frame.t === 'state') {
		state.participants = frame.participants;
		state.scope = frame.scope;
		// info 等待输入为可选扩展，缺失时按无等待处理，兼容老宿主
		state.inputRequired = frame.inputRequired === true;
		state.inputKind = state.inputRequired && frame.inputKind ? frame.inputKind : null;
		state.waitingTitle = state.inputRequired ? (frame.waitingTitle ?? '') : '';
		return state;
	}
	if (frame.t === 'op') {
		if (frame.op.seq <= state.lastSeq) {
			return state;
		}
		// info 快照组装期间先缓冲增量，待快照落地后再按序应用，避免被 entries 覆盖
		if (state.snapshotPending) {
			state.pending.set(frame.op.seq, frame.op);
			return state;
		}
		if (frame.op.seq > state.lastSeq + 1) {
			state.pending.set(frame.op.seq, frame.op);
			return state;
		}
		state.lastSeq = frame.op.seq;
		applyOp(state, frame.op);
		drainPending(state);
		return state;
	}
	if (frame.t === 'bye') {
		state.endedReason = frame.reason;
		return state;
	}
	if (frame.t === 'error') {
		state.error = { code: frame.code, message: frame.message };
		if (frame.resync) {
			resetForResync(state);
		}
		return state;
	}
	return state;
}

/** 批量应用帧 */
export function applyCollabFrames(current: CollabStreamState, frames: readonly CollabHostFrame[]): CollabStreamState {
	return frames.reduce((state, frame) => applyCollabFrame(state, frame), current);
}

/** 判断是否可展示的消息条目 */
function isMessageEntry(entry: CollabMessageEntry): boolean {
	return entry.kind === 'message' || entry.kind === 'custom_message' || entry.kind === 'compaction';
}

/** 角色文案 */
export function collabRoleLabel(
	role: string | undefined,
	t: TFunction = defaultT,
): string {
	if (role === 'user') return t('settings.collab.role.user');
	if (role === 'assistant') return t('settings.collab.role.assistant');
	if (role === 'tool') return t('settings.collab.role.tool');
	if (role === 'system') return t('settings.collab.role.system');
	return t('settings.collab.role.message');
}

/** 安全字符串化 */
function stringifyValue(value: unknown): string {
	if (typeof value === 'string') return value;
	try {
		return JSON.stringify(value, null, 2) ?? '';
	} catch {
		return String(value);
	}
}

/** 文本按代码围栏切分为文本/代码段 */
function splitText(text: string): CollabMessageSegment[] {
	const segments: CollabMessageSegment[] = [];
	let cursor = 0;
	FENCE_PATTERN.lastIndex = 0;
	for (;;) {
		const match = FENCE_PATTERN.exec(text);
		if (!match) break;
		const head = text.slice(cursor, match.index);
		if (head.trim()) {
			segments.push({ type: 'text', text: head.trimEnd() });
		}
		segments.push({ type: 'code', language: match[1] || 'text', code: match[2] ?? '' });
		cursor = match.index + match[0].length;
	}
	const tail = text.slice(cursor);
	if (tail.trim()) {
		segments.push({ type: 'text', text: tail.trimEnd() });
	}
	return segments;
}

/** 单块投影 */
function blockSegments(
	block: CollabMessageBlock,
	t: TFunction,
): CollabMessageSegment[] {
	if (block.type === 'text') {
		return splitText(block.text);
	}
	if (block.type === 'thinking') {
		return [
			{ type: 'meta', label: t('settings.collab.segment.reasoning'), detail: '' },
			...splitText(block.text),
		];
	}
	if (block.type === 'compaction') {
		return [
			{
				type: 'meta',
				label: t('settings.collab.segment.compaction'),
				detail:
					typeof block.tokensBefore === 'number'
						? t('settings.collab.segment.compactionTokens', { count: block.tokensBefore })
						: '',
			},
			...splitText(block.summary),
		];
	}
	if (block.type === 'tool-call') {
		return [
			{
				type: 'meta',
				label: t('settings.collab.segment.toolCall', { tool: block.toolName }),
				detail: '',
			},
			{ type: 'code', language: 'json', code: stringifyValue(block.input) },
		];
	}
	if (block.type === 'tool-result') {
		const output = block.output;
		const body = typeof output === 'string' ? output : stringifyValue(output);
		return [
			{
				type: 'meta',
				label: t('settings.collab.segment.toolResult', { tool: block.toolName }),
				detail: '',
			},
			...splitText(body),
		];
	}
	if (block.type === 'image') {
		const bytes = block.data ? Math.round((block.data.length * 3) / 4) : 0;
		return [
			{
				type: 'meta',
				label: t('settings.collab.segment.image'),
				detail: t('settings.collab.segment.imageDetail', {
					mediaType: block.mediaType || t('settings.collab.segment.unknownFormat'),
					bytes,
				}),
			},
		];
	}
	if (block.type === 'image-ref') {
		return [
			{
				type: 'meta',
				label: t('settings.collab.segment.imageRef'),
				detail: block.relPath,
			},
		];
	}
	return [
		{
			type: 'meta',
			label: t(
				block.isDir
					? 'settings.collab.segment.directoryRef'
					: 'settings.collab.segment.fileRef',
			),
			detail: block.relPath,
		},
	];
}

/** 条目投影为消息视图 */
export function toMessageView(
	entry: CollabMessageEntry,
	index: number,
	t: TFunction = defaultT,
): CollabMessageView {
	const blocks = entry.blocks?.length ? entry.blocks : [{ type: 'text' as const, text: entry.content ?? '' }];
	const segments = blocks.flatMap(block => blockSegments(block, t));
	const role = entry.role ?? (entry.kind === 'compaction' ? 'system' : entry.kind === 'custom_message' ? 'user' : 'assistant');
	return {
		key: entryKey(entry, index),
		role,
		roleLabel: collabRoleLabel(role, t),
		...(typeof entry.timestamp === 'number' ? { timestamp: entry.timestamp } : {}),
		segments:
			segments.length > 0
				? segments
				: [{ type: 'text', text: t('settings.collab.segment.emptyMessage') }],
	};
}

/** 从流状态投影消息列表 */
export function toMessageViews(
	state: CollabStreamState,
	t: TFunction = defaultT,
): CollabMessageView[] {
	return state.entries
		.filter(isMessageEntry)
		.map((entry, index) => toMessageView(entry, index, t));
}

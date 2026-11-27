/**
 * 单文件草稿归属：读取 HEAD/工作区状态，判定文本/二进制/链接，冻结整体文件并重放编辑历史。
 */

import fs from 'node:fs/promises';
import { attribute, historySteps, toLines, type RecordedEdit } from './selectiveAttributionCore';
import type { CallRecord, ChangeJournal, ChangeRecord } from './changeJournalCore';
import type { FileChange, WholeFileState, WholeReason } from './selectiveDraft';
import {
	decodeText,
	freezeWorktreeBlob,
	MAX_TEXT_BYTES,
	readHeadBlob,
	resolveBlobId,
	type BlobFreezeBudget,
} from './selectiveBlobCore';
import { headMovedSince, readWorktreeState, resolveRepoPath } from './selectiveRepoCore';

/** 加载单个文件草稿的入参 */
export interface LoadDraftFileInput {
	repo: { topLevel: string; gitDir: string; head: string | null };
	rel: string;
	headMode: string | null;
	records: readonly ChangeRecord[];
	journal: ChangeJournal | null;
	windowCall: (ms: number | undefined) => CallRecord | undefined;
	/** 草稿整体文件冻结预算 */
	freeze: BlobFreezeBudget;
}

/** 加载一个文件已记录的编辑快照链（行增量重放） */
export async function loadRecordedEdits(
	journal: ChangeJournal,
	records: readonly ChangeRecord[],
	windowAgent: (ms: number | undefined) => string | undefined,
): Promise<RecordedEdit[] | undefined> {
	const writes = await journal.snapshots(records);
	if (!writes) {
		return undefined;
	}
	return writes.map((write, index) => ({
		actor: write.agent,
		before: toLines(write.before),
		after: toLines(write.after),
		gapHint: index > 0 ? windowAgent(write.beforeMtimeMs) : undefined,
	}));
}

/** 读取 HEAD 侧的冻结状态；HEAD 缺少该路径时为 null */
async function readBeforeState(input: LoadDraftFileInput): Promise<WholeFileState | null> {
	const head = input.repo.head;
	const mode = input.headMode;
	if (mode === null || head === null) {
		return null;
	}
	const id = await resolveBlobId(input.repo.topLevel, head, input.rel);
	if (!id) {
		throw new Error(`Could not resolve ${input.rel} at draft HEAD ${head}.`);
	}
	return { id, mode };
}

/** 冻结工作区侧的整体文件；文件不存在时为 null */
async function freezeAfterState(input: {
	input: LoadDraftFileInput;
	mode: string | null;
	bytes: Buffer | null;
	applyFilters: boolean;
	sizeReserved: boolean;
}): Promise<WholeFileState | null> {
	const work = input.input;
	const mode = input.mode;
	const bytes = input.bytes;
	if (mode === null || bytes === null) {
		return null;
	}
	// info 大文件已在读取前占用预算，避免重复预留
	if (!input.sizeReserved) {
		work.freeze.reserve(bytes.byteLength, work.rel);
	}
	const id = await freezeWorktreeBlob({
		topLevel: work.repo.topLevel,
		gitDir: work.repo.gitDir,
		rel: work.rel,
		bytes,
		mode,
		applyFilters: input.applyFilters,
	});
	return { id, mode };
}

/** 加载单个路径的归属结果 */
export async function loadDraftFile(input: LoadDraftFileInput): Promise<FileChange | undefined> {
	const abs = resolveRepoPath(input.repo.topLevel, input.rel);
	if (!abs) {
		return undefined;
	}
	// info 大于文本上限的文件必为整体文件，读取前先占用冻结预算
	const statSize = await fs.lstat(abs).then(
		(stat) => (stat.isFile() ? stat.size : null),
		() => null,
	);
	const sizeReserved = statSize !== null && statSize > MAX_TEXT_BYTES;
	if (sizeReserved && statSize !== null) {
		input.freeze.reserve(statSize, input.rel);
	}
	const work = await readWorktreeState(abs);
	if (input.headMode === null && work.mode === null) {
		return undefined;
	}
	const base = {
		path: input.rel,
		headMode: input.headMode,
		mode: work.mode,
		selected: new Set<number>(),
		wholeSelected: false,
		editors: [...new Set(input.records.map((record) => record.agent))],
	};
	const whole = async (reason: WholeReason, after: WholeFileState | null): Promise<FileChange> => ({
		...base,
		head: null,
		work: null,
		whole: reason,
		wholeState: { before: await readBeforeState(input), after },
		hint: input.records.length === 0 ? input.windowCall(work.mtimeMs) : undefined,
	});
	// info 符号链接按目标整体提交，覆盖“文件与链接互换”的情形
	if (input.headMode === '120000' || work.mode === '120000') {
		const bytes =
			work.mode === '120000' && work.linkText !== undefined ? Buffer.from(work.linkText, 'utf8') : work.bytes;
		const after = await freezeAfterState({
			input,
			mode: work.mode,
			bytes,
			applyFilters: work.mode !== '120000',
			sizeReserved,
		});
		return whole('symlink', after);
	}
	const head = input.repo.head;
	const headBlob = input.headMode !== null && head !== null
		? await readHeadBlob(input.repo.topLevel, head, input.rel)
		: null;
	if (headBlob?.exists && headBlob.bytes === null && !headBlob.oversized) {
		throw new Error(`Could not read ${input.rel} at draft HEAD ${head}.`);
	}
	// info 超过文本上限或解码失败：冻结工作区原始字节（含 clean filter/EOL/LFS 语义）
	if (headBlob?.oversized) {
		const after = await freezeAfterState({ input, mode: work.mode, bytes: work.bytes, applyFilters: true, sizeReserved });
		return whole('content', after);
	}
	const headText = headBlob?.bytes ? decodeText(headBlob.bytes) : null;
	const workText = work.bytes === null ? null : decodeText(work.bytes);
	if (headText === undefined || workText === undefined) {
		const after = await freezeAfterState({ input, mode: work.mode, bytes: work.bytes, applyFilters: true, sizeReserved });
		return whole('content', after);
	}
	if (headText === workText) {
		// info 内容相同仅模式不同：冻结同内容但按工作区模式提交
		if (input.headMode === work.mode) {
			return undefined;
		}
		const after = await freezeAfterState({ input, mode: work.mode, bytes: work.bytes, applyFilters: true, sizeReserved });
		return whole('mode', after);
	}
	// info 超过文本上限的整体文件按 whole 冻结，避免提交期重新读取未审阅内容
	if (sizeReserved) {
		const after = await freezeAfterState({ input, mode: work.mode, bytes: work.bytes, applyFilters: true, sizeReserved });
		return whole('content', after);
	}
	const headLines = toLines(headText);
	const workLines = toLines(workText);
	const windowAgent = (ms: number | undefined) => input.windowCall(ms)?.agent;
	const edits =
		input.journal && input.records.length > 0
			? await loadRecordedEdits(input.journal, input.records, windowAgent)
			: undefined;
	const steps = historySteps(headLines, edits ?? [], workLines, input.windowCall(work.mtimeMs)?.agent);
	const headMoved =
		input.repo.head !== null && input.records.length > 0
			? await headMovedSince(input.repo.topLevel, input.repo.head, input.rel, input.records[0].at)
			: false;
	return {
		...base,
		head: headText,
		work: workText,
		attribution: attribute(headLines, steps, workLines, headMoved),
		hint: edits === undefined ? input.windowCall(work.mtimeMs) : undefined,
	};
}

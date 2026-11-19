/**
 * 单文件草稿归属：读取 HEAD/工作区状态，判定文本/二进制/链接，并重放编辑历史。
 */

import { attribute, historySteps, toLines, type RecordedEdit } from './selectiveAttributionCore';
import type { CallRecord, ChangeJournal, ChangeRecord } from './changeJournalCore';
import type { FileChange, WholeReason } from './selectiveDraft';
import { readHeadBytes, readWorktreeState, resolveRepoPath } from './selectiveRepoCore';

/** 超过该大小的文件按整体提交，不做行归属 */
const MAX_TEXT_BYTES = 4 * 1024 * 1024;
/** 二进制嗅探字节数 */
const BINARY_SNIFF_BYTES = 8000;

/** 文本解码：保留 BOM；二进制或非 UTF-8 返回 undefined 走整体提交 */
function decodeText(bytes: Buffer): string | undefined {
	if (bytes.byteLength > MAX_TEXT_BYTES) {
		return undefined;
	}
	if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
		return undefined;
	}
	try {
		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return undefined;
	}
}

/** 加载一个文件已记录的编辑快照链 */
export async function loadRecordedEdits(
	journal: ChangeJournal,
	records: readonly ChangeRecord[],
	windowAgent: (ms: number | undefined) => string | undefined,
): Promise<RecordedEdit[] | undefined> {
	const edits: RecordedEdit[] = [];
	for (const record of records) {
		if (record.before === undefined || record.after === undefined) {
			return undefined;
		}
		const before = record.before === null ? null : await journal.blob(record.before);
		const after = record.after === null ? null : await journal.blob(record.after);
		if (before === undefined || after === undefined) {
			return undefined;
		}
		edits.push({
			actor: record.agent,
			before: toLines(before),
			after: toLines(after),
			gapHint: edits.length > 0 ? windowAgent(record.beforeMtimeMs) : undefined,
		});
	}
	return edits;
}

/** 加载单个路径的归属结果 */
export async function loadDraftFile(input: {
	repo: { topLevel: string; head: string | null };
	rel: string;
	headMode: string | null;
	records: readonly ChangeRecord[];
	journal: ChangeJournal | null;
	windowCall: (ms: number | undefined) => CallRecord | undefined;
}): Promise<FileChange | undefined> {
	const abs = resolveRepoPath(input.repo.topLevel, input.rel);
	if (!abs) {
		return undefined;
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
	const whole = (reason: WholeReason): FileChange => ({
		...base,
		head: null,
		work: null,
		whole: reason,
		hint: input.records.length === 0 ? input.windowCall(work.mtimeMs) : undefined,
	});
	// info 符号链接按目标整体提交，覆盖“文件与链接互换”的情形
	if (input.headMode === '120000' || work.mode === '120000') {
		const headBytes =
			input.headMode === '120000' && input.repo.head
				? await readHeadBytes(input.repo.topLevel, input.repo.head, input.rel)
				: null;
		return {
			...whole('symlink'),
			head: headBytes === null ? null : headBytes.toString('utf8'),
			work: work.linkText ?? null,
		};
	}
	const headBytes =
		input.headMode && input.repo.head ? await readHeadBytes(input.repo.topLevel, input.repo.head, input.rel) : null;
	const headText = headBytes === null ? null : decodeText(headBytes);
	const workText = work.bytes === null ? null : decodeText(work.bytes);
	if (headText === undefined || workText === undefined) {
		return whole('content');
	}
	if (headText === workText) {
		// info 内容相同仅模式不同：保留文本快照供原生失败时回退逐字补丁
		return input.headMode === work.mode ? undefined : { ...whole('mode'), head: headText, work: workText };
	}
	const headLines = toLines(headText);
	const workLines = toLines(workText);
	const windowAgent = (ms: number | undefined) => input.windowCall(ms)?.agent;
	const edits =
		input.journal && input.records.length > 0
			? await loadRecordedEdits(input.journal, input.records, windowAgent)
			: undefined;
	const steps = historySteps(headLines, edits ?? [], workLines, input.windowCall(work.mtimeMs)?.agent);
	return {
		...base,
		head: headText,
		work: workText,
		attribution: attribute(headLines, steps, workLines),
		hint: edits === undefined ? input.windowCall(work.mtimeMs) : undefined,
	};
}

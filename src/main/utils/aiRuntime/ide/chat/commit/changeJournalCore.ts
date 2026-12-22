/**
 * 代理编辑日志核心：按会话记录哪个代理改过哪个文件，供选择性提交计算行归属。
 *
 * 日志与内容快照存放在会话产物目录：`changes.jsonl` 追加记录，`blobs/` 存内容寻址快照。
 * 同一线程的根代理与子代理共享一份日志；写工具追加 change 记录，shell 类工具追加 call
 * 时间窗，选择性提交成功后追加 commit 记录。
 *
 * 一次写入只保存行增量：首个记录保存写入前内容的 base，之后每次记录保存相对上次结果的
 * gap（无记录方改动）与 edit（本次写入）；`snapshots` 按链重放并在摘要不符时判定陈旧。
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import {
	applyDelta,
	contentSum,
	fromLines,
	lineDelta,
	toLines,
	type LineDelta,
} from './changeLineDeltaCore';
import {
	computeChangeJournalOffMain,
	type ComputedBlob,
	type ComputedDelta,
} from './changeJournalComputeWorkerCore';

/** 日志文件名 */
const JOURNAL_FILE = 'changes.jsonl';
/** 快照目录名 */
const BLOB_DIR = 'blobs';
/** 单个快照上限：超过则不存快照，对应文件视为无记录 */
const MAX_BLOB_BYTES = 8 * 1024 * 1024;
/** 增量 JSON 超过该长度时改存 blob */
const INLINE_DELTA_CHARS = 4096;
/** 内存中保留的最近写入结果字符数 */
const TIP_CACHE_CHARS = 32 * 1024 * 1024;
/** 按字节解码快照：保留 BOM，不按 locale 猜测编码 */
const UTF8 = new TextDecoder('utf-8', { ignoreBOM: true });

/** 记录所属代理身份 */
export interface JournalAgent {
	/** 代理标识（主代理统一为 main，子代理为任务 id） */
	agent: string;
	/** 父代理标识；根代理缺省 */
	parent?: string;
}

/** 增量在记录中的存储形式：内联数组或 blob 键 */
export type StoredDelta = LineDelta | string;

/** 一次文件写入记录 */
export interface ChangeRecord extends JournalAgent {
	type: 'change';
	/** 写入完成时间（epoch ms） */
	at: number;
	/** 写入工具名（edit/write/ast_edit） */
	tool: string;
	/** 绝对路径 */
	path: string;
	/**
	 * 写入前完整内容的 blob 键；文件不存在为 null。
	 * 仅在该路径没有可延续的上次结果时出现（首条、重启、上次未存）。
	 */
	base?: string | null;
	/** 无记录方在两次写入之间的改动 */
	gap?: StoredDelta;
	/** 本次写入的改动；未存快照时为 undefined */
	edit?: StoredDelta;
	/** 写入后内容摘要，重放时校验 */
	sum?: string;
	/** 旧版整文件快照：写入前内容 blob 键 */
	before?: string | null;
	/** 旧版整文件快照：写入后内容 blob 键 */
	after?: string | null;
	/** 写入前的修改时间，用于定位后续无记录改动 */
	beforeMtimeMs?: number;
}

/** 一次 shell 类调用时间窗 */
export interface CallRecord extends JournalAgent {
	type: 'call';
	tool: string;
	/** 开始时间（epoch ms） */
	start: number;
	/** 返回时间（epoch ms） */
	end: number;
	/** 单行描述（命令首行） */
	label: string;
}

/** 选择性提交产生的提交记录 */
export interface CommitRecord extends JournalAgent {
	type: 'commit';
	at: number;
	sha: string;
	/** 提交涉及的仓库相对路径 */
	paths: string[];
}

/** 日志记录联合类型 */
export type JournalRecord = ChangeRecord | CallRecord | CommitRecord;

/** 一次变更写入的输入 */
export interface ChangeInput extends JournalAgent {
	tool: string;
	path: string;
	before: string | null;
	after: string | null;
	beforeMtimeMs?: number;
}

/** 写入前读取的文件状态 */
export interface FileSnapshot {
	/** 文件内容；不存在为 null */
	text: string | null;
	mtimeMs?: number;
}

/** 文件内容及其行形式 */
interface Content {
	lines: readonly string[];
	text: string | null;
}

/** 组合内容与行 */
function toContent(text: string | null): Content {
	return { lines: toLines(text), text };
}

/** 重放得到的一次写入及其前后内容 */
export interface RecordedWrite {
	agent: string;
	/** 写入替换的内容；文件不存在为 null */
	before: string | null;
	/** 写入留下的内容；文件被删除为 null */
	after: string | null;
	/** 写入前的修改时间，用于解释无记录改动 */
	beforeMtimeMs?: number;
}

/** 读取文件快照；不可读或非文本时返回 undefined（该次写入不记录） */
export async function readJournalSnapshot(file: string): Promise<FileSnapshot | undefined> {
	try {
		const [bytes, stat] = await Promise.all([fs.readFile(file), fs.stat(file)]);
		return { text: UTF8.decode(bytes), mtimeMs: stat.mtimeMs };
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
			return { text: null };
		}
		return undefined;
	}
}

/** 调用窗口单行摘要：取 title/command/code 的首行并截断 */
export function callLabel(args: unknown): string {
	if (!args || typeof args !== 'object' || Array.isArray(args)) {
		return '';
	}
	const raw = args as Record<string, unknown>;
	const source = [raw.title, raw.command, raw.code].find(
		(value): value is string => typeof value === 'string' && value.trim().length > 0,
	);
	if (!source) {
		return '';
	}
	const line = source.trim().split('\n', 1)[0] ?? '';
	return line.length > 80 ? `${line.slice(0, 80)}…` : line;
}

/** 进程内日志实例表（同一目录共享） */
const journals = new Map<string, ChangeJournal>();

/** 一个产物目录对应的可追加编辑日志 */
export class ChangeJournal {
	readonly dir: string;
	/** 追加串行队列，保证记录顺序 */
	#queue: Promise<void> = Promise.resolve();
	/** 目录是否已创建 */
	#dirReady = false;
	/** 已写入的快照键 */
	#storedBlobs = new Set<string>();
	/** 各路径上次记录留下的内容（null 表示文件不存在），按写入先后排列 */
	#tips = new Map<string, string | null>();
	/** 内存中保留的 tip 字符数 */
	#tipChars = 0;

	constructor(dir: string) {
		this.dir = dir;
	}

	/** 取目录对应的进程级日志实例 */
	static at(artifactsDir: string): ChangeJournal {
		const existing = journals.get(artifactsDir);
		if (existing) {
			return existing;
		}
		const created = new ChangeJournal(artifactsDir);
		journals.set(artifactsDir, created);
		return created;
	}

	/** 记录一次文件写入（内容相同则跳过；失败只记日志不抛出） */
	recordChange(input: ChangeInput): void {
		if (input.before === input.after) {
			return;
		}
		const at = Date.now();
		// 行增量 diff、内容哈希与 gzip 属重 CPU 计算：异步让出给事件循环执行，避免同步占用主线程
		this.#enqueue(async () => {
			// 让出到下一宏任务，避免长任务密集时连续同步执行挤压 IPC 响应
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
			const record: ChangeRecord = {
				type: 'change',
				at,
				agent: input.agent,
				...(input.parent !== undefined ? { parent: input.parent } : {}),
				tool: input.tool,
				path: input.path,
				...(input.beforeMtimeMs !== undefined ? { beforeMtimeMs: input.beforeMtimeMs } : {}),
			};
			const tip = this.#takeTip(input.path);
			const stored = [input.before, input.after].every(
				(text) => text === null || (text.length <= MAX_BLOB_BYTES && !text.includes('\0')),
			);
			if (stored) {
				// info 优先在 worker 内计算行增量 + 摘要 + gzip（把重计算移出请求热路径）；
				// worker 不可用/超时时回退原本线程计算，保持记录格式完全一致
				const computed = await computeChangeJournalOffMain({
					before: input.before,
					after: input.after,
					...(tip !== undefined ? { tip } : {}),
					needBase: tip === undefined && input.before !== null,
				});
				const canUseComputed =
					computed !== null &&
					computed.stored === stored &&
					(!stored ||
						(computed.edit !== undefined &&
							(tip !== undefined || input.before === null || computed.base !== undefined)));
				if (canUseComputed && computed !== null) {
					if (computed.stored) {
						if (tip === undefined) {
							record.base = input.before === null ? null : undefined;
							if (input.before !== null && computed.base) {
								record.base = await this.#storeComputedBlob(computed.base);
							}
						} else if (tip !== input.before) {
							record.gap = await this.#resolveComputedDelta(computed.gap);
						}
						record.edit = await this.#resolveComputedDelta(computed.edit);
						record.sum = computed.sum ?? contentSum(input.after);
					}
				} else {
					const beforeLines = toLines(input.before);
					if (tip === undefined) {
						record.base = input.before === null ? null : await this.#storeBlob(input.before);
					} else if (tip !== input.before) {
						record.gap = await this.#storeDelta(lineDelta(toLines(tip), beforeLines));
					}
					record.edit = await this.#storeDelta(lineDelta(beforeLines, toLines(input.after)));
					record.sum = contentSum(input.after);
				}
			}
			await this.#append(record);
			if (stored) {
				this.#setTip(input.path, input.after);
			}
		});
	}

	/** 记录一次 shell 类调用时间窗 */
	recordCall(record: Omit<CallRecord, 'type'>): void {
		this.#enqueue(() => this.#append({ type: 'call', ...record }));
	}

	/** 记录一次选择性提交，并等待落盘完成 */
	recordCommit(record: Omit<CommitRecord, 'type' | 'at'>): Promise<void> {
		this.#enqueue(() => this.#append({ type: 'commit', at: Date.now(), ...record }));
		return this.flush();
	}

	/** 等待队列中的全部记录落盘 */
	flush(): Promise<void> {
		return this.#queue;
	}

	/** 按时间顺序读取全部记录；破损尾行被跳过 */
	async read(): Promise<JournalRecord[]> {
		await this.flush();
		let text: string;
		try {
			text = await fs.readFile(path.join(this.dir, JOURNAL_FILE), 'utf8');
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				return [];
			}
			throw error;
		}
		const records: JournalRecord[] = [];
		for (const line of text.split('\n')) {
			if (!line) {
				continue;
			}
			try {
				records.push(JSON.parse(line) as JournalRecord);
			} catch {
				// info 崩溃中断只影响最后一行；此前记录仍然有效
			}
		}
		return records;
	}

	/**
	 * 重放一个路径的记录链，返回每次写入的前后内容。
	 *
	 * 无法重放的记录（未存快照、blob 缺失、摘要不符）会丢弃其前的历史，
	 * 从下一条带 base 的记录重新开始；完全无法重放时返回 undefined。
	 */
	async snapshots(records: readonly ChangeRecord[]): Promise<RecordedWrite[] | undefined> {
		let writes: RecordedWrite[] = [];
		let tip: Content | undefined;
		for (const record of records) {
			const resolved = await this.#replayRecord(record, tip);
			if (!resolved) {
				writes = [];
				tip = undefined;
				continue;
			}
			tip = resolved.after;
			writes.push({
				agent: record.agent,
				before: resolved.before.text,
				after: resolved.after.text,
				...(record.beforeMtimeMs !== undefined ? { beforeMtimeMs: record.beforeMtimeMs } : {}),
			});
		}
		return writes.length > 0 ? writes : undefined;
	}

	/** 读取快照内容；缺失时返回 undefined */
	async blob(key: string): Promise<string | undefined> {
		try {
			const bytes = await fs.readFile(path.join(this.dir, BLOB_DIR, key));
			return UTF8.decode(zlib.gunzipSync(bytes));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				return undefined;
			}
			throw error;
		}
	}

	/** 串行执行追加任务 */
	#enqueue(task: () => Promise<void>): void {
		this.#queue = this.#queue.then(task).catch(() => undefined);
	}

	/** 追加一行 JSON 记录 */
	async #append(record: JournalRecord): Promise<void> {
		await this.#ensureDir();
		await fs.appendFile(path.join(this.dir, JOURNAL_FILE), `${JSON.stringify(record)}\n`, 'utf8');
	}

	/** 首次写入前创建目录 */
	async #ensureDir(): Promise<void> {
		if (this.#dirReady) {
			return;
		}
		await fs.mkdir(path.join(this.dir, BLOB_DIR), { recursive: true });
		this.#dirReady = true;
	}

	/** 重放单条记录的前后内容；不可重放时返回 undefined */
	async #replayRecord(
		record: ChangeRecord,
		tip: Content | undefined,
	): Promise<{ before: Content; after: Content } | undefined> {
		// info 旧版记录只有整文件快照，没有增量字段
		const legacy =
			record.edit === undefined &&
			record.base === undefined &&
			record.gap === undefined &&
			record.before !== undefined &&
			record.after !== undefined;
		if (legacy) {
			const beforeText = record.before === null ? null : await this.blob(record.before as string);
			const afterText = record.after === null ? null : await this.blob(record.after as string);
			if (beforeText === undefined || afterText === undefined) {
				return undefined;
			}
			if (record.sum !== undefined && record.sum !== contentSum(afterText)) {
				return undefined;
			}
			return { before: toContent(beforeText), after: toContent(afterText) };
		}
		const before = await this.#contentBefore(record, tip);
		if (!before) {
			return undefined;
		}
		const edit = record.edit === undefined ? undefined : await this.#loadDelta(record.edit);
		if (edit === undefined) {
			return undefined;
		}
		const lines = applyDelta(before.lines, edit);
		if (!lines) {
			return undefined;
		}
		const after = toContent(fromLines(lines));
		if (record.sum !== undefined && record.sum !== contentSum(after.text)) {
			return undefined;
		}
		return { before, after };
	}

	/** 记录写入前的实际内容：base，或上次结果加 gap */
	async #contentBefore(record: ChangeRecord, tip: Content | undefined): Promise<Content | undefined> {
		if (record.base !== undefined) {
			const text = record.base === null ? null : await this.blob(record.base);
			return text === undefined ? undefined : toContent(text);
		}
		if (record.gap === undefined) {
			return tip;
		}
		if (!tip) {
			return undefined;
		}
		const gap = await this.#loadDelta(record.gap);
		if (gap === undefined) {
			return undefined;
		}
		const lines = applyDelta(tip.lines, gap);
		return lines ? toContent(fromLines(lines)) : undefined;
	}

	/** 取出并移除路径的上次结果 */
	#takeTip(file: string): string | null | undefined {
		const tip = this.#tips.get(file);
		if (tip === undefined) {
			return undefined;
		}
		this.#tips.delete(file);
		this.#tipChars -= tip?.length ?? 0;
		return tip;
	}

	/** 更新路径的上次结果，超出内存上限时淘汰最旧项 */
	#setTip(file: string, text: string | null): void {
		this.#tips.set(file, text);
		this.#tipChars += text?.length ?? 0;
		for (const [oldest, tip] of this.#tips) {
			if (this.#tipChars <= TIP_CACHE_CHARS) {
				break;
			}
			this.#tips.delete(oldest);
			this.#tipChars -= tip?.length ?? 0;
		}
	}

	/** 增量按内联或 blob 保存 */
	async #storeDelta(delta: LineDelta): Promise<StoredDelta> {
		const json = JSON.stringify(delta);
		if (json.length <= INLINE_DELTA_CHARS) {
			return delta;
		}
		const key = await this.#storeBlob(json);
		if (key === undefined || key === null) {
			return delta;
		}
		return key;
	}

	/** 写出 worker 预压缩好的 blob（内容寻址键由 worker 计算），返回键 */
	async #storeComputedBlob(blob: ComputedBlob): Promise<string> {
		if (!this.#storedBlobs.has(blob.key)) {
			await this.#ensureDir();
			await fs.writeFile(path.join(this.dir, BLOB_DIR, blob.key), Buffer.from(blob.gzipped));
			this.#storedBlobs.add(blob.key);
		}
		return blob.key;
	}

	/** 将 worker 返回的增量结果落成记录字段（内联数组或 blob 键） */
	async #resolveComputedDelta(delta: ComputedDelta | undefined): Promise<StoredDelta | undefined> {
		if (!delta) {
			return undefined;
		}
		if (delta.blob) {
			return this.#storeComputedBlob(delta.blob);
		}
		return delta.inline;
	}

	/** 读取增量；缺失或损坏时返回 undefined */
	async #loadDelta(stored: StoredDelta): Promise<LineDelta | undefined> {
		if (typeof stored !== 'string') {
			return stored;
		}
		const json = await this.blob(stored);
		if (json === undefined) {
			return undefined;
		}
		try {
			return JSON.parse(json) as LineDelta;
		} catch {
			return undefined;
		}
	}

	/** 内容寻址保存快照；null 原样返回，超限返回 undefined */
	async #storeBlob(content: string | null): Promise<string | null | undefined> {
		if (content === null) {
			return null;
		}
		const bytes = Buffer.from(content, 'utf8');
		if (bytes.byteLength > MAX_BLOB_BYTES) {
			return undefined;
		}
		const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 20);
		const key = `${bytes.byteLength.toString(36)}-${hash}`;
		if (this.#storedBlobs.has(key)) {
			return key;
		}
		await this.#ensureDir();
		await fs.writeFile(path.join(this.dir, BLOB_DIR, key), zlib.gzipSync(bytes));
		this.#storedBlobs.add(key);
		return key;
	}
}

/**
 * 代理编辑日志核心：按会话记录哪个代理改过哪个文件，供选择性提交计算行归属。
 *
 * 日志与内容快照存放在会话产物目录：`changes.jsonl` 追加记录，`blobs/` 存内容寻址快照。
 * 同一线程的根代理与子代理共享一份日志；写工具追加 change 记录，shell 类工具追加 call
 * 时间窗，选择性提交成功后追加 commit 记录。
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

/** 日志文件名 */
const JOURNAL_FILE = 'changes.jsonl';
/** 快照目录名 */
const BLOB_DIR = 'blobs';
/** 单个快照上限：超过则不存快照，对应文件视为无记录 */
const MAX_BLOB_BYTES = 8 * 1024 * 1024;
/** 按字节解码快照：保留 BOM，不按 locale 猜测编码 */
const UTF8 = new TextDecoder('utf-8', { ignoreBOM: true });

/** 记录所属代理身份 */
export interface JournalAgent {
	/** 代理标识（主代理统一为 main，子代理为任务 id） */
	agent: string;
	/** 父代理标识；根代理缺省 */
	parent?: string;
}

/** 一次文件写入记录 */
export interface ChangeRecord extends JournalAgent {
	type: 'change';
	/** 写入完成时间（epoch ms） */
	at: number;
	/** 写入工具名（edit/write/ast_edit） */
	tool: string;
	/** 绝对路径 */
	path: string;
	/** 写入前内容；文件不存在为 null；未存快照为 undefined */
	before: string | null | undefined;
	/** 写入后内容；文件被删除为 null；未存快照为 undefined */
	after: string | null | undefined;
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
		this.#enqueue(async () => {
			const [before, after] = await Promise.all([
				this.#storeBlob(input.before),
				this.#storeBlob(input.after),
			]);
			await this.#append({
				type: 'change',
				at,
				agent: input.agent,
				...(input.parent !== undefined ? { parent: input.parent } : {}),
				tool: input.tool,
				path: input.path,
				before,
				after,
				...(input.beforeMtimeMs !== undefined ? { beforeMtimeMs: input.beforeMtimeMs } : {}),
			});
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

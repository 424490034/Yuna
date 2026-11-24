/**
 * lspCompleteness — 语言服务器位置结果的完整性提示。
 *
 * 冷启动、索引未就绪或缺少编译数据库时，服务器可能只返回部分位置且不作说明；
 * 本模块在文本层面核对遗漏与偏移，只产出提示，不阻断查询；任何异常一律降级为无提示。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LspStampCache, readFileStamp, stampKeyOf } from './lspStampCache';

/** 文本扫描默认上限（避开超大仓库与公共短名） */
const DEFAULT_MAX_MATCHES = 2000;
/** 文本扫描默认文件数上限 */
const DEFAULT_MAX_FILES = 800;
/** 文本扫描默认超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 3000;
/** 提示中最多列出的示例数 */
const EXAMPLE_LIMIT = 5;
/** 按行缓存的最大文件数（有界，避免完整性检查反复全文读取） */
const MAX_CACHED_FILES = 256;
/** 单个文件最大缓存字节数（超限只读不缓存，控制内存） */
const MAX_CACHED_FILE_BYTES = 512 * 1024;

/** 文件行内容缓存：文件 mtime+size 不变时复用 */
const linesCache = new LspStampCache<string[]>(MAX_CACHED_FILES);

/** 读取文件行（带指纹缓存；读取失败返回 null） */
async function readLinesCached(filePath: string): Promise<string[] | null> {
	const stamp = await readFileStamp(filePath);
	if (stamp) {
		const cached = linesCache.get(filePath, stampKeyOf(stamp));
		if (cached) {
			return cached;
		}
	}
	try {
		const lines = (await fs.readFile(filePath, 'utf8')).split(/\r?\n/);
		// info 小文件才入缓存；大文件不缓存，避免长驻内存
		if (stamp && stamp.size <= MAX_CACHED_FILE_BYTES) {
			linesCache.set(filePath, stampKeyOf(stamp), lines);
		}
		return lines;
	} catch {
		return null;
	}
}

/** 扫描时跳过的目录 */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([
	'node_modules',
	'.git',
	'dist',
	'dist-electron',
	'build',
	'target',
	'.yuna',
	'.venv',
	'venv',
]);

/** 位置载体（行号 0 起始） */
export interface CompletenessLocation {
	/** 目标文件 uri */
	uri: string;
	/** 起始行（0 起始） */
	startLine: number;
	/** 结束行（0 起始） */
	endLine: number;
}

/** 完整性检查可选上限 */
export interface CompletenessOptions {
	/** 最大命中数 */
	maxMatches?: number;
	/** 最大扫描文件数 */
	maxFiles?: number;
	/** 扫描超时（毫秒） */
	timeoutMs?: number;
}

/** 遗漏出现检查入参 */
export interface MissingOccurrencesInput {
	/** 符号名 */
	name: string;
	/** 工作区根 */
	root: string;
	/** 被查询文件（决定扩展名） */
	filePath: string;
	/** 已返回的位置 */
	locations: readonly CompletenessLocation[];
	/** 展示相对路径的基准目录 */
	cwd: string;
	/** 可选上限 */
	options?: CompletenessOptions;
}

/** 文本命中 */
interface TextMatch {
	/** 文件绝对路径 */
	file: string;
	/** 行号（1 起始） */
	line: number;
}

/** 纯标识符判定 */
function isBareIdentifier(name: string): boolean {
	return /^[$A-Za-z_][\w$]*$/.test(name);
}

/** 整词正则（手动转义，避免依赖运行时的新 API） */
function wordPattern(name: string): RegExp {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(`(^|[^\\w$])${escaped}([^\\w$]|$)`);
}

/** uri 转本地路径（非 file 协议或非法 uri 返回 null） */
export function completenessFilePathOf(uri: string): string | null {
	if (!uri.startsWith('file:')) {
		return null;
	}
	try {
		return path.normalize(fileURLToPath(uri));
	} catch {
		return null;
	}
}

/** 收集目录树内指定扩展名的整词出现；超限或超时返回 null 表示放弃 */
async function scanOccurrences(
	root: string,
	extension: string,
	pattern: RegExp,
	options: Required<CompletenessOptions>
): Promise<TextMatch[] | null> {
	const deadline = Date.now() + options.timeoutMs;
	const matches: TextMatch[] = [];
	let scannedFiles = 0;
	const stack = [root];
	while (stack.length > 0) {
		if (Date.now() > deadline) {
			return null;
		}
		const dir = stack.pop() ?? '';
		let entries;
		try {
			entries = await fs.readdir(dir, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) {
			const target = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (!SKIPPED_DIRS.has(entry.name)) {
					stack.push(target);
				}
				continue;
			}
			if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== extension) {
				continue;
			}
			scannedFiles++;
			if (scannedFiles > options.maxFiles) {
				return null;
			}
			const lines = await readLinesCached(target);
			if (!lines) {
				continue;
			}
			for (let index = 0; index < lines.length; index++) {
				if (pattern.test(lines[index] ?? '')) {
					matches.push({ file: target, line: index + 1 });
					if (matches.length > options.maxMatches) {
						return null;
					}
				}
			}
		}
	}
	return matches.sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line);
}

/** 构造位置覆盖集合（文件 + 1 起始行） */
function coveredKeys(locations: readonly CompletenessLocation[]): Set<string> {
	const covered = new Set<string>();
	for (const location of locations) {
		const file = completenessFilePathOf(location.uri);
		if (!file) {
			continue;
		}
		for (let line = location.startLine; line <= location.endLine; line++) {
			covered.add(`${file}:${line + 1}`);
		}
	}
	return covered;
}

/** 未被位置覆盖的整词出现提示；无遗漏或无法检查时返回 undefined */
export async function missingOccurrencesNote(input: MissingOccurrencesInput): Promise<string | undefined> {
	const extension = path.extname(input.filePath).toLowerCase();
	if (!extension || !isBareIdentifier(input.name)) {
		return undefined;
	}
	const options: Required<CompletenessOptions> = {
		maxMatches: input.options?.maxMatches ?? DEFAULT_MAX_MATCHES,
		maxFiles: input.options?.maxFiles ?? DEFAULT_MAX_FILES,
		timeoutMs: input.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
	};
	let matches: TextMatch[] | null;
	try {
		matches = await scanOccurrences(input.root, extension, wordPattern(input.name), options);
	} catch {
		return undefined;
	}
	if (!matches) {
		return undefined;
	}
	const covered = coveredKeys(input.locations);
	const missing = matches.filter((match) => !covered.has(`${match.file}:${match.line}`));
	if (missing.length === 0) {
		return undefined;
	}
	const files = new Set(missing.map((match) => match.file)).size;
	const examples = missing
		.slice(0, EXAMPLE_LIMIT)
		.map((match) => `${path.relative(input.cwd, match.file).replace(/\\/g, '/')}:${match.line}`)
		.join(', ');
	return `⚠ ${missing.length} textual occurrence(s) of ${input.name} in ${files} file(s) are not in the result (the server's index may be incomplete): ${examples}`;
}

/** 位置所在行未提及符号名的条目（服务器在缺构建上下文时可能给偏移位置） */
export async function locationsNotMentioning(
	locations: readonly CompletenessLocation[],
	name: string,
	options: CompletenessOptions = {}
): Promise<CompletenessLocation[]> {
	if (!isBareIdentifier(name)) {
		return [];
	}
	const pattern = wordPattern(name);
	const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const deadline = Date.now() + timeout;
	const misses: CompletenessLocation[] = [];
	for (const location of locations) {
		if (Date.now() > deadline) {
			break;
		}
		const file = completenessFilePathOf(location.uri);
		if (!file) {
			continue;
		}
		// info 行内容按文件指纹缓存，同一文件多个位置只读取一次
		const lines = await readLinesCached(file);
		const line = lines?.[location.startLine];
		if (line !== undefined && !pattern.test(line)) {
			misses.push(location);
		}
	}
	return misses;
}

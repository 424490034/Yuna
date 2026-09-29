/**
 * gitLogBuffer — 每仓库 Git 命令日志环形缓冲。
 *
 * 记录每条 git 命令的开始/结束事件（命令回显、耗时、退出码、输出、语义错误码），
 * 供渲染层「Git 日志」面板增量展示与失败时回看本次执行的完整命令与 stderr。
 * 缓冲按仓库分组并设置容量上限，避免长时间运行后无界增长占用内存。
 */

/** 单条 Git 命令日志条目 */
export interface GitLogEntry {
	/** 仓库根标识（main 或参考项目 rootKey） */
	rootKey: string;
	/** 执行阶段：start 命令开始 / end 命令结束 */
	phase: 'start' | 'end';
	/** 是否执行成功（start 阶段为 false 占位，不参与成功统计） */
	ok?: boolean;
	/** 完整命令回显（形如 `git add -- src/a.ts`） */
	command: string;
	/** 实际传给 git 的参数数组 */
	args: string[];
	/** 执行耗时（ms） */
	durationMs: number;
	/** 标准输出原文 */
	stdout?: string;
	/** 标准错误原文 */
	stderr?: string;
	/** 进程退出码；spawn 失败时为 null */
	exitCode?: number | null;
	/** stderr 归类出的语义错误码 */
	errorCode?: string;
	/** 记录时间戳（ms） */
	timestamp: number;
}

/** 单仓库保留的最大日志条数（超出从头截断） */
export const GIT_LOG_MAX_ENTRIES = 500;

/** 输出文本按条截断上限：单条命令输出过大时只保留首尾片段，防止占满内存 */
const MAX_OUTPUT_CHARS = 20_000;

/** 仓库 key → 日志条目列表（按时间升序追加） */
const logsByRoot = new Map<string, GitLogEntry[]>();

/** 截断过长输出，保留首尾各一段并标注省略量 */
function truncateOutput(text: string | undefined): string | undefined {
	if (!text) {
		return undefined;
	}
	if (text.length <= MAX_OUTPUT_CHARS) {
		return text;
	}
	const head = Math.floor(MAX_OUTPUT_CHARS * 0.7);
	const tail = MAX_OUTPUT_CHARS - head;
	return `${text.slice(0, head)}\n... (省略 ${text.length - MAX_OUTPUT_CHARS} 字符) ...\n${text.slice(text.length - tail)}`;
}

/** 追加一条日志并按容量上限截断；返回实际写入的条目 */
export function appendGitLogEntry(input: Omit<GitLogEntry, 'timestamp'>): GitLogEntry {
	const entry: GitLogEntry = {
		...input,
		stdout: truncateOutput(input.stdout),
		stderr: truncateOutput(input.stderr),
		timestamp: Date.now(),
	};
	const list = logsByRoot.get(input.rootKey) ?? [];
	list.push(entry);
	if (list.length > GIT_LOG_MAX_ENTRIES) {
		list.splice(0, list.length - GIT_LOG_MAX_ENTRIES);
	}
	logsByRoot.set(input.rootKey, list);
	return entry;
}

/** 拉取指定仓库最近 limit 条日志（默认全部；倒序取用后需由调用方决定展示顺序） */
export function tailGitLog(rootKey: string, limit?: number): GitLogEntry[] {
	const list = logsByRoot.get(rootKey) ?? [];
	if (typeof limit === 'number' && limit >= 0 && list.length > limit) {
		return list.slice(list.length - limit);
	}
	return [...list];
}

/** 清空指定仓库日志（缺省清空全部仓库） */
export function clearGitLog(rootKey?: string): void {
	if (rootKey) {
		logsByRoot.delete(rootKey);
		return;
	}
	logsByRoot.clear();
}

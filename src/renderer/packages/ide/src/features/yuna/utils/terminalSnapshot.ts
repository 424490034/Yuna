/**
 * terminalSnapshot：终端选区「添加到对话」的快照文件构造。
 * 选区是一次性文本快照，落盘为工作区内文件后即可复用文件引用管道
 * （主进程按文件注入、chip 展示、模型可 read/grep），无需终端缓冲区实体。
 */

/** 快照落盘目录（工作区相对路径；.yuna 为工作区元数据目录，不进 git） */
export const TERMINAL_SNAPSHOT_REL_DIR = '.yuna/terminal-snapshots';

/** 终端选区快照载荷：命令行 + 目录 + 选中输出 */
export interface TerminalSelectionSnapshot {
	/** 命令行文本（识别不到时为空串） */
	command: string;
	/** 捕获时的工作目录 */
	cwd: string;
	/** 用户选中的输出文本（点击瞬间冻结） */
	output: string;
	/** 选中输出的行数（chip 展示用） */
	lineCount: number;
}

/** 构造快照文件的工作区相对路径（时间戳 + 随机后缀，避免并发覆盖） */
export function buildTerminalSnapshotRelPath(timestamp: number, randomSuffix: string): string {
	const suffix = randomSuffix.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'snap';
	return `${TERMINAL_SNAPSHOT_REL_DIR}/term-${timestamp}-${suffix}.log`;
}

/** 两位补零 */
function pad2(n: number): string {
	return n < 10 ? `0${n}` : String(n);
}

/** 本地时间格式化：YYYY-MM-DD HH:mm:ss */
export function formatSnapshotTime(date: Date): string {
	return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/**
 * 构造快照文件正文：注释头（命令 / 目录 / 捕获时间 / 行数）+ 选中输出。
 * 注释头让模型明确「这是哪条命令、在哪个目录、输出多少行」。
 */
export function buildTerminalSnapshotContent(
	snapshot: TerminalSelectionSnapshot,
	now: Date = new Date(),
): string {
	const command = snapshot.command.trim();
	const cwd = snapshot.cwd.trim();
	const header = [
		'# 终端快照（自动生成，供本次对话引用）',
		`# 命令: ${command.length > 0 ? command : '(未捕获)'}`,
		`# 目录: ${cwd.length > 0 ? cwd : '(未知)'}`,
		`# 捕获时间: ${formatSnapshotTime(now)}`,
		`# 以下为用户选中输出（共 ${snapshot.lineCount} 行）`,
	].join('\n');
	// info 输出按原样保留（含缩进/制表），末尾统一补一个换行便于阅读
	return `${header}\n${snapshot.output.replace(/\r\n/g, '\n')}\n`;
}

/**
 * 选择性提交测试夹具：临时 git 仓库 + 编辑日志记录。
 *
 * 仅测试使用：所有 git 操作落在系统临时目录，不触碰当前工作区。
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChangeJournal } from '../../changeJournalCore';

/** 临时仓库句柄 */
export interface SelectiveRepo {
	dir: string;
	git(args: readonly string[], env?: NodeJS.ProcessEnv): string;
	write(relativePath: string, content: string | Buffer): void;
	read(relativePath: string): string;
	readBytes(relativePath: string): Buffer;
	symlink(target: string, relativePath: string): void;
	chmod(relativePath: string, mode: number): void;
	/** porcelain 工作区状态 */
	status(): string;
	cleanup(): void;
}

/** 固定提交身份，避免受全局 git 配置影响 */
const FIXED_ENV: Readonly<Record<string, string>> = {
	GIT_AUTHOR_NAME: 'Fixture',
	GIT_AUTHOR_EMAIL: 'fixture@example.com',
	GIT_COMMITTER_NAME: 'Fixture',
	GIT_COMMITTER_EMAIL: 'fixture@example.com',
	GIT_CONFIG_NOSYSTEM: '1',
};

/** 创建临时 git 仓库（默认 main 分支，关闭自动换行转换） */
export function createSelectiveRepo(prefix = 'selective-commit-', branch = 'main'): SelectiveRepo {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	const git = (args: readonly string[], env?: NodeJS.ProcessEnv): string =>
		execFileSync('git', ['-C', dir, ...args], {
			env: { ...process.env, ...FIXED_ENV, ...env },
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
			windowsHide: true,
		});
	git(['init', '-b', branch]);
	git(['config', 'core.autocrlf', 'false']);
	git(['config', 'commit.gpgsign', 'false']);
	return {
		dir,
		git,
		write: (relativePath, content) => {
			const target = path.join(dir, relativePath);
			fs.mkdirSync(path.dirname(target), { recursive: true });
			fs.writeFileSync(target, content);
		},
		read: (relativePath) => fs.readFileSync(path.join(dir, relativePath), 'utf8'),
		readBytes: (relativePath) => fs.readFileSync(path.join(dir, relativePath)),
		symlink: (target, relativePath) => {
			const link = path.join(dir, relativePath);
			fs.mkdirSync(path.dirname(link), { recursive: true });
			fs.symlinkSync(target, link);
		},
		chmod: (relativePath, mode) => fs.chmodSync(path.join(dir, relativePath), mode),
		status: () => git(['status', '--porcelain']),
		cleanup: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }),
	};
}

/** 读取 HEAD 中某路径的原始字节（不存在时返回空 Buffer） */
export function headBytes(repo: SelectiveRepo, relativePath: string): Buffer {
	try {
		return execFileSync('git', ['-C', repo.dir, 'cat-file', '-p', `HEAD:${relativePath}`], {
			env: { ...process.env, ...FIXED_ENV },
			stdio: ['ignore', 'pipe', 'pipe'],
			// info 冻结夹具需读取超过 4MB 的整体文件，放宽子进程输出上限
			maxBuffer: 16 * 1024 * 1024,
			windowsHide: true,
		});
	} catch {
		return Buffer.alloc(0);
	}
}

/** 读取 HEAD 中某路径的树条目（`<mode> <type> <sha>\t<path>`） */
export function headTreeEntry(repo: SelectiveRepo, relativePath: string): string {
	return repo.git(['ls-tree', 'HEAD', '--', relativePath]).trim();
}

/** 在日志目录创建编辑日志 */
export function createFixtureJournal(dir: string): ChangeJournal {
	return ChangeJournal.at(dir);
}

/** 记录一次文本编辑（before/after 均为完整文件内容） */
export async function recordTextEdit(
	journal: ChangeJournal,
	input: { agent: string; parent?: string; tool?: string; path: string; before: string | null; after: string | null },
): Promise<void> {
	journal.recordChange({
		agent: input.agent,
		...(input.parent !== undefined ? { parent: input.parent } : {}),
		tool: input.tool ?? 'edit',
		path: input.path,
		before: input.before,
		after: input.after,
	});
	await journal.flush();
}

/** 记录一次有起止时间的 shell 调用窗口 */
export async function recordCallWindow(
	journal: ChangeJournal,
	input: { agent: string; parent?: string; start: number; end: number; tool?: string; label?: string },
): Promise<void> {
	journal.recordCall({
		agent: input.agent,
		...(input.parent !== undefined ? { parent: input.parent } : {}),
		tool: input.tool ?? 'bash',
		start: input.start,
		end: input.end,
		label: input.label ?? 'fixture command',
	});
	await journal.flush();
}

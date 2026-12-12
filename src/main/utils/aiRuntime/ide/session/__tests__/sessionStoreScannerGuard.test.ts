/**
 * 会话扫描环路守护：符号链接自指/别名/深层工件树都不得导致无界遍历或重复计数。
 * 覆盖：环回桶快速终止且不越界、别名桶去重、深层 local/node_modules 工件树不进入。
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { encodeHeaderLine } from '../sessionJsonlCore';
import { scanSessionStore } from '../sessionMaintenanceHost';

/** 扫描超时上限（毫秒；正常扫描应远低于此值） */
const SCAN_TIMEOUT_MS = 5_000;

/** 写入一个最小会话文件（头部 + 单条消息） */
async function writeSession(dir: string, workspace: string, threadId: string): Promise<void> {
	const target = path.join(dir, workspace);
	await fs.mkdir(target, { recursive: true });
	const header = encodeHeaderLine({
		threadId,
		workspaceKey: workspace,
		title: threadId,
		createdAt: 1_000,
	});
	await fs.writeFile(path.join(target, `${threadId}.jsonl`), `${header}\n`, 'utf-8');
}

/** 探测当前环境是否具备目录链接创建能力 */
async function canCreateDirLink(dir: string): Promise<boolean> {
	try {
		const probe = path.join(dir, 'guard-link-probe-dir');
		if (process.platform === 'win32') {
			await fs.symlink(dir, probe, 'junction');
		} else {
			await fs.symlink(dir, probe, 'dir');
		}
		await fs.rm(probe, { force: true });
		return true;
	} catch {
		return false;
	}
}

/** 创建目录链接（Windows 用 junction，其余平台用目录符号链接） */
async function createDirLink(target: string, linkPath: string): Promise<void> {
	if (process.platform === 'win32') {
		await fs.symlink(target, linkPath, 'junction');
	} else {
		await fs.symlink(target, linkPath, 'dir');
	}
}

/** 带超时执行扫描，超时视为未终止（间谍 OOM/死循环） */
async function scanWithinTimeout(root: string): Promise<Awaited<ReturnType<typeof scanSessionStore>>> {
	let timer: NodeJS.Timeout | undefined;
	try {
		return await Promise.race([
			scanSessionStore(root),
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(() => reject(new Error('会话扫描未在超时内终止')), SCAN_TIMEOUT_MS);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

describe('会话扫描环路守护', () => {
	let root = '';
	let canDirLink = false;

	beforeEach(async () => {
		root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-session-loop-'));
		canDirLink = await canCreateDirLink(root);
	});

	afterEach(async () => {
		await fs.rm(root, { recursive: true, force: true });
	});

	it('指向根目录的环回桶不进入、不重复且快速终止', async () => {
		await writeSession(root, 'ws-real', 't1');
		if (canDirLink) {
			// 桶级链接直接指回根：真实路径等于根，按越界规则跳过
			await createDirLink(root, path.join(root, 'loop-root'));
		}
		const scanned = await scanWithinTimeout(root);
		expect(scanned.map((item) => item.threadId)).toEqual(['t1']);
	});

	it('互为别名的桶只扫描一次且不重复计数', async () => {
		if (!canDirLink) {
			return;
		}
		await writeSession(root, 'ws-a', 't2');
		// 两个桶链接指向同一真实目录（别名链）
		await createDirLink(path.join(root, 'ws-a'), path.join(root, 'alias-1'));
		await createDirLink(path.join(root, 'alias-1'), path.join(root, 'alias-2'));
		const scanned = await scanWithinTimeout(root);
		const ids = scanned.map((item) => item.threadId);
		expect(ids).toEqual(['t2']);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('深层 local/node_modules 工件树不进入，避免无界遍历', async () => {
		await writeSession(root, 'ws', 't3');
		// 桶内深层工件树（模拟链接环/依赖树）：二级以下转录不应被列举
		const artifacts = path.join(root, 'ws', 'local', 'node_modules', 'pkg');
		await fs.mkdir(artifacts, { recursive: true });
		const header = encodeHeaderLine({ threadId: 'deep', workspaceKey: 'ws', title: 'deep', createdAt: 1_000 });
		await fs.writeFile(path.join(artifacts, 'deep.jsonl'), `${header}\n`, 'utf-8');
		const scanned = await scanWithinTimeout(root);
		expect(scanned.map((item) => item.threadId)).toEqual(['t3']);
	});
});

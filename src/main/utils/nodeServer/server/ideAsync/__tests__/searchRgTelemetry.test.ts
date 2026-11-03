/**
 * rg 运行遥测与异常收敛（真实 rg 进程）：
 * 验证每次搜索都回传退出码/分阶段耗时/计数，且 spawn 级失败显式回错而非挂起。
 * 这批用例覆盖「搜索长期无返回」的排查前提：无遥测则无法区分未启动/被 kill/扫完。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	hasOnlyPathWarnings,
	runRgSearchStreaming,
	type RgSearchParams,
	type RgSearchRunStats,
} from '../searchRgCore';

/** 建临时工作区：真实路径下新建临时目录（避免 Windows 短路名软链导致 rg 路径不一致） */
function makeWorkspace(): string {
	return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'rg-telemetry-'));
}

/** 写文件（自动建父目录） */
function write(root: string, rel: string, content: string): void {
	const abs = path.join(root, rel);
	fs.mkdirSync(path.dirname(abs), { recursive: true });
	fs.writeFileSync(abs, content, 'utf-8');
}

/** 跑一次流式搜索，收集事件计数与遥测 */
async function runOnce(
	params: RgSearchParams,
	abortSignal?: AbortSignal,
): Promise<{ stats: RgSearchRunStats; error?: string; matchCount: number; doneTotal: number }> {
	let matchCount = 0;
	let doneTotal = 0;
	const r = await runRgSearchStreaming(
		params,
		(event) => {
			if (event.type === 'match') {
				matchCount += 1;
			} else if (event.type === 'done') {
				doneTotal = event.total;
			}
		},
		abortSignal,
	);
	return { stats: r.stats, error: r.error, matchCount, doneTotal };
}

describe('runRgSearchStreaming 运行遥测', () => {
	let root = '';

	beforeAll(() => {
		root = makeWorkspace();
		write(root, 'index.ts', 'const alpha = 1;\nconst alpha2 = 2;\n');
		write(root, 'src/deep/nested.ts', 'const alpha = 3;\n');
	});

	afterAll(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('正常搜索回传完整遥测（退出码/首行耗时/总耗时/argv）', async () => {
		const r = await runOnce({ directory: root, query: 'alpha' });
		expect(r.error).toBeUndefined();
		expect(r.stats.exitCode).toBe(0);
		expect(r.stats.rgPath.length).toBeGreaterThan(0);
		// info argv 是排查「参数是否被错误拼装」的唯一凭据
		expect(r.stats.args).toContain('--json');
		expect(r.stats.firstLineMs).toBeGreaterThanOrEqual(0);
		expect(r.stats.elapsedMs).toBeGreaterThanOrEqual(0);
		expect(r.stats.linesRead).toBeGreaterThan(0);
		expect(r.stats.emitted).toBe(r.matchCount);
		expect(r.stats.hitCount).toBe(r.doneTotal);
		expect(r.stats.aborted).toBe(false);
		expect(r.stats.truncated).toBe(false);
	});

	it('无命中时退出码 1 视为正常（不报错）', async () => {
		const r = await runOnce({ directory: root, query: '绝不存在的标记' });
		expect(r.error).toBeUndefined();
		expect(r.stats.exitCode).toBe(1);
		expect(r.stats.emitted).toBe(0);
		expect(r.stats.hitCount).toBe(0);
	});

	it('已达取消状态时标记 aborted 且不报错', async () => {
		const controller = new AbortController();
		controller.abort();
		const r = await runOnce({ directory: root, query: 'alpha' }, controller.signal);
		expect(r.error).toBeUndefined();
		expect(r.stats.aborted).toBe(true);
	});

	it('工作目录不可用：显式回错而非抛未捕获异常或挂起', async () => {
		const missingDir = path.join(root, 'not-exists-sub');
		const r = await runOnce({ directory: missingDir, query: 'alpha' });
		expect(r.error).toBeTruthy();
		expect(r.error).toContain('rg failed to run');
		expect(r.stats.error).toBe(r.error);
	});

	it('命中额度截断时遥测标记 truncated 且命中数等于上限', async () => {
		write(root, 'many.txt', Array.from({ length: 20 }, () => 'needle').join('\n'));
		const r = await runOnce({ directory: root, query: 'needle', include: ['many.txt'], maxResults: 5 });
		expect(r.error).toBeUndefined();
		expect(r.stats.truncated).toBe(true);
		expect(r.stats.hitCount).toBe(5);
	});

	it('文件扫描数超过上限即中止并标记 filesCapped', async () => {
		// info 每文件一条 begin 事件：上限 3 时应只扫到第 4 个文件就停下
		for (let i = 0; i < 30; i += 1) {
			write(root, `cap/f${i}.txt`, 'cap-needle\n');
		}
		const r = await runOnce({ directory: root, query: 'cap-needle', include: ['cap/*.txt'], maxFilesScanned: 3 });
		expect(r.error).toBeUndefined();
		expect(r.stats.filesCapped).toBe(true);
		expect(r.stats.truncated).toBe(true);
		expect(r.stats.filesScanned).toBeGreaterThanOrEqual(4);
		expect(r.stats.filesScanned).toBeLessThan(30);
	});
});

describe('hasOnlyPathWarnings 路径告警分类', () => {
	it('跟随失效链接的 os error 2 属路径告警（不构成搜索失败）', () => {
		const stderr =
			'rg: D:\\repo\\src\\node_modules: 系统找不到指定的文件。 (os error 2)\n' +
			'rg: D:\\repo\\.erb\\node_modules: 系统找不到指定的文件。 (os error 2)';
		expect(hasOnlyPathWarnings(stderr)).toBe(true);
	});

	it('权限不足属路径告警', () => {
		expect(hasOnlyPathWarnings('rg: /root/secret: Permission denied (os error 13)')).toBe(true);
	});

	it('正则语法错误不属路径告警（必须当作真实失败）', () => {
		const stderr = 'regex parse error:\n    a(b\n      ^\nerror: unclosed group';
		expect(hasOnlyPathWarnings(stderr)).toBe(false);
	});

	it('空 stderr 不属路径告警（交由未知错误处理）', () => {
		expect(hasOnlyPathWarnings('   ')).toBe(false);
	});
});

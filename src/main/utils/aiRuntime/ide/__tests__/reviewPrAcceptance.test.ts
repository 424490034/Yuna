/**
 * @jest-environment node
 */
// info M5 审查验收：临时本地 git 远端模拟 PR clone/fetch/checkout，diff 按 fetchedAt 冻结
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
	buildReviewCloneUrl,
	preparePrCheckout,
	resolveExternalCheckout,
	type ReviewGitRunner,
} from '../review/reviewCheckoutService';
import { collectPrDiff, collectWorkspaceDiff } from '../review/reviewDiffCollectService';

/** 异步执行器 */
const execFileAsync = promisify(execFile);

/** 执行 git 并返回标准输出 */
async function git(cwd: string, args: string[]): Promise<string> {
	const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], {
		windowsHide: true,
		env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
	});
	return stdout;
}

/**
 * 构造本地 PR 环境：裸远端 + 工作副本 + refs/pull/1/head。
 * @param root 临时根目录
 * @returns 远端目录与预置改动
 */
async function createLocalPullRequest(root: string): Promise<{ remoteDir: string; workDir: string }> {
	const remoteDir = path.join(root, 'remote.git');
	const workDir = path.join(root, 'work');
	await execFileAsync('git', ['init', '--bare', remoteDir], { windowsHide: true });
	await execFileAsync('git', ['init', workDir], { windowsHide: true });
	await git(workDir, ['config', 'user.email', 'e2e@example.test']);
	await git(workDir, ['config', 'user.name', 'e2e']);
	await fs.writeFile(path.join(workDir, 'a.txt'), 'base\n', 'utf8');
	await git(workDir, ['add', '.']);
	await git(workDir, ['commit', '-m', 'base']);
	await git(workDir, ['branch', '-M', 'main']);
	await git(workDir, ['remote', 'add', 'origin', remoteDir]);
	await git(workDir, ['push', 'origin', 'main']);
	await git(remoteDir, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
	await fs.writeFile(path.join(workDir, 'a.txt'), 'pull-head\n', 'utf8');
	await git(workDir, ['commit', '-am', 'pull head']);
	await git(workDir, ['push', 'origin', 'HEAD:refs/pull/1/head']);
	return { remoteDir, workDir };
}

/** 把生产克隆地址重写到本地裸远端 */
function localRemoteGit(remoteDir: string): ReviewGitRunner {
	const cloneUrl = buildReviewCloneUrl('acme/repo');
	return {
		async run(args) {
			const mapped = args.map((arg) => (arg === cloneUrl ? remoteDir : arg));
			const { stdout } = await execFileAsync('git', mapped, {
				windowsHide: true,
				env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
			});
			return stdout;
		},
	};
}

describe('M5 审查 PR checkout 与 diff 冻结', () => {
	it('本地远端模拟 PR：clone/fetch/checkout 解析基准与 head，diff 冻结后不受工作树后续改动影响', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-m5-pr-'));
		const { remoteDir } = await createLocalPullRequest(root);
		const checkout = await preparePrCheckout({
			ref: { repo: 'acme/repo', number: 1, raw: 'acme/repo#1' },
			deps: {
				git: localRemoteGit(remoteDir),
				makeTempDir: (prefix) => fs.mkdtemp(path.join(os.tmpdir(), `${prefix}-`)),
				removeTempDir: (dir) => fs.rm(dir, { recursive: true, force: true }),
				isDirectory: async (target) => (await fs.stat(target)).isDirectory(),
				homeDir: () => os.homedir(),
			},
		});
		try {
			const baseSha = checkout.baseSha ?? '';
			expect(baseSha).toMatch(/^[0-9a-f]{7,40}$/i);
			const headText = await fs.readFile(path.join(checkout.root, 'a.txt'), 'utf8');
			expect(headText.replace(/\r\n/g, '\n')).toBe('pull-head\n');

			const first = await collectPrDiff({ root: checkout.root, baseSha });
			expect(first.failed).toBe(false);
			expect(first.diff).toContain('+pull-head');
			expect(first.fetchedAt).toBeDefined();

			await fs.writeFile(path.join(checkout.root, 'a.txt'), 'later\n', 'utf8');
			const frozen = await collectPrDiff({
				root: checkout.root,
				baseSha,
				fetchedAt: first.fetchedAt,
			});
			expect(frozen.failed).toBe(false);
			expect(frozen.diff).toBe(first.diff);

			const refreshed = await collectPrDiff({ root: checkout.root, baseSha });
			expect(refreshed.diff).toContain('+later');
			expect(refreshed.diff).not.toBe(first.diff);
		} finally {
			await checkout.dispose();
			await fs.rm(root, { recursive: true, force: true });
		}
	}, 60_000);

	it('非 git 目录可按无改动审查，外部 checkout 校验拒绝非仓库目录', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-m5-nongit-'));
		try {
			const diff = await collectWorkspaceDiff(root);
			expect(diff).toMatchObject({ failed: false, diff: '' });
			await expect(
				resolveExternalCheckout({ dir: root, sessionCwd: root }),
			).rejects.toThrow(/not a git repository|不是 git 仓库/);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	}, 30_000);
});

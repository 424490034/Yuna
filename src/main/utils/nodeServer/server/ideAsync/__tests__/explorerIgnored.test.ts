/**
 * @jest-environment node
 */
// explorerIgnored 用例：check-ignore 单批超时、并发合并、失败/超时不写缓存。
import { collectIgnoredNames, clearExplorerIgnoredCache } from '../explorerIgnored';
import { runGit, type GitRunResult } from '../gitRunCore';

jest.mock('../gitRunCore', () => ({
	runGit: jest.fn(),
}));

const runGitMock = runGit as jest.MockedFunction<typeof runGit>;

/** 构造 GitRunResult */
function mkRun(partial: Partial<GitRunResult>): GitRunResult {
	return {
		ok: true,
		stdout: '',
		stderr: '',
		exitCode: 0,
		command: 'git',
		args: [],
		durationMs: 1,
		...partial,
	};
}

describe('explorerIgnored collectIgnoredNames', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		clearExplorerIgnoredCache();
	});

	it('check-ignore 以静默 + 单批超时执行并解析命中名称', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'dist/\ncoverage/\n' }));
		const ignored = await collectIgnoredNames('D:/repo', ['dist', 'src'], 'D:/repo');
		expect(ignored.has('dist/')).toBe(true);
		expect(ignored.has('coverage/')).toBe(true);
		expect(runGitMock).toHaveBeenCalledWith(
			'D:/repo',
			['check-ignore', '--', 'dist', 'src'],
			{ rootKey: 'D:/repo', silent: true, timeoutMs: 1500 },
		);
	});

	it('同键并发查询合并为一次 runGit 调用，结果可命中缓存', async () => {
		const result = mkRun({ stdout: 'dist/\n' });
		runGitMock.mockResolvedValue(result);
		const [a, b] = await Promise.all([
			collectIgnoredNames('D:/repo', ['dist', 'src'], 'D:/repo'),
			collectIgnoredNames('D:/repo', ['dist', 'src'], 'D:/repo'),
		]);
		expect(runGitMock).toHaveBeenCalledTimes(1);
		expect(a).toBe(b);
		await collectIgnoredNames('D:/repo', ['dist', 'src'], 'D:/repo');
		expect(runGitMock).toHaveBeenCalledTimes(1);
	});

	it('命令被超时/中止（exitCode=null）时不写缓存，下次仍会重试', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ ok: false, exitCode: null, stderr: 'timeout' }));
		const first = await collectIgnoredNames('D:/repo', ['dist'], 'D:/repo');
		expect(first.size).toBe(0);
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'dist/\n' }));
		const second = await collectIgnoredNames('D:/repo', ['dist'], 'D:/repo');
		expect(second.has('dist/')).toBe(true);
		expect(runGitMock).toHaveBeenCalledTimes(2);
	});
});

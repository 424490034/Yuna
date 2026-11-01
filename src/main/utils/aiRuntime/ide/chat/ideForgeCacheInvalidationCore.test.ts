/**
 * ideForgeCacheInvalidationCore 测试：bash 命令解析 → 失效键识别 → 缓存失效调用。
 */
jest.mock('./ideForgeCacheCore', () => ({
	invalidateForgeCacheForNumber: jest.fn(),
	invalidateForgeCacheForRepo: jest.fn(),
	invalidateForgePullRequestsForRepo: jest.fn(),
}));

import * as path from 'node:path';

import {
	detectGhMutation,
	invalidateForgeCacheForBashCommand,
	invalidateForgeCacheForBashResult,
	parsePushSegment,
	resolvePushedRepo,
	tokenizeShellSegments,
} from './ideForgeCacheInvalidationCore';
import {
	invalidateForgeCacheForNumber,
	invalidateForgeCacheForRepo,
	invalidateForgePullRequestsForRepo,
} from './ideForgeCacheCore';

/** 类型收窄：mock 计数器 */
const mockedNumber = invalidateForgeCacheForNumber as unknown as jest.Mock;
const mockedRepo = invalidateForgeCacheForRepo as unknown as jest.Mock;
const mockedPush = invalidateForgePullRequestsForRepo as unknown as jest.Mock;

/** git 执行脚本（键 = 空格连接的参数串；值 = 预设 stdout） */
type GitScript = Record<string, string | undefined>;

/** 造一个记录调用的 git 替身 */
function makeGitStub(script: GitScript): {
	runGit: (args: readonly string[], cwd: string) => Promise<string | undefined>;
	calls: Array<{ args: string[]; cwd: string }>;
} {
	const calls: Array<{ args: string[]; cwd: string }> = [];
	return {
		calls,
		runGit: async (args, cwd) => {
			calls.push({ args: [...args], cwd });
			return script[args.join(' ')];
		},
	};
}

/** 每个用例前清空 mock 计数（根级作用于全部 describe） */
beforeEach(() => {
	mockedNumber.mockClear();
	mockedRepo.mockClear();
	mockedPush.mockClear();
});

describe('ideForgeCacheInvalidationCore', () => {
	it('tokenizeShellSegments：引号/管道/逻辑连接/重定向分段', () => {
		expect(tokenizeShellSegments('gh issue comment 7 -b "hello; gh pr merge 9"')).toEqual([
			['gh', 'issue', 'comment', '7', '-b', 'hello; gh pr merge 9'],
		]);
		expect(tokenizeShellSegments('ls && gh pr merge 3')).toEqual([['ls'], ['gh', 'pr', 'merge', '3']]);
		expect(tokenizeShellSegments('echo hi > /tmp/x; gh issue close 1')).toEqual([
			['echo', 'hi'],
			['/tmp/x'],
			['gh', 'issue', 'close', '1'],
		]);
	});

	it('detectGhMutation：编号命中（--repo 前后皆可）', () => {
		expect(detectGhMutation(['gh', 'issue', 'close', '12'])).toEqual({ number: 12 });
		expect(detectGhMutation(['gh', 'pr', 'merge', '5', '--repo', 'acme/app'])).toEqual({ number: 5, repo: 'acme/app' });
		expect(detectGhMutation(['gh', 'issue', 'comment', '9', '--repo=acme/app'])).toEqual({ number: 9, repo: 'acme/app' });
	});

	it('detectGhMutation：值占位 flag 的值不误认编号', () => {
		expect(detectGhMutation(['gh', 'pr', 'edit', '14', '--milestone', '3'])).toEqual({ number: 14 });
	});

	it('detectGhMutation：URL 位置参数带出仓库', () => {
		expect(
			detectGhMutation(['gh', 'pr', 'merge', 'https://github.com/acme/app/pull/21']),
		).toEqual({ number: 21, repo: 'github.com/acme/app' });
	});

	it('detectGhMutation：无编号写命令按仓库/全量退化；只读命令不命中', () => {
		expect(detectGhMutation(['gh', 'pr', 'merge', '--repo', 'acme/app'])).toEqual({ repo: 'acme/app' });
		expect(detectGhMutation(['gh', 'pr', 'merge'])).toEqual({});
		expect(detectGhMutation(['gh', 'pr', 'view', '1'])).toBeNull();
		expect(detectGhMutation(['gh', 'issue', 'list'])).toBeNull();
		expect(detectGhMutation(['git', 'status'])).toBeNull();
	});

	it('invalidateForgeCacheForBashCommand：命中按编号/仓库分派；无 gh 零副作用', () => {
		invalidateForgeCacheForBashCommand('gh issue close 12');
		expect(mockedNumber).toHaveBeenCalledWith(12);
		invalidateForgeCacheForBashCommand('gh pr merge --repo acme/app');
		expect(mockedRepo).toHaveBeenCalledWith('acme/app');
		mockedNumber.mockClear();
		mockedRepo.mockClear();
		invalidateForgeCacheForBashCommand('ls -la');
		expect(mockedNumber).not.toHaveBeenCalled();
		expect(mockedRepo).not.toHaveBeenCalled();
	});
});

describe('git push 目标解析', () => {
	it('parsePushSegment：非 push 返回 null，git push 提取远端与工作目录', () => {
		expect(parsePushSegment(['ls', '-la'], '/w')).toBeNull();
		expect(parsePushSegment(['git', 'status'], '/w')).toBeNull();
		expect(parsePushSegment(['git', 'push'], '/w')).toEqual({ cwd: '/w', dryRun: false });
		expect(parsePushSegment(['git.exe', 'push'], '/w')).toEqual({ cwd: '/w', dryRun: false });
		expect(parsePushSegment(['git', '--no-pager', 'push'], '/w')).toEqual({ cwd: '/w', dryRun: false });
		expect(parsePushSegment(['git', '-C', 'sub', 'push', 'upstream'], '/w')).toEqual({
			cwd: path.resolve('/w', 'sub'),
			dryRun: false,
			remote: 'upstream',
		});
		expect(parsePushSegment(['git', 'push', '--receive-pack', 'x', 'origin'], '/w')).toEqual({
			cwd: '/w',
			dryRun: false,
			remote: 'origin',
		});
		expect(parsePushSegment(['git', 'push', '--', 'upstream'], '/w')).toEqual({
			cwd: '/w',
			dryRun: false,
			remote: 'upstream',
		});
	});

	it('parsePushSegment：dry-run 与重定向词不产生推送目标', () => {
		expect(parsePushSegment(['git', 'push', '--dry-run'], '/w')).toEqual({ cwd: '/w', dryRun: true });
		expect(parsePushSegment(['git', 'push', '-n'], '/w')).toEqual({ cwd: '/w', dryRun: true });
		expect(parsePushSegment(['git', 'push', '2>/dev/null'], '/w')).toEqual({ cwd: '/w', dryRun: false });
	});

	it('resolvePushedRepo：位置参数远端 + pushurl 优先于 url', async () => {
		const stub = makeGitStub({
			'config --get remote.upstream.pushurl': 'git@github.com:acme/app.git',
		});
		const repo = await resolvePushedRepo(['git', 'push', 'upstream'], '/w', { runGit: stub.runGit });
		expect(repo).toBe('acme/app');
		expect(stub.calls[0]?.cwd).toBe('/w');
		expect(stub.calls.some((call) => call.args.join(' ') === 'config --get remote.upstream.pushurl')).toBe(true);
		expect(stub.calls.some((call) => call.args.join(' ') === 'config --get remote.upstream.url')).toBe(false);
	});

	it('resolvePushedRepo：未显式给远端时按 pushRemote → pushDefault → branch.remote 回退', async () => {
		const pushRemote = makeGitStub({
			'rev-parse --abbrev-ref HEAD': 'feat/x',
			'config --get branch.feat/x.pushRemote': 'upstream',
			'config --get remote.pushDefault': 'origin',
			'config --get remote.upstream.url': 'https://github.com/acme/app.git',
		});
		expect(await resolvePushedRepo(['git', 'push'], '/w', { runGit: pushRemote.runGit })).toBe('acme/app');
		expect(pushRemote.calls.some((call) => call.args.join(' ') === 'config --get remote.pushDefault')).toBe(false);

		const pushDefault = makeGitStub({
			'rev-parse --abbrev-ref HEAD': 'main',
			'config --get branch.main.pushRemote': undefined,
			'config --get remote.pushDefault': 'origin',
			'config --get remote.origin.url': 'https://github.com/acme/app.git',
		});
		expect(await resolvePushedRepo(['git', 'push'], '/w', { runGit: pushDefault.runGit })).toBe('acme/app');

		const branchRemote = makeGitStub({
			'rev-parse --abbrev-ref HEAD': 'main',
			'config --get branch.main.pushRemote': undefined,
			'config --get remote.pushDefault': undefined,
			'config --get branch.main.remote': 'upstream',
			'config --get remote.upstream.url': 'git@gitlab.example.com:group/proj.git',
		});
		expect(await resolvePushedRepo(['git', 'push'], '/w', { runGit: branchRemote.runGit })).toBe(
			'gitlab.example.com/group/proj',
		);
	});

	it('resolvePushedRepo：单 remote 回退 / 多 remote 走 origin / 不可解析返回 undefined', async () => {
		const single = makeGitStub({
			'rev-parse --abbrev-ref HEAD': 'main',
			'config --get branch.main.pushRemote': undefined,
			'config --get remote.pushDefault': undefined,
			'config --get branch.main.remote': undefined,
			'remote': 'upstream',
			'config --get remote.upstream.url': 'https://github.com/acme/app.git',
		});
		expect(await resolvePushedRepo(['git', 'push'], '/w', { runGit: single.runGit })).toBe('acme/app');

		const missing = makeGitStub({
			'rev-parse --abbrev-ref HEAD': 'main',
			'config --get branch.main.pushRemote': undefined,
			'config --get remote.pushDefault': undefined,
			'config --get branch.main.remote': undefined,
			'remote': 'one\ntwo',
		});
		expect(await resolvePushedRepo(['git', 'push'], '/w', { runGit: missing.runGit })).toBeUndefined();
	});

	it('resolvePushedRepo：dry-run 直接返回 undefined 且不查 git 配置', async () => {
		const stub = makeGitStub({});
		expect(await resolvePushedRepo(['git', 'push', '--dry-run'], '/w', { runGit: stub.runGit })).toBeUndefined();
		expect(stub.calls).toHaveLength(0);
	});
});

describe('invalidateForgeCacheForBashResult', () => {
	it('成功后的 git push：按目标仓库失效 PR 行', async () => {
		const git = makeGitStub({
			'rev-parse --abbrev-ref HEAD': 'main',
			'config --get branch.main.pushRemote': undefined,
			'config --get remote.pushDefault': undefined,
			'config --get branch.main.remote': undefined,
			'remote': 'origin',
			'config --get remote.origin.url': 'https://github.com/acme/app.git',
		});
		await invalidateForgeCacheForBashResult('git push', '/w', { exitCode: 0 }, { runGit: git.runGit });
		expect(mockedPush).toHaveBeenCalledWith('acme/app');
	});

	it('失败退出码 / 无 push / dry-run：零副作用', async () => {
		const git = makeGitStub({});
		await invalidateForgeCacheForBashResult('git push', '/w', { exitCode: 1 }, { runGit: git.runGit });
		await invalidateForgeCacheForBashResult('ls -la', '/w', { exitCode: 0 }, { runGit: git.runGit });
		await invalidateForgeCacheForBashResult('git push --dry-run', '/w', { exitCode: 0 }, { runGit: git.runGit });
		expect(mockedPush).not.toHaveBeenCalled();
		expect(git.calls).toHaveLength(0);
	});
});

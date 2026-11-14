/**
 * 标签与远端管理：参数拼装、输出解析、网络标记与名称校验的单元测试。
 */

import { runGit } from '../gitRunCore';
import type { GitRunResult } from '../gitRunCore';
import type { GitActionContext } from '../gitActionKit';
import {
	addRemote,
	createTag,
	deleteRemoteTag,
	deleteTag,
	fetchRemote,
	listRemotes,
	listTags,
	pruneRemotes,
	pushTags,
	removeRemote,
	setRemoteUrl,
} from '../gitOpsTagsRemotes';

jest.mock('../gitRunCore', () => ({
	runGit: jest.fn(),
	readableError: (stderr: string) => String(stderr ?? '').trim(),
}));

const runGitMock = runGit as jest.MockedFunction<typeof runGit>;

/** 构造完整 GitRunResult（缺省成功空输出） */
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

const ctx: GitActionContext = { cwd: 'D:/repo', topLevel: 'D:/repo', rootKey: 'main' };

describe('git:listTags', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('解析 for-each-ref 输出，容忍空行与缺失字段，并透传 rootKey', async () => {
		runGitMock.mockResolvedValueOnce(
			mkRun({
				stdout:
					'v1.0.0\x1fabc123\x1f2024-01-01T00:00:00+00:00\x1ffeat: one\n' +
					'\n' +
					'v2.0.0\x1fdef456\x1f2024-02-02T00:00:00+00:00\x1f\n',
			}),
		);

		const resp = await listTags(ctx, []);

		expect(resp.ok).toBe(true);
		expect(resp.tags).toEqual([
			{ name: 'v1.0.0', hash: 'abc123', date: '2024-01-01T00:00:00+00:00', subject: 'feat: one' },
			{ name: 'v2.0.0', hash: 'def456', date: '2024-02-02T00:00:00+00:00', subject: '' },
		]);
		expect(runGitMock.mock.calls[0]?.[1]).toEqual([
			'for-each-ref',
			'--format=%(refname:short)%1f%(objectname)%1f%(creatordate:iso-strict)%1f%(subject)',
			'refs/tags',
		]);
		expect(runGitMock.mock.calls[0]?.[2]).toEqual({ rootKey: 'main' });
	});

	it('读取失败返回统一失败响应', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: bad', exitCode: 128 }));

		const resp = await listTags(ctx, []);

		expect(resp.ok).toBe(false);
		expect(resp.error).toBe('git command failed');
	});
});

describe('git:createTag', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('带 message 使用附注标签参数', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		const resp = await createTag(ctx, [{ name: 'v1.0.0', message: 'release' }, 'main']);

		expect(resp.ok).toBe(true);
		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['tag', '-a', 'v1.0.0', '-m', 'release']);
	});

	it('无 message 使用轻量标签并附带起点 ref', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await createTag(ctx, [{ name: 'v1.0.0', ref: 'HEAD~1' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['tag', 'v1.0.0', 'HEAD~1']);
	});

	it('带 message 与起点 ref 时参数顺序正确', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await createTag(ctx, [{ name: 'v1.0.0', message: 'm', ref: 'HEAD' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['tag', '-a', 'v1.0.0', '-m', 'm', 'HEAD']);
	});
});

describe('git:deleteTag', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('删除本地标签使用 tag -d', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await deleteTag(ctx, [{ name: 'v1.0.0' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['tag', '-d', 'v1.0.0']);
	});
});

describe('git:pushTags', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('无远端时 push --tags 并标记网络命令', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await pushTags(ctx, [{}, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['push', '--tags']);
		expect(runGitMock.mock.calls[0]?.[2]).toEqual({ network: true, rootKey: 'main' });
	});

	it('指定远端时参数位于 --tags 之前', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await pushTags(ctx, [{ remote: 'origin' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['push', 'origin', '--tags']);
	});
});

describe('git:deleteRemoteTag', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('以 refs/tags 全路径删除远端标签并标记网络命令', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await deleteRemoteTag(ctx, [{ remote: 'origin', name: 'v1.0.0' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['push', 'origin', '--delete', 'refs/tags/v1.0.0']);
		expect(runGitMock.mock.calls[0]?.[2]).toEqual({ network: true, rootKey: 'main' });
	});
});

describe('git:listRemotes', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('解析 remote -v 并按名称合并 fetch/push 地址', async () => {
		runGitMock.mockResolvedValueOnce(
			mkRun({
				stdout:
					'origin\tgit@example.com:a.git (fetch)\n' +
					'origin\tgit@example.com:a.git (push)\n' +
					'upstream\thttps://example.com/b.git (fetch)\n' +
					'无法识别的行\n',
			}),
		);

		const resp = await listRemotes(ctx, []);

		expect(resp.ok).toBe(true);
		expect(resp.remotes).toEqual([
			{ name: 'origin', fetchUrl: 'git@example.com:a.git', pushUrl: 'git@example.com:a.git' },
			{ name: 'upstream', fetchUrl: 'https://example.com/b.git', pushUrl: '' },
		]);
		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['remote', '-v']);
		expect(runGitMock.mock.calls[0]?.[2]).toEqual({ rootKey: 'main' });
	});
});

describe('git:addRemote / removeRemote / setRemoteUrl', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('addRemote 拼装 remote add', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await addRemote(ctx, [{ name: 'origin', url: 'git@example.com:a.git' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['remote', 'add', 'origin', 'git@example.com:a.git']);
	});

	it('removeRemote 拼装 remote remove', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await removeRemote(ctx, [{ name: 'origin' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['remote', 'remove', 'origin']);
	});

	it('setRemoteUrl 拼装 remote set-url', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await setRemoteUrl(ctx, [{ name: 'origin', url: 'https://example.com/a.git' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['remote', 'set-url', 'origin', 'https://example.com/a.git']);
	});
});

describe('git:fetchRemote', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('缺省使用 --all 并标记网络命令', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await fetchRemote(ctx, [{}, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['fetch', '--all']);
		expect(runGitMock.mock.calls[0]?.[2]).toEqual({ network: true, rootKey: 'main', silent: false });
	});

	it('指定远端并追加 --prune/--tags', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await fetchRemote(ctx, [{ remote: 'origin', prune: true, tags: true }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['fetch', 'origin', '--prune', '--tags']);
	});

	it('silent 透传到命令选项', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await fetchRemote(ctx, [{ silent: true }, 'main']);

		expect(runGitMock.mock.calls[0]?.[2]).toEqual({ network: true, rootKey: 'main', silent: true });
	});
});

describe('git:pruneRemotes', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('缺省清理全部远端并标记网络命令', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await pruneRemotes(ctx, [{}, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['remote', 'prune', '--all']);
		expect(runGitMock.mock.calls[0]?.[2]).toEqual({ network: true, rootKey: 'main' });
	});

	it('指定远端时只清理该远端', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await pruneRemotes(ctx, [{ remote: 'origin' }, 'main']);

		expect(runGitMock.mock.calls[0]?.[1]).toEqual(['remote', 'prune', 'origin']);
	});
});

describe('名称校验先于命令执行', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('createTag 拒绝以 - 开头的名称', async () => {
		await expect(createTag(ctx, [{ name: '-bad' }, 'main'])).rejects.toThrow();
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('deleteRemoteTag 拒绝含 .. 的标签名', async () => {
		await expect(deleteRemoteTag(ctx, [{ remote: 'origin', name: 'a..b' }, 'main'])).rejects.toThrow();
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('addRemote 拒绝含空格的远端名', async () => {
		await expect(addRemote(ctx, [{ name: 'bad name', url: 'u' }, 'main'])).rejects.toThrow();
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('setRemoteUrl 拒绝以 - 开头的地址', async () => {
		await expect(setRemoteUrl(ctx, [{ name: 'origin', url: '-oops' }, 'main'])).rejects.toThrow();
		expect(runGitMock).not.toHaveBeenCalled();
	});
});

/**
 * ideForgeCacheInvalidationCore 测试：bash 命令解析 → 失效键识别 → 缓存失效调用。
 */
jest.mock('./ideForgeCacheCore', () => ({
	invalidateForgeCacheForNumber: jest.fn(),
	invalidateForgeCacheForRepo: jest.fn(),
}));

import {
	detectGhMutation,
	invalidateForgeCacheForBashCommand,
	tokenizeShellSegments,
} from './ideForgeCacheInvalidationCore';
import { invalidateForgeCacheForNumber, invalidateForgeCacheForRepo } from './ideForgeCacheCore';

/** 类型收窄：mock 计数器 */
const mockedNumber = invalidateForgeCacheForNumber as unknown as jest.Mock;
const mockedRepo = invalidateForgeCacheForRepo as unknown as jest.Mock;

describe('ideForgeCacheInvalidationCore', () => {
	beforeEach(() => {
		mockedNumber.mockClear();
		mockedRepo.mockClear();
	});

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

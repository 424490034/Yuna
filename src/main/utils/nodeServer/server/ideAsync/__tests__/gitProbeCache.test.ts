// info git 探测缓存测试：TTL 命中/过期、写命令失效（含子目录工作区）

import path from 'node:path';

import {
	clearGitProbeCache,
	invalidateGitProbeCache,
	readGitProbeCache,
	writeGitProbeCache,
	GIT_PROBE_CACHE_TTL_MS,
} from '../gitProbeCache';

describe('gitProbeCache', () => {
	beforeEach(() => {
		clearGitProbeCache();
	});

	it('TTL 内命中、过期后失效', () => {
		writeGitProbeCache('/repo', { topLevel: '/repo' }, 1_000);

		expect(readGitProbeCache('/repo', 1_000 + GIT_PROBE_CACHE_TTL_MS - 1)).toEqual({
			topLevel: '/repo',
		});
		expect(readGitProbeCache('/repo', 1_000 + GIT_PROBE_CACHE_TTL_MS)).toBeNull();
	});

	it('失效目标根同时清除其子目录工作区缓存', () => {
		const nested = path.join('/repo', 'packages', 'app');
		writeGitProbeCache('/repo', { topLevel: '/repo' });
		writeGitProbeCache(nested, { topLevel: '/repo' });

		invalidateGitProbeCache('/repo');

		expect(readGitProbeCache('/repo')).toBeNull();
		expect(readGitProbeCache(nested)).toBeNull();
	});

	it('失效不影响其它仓库缓存', () => {
		writeGitProbeCache('/repo-a', { topLevel: '/repo-a' });
		writeGitProbeCache('/repo-b', { topLevel: '/repo-b' });

		invalidateGitProbeCache('/repo-a');

		expect(readGitProbeCache('/repo-a')).toBeNull();
		expect(readGitProbeCache('/repo-b')).toEqual({ topLevel: '/repo-b' });
	});
});

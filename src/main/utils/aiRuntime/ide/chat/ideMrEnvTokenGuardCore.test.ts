/**
 * ideMrEnvTokenGuardCore 测试：环境令牌在场时的 GitLab host 受信判定。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	assertGitlabHostTrustedForEnvToken,
	readGlabConfigHostsFromYaml,
	setMrEnvTokenGuardDepsForTests,
} from './ideMrEnvTokenGuardCore';
import { resolveGlabConfigPath } from './ideForgeCacheCore';

/** 恒空配置读取（区分「读不到」与「读到空」） */
const noConfigHosts = (): string[] => [];

/** 恒无 origin 解析 */
const noOrigin = async (): Promise<string | undefined> => undefined;

describe('mr:// GitLab host 受信守卫', () => {
	afterEach(() => {
		setMrEnvTokenGuardDepsForTests();
	});

	it('无环境令牌：任意 host 直接放行', async () => {
		await expect(
			assertGitlabHostTrustedForEnvToken('evil.example.com', '/tmp', {
				deps: { env: {}, readGlabConfigHosts: noConfigHosts, resolveOriginHost: noOrigin },
			}),
		).resolves.toBeUndefined();
	});

	it('环境令牌 + 恶意 host：拒绝执行并给出修复指引', async () => {
		await expect(
			assertGitlabHostTrustedForEnvToken('evil.example.com', '/tmp', {
				deps: { env: { GITLAB_TOKEN: 'tok' }, readGlabConfigHosts: noConfigHosts, resolveOriginHost: noOrigin },
			}),
		).rejects.toThrow(/Refusing to send GitLab token environment variables to evil\.example\.com/);
		try {
			await assertGitlabHostTrustedForEnvToken('evil.example.com', '/tmp', {
				deps: { env: { GITLAB_TOKEN: 'tok' }, readGlabConfigHosts: noConfigHosts, resolveOriginHost: noOrigin },
			});
			throw new Error('应当拒绝');
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			expect(message).toContain('glab auth login --hostname evil.example.com');
			expect(message).toContain('GITLAB_HOST');
		}
	});

	it('gitlab.com 与 GITLAB_HOST（含 scheme / 端口形态）受信', async () => {
		const deps = { env: { GITLAB_TOKEN: 'tok' }, readGlabConfigHosts: noConfigHosts, resolveOriginHost: noOrigin };
		await expect(assertGitlabHostTrustedForEnvToken('gitlab.com', '/tmp', { deps })).resolves.toBeUndefined();
		await expect(
			assertGitlabHostTrustedForEnvToken('gitlab.corp.example', '/tmp', {
				deps: { ...deps, env: { GITLAB_TOKEN: 'tok', GITLAB_HOST: 'https://gitlab.corp.example' } },
			}),
		).resolves.toBeUndefined();
		await expect(
			assertGitlabHostTrustedForEnvToken('gitlab.corp.example:8443', '/tmp', {
				deps: { ...deps, env: { GITLAB_TOKEN: 'tok', GITLAB_HOST: 'gitlab.corp.example:8443' } },
			}),
		).resolves.toBeUndefined();
	});

	it('glab 配置 hosts 命中放行；origin host 命中放行', async () => {
		await expect(
			assertGitlabHostTrustedForEnvToken('gitlab.internal.example', '/tmp', {
				deps: {
					env: { GITLAB_TOKEN: 'tok' },
					readGlabConfigHosts: () => ['gitlab.internal.example'],
					resolveOriginHost: noOrigin,
				},
			}),
		).resolves.toBeUndefined();
		await expect(
			assertGitlabHostTrustedForEnvToken('gitlab.origin.example', '/tmp', {
				deps: { env: { GITLAB_TOKEN: 'tok' }, readGlabConfigHosts: noConfigHosts, resolveOriginHost: async () => 'gitlab.origin.example/g/p' },
			}),
		).resolves.toBeUndefined();
	});

	it('resolveGlabConfigPath：GLAB_CONFIG_DIR 优先于默认候选', () => {
		expect(resolveGlabConfigPath({ GLAB_CONFIG_DIR: 'C:/tmp/glab' })).toBe(path.join('C:/tmp/glab', 'config.yml'));
		expect(resolveGlabConfigPath({})).toContain(path.join('glab-cli', 'config.yml'));
	});

	it('readGlabConfigHostsFromYaml：只取 hosts 键名，不带出令牌值', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glab-config-'));
		const configPath = path.join(dir, 'config.yml');
		fs.writeFileSync(configPath, 'hosts:\n  gitlab.corp.example:\n    token: SECRET-VALUE\n', 'utf8');
		try {
			const hosts = readGlabConfigHostsFromYaml(configPath);
			expect(hosts).toEqual(['gitlab.corp.example']);
			expect(hosts.join()).not.toContain('SECRET-VALUE');
			expect(readGlabConfigHostsFromYaml(path.join(dir, 'missing.yml'))).toEqual([]);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

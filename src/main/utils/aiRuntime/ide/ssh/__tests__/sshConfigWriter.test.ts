/**
 * @jest-environment node
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadSshConfig } from '../sshConfigLoaderCore';
import { resolveSshHostConfig } from '../sshConfigCore';
import { removeSshConfigHostFile, upsertSshConfigHostFile } from '../sshConfigWriter';

/** 创建临时 home 目录 */
async function makeHome(): Promise<string> {
	return fs.mkdtemp(path.join(os.tmpdir(), 'ssh-config-writer-'));
}

describe('sshConfigWriter 文件链路', () => {
	let home = '';
	let configPath = '';

	beforeEach(async () => {
		home = await makeHome();
		configPath = path.join(home, '.ssh', 'config');
	});

	afterEach(async () => {
		await fs.rm(home, { recursive: true, force: true });
	});

	it('写入后按同一解析链读到生效指令，且保留未知指令', async () => {
		await fs.mkdir(path.dirname(configPath), { recursive: true });
		await fs.writeFile(
			configPath,
			['Host deploy', '  HostName old.example', '  ForwardAgent yes', ''].join('\n'),
			'utf8'
		);
		const result = await upsertSshConfigHostFile({
			configPath,
			host: 'deploy',
			patch: { hostName: 'new.example', user: 'root', port: 2200, identityFiles: ['~/.ssh/deploy'] },
		});
		expect(result.ok).toBe(true);
		expect(result.changed).toBe(true);
		const effective = resolveSshHostConfig(loadSshConfig({ home, includeSystem: false }), 'deploy');
		expect(effective.hostName).toBe('new.example');
		expect(effective.user).toBe('root');
		expect(effective.port).toBe(2200);
		expect(effective.identityFile).toEqual(['~/.ssh/deploy']);
		const text = await fs.readFile(configPath, 'utf8');
		expect(text).toContain('ForwardAgent yes');
	});

	it('删除 Host 后解析链不再命中该别名', async () => {
		await upsertSshConfigHostFile({
			configPath,
			host: 'gone',
			patch: { hostName: 'gone.example' },
		});
		await removeSshConfigHostFile({ configPath, host: 'gone' });
		const effective = resolveSshHostConfig(loadSshConfig({ home, includeSystem: false }), 'gone');
		expect(effective.hostName).toBeUndefined();
	});

	it('非法 Host 名返回错误且不改动文件', async () => {
		const result = await upsertSshConfigHostFile({
			configPath,
			host: 'bad name',
			patch: { hostName: 'x' },
		});
		expect(result.ok).toBe(false);
		await expect(fs.readFile(configPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
	});
});

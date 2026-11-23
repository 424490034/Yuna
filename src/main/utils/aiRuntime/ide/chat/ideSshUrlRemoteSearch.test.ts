/**
 * ssh:// 远端搜索与枚举测试：单条远端命令、结果映射与 exec 不可用回退。
 */
import { writeFile } from 'node:fs/promises';

import { IdeSshUrlHandler } from './ideSshUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';

jest.mock('../terminal/terminalProfileStore', () => ({
  listTerminalToolProfiles: jest.fn(),
  resolveSftpProfileSnapshot: jest.fn(),
}));
jest.mock('../terminal/terminalSftpService', () => ({
  openTerminalSftpConnection: jest.fn(),
  closeTerminalSftpConnection: jest.fn(async () => true),
  statTerminalSftpPath: jest.fn(),
  listTerminalSftpDirectory: jest.fn(),
  downloadTerminalSftpFile: jest.fn(),
  uploadTerminalSftpFile: jest.fn(),
  renameTerminalSftpPath: jest.fn(),
  chmodTerminalSftpPath: jest.fn(),
  deleteTerminalSftpPath: jest.fn(),
}));
jest.mock('../ssh/sshRemoteExecService', () => ({
  runSshRemoteCommand: jest.fn(),
}));

import { resolveSftpProfileSnapshot } from '../terminal/terminalProfileStore';
import {
	downloadTerminalSftpFile,
	openTerminalSftpConnection,
	statTerminalSftpPath,
} from '../terminal/terminalSftpService';
import { runSshRemoteCommand } from '../ssh/sshRemoteExecService';
import { resetSshUrlConnectionManagerForTests } from './ideSshUrlConnectionCore';

const mockedSnapshot = resolveSftpProfileSnapshot as jest.Mock;
const mockedOpen = openTerminalSftpConnection as jest.Mock;
const mockedStat = statTerminalSftpPath as jest.Mock;
const mockedDownload = downloadTerminalSftpFile as jest.Mock;
const mockedExec = runSshRemoteCommand as jest.Mock;

describe('ssh:// 远端搜索与枚举', () => {
	const handler = new IdeSshUrlHandler();

	beforeEach(async () => {
		jest.clearAllMocks();
		await resetSshUrlConnectionManagerForTests();
		mockedSnapshot.mockResolvedValue({
			id: 'p1',
			name: 'prod',
			kind: 'ssh',
			sshHost: '10.0.0.1',
			sshPort: 22,
			sshUser: 'deploy',
		});
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c1', initialPath: '/home/deploy' });
	});

	afterEach(async () => {
		await resetSshUrlConnectionManagerForTests();
	});

	it('grep：单条远端命令结果按文件分组为 URL + 命中行', async () => {
		mockedExec.mockResolvedValue({
			stdout: '/srv/app/a.ts:3:needle\n/srv/app/a.ts:9:needle two\n/srv/app/b.ts:1:needle\n',
			stderr: '',
			code: 0,
			truncated: false,
		});
		const result = await handler.searchRemote(
			parseInternalUrl('ssh://prod/srv/app'),
			{ kind: 'grep', pattern: 'needle' },
		);
		expect(result).not.toBeNull();
		expect(result?.hits).toEqual([
			{ url: 'ssh://prod/srv/app/a.ts', content: '3:needle\n9:needle two' },
			{ url: 'ssh://prod/srv/app/b.ts', content: '1:needle' },
		]);
		const command = mockedExec.mock.calls[0]?.[0]?.command as string;
		expect(command).toContain('command -v rg');
		expect(mockedExec.mock.calls[0]?.[0]?.target?.sshHost).toBe('10.0.0.1');
	});

	it('glob：单条 find 列出文件并映射 URL（内容留空由调用方匹配）', async () => {
		mockedExec.mockResolvedValue({
			stdout: '/srv/app/a.ts\n/srv/app/sub/b.md\n',
			stderr: '',
			code: 0,
			truncated: true,
		});
		const result = await handler.searchRemote(
			parseInternalUrl('ssh://prod/srv/app'),
			{ kind: 'glob', pattern: '**/*.ts' },
		);
		expect(result).toEqual({
			hits: [
				{ url: 'ssh://prod/srv/app/a.ts', content: '' },
				{ url: 'ssh://prod/srv/app/sub/b.md', content: '' },
			],
			scanned: 2,
			truncated: true,
		});
	});

	it('enumerate：单次 find 枚举叶子（不逐目录 SFTP 往返）', async () => {
		mockedExec.mockResolvedValue({
			stdout: '/srv/app/a.ts\n/srv/app/b.ts\n',
			stderr: '',
			code: 0,
			truncated: false,
		});
		const leaves = await handler.enumerate(parseInternalUrl('ssh://prod/srv/app'));
		expect(leaves).toEqual([
			{ url: 'ssh://prod/srv/app/a.ts', content: '' },
			{ url: 'ssh://prod/srv/app/b.ts', content: '' },
		]);
		expect(mockedExec).toHaveBeenCalledTimes(1);
	});

	it('enumerate 单文件：find 命中自身时经 SFTP 取内容（内容检索可用）', async () => {
		mockedExec.mockResolvedValue({
			stdout: '/srv/app/a.ts\n',
			stderr: '',
			code: 0,
			truncated: false,
		});
		mockedStat.mockResolvedValue({ type: '-', size: 3, modifyTime: 1 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, 'abc', 'utf8');
		});
		const leaves = await handler.enumerate(parseInternalUrl('ssh://prod/srv/app/a.ts'));
		expect(leaves).toEqual([{ url: 'ssh://prod/srv/app/a.ts', content: 'abc' }]);
	});

	it('exec 不可用：单文件回退 SFTP 读取并返回内容', async () => {
		mockedExec.mockRejectedValue(new Error('BatchMode auth failed'));
		mockedStat.mockResolvedValue({ type: '-', size: 3, modifyTime: 1 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, 'abc', 'utf8');
		});
		const leaves = await handler.enumerate(parseInternalUrl('ssh://prod/srv/app/a.ts'));
		expect(leaves).toEqual([{ url: 'ssh://prod/srv/app/a.ts', content: 'abc' }]);
	});

	it('exec 不可用：目录枚举如实报错并指引用非交互认证或单文件', async () => {
		mockedExec.mockRejectedValue(new Error('BatchMode auth failed'));
		mockedStat.mockResolvedValue({ type: 'd', size: 0 });
		await expect(handler.enumerate(parseInternalUrl('ssh://prod/srv/app'))).rejects.toThrow(
			/non-interactive SSH/,
		);
	});
});

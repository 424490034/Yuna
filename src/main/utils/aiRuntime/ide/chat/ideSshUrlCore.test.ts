import { IdeSshUrlHandler } from './ideSshUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { writeFile } from 'node:fs/promises';

// info mock Profile 体系与 SFTP 服务（单测覆盖解析/分支；真实远端连接不在单测）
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
}));

import { listTerminalToolProfiles, resolveSftpProfileSnapshot } from '../terminal/terminalProfileStore';
import {
	closeTerminalSftpConnection,
	downloadTerminalSftpFile,
	listTerminalSftpDirectory,
	openTerminalSftpConnection,
	statTerminalSftpPath,
} from '../terminal/terminalSftpService';

const mockedProfiles = listTerminalToolProfiles as jest.Mock;
const mockedSnapshot = resolveSftpProfileSnapshot as jest.Mock;
const mockedOpen = openTerminalSftpConnection as jest.Mock;
const mockedStat = statTerminalSftpPath as jest.Mock;
const mockedList = listTerminalSftpDirectory as jest.Mock;
const mockedDownload = downloadTerminalSftpFile as jest.Mock;
const mockedClose = closeTerminalSftpConnection as jest.Mock;

describe('ssh:// handler', () => {
	const handler = new IdeSshUrlHandler();

	beforeEach(() => {
		jest.clearAllMocks();
		mockedProfiles.mockResolvedValue([{ id: 'p1', name: 'prod', kind: 'ssh', target: 'deploy@10.0.0.1' }]);
		mockedSnapshot.mockResolvedValue({ id: 'p1', name: 'prod', kind: 'ssh', sshHost: '10.0.0.1', sshPort: 22, sshUser: 'deploy' });
		mockedClose.mockResolvedValue(true);
	});

	it('spec：remote backing + exec 读档 + 端口 authority + 可写', () => {
		expect(handler.scheme).toBe('ssh');
		expect(handler.spec.backing).toBe('remote');
		expect(handler.spec.readTier).toBe('exec');
		expect(handler.spec.portAuthority).toBe(true);
		expect(handler.spec.immutable).toBe(false);
		expect(handler.spec.write?.via).toBe('handler');
	});

	it('目录：给列表（目录优先标记）并释放连接', async () => {
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c1', initialPath: '/' });
		mockedStat.mockResolvedValue({ type: 'd', size: 0 });
		mockedList.mockResolvedValue([
			{ name: 'logs', type: 'd', size: 0 },
			{ name: 'app.log', type: '-', size: 12 },
		]);
		const resource = await handler.resolve(parseInternalUrl('ssh://prod/var/app'));
		expect(resource.isDirectory).toBe(true);
		expect(resource.content.split('\n')).toEqual(['logs/', 'app.log']);
		expect(mockedClose).toHaveBeenCalledWith('c1');
	});

	it('文件：经临时文件读取后清理连接与临时文件', async () => {
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c2', initialPath: '/' });
		mockedStat.mockResolvedValue({ type: '-', size: 5 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, 'hello', 'utf8');
		});
		const resource = await handler.resolve(parseInternalUrl('ssh://prod/etc/motd'));
		expect(resource.content).toBe('hello');
		expect(mockedClose).toHaveBeenCalledWith('c2');
	});

	it('未知 profile 报错列可用；缺 profile 报错', async () => {
		mockedSnapshot.mockResolvedValue(null);
		await expect(handler.resolve(parseInternalUrl('ssh://nope/x'))).rejects.toThrow(/Unknown SSH profile/);
		await expect(handler.resolve(parseInternalUrl('ssh:///x'))).rejects.toThrow(/requires a host before the path/);
	});

	it('认证需求/连接失败诚实报错；超限指引用下载', async () => {
		mockedOpen.mockResolvedValue({ ok: false, error: 'auth', authRequired: { kind: 'password', prompt: 'pw' } });
		await expect(handler.resolve(parseInternalUrl('ssh://prod/x'))).rejects.toThrow(/需要密码交互认证/);
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c3', initialPath: '/' });
		mockedStat.mockResolvedValue({ type: '-', size: 2 * 1024 * 1024 });
		await expect(handler.resolve(parseInternalUrl('ssh://prod/big'))).rejects.toThrow(/exceeds/);
	});

	it('complete 仅返回 ssh profile', async () => {
		mockedProfiles.mockResolvedValue([
			{ id: 'p1', name: 'prod', kind: 'ssh', target: 'deploy@10.0.0.1' },
			{ id: 'p2', name: 'local', kind: 'local', target: '.' },
		]);
		const items = await handler.complete();
		expect(items.map((entry) => entry.value)).toEqual(['prod']);
	});
});
import { IdeSshUrlHandler, resetRemoteWriteBaselinesForTests } from './ideSshUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { readFile, writeFile } from 'node:fs/promises';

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
	uploadTerminalSftpFile: jest.fn(),
	renameTerminalSftpPath: jest.fn(),
	chmodTerminalSftpPath: jest.fn(),
	deleteTerminalSftpPath: jest.fn(),
}));

import { listTerminalToolProfiles, resolveSftpProfileSnapshot } from '../terminal/terminalProfileStore';
import {
	closeTerminalSftpConnection,
	downloadTerminalSftpFile,
	listTerminalSftpDirectory,
	openTerminalSftpConnection,
	statTerminalSftpPath,
	uploadTerminalSftpFile,
} from '../terminal/terminalSftpService';
import { resetSshUrlConnectionManagerForTests } from './ideSshUrlConnectionCore';

const mockedProfiles = listTerminalToolProfiles as jest.Mock;
const mockedSnapshot = resolveSftpProfileSnapshot as jest.Mock;
const mockedOpen = openTerminalSftpConnection as jest.Mock;
const mockedStat = statTerminalSftpPath as jest.Mock;
const mockedList = listTerminalSftpDirectory as jest.Mock;
const mockedDownload = downloadTerminalSftpFile as jest.Mock;
const mockedUpload = uploadTerminalSftpFile as jest.Mock;
const mockedClose = closeTerminalSftpConnection as jest.Mock;

describe('ssh:// handler', () => {
	const handler = new IdeSshUrlHandler();

	beforeEach(async () => {
		jest.clearAllMocks();
		// info 每例复位连接管理器与写前基准：状态不跨例泄漏
		await resetSshUrlConnectionManagerForTests();
		resetRemoteWriteBaselinesForTests();
		mockedProfiles.mockResolvedValue([{ id: 'p1', name: 'prod', kind: 'ssh', target: 'deploy@10.0.0.1' }]);
		mockedSnapshot.mockResolvedValue({ id: 'p1', name: 'prod', kind: 'ssh', sshHost: '10.0.0.1', sshPort: 22, sshUser: 'deploy' });
		mockedClose.mockResolvedValue(true);
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c1', initialPath: '/home/deploy' });
	});

	afterEach(async () => {
		await resetSshUrlConnectionManagerForTests();
	});

	it('spec：remote backing + exec 读档 + 端口 authority + 可写', () => {
		expect(handler.scheme).toBe('ssh');
		expect(handler.spec.backing).toBe('remote');
		expect(handler.spec.readTier).toBe('exec');
		expect(handler.spec.portAuthority).toBe(true);
		expect(handler.spec.immutable).toBe(false);
		expect(handler.spec.write?.via).toBe('handler');
	});

	it('目录：给列表（目录优先标记）且连接复用不即关', async () => {
		mockedStat.mockResolvedValue({ type: 'd', size: 0 });
		mockedList.mockResolvedValue([
			{ name: 'logs', type: 'd', size: 0 },
			{ name: 'app.log', type: '-', size: 12 },
		]);
		const resource = await handler.resolve(parseInternalUrl('ssh://prod/var/app'));
		expect(resource.isDirectory).toBe(true);
		expect(resource.content.split('\n')).toEqual(['logs/', 'app.log']);
		// info 连接复用：操作完成后不由调用方关闭（空闲超时/退出时统一回收）
		expect(mockedClose).not.toHaveBeenCalled();
	});

	it('同 Profile 连续操作复用同一条连接（只建连一次）', async () => {
		mockedStat.mockResolvedValue({ type: 'd', size: 0 });
		mockedList.mockResolvedValue([]);
		await handler.resolve(parseInternalUrl('ssh://prod/var'));
		await handler.resolve(parseInternalUrl('ssh://prod/etc'));
		expect(mockedOpen).toHaveBeenCalledTimes(1);
		expect(mockedClose).not.toHaveBeenCalled();
	});

	it('文件：经临时文件读取后清理临时文件（连接保留复用）', async () => {
		mockedStat.mockResolvedValue({ type: '-', size: 5 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, 'hello', 'utf8');
		});
		const resource = await handler.resolve(parseInternalUrl('ssh://prod/etc/motd'));
		expect(resource.content).toBe('hello');
		// info 下载用的临时文件读后即删
		const [, , localPath] = mockedDownload.mock.calls[0] as [string, string, string];
		await expect(readFile(localPath, 'utf8')).rejects.toThrow();
		expect(mockedClose).not.toHaveBeenCalled();
	});

	it('未知 profile 报错列可用；缺 profile 报错', async () => {
		mockedSnapshot.mockResolvedValue(null);
		await expect(handler.resolve(parseInternalUrl('ssh://nope/x'))).rejects.toThrow(/Unknown SSH profile/);
		await expect(handler.resolve(parseInternalUrl('ssh:///x'))).rejects.toThrow(/requires a host before the path/);
	});

	it('认证需求/连接失败诚实报错；超限指引用下载', async () => {
		mockedOpen.mockResolvedValue({ ok: false, error: 'auth', authRequired: { kind: 'password', prompt: 'pw' } });
		await expect(handler.resolve(parseInternalUrl('ssh://prod/x'))).rejects.toThrow(/需要密码交互认证/);
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c3', initialPath: '/home/deploy' });
		mockedStat.mockResolvedValue({ type: '-', size: 2 * 1024 * 1024 });
		await expect(handler.resolve(parseInternalUrl('ssh://prod/big'))).rejects.toThrow(/exceeds/);
	});

	it('/~/ 与 /~ 展开远端 HOME；/~user 具名用户拒绝', async () => {
		mockedStat.mockResolvedValue({ type: '-', size: 3 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, 'abc', 'utf8');
		});
		await handler.resolve(parseInternalUrl('ssh://prod/~/notes/todo.md'));
		expect(mockedStat.mock.calls[0]?.[1]).toBe('/home/deploy/notes/todo.md');

		await handler.resolve(parseInternalUrl('ssh://prod/~'));
		expect(mockedStat.mock.calls[1]?.[1]).toBe('/home/deploy');

		await expect(handler.resolve(parseInternalUrl('ssh://prod/~alice/x'))).rejects.toThrow(/named-user/);
		// info HOME 解析按 Profile 缓存：两次展开只建连一次
		expect(mockedOpen).toHaveBeenCalledTimes(1);
	});

	it('/~/ 上跳越出远端 HOME 时拒绝，不允许借 HOME 展开逃逸', async () => {
		await expect(handler.resolve(parseInternalUrl('ssh://prod/~/../../etc/passwd'))).rejects.toThrow(
			/remote HOME|escapes/i
		);
	});

	it('readDirectory 返回结构化子条目（类型映射）', async () => {
		mockedList.mockResolvedValue([
			{ name: 'src', type: 'd', size: 0 },
			{ name: 'a.ts', type: '-', size: 1 },
			{ name: 'link', type: 'l', size: 0 },
			{ name: 'sock', type: 's', size: 0 },
		]);
		const entries = await handler.readDirectory(parseInternalUrl('ssh://prod/var/app'));
		expect(entries).toEqual([
			{ name: 'src', fileType: 'dir' },
			{ name: 'a.ts', fileType: 'file' },
			{ name: 'link', fileType: 'symlink' },
			{ name: 'sock', fileType: 'socket' },
		]);
	});

	it('write 冲突：读后远端 mtime/size 变化即拒绝覆盖（不发起上传）', async () => {
		mockedStat.mockResolvedValue({ type: '-', size: 3, modifyTime: 100 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, 'abc', 'utf8');
		});
		await handler.resolve(parseInternalUrl('ssh://prod/etc/motd'));
		// info 读后被外部改写：size/mtime 均变化
		mockedStat.mockResolvedValue({ type: '-', size: 5, modifyTime: 200 });
		await expect(handler.write(parseInternalUrl('ssh://prod/etc/motd'), 'new', {})).rejects.toThrow(
			/CONFLICT/,
		);
		expect(mockedUpload).not.toHaveBeenCalled();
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

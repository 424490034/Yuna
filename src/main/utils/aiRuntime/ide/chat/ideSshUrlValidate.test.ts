import { IdeSshUrlHandler } from './ideSshUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { readFile, writeFile } from 'node:fs/promises';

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

const mockedProfiles = listTerminalToolProfiles as jest.Mock;
const mockedSnapshot = resolveSftpProfileSnapshot as jest.Mock;
const mockedOpen = openTerminalSftpConnection as jest.Mock;
const mockedStat = statTerminalSftpPath as jest.Mock;
const mockedDownload = downloadTerminalSftpFile as jest.Mock;
const mockedList = listTerminalSftpDirectory as jest.Mock;
const mockedUpload = uploadTerminalSftpFile as jest.Mock;
const mockedClose = closeTerminalSftpConnection as jest.Mock;

describe('ssh:// 校验与写（1:1 对齐上游）', () => {
	const handler = new IdeSshUrlHandler();

	beforeEach(() => {
		jest.clearAllMocks();
		mockedProfiles.mockResolvedValue([{ id: 'p1', name: 'prod', kind: 'ssh', target: 'deploy@10.0.0.1' }]);
		mockedSnapshot.mockResolvedValue({ id: 'p1', name: 'prod', kind: 'ssh', sshHost: '10.0.0.1', sshPort: 22, sshUser: 'deploy' });
		mockedClose.mockResolvedValue(true);
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c1', initialPath: '/' });
	});

	it('spec：portAuthority（:N 是端口非选择器）+ immutable false + 写策略', () => {
		expect(handler.spec.portAuthority).toBe(true);
		expect(handler.spec.immutable).toBe(false);
		expect(handler.spec.write?.via).toBe('handler');
		expect(handler.spec.write?.scope).toBe('workspace');
	});

	it('authority 校验：密码/空端口/空用户/port 0/坏百分号 全部拒绝', async () => {
		await expect(handler.resolve(parseInternalUrl('ssh://user:pw@prod/x'))).rejects.toThrow(/password authentication is not supported/);
		await expect(handler.resolve(parseInternalUrl('ssh://prod:/x'))).rejects.toThrow(/empty port/);
		await expect(handler.resolve(parseInternalUrl('ssh://@prod/x'))).rejects.toThrow(/empty username/);
		await expect(handler.resolve(parseInternalUrl('ssh://prod:0/x'))).rejects.toThrow(/port 0/);
		await expect(handler.resolve(parseInternalUrl('ssh://pro%ZZd/x'))).rejects.toThrow(/invalid percent-escape/);
	});

	it('路径校验：query/fragment 拒绝（字面量需百分号编码）', async () => {
		await expect(handler.resolve(parseInternalUrl('ssh://prod/tmp/a?draft'))).rejects.toThrow(/query strings/);
		await expect(handler.resolve(parseInternalUrl('ssh://prod/tmp/a#frag'))).rejects.toThrow(/fragments/);
	});

	it('user/port 覆盖配置别名 → 拒绝（Profile 按名寻址）', async () => {
		await expect(handler.resolve(parseInternalUrl('ssh://deploy@prod/x'))).rejects.toThrow(/user\/port overrides are not allowed/);
	});

	it('裸 ssh:// 给 Profile 索引（markdown 链接）', async () => {
		const resource = await handler.resolve(parseInternalUrl('ssh://'));
		expect(resource.contentType).toBe('text/markdown');
		expect(resource.content).toContain('[prod](ssh://prod/)');
		expect(resource.content).toContain('deploy@10.0.0.1');
	});

	it('host 缺失但带路径 → 畸形拒绝', async () => {
		await expect(handler.resolve(parseInternalUrl('ssh:///etc/hosts'))).rejects.toThrow(/requires a host before the path/);
	});

	it('UTF-8 严格校验：二进制（NUL）拒绝；超 1MiB 拒绝', async () => {
		mockedStat.mockResolvedValue({ type: '-', size: 3 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, Buffer.from([0x00, 0x01, 0x02]));
		});
		await expect(handler.resolve(parseInternalUrl('ssh://prod/a.bin'))).rejects.toThrow(/binary or non-UTF-8/);
		mockedStat.mockResolvedValue({ type: '-', size: 2 * 1024 * 1024 });
		await expect(handler.resolve(parseInternalUrl('ssh://prod/big.txt'))).rejects.toThrow(/exceeds the 1 MiB limit/);
	});

	it('目录列表带 isDirectory（search 拒绝 grep 列表）+ skipDirectoryListing 空内容', async () => {
		mockedStat.mockResolvedValue({ type: 'd', size: 0 });
		mockedList.mockResolvedValue([
			{ name: 'logs', type: 'd', size: 0 },
			{ name: 'a.log', type: '-', size: 1 },
		]);
		const withList = await handler.resolve(parseInternalUrl('ssh://prod/var'));
		expect(withList.isDirectory).toBe(true);
		const skipped = await handler.resolve(parseInternalUrl('ssh://prod/var'), { skipDirectoryListing: true });
		expect(skipped.content).toBe('');
	});

	it('write：内容经临时文件上传并清理连接', async () => {
		mockedUpload.mockResolvedValue(undefined);
		await handler.write(parseInternalUrl('ssh://prod/tmp/note.txt'), '# 你好', {});
		expect(mockedUpload).toHaveBeenCalledTimes(1);
		// info 上传的本地临时文件内容为写入内容
		const [connectionId, localPath, remotePath] = mockedUpload.mock.calls[0] as [string, string, string];
		expect(connectionId).toBe('c1');
		expect(remotePath).toBe('/tmp/note.txt');
		// info 临时文件已清理（上传后删除）
		await expect(readFile(localPath, 'utf8')).rejects.toThrow();
		expect(mockedClose).toHaveBeenCalledWith('c1');
	});
});
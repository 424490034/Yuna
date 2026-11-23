import { IdeSshUrlHandler, resetRemoteWriteBaselinesForTests } from './ideSshUrlCore';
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
	renameTerminalSftpPath,
	statTerminalSftpPath,
	uploadTerminalSftpFile,
} from '../terminal/terminalSftpService';
import { resetSshUrlConnectionManagerForTests } from './ideSshUrlConnectionCore';

const mockedProfiles = listTerminalToolProfiles as jest.Mock;
const mockedSnapshot = resolveSftpProfileSnapshot as jest.Mock;
const mockedOpen = openTerminalSftpConnection as jest.Mock;
const mockedStat = statTerminalSftpPath as jest.Mock;
const mockedDownload = downloadTerminalSftpFile as jest.Mock;
const mockedList = listTerminalSftpDirectory as jest.Mock;
const mockedUpload = uploadTerminalSftpFile as jest.Mock;
const mockedRename = renameTerminalSftpPath as jest.Mock;
const mockedClose = closeTerminalSftpConnection as jest.Mock;

describe('ssh:// 校验与写（全部校验分支 1:1 覆盖）', () => {
	const handler = new IdeSshUrlHandler();

	beforeEach(async () => {
		jest.clearAllMocks();
		// info 每例复位连接管理器与写前基准，防状态跨例泄漏
		await resetSshUrlConnectionManagerForTests();
		resetRemoteWriteBaselinesForTests();
		mockedProfiles.mockResolvedValue([{ id: 'p1', name: 'prod', kind: 'ssh', target: 'deploy@10.0.0.1' }]);
		mockedSnapshot.mockResolvedValue({ id: 'p1', name: 'prod', kind: 'ssh', sshHost: '10.0.0.1', sshPort: 22, sshUser: 'deploy' });
		mockedClose.mockResolvedValue(true);
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c1', initialPath: '/' });
	});

	afterEach(async () => {
		await resetSshUrlConnectionManagerForTests();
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

	it('裸 ssh:// 给 Profile 索引（markdown 链接 + 地址 + 连接事实描述）', async () => {
		mockedProfiles.mockResolvedValue([
			{
				id: 'p1',
				name: 'prod',
				kind: 'ssh',
				target: 'deploy@10.0.0.1',
				authMode: 'password',
				hasStoredPassword: true,
				defaultProfile: true,
				hasRemoteCommand: false,
			},
			{ id: 'p2', name: 'backup', kind: 'ssh', target: 'ops@10.0.0.2', authMode: 'agent' },
		]);
		const resource = await handler.resolve(parseInternalUrl('ssh://'));
		expect(resource.contentType).toBe('text/markdown');
		expect(resource.content).toContain('[prod](ssh://prod/)');
		expect(resource.content).toContain('deploy@10.0.0.1');
		// info 索引行补一行描述：由连接事实派生（宿主 Profile 无自由文本描述字段）
		expect(resource.content).toContain('默认连接');
		expect(resource.content).toContain('密码认证（已存密码）');
		expect(resource.content).toContain('SSH agent 认证');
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

	it('stat 不可用时仍按 1MiB 上限与 UTF-8 语义收口（整文件下载路径执行同一上限）', async () => {
		// info stat 失败 → 不做预检，直接走读取路径，由下载字节数兜底
		mockedStat.mockRejectedValue(new Error('stat failed'));
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, Buffer.alloc(2 * 1024 * 1024));
		});
		await expect(handler.resolve(parseInternalUrl('ssh://prod/data/big'))).rejects.toThrow(/exceeds the 1 MiB limit/);
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, Buffer.from([0x00, 0x01]));
		});
		await expect(handler.resolve(parseInternalUrl('ssh://prod/data/bin'))).rejects.toThrow(/binary or non-UTF-8/);
	});

	it('AbortSignal 已中止时远端操作拒绝且不建连', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(
			handler.resolve(parseInternalUrl('ssh://prod/x'), { signal: controller.signal }),
		).rejects.toThrow();
		expect(mockedOpen).not.toHaveBeenCalled();
	});

	it('/~/ 展开远端 HOME；/~user 具名用户路径拒绝', async () => {
		// info 本例建连的会话起始目录为 /，HOME 即根
		mockedStat.mockResolvedValue({ type: '-', size: 1 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, 'a', 'utf8');
		});
		await handler.resolve(parseInternalUrl('ssh://prod/~/readme.md'));
		expect(mockedStat.mock.calls[0]?.[1]).toBe('/readme.md');
		await expect(handler.resolve(parseInternalUrl('ssh://prod/~root/x'))).rejects.toThrow(/named-user/);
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

	it('write：读后版本一致可覆盖，成功后清除基准（连续写入不自冲突）', async () => {
		mockedStat.mockResolvedValue({ type: '-', size: 3, modifyTime: 100 });
		mockedDownload.mockImplementation(async (_c: string, _r: string, local: string) => {
			await writeFile(local, 'abc', 'utf8');
		});
		mockedUpload.mockResolvedValue(undefined);
		mockedRename.mockResolvedValue(undefined);
		await handler.resolve(parseInternalUrl('ssh://prod/tmp/note.txt'));
		await handler.write(parseInternalUrl('ssh://prod/tmp/note.txt'), 'one', {});
		await handler.write(parseInternalUrl('ssh://prod/tmp/note.txt'), 'two', {});
		expect(mockedUpload).toHaveBeenCalledTimes(2);
		expect(mockedRename).toHaveBeenCalledTimes(2);
	});

	it('write：同目录临时文件上传后原子 rename，清理本地临时文件（连接复用保留）', async () => {
		mockedStat.mockResolvedValue(undefined);
		mockedUpload.mockResolvedValue(undefined);
		mockedRename.mockResolvedValue(undefined);
		await handler.write(parseInternalUrl('ssh://prod/tmp/note.txt'), '# 你好', {});
		expect(mockedUpload).toHaveBeenCalledTimes(1);
		// info 上传目标为同目录临时文件（后续 rename 到真实路径）
		const [connectionId, localPath, remoteTempPath] = mockedUpload.mock.calls[0] as [string, string, string];
		expect(connectionId).toBe('c1');
		expect(remoteTempPath).toMatch(/^\/tmp\/\.note\.txt\.yuna-[a-z0-9]+\.tmp$/);
		expect(mockedRename).toHaveBeenCalledWith('c1', remoteTempPath, '/tmp/note.txt');
		// info 临时文件已清理（上传后删除）
		await expect(readFile(localPath, 'utf8')).rejects.toThrow();
		// info 连接不由写调用方关闭（复用层负责空闲回收）
		expect(mockedClose).not.toHaveBeenCalled();
	});
});
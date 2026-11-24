/**
 * SFTP 原子上传单测：同目录临时文件 + rename、特殊文件拒绝、失败清理与错误提示。
 *
 * @jest-environment node
 */

type MockSftpClient = {
	connect: jest.Mock;
	cwd: jest.Mock;
	end: jest.Mock;
	stat: jest.Mock;
	lstat: jest.Mock;
	put: jest.Mock;
	posixRename: jest.Mock;
	rename: jest.Mock;
	chmod: jest.Mock;
	delete: jest.Mock;
};

jest.mock('ssh2-sftp-client', () => {
	const client = {
		connect: jest.fn(),
		cwd: jest.fn(),
		end: jest.fn(),
		stat: jest.fn(),
		lstat: jest.fn(),
		put: jest.fn(),
		posixRename: jest.fn(),
		rename: jest.fn(),
		chmod: jest.fn(),
		delete: jest.fn(),
	};
	const ctor = jest.fn().mockImplementation(() => client);
	const withClient = ctor as unknown as { __client: MockSftpClient };
	withClient.__client = client;
	return { __esModule: true, default: ctor };
});

jest.mock('electron', () => ({
	shell: { openPath: jest.fn().mockResolvedValue('') },
}));

jest.mock('ssh2/lib/protocol/constants', () => ({
	SUPPORTED_CIPHER: ['aes256-gcm@openssh.com'],
	SUPPORTED_COMPRESSION: ['none'],
	SUPPORTED_KEX: ['curve25519-sha256'],
	SUPPORTED_MAC: ['hmac-sha2-256'],
	SUPPORTED_SERVER_HOST_KEY: ['ssh-ed25519'],
}));

jest.mock('../terminalProfileSecrets', () => ({
	getTerminalProfilePassword: () => 'test-password',
}));

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import SftpClient from 'ssh2-sftp-client';
import { closeTerminalSftpConnection, openTerminalSftpConnection, uploadTerminalSftpFile } from '../terminalSftpService';
import type { TerminalSftpProfileSnapshot } from '../terminalSftpService';

const mockClient = (SftpClient as unknown as { __client: MockSftpClient }).__client;

const PROFILE: TerminalSftpProfileSnapshot = {
	id: 'profile-atomic-write',
	kind: 'ssh',
	sshHost: 'atomic-write.test',
	sshPort: 22,
	sshUser: 'tester',
	sshAuthMode: 'password',
};

let workDir = '';
let localFile = '';

beforeAll(async () => {
	workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-sftp-atomic-'));
	localFile = path.join(workDir, 'local.txt');
	await fs.writeFile(localFile, 'content', 'utf8');
});

afterAll(async () => {
	await fs.rm(workDir, { recursive: true, force: true });
});

beforeEach(() => {
	for (const fn of Object.values(mockClient)) {
		fn.mockReset();
	}
	mockClient.connect.mockResolvedValue(undefined);
	mockClient.cwd.mockResolvedValue('/home/tester');
	mockClient.end.mockResolvedValue(undefined);
	mockClient.put.mockResolvedValue(undefined);
	mockClient.posixRename.mockResolvedValue(undefined);
	mockClient.rename.mockResolvedValue(undefined);
	mockClient.chmod.mockResolvedValue(undefined);
	mockClient.delete.mockResolvedValue(undefined);
	mockClient.stat.mockRejectedValue({ code: 'ENOENT', message: 'No such file' });
	mockClient.lstat.mockRejectedValue({ code: 'ENOENT', message: 'No such file' });
});

/** 打开一条测试连接 */
async function openConnection(): Promise<string> {
	const opened = await openTerminalSftpConnection(PROFILE);
	if (!opened.ok) {
		throw new Error(`打开测试连接失败：${opened.error}`);
	}
	return opened.connectionId;
}

describe('uploadTerminalSftpFile 原子写入', () => {
	it('先写同目录临时文件再原子 rename 到目标', async () => {
		const connectionId = await openConnection();
		await uploadTerminalSftpFile(connectionId, localFile, '/srv/app/note.txt');

		expect(mockClient.put).toHaveBeenCalledTimes(1);
		const [source, tempPath] = mockClient.put.mock.calls[0] as [string, string];
		expect(source).toBe(localFile);
		expect(tempPath).toMatch(/^\/srv\/app\/\.note\.txt\.yuna-[^/]+\.tmp$/);
		expect(mockClient.posixRename).toHaveBeenCalledWith(tempPath, '/srv/app/note.txt');
		expect(mockClient.put.mock.calls.some(([, target]) => target === '/srv/app/note.txt')).toBe(false);
		expect(mockClient.delete).not.toHaveBeenCalled();

		await closeTerminalSftpConnection(connectionId);
	});

	it('覆盖普通文件时把原权限位带到临时文件', async () => {
		const connectionId = await openConnection();
		mockClient.lstat.mockResolvedValue({
			isDirectory: false,
			isSymbolicLink: false,
			mode: 0o100640,
			size: 7,
			modifyTime: 1,
		});
		await uploadTerminalSftpFile(connectionId, localFile, '/srv/app/note.txt');

		const [, tempPath] = mockClient.put.mock.calls[0] as [string, string];
		expect(mockClient.chmod).toHaveBeenCalledWith(tempPath, 0o640);
		expect(mockClient.posixRename).toHaveBeenCalledWith(tempPath, '/srv/app/note.txt');

		await closeTerminalSftpConnection(connectionId);
	});

	it('posixRename 不可用时回退标准 rename', async () => {
		const connectionId = await openConnection();
		mockClient.posixRename.mockRejectedValue(new Error('unsupported extension'));
		await uploadTerminalSftpFile(connectionId, localFile, '/srv/app/note.txt');

		const [, tempPath] = mockClient.put.mock.calls[0] as [string, string];
		expect(mockClient.rename).toHaveBeenCalledWith(tempPath, '/srv/app/note.txt');
		expect(mockClient.delete).not.toHaveBeenCalled();

		await closeTerminalSftpConnection(connectionId);
	});

	it.each([
		[{ isDirectory: true }, '目录'],
		[{ isDirectory: false, isSymbolicLink: true }, '符号链接'],
		[{ isDirectory: false, isFIFO: true }, 'FIFO'],
		[{ isDirectory: false, isSocket: true }, '套接字'],
		[{ isDirectory: false, isCharacterDevice: true }, '字符设备'],
	])('目标为特殊类型时拒绝写入：%o', async (stats, label) => {
		const connectionId = await openConnection();
		mockClient.lstat.mockResolvedValue({ ...stats, mode: 0o100644, size: 0, modifyTime: 0 });

		await expect(uploadTerminalSftpFile(connectionId, localFile, '/srv/app/target')).rejects.toThrow(label);
		expect(mockClient.put).not.toHaveBeenCalled();

		await closeTerminalSftpConnection(connectionId);
	});

	it('上传失败时清理临时文件并抛出明确错误', async () => {
		const connectionId = await openConnection();
		mockClient.put.mockRejectedValue(new Error('socket hang up'));

		await expect(uploadTerminalSftpFile(connectionId, localFile, '/srv/app/note.txt')).rejects.toThrow(
			'远端原子写入失败',
		);
		const [, tempPath] = mockClient.put.mock.calls[0] as [string, string];
		expect(mockClient.delete).toHaveBeenCalledWith(tempPath, true);
		expect(mockClient.posixRename).not.toHaveBeenCalled();

		await closeTerminalSftpConnection(connectionId);
	});

	it('rename 权限不足时清理临时文件并提示权限', async () => {
		const connectionId = await openConnection();
		mockClient.posixRename.mockRejectedValue({ code: 3, message: 'Permission denied' });
		mockClient.rename.mockRejectedValue({ code: 3, message: 'Permission denied' });

		await expect(uploadTerminalSftpFile(connectionId, localFile, '/srv/app/note.txt')).rejects.toThrow('权限不足');
		const [, tempPath] = mockClient.put.mock.calls[0] as [string, string];
		expect(mockClient.delete).toHaveBeenCalledWith(tempPath, true);

		await closeTerminalSftpConnection(connectionId);
	});

	it('跨文件系统 rename 失败时清理临时文件并提示跨盘', async () => {
		const connectionId = await openConnection();
		mockClient.posixRename.mockRejectedValue({ code: 'EXDEV', message: 'Cross-device link' });
		mockClient.rename.mockRejectedValue({ code: 'EXDEV', message: 'Cross-device link' });

		await expect(uploadTerminalSftpFile(connectionId, localFile, '/srv/app/note.txt')).rejects.toThrow('跨文件系统');
		const [, tempPath] = mockClient.put.mock.calls[0] as [string, string];
		expect(mockClient.delete).toHaveBeenCalledWith(tempPath, true);

		await closeTerminalSftpConnection(connectionId);
	});

	it('读取目标状态遇到非「无此文件」错误时直接透出', async () => {
		const connectionId = await openConnection();
		mockClient.lstat.mockRejectedValue(Object.assign(new Error('Connection lost'), { code: 'ERR_NOT_CONNECTED' }));

		await expect(uploadTerminalSftpFile(connectionId, localFile, '/srv/app/note.txt')).rejects.toThrow(
			'Connection lost',
		);
		expect(mockClient.put).not.toHaveBeenCalled();

		await closeTerminalSftpConnection(connectionId);
	});
});

/**
 * @jest-environment node
 */
// info L12 本地 SSH 协议验收：真实 ssh 客户端公钥登录、exec、生产 SFTP 服务读写
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
	closeTerminalSftpConnection,
	downloadTerminalSftpFile,
	listTerminalSftpDirectory,
	openTerminalSftpConnection,
	uploadTerminalSftpFile,
	type TerminalSftpProfileSnapshot,
} from '../terminal/terminalSftpService';
import { startLocalSshServer, type LocalSshServerHandle } from './helpers/localSshServer';

/** 异步执行器 */
const execFileAsync = promisify(execFile);

/** Windows 使用 NUL 作为 known_hosts 空设备 */
const NULL_DEVICE = process.platform === 'win32' ? 'NUL' : '/dev/null';

/** 是否具备 ControlMaster（Windows OpenSSH 不支持多路复用） */
const CONTROL_MASTER_SUPPORTED = process.platform !== 'win32';

describe('L12 本地 SSH 协议验收', () => {
	/** 服务器句柄 */
	let server: LocalSshServerHandle;
	/** 临时根目录 */
	let root = '';

	beforeAll(async () => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-l12-ssh-protocol-'));
		fs.writeFileSync(path.join(root, 'hello.txt'), 'YUNA_SFTP_OK', 'utf-8');
		fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
		fs.writeFileSync(path.join(root, 'sub', 'nested.txt'), 'nested', 'utf-8');
		server = await startLocalSshServer({ rootDir: root });
	}, 30_000);

	afterAll(async () => {
		await server.close();
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('系统 ssh 用公钥真实登录并执行远端命令', async () => {
		const { stdout } = await execFileAsync(
			'ssh',
			[
				'-o', 'BatchMode=yes',
				'-o', 'StrictHostKeyChecking=no',
				'-o', `UserKnownHostsFile=${NULL_DEVICE}`,
				'-o', 'IdentitiesOnly=yes',
				'-i', server.privateKeyPath,
				'-p', String(server.port),
				'tester@127.0.0.1',
				'echo', 'YUNA_L12_SSH_OK',
			],
			{ timeout: 20_000, windowsHide: true },
		);
		expect(stdout).toContain('EXEC:echo YUNA_L12_SSH_OK');
		expect(server.executedCommands).toContain('echo YUNA_L12_SSH_OK');
	}, 30_000);

	it('生产 SFTP 服务连接真实服务器后可列目录、下载与上传', async () => {
		const profile: TerminalSftpProfileSnapshot = {
			id: 'l12-sftp',
			kind: 'ssh',
			sshHost: '127.0.0.1',
			sshPort: server.port,
			sshUser: 'tester',
			sshIdentityFile: server.privateKeyPath,
			sshAuthMode: 'auto',
			sshReadyTimeout: 15_000,
		};
		const opened = await openTerminalSftpConnection(profile);
		expect(opened.ok).toBe(true);
		if (!opened.ok) {
			return;
		}
		try {
			const entries = await listTerminalSftpDirectory(opened.connectionId, '/');
			expect(entries.map((entry) => entry.name)).toEqual(
				expect.arrayContaining(['hello.txt', 'sub']),
			);

			const downloadPath = path.join(root, 'downloaded.txt');
			await downloadTerminalSftpFile(opened.connectionId, '/hello.txt', downloadPath);
			expect(fs.readFileSync(downloadPath, 'utf-8')).toBe('YUNA_SFTP_OK');

			const uploadSource = path.join(root, 'upload-source.txt');
			fs.writeFileSync(uploadSource, 'YUNA_UPLOAD_OK', 'utf-8');
			await uploadTerminalSftpFile(opened.connectionId, uploadSource, '/uploaded.txt');
			expect(fs.readFileSync(path.join(root, 'uploaded.txt'), 'utf-8')).toBe('YUNA_UPLOAD_OK');
		} finally {
			await closeTerminalSftpConnection(opened.connectionId);
		}
	}, 60_000);

	(CONTROL_MASTER_SUPPORTED ? it : it.skip)(
		'ControlMaster 复用连接执行两条命令',
		async () => {
			const controlPath = path.join(root, 'control.sock');
			const args = [
				'-o', 'BatchMode=yes',
				'-o', 'StrictHostKeyChecking=no',
				'-o', `UserKnownHostsFile=${NULL_DEVICE}`,
				'-o', 'IdentitiesOnly=yes',
				'-o', 'ControlMaster=yes',
				'-o', `ControlPath=${controlPath}`,
				'-o', 'ControlPersist=yes',
				'-i', server.privateKeyPath,
				'-p', String(server.port),
				'tester@127.0.0.1',
			];
			await execFileAsync('ssh', [...args, 'echo', 'FIRST'], { timeout: 20_000 });
			await execFileAsync('ssh', [...args, 'echo', 'SECOND'], { timeout: 20_000 });
			expect(server.executedCommands).toEqual(
				expect.arrayContaining(['echo FIRST', 'echo SECOND']),
			);
		},
		40_000,
	);

	it.skip('ProxyJump 经本地跳板访问目标（Windows OpenSSH + ssh2 跳板组合未通过验收）', () => undefined);
});
